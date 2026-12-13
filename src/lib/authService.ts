import type { User } from '../types/index.ts';
import { validateStrongPassword } from './countries.ts';
import { normalizePhoneToE164 } from './phone.ts';
import { authStorage, adminAuthStorage, serverFetch } from './httpClient.ts';
import {
  requireSupabase,
  loadOrProvisionSupabaseProfile,
  mapSupabaseProfileToUser,
  type SupabaseProfileRow,
} from './supabase.ts';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface AuthResult {
  user: User | null;
  token: string;
  message: string;
  requiresEmailConfirmation?: boolean;
}

function mapSupabaseAuthErrorMessage(err: unknown, fallback = 'Authentication failed.'): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address from your inbox before signing in.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'This email or phone number is already registered.';
  }
  if (lower.includes('password should be at least')) {
    return 'Password must be at least 8 characters long.';
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return msg || fallback;
}

export async function loginClientAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string; message: string }> {
  const cleanIdentifier = payload.email.trim();
  if (!cleanIdentifier || !payload.password) {
    throw new Error('Enter your email or phone number and password.');
  }

  const client = requireSupabase();
  let resolvedEmail = '';

  if (cleanIdentifier.includes('@')) {
    const lowerEmail = cleanIdentifier.toLowerCase();
    if (!EMAIL_FORMAT_REGEX.test(lowerEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    resolvedEmail = lowerEmail;
  } else {
    const phoneNorm = normalizePhoneToE164(cleanIdentifier);
    if (!phoneNorm.valid) {
      throw new Error(
        'Enter a valid email address or international phone number with country code (e.g. +254784846464).'
      );
    }

    const { data: profileByPhone, error: lookupError } = await client
      .from('profiles')
      .select('email')
      .eq('phone', phoneNorm.e164)
      .maybeSingle<{ email: string }>();

    if (lookupError) {
      throw new Error(lookupError.message || 'Unable to look up account by phone number.');
    }
    if (!profileByPhone?.email) {
      throw new Error('No account found with this phone number.');
    }
    resolvedEmail = profileByPhone.email.trim().toLowerCase();
  }

  adminAuthStorage.clearAll();

  const { data, error } = await client.auth.signInWithPassword({
    email: resolvedEmail,
    password: payload.password,
  });

  if (error || !data.user || !data.session) {
    throw new Error(mapSupabaseAuthErrorMessage(error, 'Incorrect email or password.'));
  }

  const user = await loadOrProvisionSupabaseProfile(data.user);
  if (user.status === 'SUSPENDED') {
    await client.auth.signOut().catch(() => {});
    throw new Error('This account has been suspended by compliance oversight.');
  }

  authStorage.setMode('supabase');
  authStorage.setToken(data.session.access_token);

  return {
    user,
    token: data.session.access_token,
    message: 'Authenticated successfully.',
  };
}

export async function loginAdminAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string; message: string }> {
  const cleanEmail = payload.email.trim().toLowerCase();
  if (!cleanEmail || !payload.password) {
    throw new Error('Enter your administrator email and password.');
  }
  if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
    throw new Error('Please enter a valid administrator email address.');
  }

  authStorage.clearToken();
  authStorage.clearMode();

  const res = await serverFetch<{ user: User; token: string; message: string }>(
    '/api/admin/auth/login',
    {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify({
        email: cleanEmail,
        password: payload.password,
      }),
    }
  );

  adminAuthStorage.setMode('backend');
  adminAuthStorage.setToken(res.token);
  adminAuthStorage.setAuthenticated(true);
  return res;
}

