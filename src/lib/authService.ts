import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import type { User } from '../types/index.ts';
import { auth, authPersistenceReady, db, activeFirebaseConfig } from './firebase.ts';
import { validateStrongPassword } from './countries.ts';
import { normalizePhoneToE164, hashE164Phone } from './phone.ts';
import { authStorage, adminAuthStorage } from './httpClient.ts';
import {
  beginRegistrationLock,
  createUserProfileAndClaimPhone,
  DuplicatePhoneError,
  ensureUserProfile,
  inFlightProfileSync,
  isBootstrappedAdminEmail,
  mapFirebaseAuthError,
  pendingRegistrationExtras,
  resolveAdminFlag,
  verifyOrProvisionFirebaseAdmin,
  type RegistrationExtra,
} from './firebaseAuthProfile.ts';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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
    projectId: activeFirebaseConfig.projectId,
    authDomain: activeFirebaseConfig.authDomain,
    databaseId: activeFirebaseConfig.firestoreDatabaseId,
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
  if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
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
  if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
    throw new Error('Please enter a valid administrator email address.');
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
    if (isBootstrappedAdminEmail(cleanEmail) && !cred.user.emailVerified) {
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
  phoneDialCode?: string;
  country?: string;
  password: string;
  confirmPassword?: string;
  referralCode?: string;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
}): Promise<{ user: User; token: string; message: string }> {
  const emailKey = payload.email.trim().toLowerCase();
  const cleanName = payload.fullName.trim();
  const cleanCountry = payload.country?.trim() || 'United Kingdom';
  const cleanReferral = payload.referralCode?.trim() || undefined;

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
  const phoneHash = await hashE164Phone(phoneNorm.e164);

  await authPersistenceReady;
  adminAuthStorage.clearAll();
  inFlightProfileSync.clear();

  const extra: RegistrationExtra = {
    fullName: cleanName,
    phone: phoneNorm.e164,
    phoneE164: phoneNorm.e164,
    phoneHash,
    country: cleanCountry,
    referralCode: cleanReferral,
  };
  pendingRegistrationExtras.set(emailKey, extra);

  const releaseEmailLock = beginRegistrationLock(emailKey);
  let releaseUidLock: (() => void) | null = null;
  authStorage.setMode('firebase');

  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, emailKey, payload.password);
    releaseUidLock = beginRegistrationLock(cred.user.uid);
    await cred.user.getIdToken();
  } catch (err: unknown) {
    releaseUidLock?.();
    releaseEmailLock();
    pendingRegistrationExtras.delete(emailKey);
    authStorage.clearToken();
    authStorage.clearMode();
    logAuthDiagnostic('register', emailKey, err);
    throw new Error(mapFirebaseAuthError(err));
  }

  try {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});

    const { user } = await createUserProfileAndClaimPhone({
      fbUser: cred.user,
      fullName: cleanName,
      phoneE164: phoneNorm.e164,
      phoneHash,
      country: cleanCountry,
      referralCode: cleanReferral,
    });

    // Confirm client profile and both atomic phone uniqueness documents exist in Firestore
    const [verifiedUserSnap, verifiedRegPhoneSnap, verifiedPhoneSnap] = await Promise.all([
      getDoc(doc(db, 'users', cred.user.uid)),
      getDoc(doc(db, 'registeredPhones', phoneNorm.e164)),
      getDoc(doc(db, 'phoneRegistry', phoneHash)),
    ]);
    if (
      !verifiedUserSnap.exists() ||
      !verifiedRegPhoneSnap.exists() ||
      verifiedRegPhoneSnap.data()?.uid !== cred.user.uid ||
      !verifiedPhoneSnap.exists() ||
      verifiedPhoneSnap.data()?.uid !== cred.user.uid
    ) {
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
    // Roll back newly created Firebase Auth account if Firestore profile or phone claim failed
    try {
      await cred.user.delete();
    } catch {
      await signOut(auth).catch(() => {});
    }
    authStorage.clearToken();
    authStorage.clearMode();
    inFlightProfileSync.delete(cred.user.uid);
    logAuthDiagnostic('register', emailKey, err);

    if (err instanceof DuplicatePhoneError) {
      throw new Error('This phone number is already registered to an existing account.');
    }
    throw new Error(
      err instanceof Error && err.message && !err.message.startsWith('{')
        ? err.message
        : 'Registration could not be completed because profile storage failed. Please try again.'
    );
  } finally {
    pendingRegistrationExtras.delete(emailKey);
    releaseUidLock?.();
    releaseEmailLock();
  }
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Enter your registered email.');
  }
  if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  await authPersistenceReady;
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err: any) {
    // Prevent email enumeration when the email has no account
    if (err?.code === 'auth/user-not-found') {
      return {
        message: 'If an account exists for that email address, password reset instructions have been sent.',
      };
    }
    logAuthDiagnostic('password-reset', cleanEmail, err);
    throw new Error(mapFirebaseAuthError(err));
  }

  return {
    message: 'If an account exists for that email address, password reset instructions have been sent.',
  };
}

export { resolveAdminFlag };
