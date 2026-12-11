import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import type { User } from '../types/index.ts';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, authPersistenceReady, db } from './firebase.ts';
import { validateStrongPassword } from './countries.ts';
import {
  authStorage,
  adminAuthStorage,
} from './httpClient.ts';
import {
  ensureUserProfile,
  inFlightProfileSync,
  mapFirebaseAuthError,
  pendingRegistrationExtras,
  resolveAdminFlag,
  verifyOrProvisionFirebaseAdmin,
  type RegistrationExtra,
} from './firebaseAuthProfile.ts';

function logAuthDiagnostic(
  stage: 'register' | 'login' | 'admin-login' | 'password-reset',
  email: string,
  err: unknown
) {
  const errorObj = err as { code?: string; message?: string } | undefined;
  console.error(`[Auth][${stage}] Authentication failed`, {
    code: errorObj?.code || 'unknown',
    message: errorObj?.message || String(err),
    email: email.trim().toLowerCase(),
    projectId: firebaseConfig.projectId,
    authDomain: firebaseConfig.authDomain,
    databaseId: firebaseConfig.firestoreDatabaseId,
  });
}

export async function loginClientAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string; message: string }> {
  const cleanEmail = payload.email.trim().toLowerCase();
  if (!cleanEmail || !payload.password) {
    throw new Error('Enter your email and password.');
  }

  await authPersistenceReady;
  adminAuthStorage.clearAll();
  inFlightProfileSync.clear();
  authStorage.setMode('firebase');

  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, cleanEmail, payload.password);
  } catch (err: unknown) {
    authStorage.clearToken();
    authStorage.clearMode();
    logAuthDiagnostic('login', cleanEmail, err);
    throw new Error(mapFirebaseAuthError(err));
  }

  let profile: { user: User };
  try {
    profile = await ensureUserProfile(cred.user);
  } catch (err: unknown) {
    authStorage.clearToken();
    authStorage.clearMode();
    logAuthDiagnostic('login', cleanEmail, err);
    throw err instanceof Error ? err : new Error('Unable to load user profile.');
  }

  if (profile.user.status === 'SUSPENDED') {
    await signOut(auth).catch(() => {});
    authStorage.clearToken();
    authStorage.clearMode();
    throw new Error('This account has been suspended by compliance oversight. Please contact support.');
  }

  const token = await cred.user.getIdToken();
  authStorage.setMode('firebase');
  authStorage.setToken(token);
  return {
    user: profile.user,
    token,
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

  await authPersistenceReady;
  authStorage.clearToken();
  authStorage.clearMode();
  inFlightProfileSync.clear();
  adminAuthStorage.setMode('firebase');

  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, cleanEmail, payload.password);
  } catch (err: unknown) {
    adminAuthStorage.clearAll();
    logAuthDiagnostic('admin-login', cleanEmail, err);
    throw new Error(mapFirebaseAuthError(err));
  }

  const isFbAdmin = await verifyOrProvisionFirebaseAdmin(cred.user);
  if (!isFbAdmin) {
    await signOut(auth).catch(() => {});
    adminAuthStorage.clearAll();
    if (cleanEmail === 'markobare25@gmail.com' && !cred.user.emailVerified) {
      throw new Error(
        'Administrator email verification is required before password login. Sign in with Google once or verify your email address.'
      );
    }
    throw new Error(
      'Administrator clearance required. Regular user accounts cannot access the admin portal.'
    );
  }

  const { user } = await ensureUserProfile(cred.user);
  if (user.status === 'SUSPENDED') {
    await signOut(auth).catch(() => {});
    adminAuthStorage.clearAll();
    throw new Error('This administrator account has been suspended.');
  }

  const token = await cred.user.getIdToken();
  adminAuthStorage.setMode('firebase');
  adminAuthStorage.setToken(token);
  adminAuthStorage.setAuthenticated(true);
  return {
    user: { ...user, role: 'ADMIN' as const },
    token,
    message: 'Administrator session established.',
  };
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

  if (!cleanName || cleanName.length < 2 || !emailKey || !payload.password) {
    throw new Error('All mandatory registration fields must be completed.');
  }
  if (emailKey.length < 3 || !emailKey.includes('@')) {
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

  await authPersistenceReady;
  adminAuthStorage.clearAll();
  inFlightProfileSync.clear();

  const extra: RegistrationExtra = {
    fullName: cleanName,
    phone: payload.phone?.trim() || undefined,
    country: payload.country?.trim() || undefined,
    referralCode: cleanReferral,
  };
  pendingRegistrationExtras.set(emailKey, extra);
  authStorage.setMode('firebase');

  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, emailKey, payload.password);
  } catch (err: unknown) {
    pendingRegistrationExtras.delete(emailKey);
    authStorage.clearToken();
    authStorage.clearMode();
    logAuthDiagnostic('register', emailKey, err);
    throw new Error(mapFirebaseAuthError(err));
  }

  try {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    const { user } = await ensureUserProfile(cred.user, extra);

    // Confirm client profile document actually exists in Firestore before reporting success
    const verifiedSnap = await getDoc(doc(db, 'users', cred.user.uid));
    if (!verifiedSnap.exists()) {
      throw new Error('Account profile confirmation failed. Please try again.');
    }

    const token = await cred.user.getIdToken();
    authStorage.setMode('firebase');
    authStorage.setToken(token);
    return {
      user,
      token,
      message: 'Account successfully registered.',
    };
  } catch (err: unknown) {
    // Roll back newly created Firebase Auth user if Firestore profile persistence failed
    try {
      await cred.user.delete();
    } catch {
      await signOut(auth).catch(() => {});
    }
    authStorage.clearToken();
    authStorage.clearMode();
    inFlightProfileSync.delete(cred.user.uid);
    logAuthDiagnostic('register', emailKey, err);
    throw new Error(
      err instanceof Error && err.message && !err.message.startsWith('{')
        ? err.message
        : 'Registration could not be completed because profile storage failed. Please try again.'
    );
  } finally {
    pendingRegistrationExtras.delete(emailKey);
  }
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Enter your registered email.');
  }

  await authPersistenceReady;
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      message: `Password reset instructions sent to ${cleanEmail}.`,
    };
  } catch (err: unknown) {
    logAuthDiagnostic('password-reset', cleanEmail, err);
    throw new Error(mapFirebaseAuthError(err));
  }
}

export { resolveAdminFlag };