export async function registerClientAccount(payload: {
  fullName: string;
  email: string;
  phone?: string;
  phoneDialCode?: string;
  country?: string;
  password: string;
  confirmPassword?: string;
  referralCode?: string;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
}): Promise<AuthResult> {
  const emailKey = payload.email.trim().toLowerCase();
  const cleanName = payload.fullName.trim();
  const cleanCountry = payload.country?.trim() || 'United Kingdom';

  if (!cleanName || cleanName.length < 2 || !emailKey || !payload.password || !payload.phone?.trim()) {
    throw new Error('All mandatory registration fields must be completed.');
  }
  if (!EMAIL_FORMAT_REGEX.test(emailKey)) {
    throw new Error('Please enter a valid email address.');
  }
  if (payload.confirmPassword !== undefined && payload.password !== payload.confirmPassword) {
    throw new Error('Passwords do not match.');
  }
  const pwCheck = validateStrongPassword(payload.password);
  if (!pwCheck.valid) {
    throw new Error(pwCheck.error || 'Password does not meet security requirements.');
  }
  if (payload.termsAccepted === false || payload.privacyAccepted === false) {
    throw new Error(
      'You must accept both the Terms & Conditions and Privacy Policy to open an account.'
    );
  }

  const phoneNorm = normalizePhoneToE164(payload.phone, payload.phoneDialCode);
  if (!phoneNorm.valid) {
    throw new Error(phoneNorm.error || 'Please enter a valid international phone number.');
  }

  const client = requireSupabase();
  adminAuthStorage.clearAll();

  // Check strict email & normalized E.164 phone uniqueness in profiles table before signUp
  const [phoneDupRes, emailDupRes] = await Promise.all([
    client.from('profiles').select('id').eq('phone', phoneNorm.e164).limit(1),
    client.from('profiles').select('id').eq('email', emailKey).limit(1),
  ]);

  if (phoneDupRes.error) {
    throw new Error(phoneDupRes.error.message || 'Unable to verify phone uniqueness.');
  }
  if (emailDupRes.error) {
    throw new Error(emailDupRes.error.message || 'Unable to verify email uniqueness.');
  }
  if (
    (phoneDupRes.data && phoneDupRes.data.length > 0) ||
    (emailDupRes.data && emailDupRes.data.length > 0)
  ) {
    throw new Error('This email or phone number is already registered.');
  }

  const { data: signUpData, error: signUpError } = await client.auth.signUp({
    email: emailKey,
    password: payload.password,
    options: {
      data: {
        full_name: cleanName,
        phone: phoneNorm.e164,
        country: cleanCountry,
      },
    },
  });

  if (signUpError) {
    throw new Error(mapSupabaseAuthErrorMessage(signUpError, 'Unable to create account.'));
  }

  if (
    !signUpData.user ||
    (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0)
  ) {
    throw new Error('This email or phone number is already registered.');
  }

  if (signUpData.session) {
    const { data: insertedProfile, error: profileError } = await client
      .from('profiles')
      .upsert(
        {
          id: signUpData.user.id,
          full_name: cleanName,
          email: emailKey,
          phone: phoneNorm.e164,
          balance: 0,
        },
        { onConflict: 'id' }
      )
      .select('id, full_name, email, phone, balance, country, role, kyc_status, status, customer_id, created_at')
      .maybeSingle<SupabaseProfileRow>();

    if (profileError) {
      if (profileError.code === '23505') {
        throw new Error('This email or phone number is already registered.');
      }
      throw new Error(profileError.message || 'Account created, but saving profile failed.');
    }

    const user = mapSupabaseProfileToUser(insertedProfile, signUpData.user);
    authStorage.setMode('supabase');
    authStorage.setToken(signUpData.session.access_token);

    return {
      user,
      token: signUpData.session.access_token,
      message: 'Account successfully registered.',
    };
  }

  // Email confirmation is enabled in Supabase project settings: best-effort profile insert
  // (or handled by auth.users Postgres trigger) and prompt user to check inbox.
  await client
    .from('profiles')
    .upsert(
      {
        id: signUpData.user.id,
        full_name: cleanName,
        email: emailKey,
        phone: phoneNorm.e164,
        balance: 0,
      },
      { onConflict: 'id' }
    )
    .then(() => undefined, () => undefined);

  return {
    user: null,
    token: '',
    requiresEmailConfirmation: true,
    message:
      'Account created! Please check your email inbox to confirm your email address, then sign in.',
  };
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Enter your registered email.');
  }
  if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  const client = requireSupabase();
  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : undefined;

  const { error } = await client.auth.resetPasswordForEmail(
    cleanEmail,
    redirectTo ? { redirectTo } : undefined
  );
  if (error) {
    throw new Error(mapSupabaseAuthErrorMessage(error, 'Unable to send password reset email.'));
  }

  return {
    message: 'If an account matches that email, a password reset link has been sent.',
  };
}

export function resolveAdminFlag(user?: User | null): boolean {
  return user?.role === 'ADMIN';
}
