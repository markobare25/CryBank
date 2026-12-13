import type { User } from '../types/index.ts';
import { validateStrongPassword } from './countries.ts';
import { normalizePhoneToE164 } from './phone.ts';
import {
  authStorage,
  adminAuthStorage,
  serverFetch,
  isBackendUnavailableError,
} from './httpClient.ts';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface AuthResult {
  user: User | null;
  token: string;
  message: string;
}

async function postAuthJson<T>(endpoint: string, payload: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(payload),
    });
  } catch (networkErr: any) {
    throw new Error(networkErr?.message || `Network error contacting ${endpoint}.`);
  }

  let data: Record<string, any> = {};
  const rawText = await res.text().catch(() => '');
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    if (typeof data?.error === 'string' && data.error.trim()) {
      throw new Error(data.error);
    }
    const contentType = res.headers.get('content-type') || 'unknown';
    throw new Error(
      `Server returned HTTP ${res.status} (${contentType}) for ${endpoint}. Check vercel.json API routing or Vercel function logs.`
    );
  }

  return data as T;
}

export async function loginClientAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string; message: string }> {
  const cleanIdentifier = payload.email.trim();
  if (!cleanIdentifier || !payload.password) {
    throw new Error('Enter your email or phone number and password.');
  }

  let normalizedIdentifier = cleanIdentifier;
  if (cleanIdentifier.includes('@')) {
    const lowerEmail = cleanIdentifier.toLowerCase();
    if (!EMAIL_FORMAT_REGEX.test(lowerEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    normalizedIdentifier = lowerEmail;
  } else {
    const phoneNorm = normalizePhoneToE164(cleanIdentifier);
    if (!phoneNorm.valid) {
      throw new Error(
        'Enter a valid email address or international phone number with country code (e.g. +254784846464).'
      );
    }
    normalizedIdentifier = phoneNorm.e164;
  }

  adminAuthStorage.clearAll();

  const res = await postAuthJson<{ user: User; token: string; message: string }>('/api/auth/login', {
    identifier: normalizedIdentifier,
    email: normalizedIdentifier,
    password: payload.password,
  });

  authStorage.setMode('backend');
  if (res.token) {
    authStorage.setToken(res.token);
  }
  return res;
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

  adminAuthStorage.clearAll();

  const res = await postAuthJson<{ user: User; token: string; message: string }>(
    '/api/auth/register',
    {
      fullName: cleanName,
      email: emailKey,
      phone: phoneNorm.e164,
      phoneDialCode: payload.phoneDialCode,
      country: cleanCountry,
      password: payload.password,
      confirmPassword: payload.confirmPassword,
      referralCode: payload.referralCode,
      termsAccepted: payload.termsAccepted,
      privacyAccepted: payload.privacyAccepted,
    }
  );

  authStorage.setMode('backend');
  if (res.token) {
    authStorage.setToken(res.token);
  }
  return res;
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Enter your registered email.');
  }
  if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  try {
    return await serverFetch<{ message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: cleanEmail }),
    });
  } catch (err) {
    if (isBackendUnavailableError(err)) {
      return {
        message:
          'If an account exists for that email address, please contact HSBC Capital compliance support to complete verified credential recovery.',
      };
    }
    throw err;
  }
}

export function resolveAdminFlag(user?: User | null): boolean {
  return user?.role === 'ADMIN';
}
