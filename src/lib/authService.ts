import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  writeBatch,
  serverTimestamp,
  collection,
  getDocs,
  limit,
  query,
} from 'firebase/firestore';
import type { User } from '../types/index.ts';
import { validateStrongPassword } from './countries.ts';
import { normalizePhoneToE164 } from './phone.ts';
import { generateOwnReferralCode } from './fintechData.ts';
import {
  DEFAULT_INVESTMENT_PLANS,
  DEFAULT_LOAN_OFFERS,
  DEFAULT_MINING_PACKAGES,
} from './fintechData.ts';
import { DEFAULT_APP_REVIEWS } from './defaultReviews.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_WALLETS,
  generateCustomerId,
  generateId,
} from './platformDefaults.ts';
import {
  auth,
  db,
  googleProvider,
  OperationType,
  handleFirestoreError,
  normalizeTimestamp,
  sha256Hex,
  stripUndefined,
} from './firebase.ts';
import { authStorage, adminAuthStorage } from './httpClient.ts';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'anthonyyg62@gmail.com',
  'willymorison28@gmail.com',
];

export interface AuthResult {
  user: User | null;
  token: string;
  message: string;
}

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return BOOTSTRAPPED_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export function mapFirebaseAuthError(err: unknown, context: 'login' | 'register' | 'reset' | 'admin' = 'login'): string {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/email-already-in-use':
      return 'This email address is already registered.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password does not meet minimum strength requirements (8+ chars, uppercase, lowercase, number, and special character).';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
      return context === 'admin'
        ? 'Incorrect administrator email or password.'
        : 'Incorrect email or password.';
    case 'auth/user-disabled':
      return 'This account has been restricted by compliance oversight.';
    case 'auth/too-many-requests':
      return 'Too many attempts detected. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error connecting to authentication service. Check your connection and retry.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This website domain is not yet authorized in Firebase Authentication settings (Authorized domains).';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Authentication (Console -> Authentication -> Sign-in method).';
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign back in before updating your password.';
    default:
      return msg || 'Authentication failed. Please try again.';
  }
}

export function hydrateUserDoc(uid: string, data: Record<string, unknown>): User {
  const customerId =
    typeof data.customerId === 'string' && data.customerId.trim()
      ? data.customerId
      : generateCustomerId(uid);

  return {
    id: typeof data.id === 'string' ? data.id : uid,
    customerId,
    fullName: typeof data.fullName === 'string' ? data.fullName : 'HSBC Client',
    email: typeof data.email === 'string' ? data.email : '',
    phone: typeof data.phone === 'string' ? data.phone : '',
    phoneE164: typeof data.phoneE164 === 'string' ? data.phoneE164 : undefined,
    phoneHash: typeof data.phoneHash === 'string' ? data.phoneHash : undefined,
    country: typeof data.country === 'string' ? data.country : 'United Kingdom',
    role: data.role === 'ADMIN' ? 'ADMIN' : 'CLIENT',
    kycStatus: (data.kycStatus as User['kycStatus']) || 'UNVERIFIED',
    isVerified: Boolean(data.isVerified) || data.kycStatus === 'VERIFIED',
    kycDetails: data.kycDetails as User['kycDetails'],
    status: data.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
    twoFactorEnabled: Boolean(data.twoFactorEnabled),
    ownReferralCode:
      typeof data.ownReferralCode === 'string'
        ? data.ownReferralCode
        : generateOwnReferralCode(customerId, uid),
    referralCode:
      typeof data.referralCode === 'string'
        ? data.referralCode
        : typeof data.ownReferralCode === 'string'
        ? data.ownReferralCode
        : generateOwnReferralCode(customerId, uid),
    referredBy: typeof data.referredBy === 'string' ? data.referredBy : undefined,
    referredByUserId: typeof data.referredByUserId === 'string' ? data.referredByUserId : undefined,
    referredByCustomerId:
      typeof data.referredByCustomerId === 'string' ? data.referredByCustomerId : undefined,
    referredByCode: typeof data.referredByCode === 'string' ? data.referredByCode : undefined,
    referralEarningsUSD:
      typeof data.referralEarningsUSD === 'number' ? data.referralEarningsUSD : 0,
    balance: typeof data.balance === 'number' ? data.balance : 0,
    fintechState: (data.fintechState as User['fintechState']) || undefined,
    createdAt: normalizeTimestamp(data.createdAt),
    updatedAt: normalizeTimestamp(data.updatedAt),
  };
}

