import { signOut } from 'firebase/auth';
import type { User } from '../types/index.ts';
import { auth } from './firebase.ts';
import { localFallback } from './localFallback.ts';
import { validateStrongPassword } from './countries.ts';
import {
  authStorage,
  adminAuthStorage,
  serverFetch,
  isBackendUnavailableError,
} from './httpClient.ts';

export async function loginClientAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string; message: string }> {
  const cleanEmail = payload.email.trim().toLowerCase();
  if (!cleanEmail || !payload.password) {
    throw new Error('Invalid email or password.');
  }

  try {
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password: payload.password,
        }),
      }
    );
    if (auth.currentUser && authStorage.getMode() === 'firebase') {
      await signOut(auth).catch(() => {});
    }
    authStorage.setMode('server');
    authStorage.setToken(res.token);
    return res;
  } catch (err: unknown) {
    if (isBackendUnavailableError(err)) {
      if (err.reason === 'not-deployed') {
        const res = await localFallback.login({
          email: cleanEmail,
          password: payload.password,
        });
        if (auth.currentUser && authStorage.getMode() === 'firebase') {
          await signOut(auth).catch(() => {});
        }
        authStorage.setMode('local');
        authStorage.setToken(res.token);
        return res;
      }
      throw new Error('Unable to connect to the server right now. Please try again.');
    }
    throw err instanceof Error ? err : new Error('Invalid email or password.');
  }
}

export async function loginAdminAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string; message: string }> {
  const cleanEmail = payload.email.trim().toLowerCase();
  if (!cleanEmail || !payload.password) {
    throw new Error('Enter your administrator email and password.');
  }

  try {
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/admin/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password: payload.password,
        }),
      }
    );
    if (res.user.role !== 'ADMIN') {
      throw new Error(
        'Administrator clearance required. Regular user accounts cannot access the admin portal.'
      );
    }
    adminAuthStorage.setMode('server');
    adminAuthStorage.setToken(res.token);
    adminAuthStorage.setAuthenticated(true);
    return res;
  } catch (err: unknown) {
    if (isBackendUnavailableError(err)) {
      if (err.reason === 'not-deployed') {
        const res = await localFallback.adminLogin({
          email: cleanEmail,
          password: payload.password,
        });
        if (res.user.role !== 'ADMIN') {
          throw new Error(
            'Administrator clearance required. Regular user accounts cannot access the admin portal.'
          );
        }
        adminAuthStorage.setMode('local');
        adminAuthStorage.setToken(res.token);
        adminAuthStorage.setAuthenticated(true);
        return res;
      }
      throw new Error('Unable to connect to the server right now. Please try again.');
    }
    throw err instanceof Error ? err : new Error('Invalid email or password.');
  }
}

export async function registerClientAccount(payload: {
  fullName: string;
  email: string;
  phone?: string;
  country?: string;
  password: string;
  confirmPassword?: string;
  referralCode?: string;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
}): Promise<{ user: User; token: string; message: string }> {
  const emailKey = payload.email.trim().toLowerCase();
  const cleanName = payload.fullName.trim();
  const cleanReferral = payload.referralCode?.trim() || undefined;

  if (!cleanName || !emailKey || !payload.password) {
    throw new Error('All mandatory registration fields must be completed.');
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

  try {
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({
          fullName: cleanName,
          email: emailKey,
          phone: payload.phone,
          country: payload.country,
          password: payload.password,
          confirmPassword: payload.confirmPassword ?? payload.password,
          referralCode: cleanReferral,
          termsAccepted: payload.termsAccepted ?? true,
          privacyAccepted: payload.privacyAccepted ?? true,
        }),
      }
    );
    if (auth.currentUser && authStorage.getMode() === 'firebase') {
      await signOut(auth).catch(() => {});
    }
    authStorage.setMode('server');
    authStorage.setToken(res.token);
    return res;
  } catch (err: unknown) {
    if (isBackendUnavailableError(err)) {
      if (err.reason === 'not-deployed') {
        const res = await localFallback.register({
          fullName: cleanName,
          email: emailKey,
          phone: payload.phone,
          country: payload.country,
          password: payload.password,
          confirmPassword: payload.confirmPassword ?? payload.password,
          referralCode: cleanReferral,
          termsAccepted: payload.termsAccepted ?? true,
          privacyAccepted: payload.privacyAccepted ?? true,
        });
        if (auth.currentUser && authStorage.getMode() === 'firebase') {
          await signOut(auth).catch(() => {});
        }
        authStorage.setMode('local');
        authStorage.setToken(res.token);
        return res;
      }
      throw new Error('Unable to connect to the server to create your account. Please try again.');
    }
    throw err instanceof Error ? err : new Error('Registration failed.');
  }
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  try {
    return await serverFetch<{ message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: cleanEmail }),
    });
  } catch (err: unknown) {
    if (isBackendUnavailableError(err)) {
      if (err.reason === 'not-deployed') {
        return await localFallback.forgotPassword(cleanEmail);
      }
      throw new Error('Unable to connect to the server right now. Please try again.');
    }
    throw err instanceof Error ? err : new Error('Unable to process password reset.');
  }
}