export async function fetchUserProfile(uid: string): Promise<User | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return hydrateUserDoc(uid, snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function isFirebaseUserAdmin(fbUser: FirebaseUser | null): Promise<boolean> {
  if (!fbUser) return false;
  if (fbUser.emailVerified && isBootstrappedAdminEmail(fbUser.email)) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
    if (adminSnap.exists()) return true;
  } catch {
    // Non-admin or insufficient permissions to read admin doc
  }
  try {
    const userSnap = await getDoc(doc(db, 'users', fbUser.uid));
    if (userSnap.exists() && userSnap.data()?.role === 'ADMIN') {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export async function ensureAdminSeededData(fbUser: FirebaseUser): Promise<User> {
  const email = (fbUser.email || '').trim().toLowerCase();
  const isBootstrapped = fbUser.emailVerified && isBootstrappedAdminEmail(email);

  // Ensure /admins/{uid} exists if bootstrapped admin
  if (isBootstrapped) {
    try {
      const adminRef = doc(db, 'admins', fbUser.uid);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: fbUser.uid,
          email,
          role: 'ADMIN',
          createdAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${fbUser.uid}`);
    }
  }

  let profile = await fetchUserProfile(fbUser.uid);
  if (!profile && isBootstrapped) {
    const customerId = 'ADM-001';
    const ownCode = generateOwnReferralCode(customerId, fbUser.uid);
    const adminPayload = {
      uid: fbUser.uid,
      id: fbUser.uid,
      customerId,
      fullName: fbUser.displayName?.trim() || 'Super Administrator',
      email,
      phone: '',
      country: 'United Kingdom',
      role: 'ADMIN',
      kycStatus: 'VERIFIED',
      isVerified: true,
      status: 'ACTIVE',
      twoFactorEnabled: true,
      ownReferralCode: ownCode,
      referralCode: ownCode,
      referralEarningsUSD: 0,
      balance: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'users', fbUser.uid), adminPayload);
      profile = await fetchUserProfile(fbUser.uid);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
    }
  }

  if (!profile || profile.role !== 'ADMIN') {
    throw new Error('Administrator clearance required for this portal.');
  }
  if (profile.status === 'SUSPENDED') {
    throw new Error('This administrator account has been restricted by compliance oversight.');
  }

  // Seed default platform catalogs & reviews if empty (idempotent)
  void seedPlatformCatalogsIfEmpty();

  return profile;
}

let catalogSeedPromise: Promise<void> | null = null;

async function seedPlatformCatalogsIfEmpty(): Promise<void> {
  if (catalogSeedPromise) return catalogSeedPromise;
  catalogSeedPromise = (async () => {
    const now = new Date().toISOString();
    try {
      const settingsSnap = await getDoc(doc(db, 'settings', 'platform'));
      if (!settingsSnap.exists()) {
        await setDoc(doc(db, 'settings', 'platform'), DEFAULT_PLATFORM_SETTINGS);
      }

      const walletsSnap = await getDocs(query(collection(db, 'wallets'), limit(1)));
      if (walletsSnap.empty) {
        const batch = writeBatch(db);
        for (const w of DEFAULT_WALLETS) {
          batch.set(doc(db, 'wallets', w.id), { ...w, updatedAt: now });
        }
        await batch.commit();
      }

      const plansSnap = await getDocs(query(collection(db, 'investmentPlans'), limit(1)));
      if (plansSnap.empty) {
        const batch = writeBatch(db);
        for (const p of DEFAULT_INVESTMENT_PLANS) {
          batch.set(doc(db, 'investmentPlans', p.id), { ...p, updatedAt: now });
        }
        await batch.commit();
      }

      const offersSnap = await getDocs(query(collection(db, 'loanOffers'), limit(1)));
      if (offersSnap.empty) {
        const batch = writeBatch(db);
        for (const o of DEFAULT_LOAN_OFFERS) {
          batch.set(doc(db, 'loanOffers', o.id), { ...o, updatedAt: now });
        }
        await batch.commit();
      }

      const pkgSnap = await getDocs(query(collection(db, 'miningPackages'), limit(1)));
      if (pkgSnap.empty) {
        const batch = writeBatch(db);
        for (const m of DEFAULT_MINING_PACKAGES) {
          batch.set(doc(db, 'miningPackages', m.id), { ...m, updatedAt: now });
        }
        await batch.commit();
      }

      const revSnap = await getDocs(query(collection(db, 'appReviews'), limit(1)));
      if (revSnap.empty) {
        const batch = writeBatch(db);
        for (const r of DEFAULT_APP_REVIEWS) {
          batch.set(doc(db, 'appReviews', r.id), {
            id: r.id,
            userId: r.userId,
            customerId: r.customerId,
            reviewerName: r.reviewerName,
            rating: r.rating,
            comment: r.comment,
            helpfulYesCount: r.helpfulYesCount,
            helpfulNoCount: r.helpfulNoCount,
            verifiedUser: r.verifiedUser,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
          });
        }
        await batch.commit();
      }

      const statsSnap = await getDoc(doc(db, 'appStats', 'summary'));
      if (!statsSnap.exists()) {
        await setDoc(doc(db, 'appStats', 'summary'), {
          downloadsCount: 0,
          updatedAt: now,
        });
      }
    } catch {
      // Non-blocking catalog initialization
    }
  })();
  return catalogSeedPromise;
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

  let fbUser: FirebaseUser;
  try {
    const cred = await createUserWithEmailAndPassword(auth, emailKey, payload.password);
    fbUser = cred.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'register'));
  }

  const uid = fbUser.uid;
  const phoneHash = await sha256Hex(phoneNorm.e164);
  const emailHash = await sha256Hex(emailKey);

  // Enforce backend phone uniqueness before committing profile
  try {
    const existingPhone = await getDoc(doc(db, 'phoneRegistry', phoneHash));
    if (existingPhone.exists()) {
      await fbUser.delete().catch(() => {});
      throw new Error('This phone number is already registered.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('already registered')) {
      throw err;
    }
    await fbUser.delete().catch(() => {});
    handleFirestoreError(err, OperationType.GET, `phoneRegistry/${phoneHash}`);
  }

  try {
    await updateProfile(fbUser, { displayName: cleanName }).catch(() => {});

    const customerId = generateCustomerId(uid);
    const ownReferralCode = generateOwnReferralCode(customerId, uid);
    const cleanRefCode = payload.referralCode
      ? payload.referralCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40)
      : '';

    let referrerData: { userId: string; customerId: string; code: string } | null = null;
    if (cleanRefCode && cleanRefCode !== ownReferralCode) {
      try {
        const refSnap = await getDoc(doc(db, 'referralCodes', cleanRefCode));
        if (refSnap.exists()) {
          const d = refSnap.data();
          if (typeof d.userId === 'string' && d.userId !== uid && typeof d.customerId === 'string') {
            referrerData = {
              userId: d.userId,
              customerId: d.customerId,
              code: cleanRefCode,
            };
          }
        }
      } catch {
        // Non-fatal if referral lookup code is invalid
      }
    }

    const nowIso = new Date().toISOString();
    const batch = writeBatch(db);

    const userPayload = stripUndefined({
      uid,
      id: uid,
      customerId,
      fullName: cleanName,
      email: emailKey,
      phone: phoneNorm.e164,
      phoneE164: phoneNorm.e164,
      phoneHash,
      country: cleanCountry,
      role: 'CLIENT',
      kycStatus: 'UNVERIFIED',
      isVerified: false,
      status: 'ACTIVE',
      twoFactorEnabled: false,
      ownReferralCode,
      referralCode: ownReferralCode,
      referredBy: referrerData?.userId,
      referredByUserId: referrerData?.userId,
      referredByCustomerId: referrerData?.customerId,
      referredByCode: referrerData?.code,
      referralEarningsUSD: 0,
      balance: 0,
      fintechState: {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: 0,
        miningActive: false,
        miningStartedAt: null,
        miningLastCheckpointAt: null,
        miningPackageId: 'mp-standard',
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', uid), userPayload);
    batch.set(doc(db, 'phoneRegistry', phoneHash), {
      uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'accountDirectory', customerId), {
      userId: uid,
      customerId,
      displayName: cleanName,
      emailLower: emailKey,
      status: 'ACTIVE',
    });
    batch.set(doc(db, 'accountDirectory', `email_${emailHash}`), {
      userId: uid,
      customerId,
      displayName: cleanName,
      emailLower: emailKey,
      status: 'ACTIVE',
    });
    batch.set(doc(db, 'referralCodes', ownReferralCode), {
      code: ownReferralCode,
      userId: uid,
      customerId,
      createdAt: nowIso,
    });

    const welcomeNotifId = generateId('notif');
    batch.set(doc(db, 'notifications', welcomeNotifId), {
      id: welcomeNotifId,
      userId: uid,
      customerId,
      title: 'Welcome to HSBC Capital',
      message: `Account ${customerId} is active. Complete Identity Verification to unlock full platform limits.`,
      type: 'SECURITY',
      read: false,
      timestamp: nowIso,
    });

    if (referrerData) {
      const refId = `ref_${uid}`;
      batch.set(doc(db, 'referrals', refId), {
        id: refId,
        referrerUserId: referrerData.userId,
        referrerCustomerId: referrerData.customerId,
        referrerCode: referrerData.code,
        refereeUserId: uid,
        refereeCustomerId: customerId,
        refereeName: cleanName,
        refereeIdentifier: emailKey,
        registeredAt: nowIso,
        verificationStatus: 'PENDING',
        investmentStatus: 'NONE',
        totalInvestedUSD: 0,
        totalProfitGeneratedUSD: 0,
        commissionEarnedUSD: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    await batch.commit();

    const token = await fbUser.getIdToken();
    authStorage.setMode('backend');
    authStorage.setToken(token);

    const savedProfile = await fetchUserProfile(uid);
    const user: User = savedProfile || {
      id: uid,
      customerId,
      fullName: cleanName,
      email: emailKey,
      phone: phoneNorm.e164,
      phoneE164: phoneNorm.e164,
      phoneHash,
      country: cleanCountry,
      role: 'CLIENT',
      kycStatus: 'UNVERIFIED',
      isVerified: false,
      status: 'ACTIVE',
      twoFactorEnabled: false,
      ownReferralCode,
      referralCode: ownReferralCode,
      referralEarningsUSD: 0,
      balance: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return {
      user,
      token,
      message: `Account ${customerId} created successfully.`,
    };
  } catch (err) {
    // Roll back auth account if Firestore creation failed (e.g., phone race condition)
    await fbUser.delete().catch(() => {});
    const msg = err instanceof Error ? err.message : String(err || '');
    if (msg.includes('phoneRegistry') || msg.includes('PERMISSION_DENIED') || msg.includes('Missing or insufficient permissions')) {
      // Double check if phone collision caused batch failure
      throw new Error('Registration could not be completed. Please verify your email and phone number are not already in use.');
    }
    throw err;
  }
}

export async function loginClientAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string; message: string }> {
  const cleanIdentifier = payload.email.trim();
  if (!cleanIdentifier || !payload.password) {
    throw new Error('Enter your registered email address and password.');
  }

  if (!cleanIdentifier.includes('@')) {
    throw new Error('Please sign in using your registered email address and password.');
  }

  const lowerEmail = cleanIdentifier.toLowerCase();
  if (!EMAIL_FORMAT_REGEX.test(lowerEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  adminAuthStorage.clearAll();

  let fbUser: FirebaseUser;
  try {
    const cred = await signInWithEmailAndPassword(auth, lowerEmail, payload.password);
    fbUser = cred.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'login'));
  }

  let profile = await fetchUserProfile(fbUser.uid);

  // If bootstrapped verified admin signs in via main form, ensure profile exists
  if (!profile && fbUser.emailVerified && isBootstrappedAdminEmail(fbUser.email)) {
    profile = await ensureAdminSeededData(fbUser);
  }

  if (!profile) {
    await signOut(auth).catch(() => {});
    throw new Error('Account profile not found. Please register or contact compliance support.');
  }

  if (profile.status === 'SUSPENDED') {
    await signOut(auth).catch(() => {});
    throw new Error('Your account has been restricted by compliance oversight.');
  }

  const token = await fbUser.getIdToken();
  authStorage.setMode('backend');
  authStorage.setToken(token);

  return {
    user: profile,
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

  authStorage.clearToken();
  authStorage.clearMode();

  let fbUser: FirebaseUser;
  try {
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, payload.password);
    fbUser = cred.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'admin'));
  }

  try {
    const adminProfile = await ensureAdminSeededData(fbUser);
    const token = await fbUser.getIdToken();
    adminAuthStorage.setMode('backend');
    adminAuthStorage.setToken(token);
    adminAuthStorage.setAuthenticated(true);
    return {
      user: adminProfile,
      token,
      message: 'Administrator session established.',
    };
  } catch (err) {
    await signOut(auth).catch(() => {});
    throw err;
  }
}

export async function loginAdminWithGoogle(): Promise<{ user: User; token: string; message: string }> {
  authStorage.clearToken();
  authStorage.clearMode();

  let fbUser: FirebaseUser;
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    fbUser = cred.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'admin'));
  }

  try {
    const adminProfile = await ensureAdminSeededData(fbUser);
    const token = await fbUser.getIdToken();
    adminAuthStorage.setMode('backend');
    adminAuthStorage.setToken(token);
    adminAuthStorage.setAuthenticated(true);
    return {
      user: adminProfile,
      token,
      message: 'Administrator session established.',
    };
  } catch (err) {
    await signOut(auth).catch(() => {});
    throw err;
  }
}

export async function changeFirebaseAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ success: boolean; message: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    throw new Error('Administrator session expired. Please log in again.');
  }
  const pwCheck = validateStrongPassword(newPassword);
  if (!pwCheck.valid) {
    throw new Error(pwCheck.error || 'New password does not meet strength requirements.');
  }
  try {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
    await updatePassword(currentUser, newPassword);
    return { success: true, message: 'Administrator password updated securely.' };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'admin'));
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

  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      message:
        'Password reset instructions have been sent to your registered email address. Check your inbox and spam folder.',
    };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/user-not-found') {
      // Security best practice: do not leak whether an email exists
      return {
        message:
          'If an account exists for that email address, password reset instructions have been sent.',
      };
    }
    throw new Error(mapFirebaseAuthError(err, 'reset'));
  }
}

export async function signOutFirebaseSession(): Promise<void> {
  await signOut(auth).catch(() => {});
  authStorage.clearToken();
  authStorage.clearMode();
  adminAuthStorage.clearAll();
}

export function resolveAdminFlag(user?: User | null): boolean {
  return user?.role === 'ADMIN';
}
