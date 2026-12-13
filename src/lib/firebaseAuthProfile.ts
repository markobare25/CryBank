import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  limit,
  serverTimestamp,
  writeBatch,
  runTransaction,
  Timestamp,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { normalizePhoneToE164, hashE164Phone } from './phone.ts';
import type {
  User,
  CryptoWallet,
  PlatformSettings,
  ReferralRecord,
  ReferralCommissionRecord,
} from '../types/index.ts';
import {
  TOKEN_PRICE_USDT,
  DEFAULT_MIN_LOAN_USD,
  DEFAULT_MAX_LOAN_USD,
  DEFAULT_COLLATERAL_THRESHOLD_USD,
  DEFAULT_COLLATERAL_SMALL_PERCENT,
  DEFAULT_COLLATERAL_LARGE_PERCENT,
  DEFAULT_MIN_LOAN_TRANSACTIONS,
  DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
  DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
  DEFAULT_LATE_REPAYMENT_TERMS,
  DEFAULT_LOAN_APPROVAL_CRITERIA,
  REFERRAL_INVESTMENT_COMMISSION_RATE,
  normalizeReferralCodeInput,
  generateOwnReferralCode,
  maskReferralEmail,
  type UserFintechState,
} from './fintechData.ts';

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  weeklyReturnRate: 0.02,
  isReturnGuaranteed: false,
  minDepositUSD: 100,
  minWithdrawalUSD: 50,
  withdrawalFeePercentage: 0.01,
  defaultTermDurationWeeks: 12,
  defaultLoanMonthlyRatePercent: 1.5,
  minLoanAmountUSD: DEFAULT_MIN_LOAN_USD,
  maxLoanAmountUSD: DEFAULT_MAX_LOAN_USD,
  defaultCollateralSmallPercent: DEFAULT_COLLATERAL_SMALL_PERCENT,
  defaultCollateralLargePercent: DEFAULT_COLLATERAL_LARGE_PERCENT,
  collateralThresholdUSD: DEFAULT_COLLATERAL_THRESHOLD_USD,
  minLoanTransactionsRequired: DEFAULT_MIN_LOAN_TRANSACTIONS,
  minLoanTransactionVolumeUSD: 0,
  loanRequiresKycVerified: false,
  lateRepaymentGraceDays: DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
  lateRepaymentFeePercent: DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
  lateRepaymentTerms: DEFAULT_LATE_REPAYMENT_TERMS,
  loanApprovalCriteria: DEFAULT_LOAN_APPROVAL_CRITERIA,
  internalTransferFeePercent: 0,
  internalTransferDailyLimitUSD: 25000,
  miningTokenPriceUSDT: TOKEN_PRICE_USDT,
  bankingNotice:
    'HSBC Capital is a crypto banking, investment, lending, and HSBC mining platform — not a chartered depository bank.',
  legalTermsApproved: true,
  legalApprovalDate: '2026-09-15',
  complianceReviewNote:
    'Legal and financial framework approved by Investment Oversight Committee. Projected returns are non-guaranteed.',
  companyName: 'HSBC Capital Management Ltd.',
  supportEmail: 'compliance@hsbc-capital.com',
  regulatoryJurisdiction: 'Institutional Digital Asset Registry, Entity #AC-8921-EU',
};

export const LEGACY_SEED_WALLET_ADDRESSES = new Set([
  'bc1q9x3d8h6zkm0f92nv7a5xypk4el8rq2s4u5c3wq',
  '0x71C8A60e42562476bDa912079f53e346513A1f34',
  'TYDZSxdvvdE45g8n7m9wM2yYpPq2wZz1K',
  '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
]);

export const DEFAULT_WALLETS: CryptoWallet[] = [
  {
    id: 'w-btc-1',
    currency: 'BTC',
    network: 'Bitcoin Mainnet (SegWit)',
    address: 'bc1qucnw8wt7fmd8xqsjmlvzcjdh9lep0h0nh7qwkl',
    qrCodeNote: 'Only send native Bitcoin (BTC) to this address. Minimum 3 confirmations required.',
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 3,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'w-eth-1',
    currency: 'ETH',
    network: 'Ethereum (ERC-20)',
    address: '0x56046EAd678F7f400BF8Cf9535E5C06Ba617561d',
    qrCodeNote: 'Only send Ether (ETH) via Ethereum Mainnet. Smart contract internal deposits supported.',
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 12,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'w-usdt-erc20',
    currency: 'USDT',
    network: 'Ethereum (USDT ERC-20)',
    address: '0x56046EAd678F7f400BF8Cf9535E5C06Ba617561d',
    qrCodeNote: 'Tether USD on Ethereum ERC-20. Do not send non-ERC20 tokens.',
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 12,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'w-usdt-trc20',
    currency: 'USDT',
    network: 'Tron (USDT TRC-20)',
    address: 'TRcAScpqDC3t4ZnCo5NTgLv7DstYrrVkwG',
    qrCodeNote: 'Fast low-fee Tether TRC-20 deposit channel. 19 confirmations required.',
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 19,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'w-sol-1',
    currency: 'SOL',
    network: 'Solana Network',
    address: 'A6dyHgvSZBywiWnZNiokAAeSXE6jRMFjP3aaFPxGidEj',
    qrCodeNote: 'Only send native Solana (SOL) to this address.',
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 32,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'w-bnb-1',
    currency: 'BNB',
    network: 'BNB Smart Chain (BEP-20)',
    address: '0x56046EAd678F7f400BF8Cf9535E5C06Ba617561d',
    qrCodeNote: 'Only send BNB via BNB Smart Chain (BEP-20).',
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 15,
    updatedAt: new Date().toISOString(),
  },
];

export function resolveMigratedWalletAddress(id: string, currentAddress: string): string {
  if (!LEGACY_SEED_WALLET_ADDRESSES.has(currentAddress)) return currentAddress;
  const matched = DEFAULT_WALLETS.find((w) => w.id === id);
  return matched ? matched.address : currentAddress;
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

export function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as any).toDate === 'function') {
    return (val as any).toDate().toISOString();
  }
  return new Date().toISOString();
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 7)}`;
}

export function generateRef(prefix: string): string {
  return `${prefix}-${Date.now().toString().slice(-5)}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
}

export function generateCustomerId(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) % 9000;
  }
  return `CLT-${1000 + Math.abs(hash)}`;
}

export function emailToDirectoryKey(email: string): string {
  return `em_${email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 110)}`;
}

export function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) result[key] = value;
  }
  return result as T;
}

export class DuplicatePhoneError extends Error {
  constructor(message = 'This phone number is already registered to an existing account.') {
    super(message);
    this.name = 'DuplicatePhoneError';
  }
}

export function mapFirebaseAuthError(err: any): string {
  const code = err?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Console.';
    case 'auth/email-already-in-use':
      return 'This email address is already registered. Please sign in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes or reset your password.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your connection and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication. Add this domain under Authorized Domains in Firebase Console.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/cancelled-popup-request':
      return 'Previous sign-in request was cancelled. Please try again.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Popup sign-in is not supported in this browser environment. Try again or allow redirects.';
    default:
      return err?.message || 'Authentication failed. Please try again.';
  }
}

const DEFAULT_ADMIN_EMAIL = 'willymorison28@gmail.com';

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return false;
  const configured = (import.meta.env.VITE_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL)
    .split(',')
    .map((item: string) => item.trim().toLowerCase())
    .filter(Boolean);
  return configured.includes(cleanEmail);
}

export async function resolveAdminFlag(fbUser: FirebaseUser): Promise<boolean> {
  const cleanEmail = (fbUser.email || '').trim().toLowerCase();
  if (isBootstrappedAdminEmail(cleanEmail) && fbUser.emailVerified) {
    return true;
  }
  try {
    const adminDoc = await getDoc(doc(db, 'admins', fbUser.uid));
    if (adminDoc.exists()) return true;
  } catch {
    // ignore read failure
  }
  return false;
}

export async function verifyOrProvisionFirebaseAdmin(fbUser: FirebaseUser): Promise<boolean> {
  const cleanEmail = (fbUser.email || '').trim().toLowerCase();
  try {
    const adminDoc = await getDoc(doc(db, 'admins', fbUser.uid));
    if (adminDoc.exists()) return true;
  } catch {
    // continue to bootstrapped check
  }

  if (isBootstrappedAdminEmail(cleanEmail) && fbUser.emailVerified) {
    try {
      await setDoc(doc(db, 'admins', fbUser.uid), {
        uid: fbUser.uid,
        email: cleanEmail,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Bootstrapped admin token claim still authorizes Firestore access
    }
    return true;
  }

  return false;
}

export function mapDocToUser(id: string, data: Record<string, any>, isAdminFlag: boolean): User {
  const kycStatus: User['kycStatus'] =
    data.kycStatus === 'VERIFIED' ? 'VERIFIED' : data.kycStatus || 'UNVERIFIED';
  const isVerified = Boolean(data.isVerified || kycStatus === 'VERIFIED');
  const isAdminAccount = Boolean(isAdminFlag);
  const customerId = data.customerId || generateCustomerId(id);
  const ownReferralCode = data.ownReferralCode || generateOwnReferralCode(customerId, id);
  return {
    id,
    customerId,
    fullName: data.fullName || 'Client Account',
    email: data.email || '',
    phone: data.phoneE164 || data.phone || '',
    phoneE164: data.phoneE164 || undefined,
    phoneHash: data.phoneHash || undefined,
    country: data.country || 'United Kingdom',
    role: isAdminAccount ? 'ADMIN' : 'CLIENT',
    kycStatus,
    isVerified,
    kycDetails: data.kycDetails,
    status: data.status || 'ACTIVE',
    twoFactorEnabled: Boolean(data.twoFactorEnabled),
    referralCode: data.referralCode,
    ownReferralCode,
    referredByUserId: data.referredByUserId,
    referredByCustomerId: data.referredByCustomerId,
    referredByCode: data.referredByCode,
    referralEarningsUSD: typeof data.referralEarningsUSD === 'number' ? round2(data.referralEarningsUSD) : 0,
    createdAt: toIso(data.createdAt),
  };
}

export function mapReferral(id: string, d: Record<string, any>): ReferralRecord {
  return {
    id,
    referrerUserId: d.referrerUserId || '',
    referrerCustomerId: d.referrerCustomerId || '',
    referrerCode: d.referrerCode || '',
    refereeUserId: d.refereeUserId || '',
    refereeCustomerId: d.refereeCustomerId || '',
    refereeName: d.refereeName || 'Client Account',
    refereeIdentifier: d.refereeIdentifier || d.refereeCustomerId || '',
    registeredAt: typeof d.registeredAt === 'string' ? d.registeredAt : toIso(d.createdAt),
    verificationStatus: d.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'PENDING',
    verifiedAt: typeof d.verifiedAt === 'string' ? d.verifiedAt : undefined,
    investmentStatus:
      d.investmentStatus === 'ACTIVE' || d.investmentStatus === 'MATURED' ? d.investmentStatus : 'NONE',
    totalInvestedUSD: round2(Number(d.totalInvestedUSD || 0)),
    totalProfitGeneratedUSD: round2(Number(d.totalProfitGeneratedUSD || 0)),
    commissionEarnedUSD: round2(Number(d.commissionEarnedUSD || 0)),
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

export function mapReferralCommission(id: string, d: Record<string, any>): ReferralCommissionRecord {
  return {
    id,
    idempotencyKey: d.idempotencyKey || id,
    referralId: d.referralId || '',
    referrerUserId: d.referrerUserId || '',
    referrerCustomerId: d.referrerCustomerId || '',
    refereeUserId: d.refereeUserId || '',
    refereeCustomerId: d.refereeCustomerId || '',
    investmentId: d.investmentId || '',
    profitLedgerId: d.profitLedgerId || '',
    profitAmountUSD: round2(Number(d.profitAmountUSD || 0)),
    commissionRate: Number(d.commissionRate ?? REFERRAL_INVESTMENT_COMMISSION_RATE),
    commissionUSD: round2(Number(d.commissionUSD || 0)),
    createdAt: toIso(d.createdAt),
  };
}

export type RegistrationExtra = {
  fullName?: string;
  phone?: string;
  phoneE164?: string;
  phoneHash?: string;
  country?: string;
  referralCode?: string;
};

export const pendingRegistrationExtras = new Map<string, RegistrationExtra>();
export const inFlightProfileSync = new Map<string, Promise<{ user: User; fintech: Partial<UserFintechState> }>>();

const activeRegistrationLocks = new Map<string, Promise<void>>();

export function beginRegistrationLock(key: string): () => void {
  const cleanKey = key.trim().toLowerCase();
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  activeRegistrationLocks.set(cleanKey, promise);
  return () => {
    if (activeRegistrationLocks.get(cleanKey) === promise) {
      activeRegistrationLocks.delete(cleanKey);
    }
    release();
  };
}

export async function waitForRegistrationLock(email?: string | null, uid?: string | null): Promise<void> {
  const keys = [email, uid]
    .filter((k): k is string => Boolean(k && k.trim()))
    .map((k) => k.trim().toLowerCase());
  for (const k of keys) {
    const lock = activeRegistrationLocks.get(k);
    if (lock) {
      await lock;
    }
  }
}

export async function syncAccountDirectory(
  userId: string,
  customerId: string,
  displayName: string,
  email: string,
  status: User['status']
) {
  const emailLower = email.trim().toLowerCase().slice(0, 200);
  const payload = {
    userId,
    customerId,
    displayName: displayName.slice(0, 120),
    emailLower,
    status,
    updatedAt: serverTimestamp(),
  };
  await Promise.allSettled([
    setDoc(doc(db, 'accountDirectory', customerId), payload),
    setDoc(doc(db, 'accountDirectory', emailToDirectoryKey(emailLower)), payload),
  ]);
}

export async function syncReferralCodeLookup(
  userId: string,
  customerId: string,
  ownReferralCode: string,
  status: User['status']
) {
  const code = normalizeReferralCodeInput(ownReferralCode);
  if (!code) return;
  try {
    await setDoc(doc(db, 'referralCodes', code), {
      userId,
      customerId,
      ownReferralCode: code,
      status,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback if rules have not yet updated
  }
}

export async function syncFirebaseReferralVerification(refereeUid: string, isVerifiedNow: boolean, verifiedAtIso?: string) {
  const refDocRef = doc(db, 'referrals', `ref_${refereeUid}`);
  try {
    const refSnap = await getDoc(refDocRef);
    if (!refSnap.exists()) return;
    const d = refSnap.data();
    const targetStatus = isVerifiedNow ? 'VERIFIED' : 'PENDING';
    if (d.verificationStatus === targetStatus) return;
    await updateDoc(refDocRef, {
      verificationStatus: targetStatus,
      verifiedAt: isVerifiedNow ? verifiedAtIso || d.verifiedAt || new Date().toISOString() : null,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking
  }
}

export async function ensureAdminDefaults(fbUser: FirebaseUser): Promise<void> {
  if (!(await resolveAdminFlag(fbUser))) return;
  try {
    const adminRef = doc(db, 'admins', fbUser.uid);
    const adminSnap = await getDoc(adminRef);
    if (!adminSnap.exists() && fbUser.email) {
      await setDoc(adminRef, {
        uid: fbUser.uid,
        email: fbUser.email.toLowerCase(),
        createdAt: serverTimestamp(),
      });
    }

    const settingsSnap = await getDoc(doc(db, 'settings', 'platform'));
    if (!settingsSnap.exists()) {
      await setDoc(doc(db, 'settings', 'platform'), {
        ...DEFAULT_PLATFORM_SETTINGS,
        updatedAt: serverTimestamp(),
      });
    }

    const walletsSnap = await getDocs(query(collection(db, 'wallets'), limit(25)));
    const existingWalletsMap = new Map(walletsSnap.docs.map((d) => [d.id, d.data()]));
    const missingDefaults = DEFAULT_WALLETS.filter((w) => !existingWalletsMap.has(w.id));
    const legacyDefaults = DEFAULT_WALLETS.filter((w) => {
      const existing = existingWalletsMap.get(w.id);
      return (
        existing &&
        typeof existing.address === 'string' &&
        LEGACY_SEED_WALLET_ADDRESSES.has(existing.address) &&
        existing.address !== w.address
      );
    });
    if (walletsSnap.empty || missingDefaults.length > 0 || legacyDefaults.length > 0) {
      const batch = writeBatch(db);
      for (const w of walletsSnap.empty ? DEFAULT_WALLETS : missingDefaults) {
        batch.set(doc(db, 'wallets', w.id), {
          currency: w.currency,
          network: w.network,
          address: w.address,
          qrCodeNote: w.qrCodeNote || '',
          isActive: w.isActive,
          minDepositUSD: w.minDepositUSD,
          requiredConfirmations: w.requiredConfirmations,
          updatedAt: serverTimestamp(),
        });
      }
      for (const w of legacyDefaults) {
        batch.update(doc(db, 'wallets', w.id), {
          address: w.address,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    console.warn('Admin defaults bootstrap skipped:', err);
  }
}

async function resolveReferralAttribution(
  uid: string,
  ownReferralCode: string,
  rawReferralCode?: string
): Promise<{
  requestedReferralCode?: string;
  referredByUserId?: string;
  referredByCustomerId?: string;
  referredByCode?: string;
}> {
  const requestedReferralCode = normalizeReferralCodeInput(rawReferralCode);
  let referredByUserId: string | undefined;
  let referredByCustomerId: string | undefined;
  let referredByCode: string | undefined;

  if (requestedReferralCode && requestedReferralCode !== ownReferralCode) {
    try {
      const codeSnap = await getDoc(doc(db, 'referralCodes', requestedReferralCode));
      if (codeSnap.exists()) {
        const codeData = codeSnap.data();
        const candidateUserId = typeof codeData.userId === 'string' ? codeData.userId.trim() : '';
        const candidateCustomerId = typeof codeData.customerId === 'string' ? codeData.customerId.trim() : '';
        const validIdPattern = /^[a-zA-Z0-9_-]{1,128}$/;
        if (
          validIdPattern.test(candidateUserId) &&
          candidateUserId !== uid &&
          codeData.status !== 'SUSPENDED' &&
          validIdPattern.test(candidateCustomerId)
        ) {
          referredByUserId = candidateUserId;
          referredByCustomerId = candidateCustomerId;
          referredByCode = String(codeData.ownReferralCode || requestedReferralCode).slice(0, 40);
        }
      }
    } catch {
      // Non-blocking if referral code doesn't exist
    }
  }

  return {
    requestedReferralCode: requestedReferralCode || undefined,
    referredByUserId,
    referredByCustomerId,
    referredByCode,
  };
}

async function createPostRegistrationSupportDocs(params: {
  uid: string;
  customerId: string;
  fullName: string;
  email: string;
  ownReferralCode: string;
  referredByUserId?: string;
  referredByCustomerId?: string;
  referredByCode?: string;
}): Promise<void> {
  await Promise.allSettled([
    syncAccountDirectory(params.uid, params.customerId, params.fullName, params.email, 'ACTIVE'),
    syncReferralCodeLookup(params.uid, params.customerId, params.ownReferralCode, 'ACTIVE'),
  ]);

  if (params.referredByUserId && params.referredByCustomerId && params.referredByCode) {
    const nowIso = new Date().toISOString();
    try {
      await setDoc(doc(db, 'referrals', `ref_${params.uid}`), {
        referrerUserId: params.referredByUserId,
        referrerCustomerId: params.referredByCustomerId,
        referrerCode: params.referredByCode,
        refereeUserId: params.uid,
        refereeCustomerId: params.customerId,
        refereeName: params.fullName,
        refereeIdentifier: `${params.customerId} · ${maskReferralEmail(params.email)}`,
        registeredAt: nowIso,
        verificationStatus: 'PENDING',
        verifiedAt: null,
        investmentStatus: 'NONE',
        totalInvestedUSD: 0,
        totalProfitGeneratedUSD: 0,
        commissionEarnedUSD: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking
    }
  }

  const notifId = generateId('notif');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      userId: params.uid,
      customerId: params.customerId,
      title: 'Identity Verification Required',
      message: `Welcome to HSBC Capital (${params.customerId}). Complete your Identity Verification to unlock live trading, deposits, and withdrawals.`,
      type: 'SECURITY',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-blocking
  }
}

export async function createUserProfileAndClaimPhone(params: {
  fbUser: FirebaseUser;
  fullName: string;
  phoneE164: string;
  phoneHash: string;
  country: string;
  referralCode?: string;
}): Promise<{ user: User; fintech: Partial<UserFintechState> }> {
  const { fbUser } = params;
  const emailKey = (fbUser.email || '').trim().toLowerCase();
  const safeEmail = (
    emailKey.length >= 3
      ? emailKey
      : `${fbUser.uid.slice(0, 12).toLowerCase()}@hsbc-client.local`
  ).slice(0, 200);
  const fullName = params.fullName.trim().slice(0, 120) || 'Client User';
  const country = params.country.trim().slice(0, 80) || 'United Kingdom';
  const customerId = generateCustomerId(fbUser.uid);
  const ownReferralCode = generateOwnReferralCode(customerId, fbUser.uid);

  const referral = await resolveReferralAttribution(fbUser.uid, ownReferralCode, params.referralCode);
  const adminFlag = await resolveAdminFlag(fbUser);

  const profilePayload = stripUndefined({
    uid: fbUser.uid,
    customerId,
    fullName,
    email: safeEmail,
    phone: params.phoneE164,
    phoneE164: params.phoneE164,
    phoneHash: params.phoneHash,
    country,
    role: 'CLIENT' as const,
    kycStatus: 'UNVERIFIED' as const,
    isVerified: false,
    status: 'ACTIVE' as const,
    twoFactorEnabled: false,
    referralCode: referral.requestedReferralCode ? referral.requestedReferralCode.slice(0, 40) : undefined,
    ownReferralCode,
    referredByUserId: referral.referredByUserId,
    referredByCustomerId: referral.referredByCustomerId,
    referredByCode: referral.referredByCode,
    referralEarningsUSD: 0,
    balance: 0,
    sampleBalanceUSDT: 0,
    investedBalanceUSDT: 0,
    aethelBalance: 0,
    referralsCount: 0,
    miningActive: false,
    miningStartedAt: null,
    miningLastCheckpointAt: null,
    miningPackageId: 'mp-standard',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await runTransaction(db, async (tx) => {
      const registeredPhoneRef = doc(db, 'registeredPhones', params.phoneE164);
      const phoneRef = doc(db, 'phoneRegistry', params.phoneHash);
      const userRef = doc(db, 'users', fbUser.uid);

      const [registeredPhoneSnap, phoneSnap, userSnap] = await Promise.all([
        tx.get(registeredPhoneRef),
        tx.get(phoneRef),
        tx.get(userRef),
      ]);

      if (
        (registeredPhoneSnap.exists() && registeredPhoneSnap.data()?.uid !== fbUser.uid) ||
        (phoneSnap.exists() && phoneSnap.data()?.uid !== fbUser.uid)
      ) {
        throw new DuplicatePhoneError('This phone number is already registered to an existing account.');
      }

      if (!registeredPhoneSnap.exists()) {
        tx.set(registeredPhoneRef, {
          uid: fbUser.uid,
          createdAt: serverTimestamp(),
        });
      }

      if (!phoneSnap.exists()) {
        tx.set(phoneRef, {
          uid: fbUser.uid,
          phoneHash: params.phoneHash,
          createdAt: serverTimestamp(),
        });
      }

      if (userSnap.exists()) {
        tx.update(userRef, {
          fullName,
          phone: params.phoneE164,
          phoneE164: params.phoneE164,
          phoneHash: params.phoneHash,
          country,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(userRef, profilePayload);
      }
    });
  } catch (err) {
    if (err instanceof DuplicatePhoneError) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `users/${fbUser.uid}`);
  }

  await createPostRegistrationSupportDocs({
    uid: fbUser.uid,
    customerId,
    fullName,
    email: safeEmail,
    ownReferralCode,
    referredByUserId: referral.referredByUserId,
    referredByCustomerId: referral.referredByCustomerId,
    referredByCode: referral.referredByCode,
  });

  if (adminFlag) {
    await updateDoc(doc(db, 'users', fbUser.uid), {
      role: 'ADMIN',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    await ensureAdminDefaults(fbUser);
  }

  const createdUser: User = {
    id: fbUser.uid,
    customerId,
    fullName,
    email: safeEmail,
    phone: params.phoneE164,
    phoneE164: params.phoneE164,
    phoneHash: params.phoneHash,
    country,
    role: adminFlag ? 'ADMIN' : 'CLIENT',
    kycStatus: 'UNVERIFIED',
    isVerified: false,
    status: 'ACTIVE',
    twoFactorEnabled: false,
    referralCode: profilePayload.referralCode,
    ownReferralCode,
    referredByUserId: referral.referredByUserId,
    referredByCustomerId: referral.referredByCustomerId,
    referredByCode: referral.referredByCode,
    referralEarningsUSD: 0,
    createdAt: new Date().toISOString(),
  };

  return {
    user: createdUser,
    fintech: {
      sampleBalanceUSDT: 0,
      investedBalanceUSDT: 0,
      aethelBalance: 0,
      referralsCount: 0,
    },
  };
}

export async function updatePhoneWithUniqueness(params: {
  uid: string;
  rawPhone: string;
  otherUpdates: Record<string, any>;
}): Promise<{ phoneE164: string; phoneHash: string }> {
  const normalized = normalizePhoneToE164(params.rawPhone);
  if (!normalized.valid) {
    throw new Error(normalized.error || 'Please enter a valid international phone number (e.g. +447700900077).');
  }
  const newPhoneE164 = normalized.e164;
  const newPhoneHash = await hashE164Phone(newPhoneE164);

  await runTransaction(db, async (tx) => {
    const userRef = doc(db, 'users', params.uid);
    const newRegPhoneRef = doc(db, 'registeredPhones', newPhoneE164);
    const newPhoneRef = doc(db, 'phoneRegistry', newPhoneHash);

    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) {
      throw new Error('User profile not found.');
    }
    const existingData = userSnap.data();
    const oldPhoneE164 =
      typeof existingData.phoneE164 === 'string' && /^\+[1-9]\d{6,14}$/.test(existingData.phoneE164)
        ? existingData.phoneE164
        : null;
    const oldPhoneHash =
      typeof existingData.phoneHash === 'string' && /^[a-f0-9]{64}$/.test(existingData.phoneHash)
        ? existingData.phoneHash
        : null;

    const [newRegPhoneSnap, newPhoneSnap] = await Promise.all([
      tx.get(newRegPhoneRef),
      tx.get(newPhoneRef),
    ]);
    if (
      (newRegPhoneSnap.exists() && newRegPhoneSnap.data()?.uid !== params.uid) ||
      (newPhoneSnap.exists() && newPhoneSnap.data()?.uid !== params.uid)
    ) {
      throw new DuplicatePhoneError('This phone number is already registered to an existing account.');
    }

    const oldRegPhoneSnap =
      oldPhoneE164 && oldPhoneE164 !== newPhoneE164
        ? await tx.get(doc(db, 'registeredPhones', oldPhoneE164))
        : null;
    const oldPhoneSnap =
      oldPhoneHash && oldPhoneHash !== newPhoneHash
        ? await tx.get(doc(db, 'phoneRegistry', oldPhoneHash))
        : null;

    if (!newRegPhoneSnap.exists()) {
      tx.set(newRegPhoneRef, {
        uid: params.uid,
        createdAt: serverTimestamp(),
      });
    }

    if (!newPhoneSnap.exists()) {
      tx.set(newPhoneRef, {
        uid: params.uid,
        phoneHash: newPhoneHash,
        createdAt: serverTimestamp(),
      });
    }

    if (oldPhoneE164 && oldPhoneE164 !== newPhoneE164 && oldRegPhoneSnap?.exists() && oldRegPhoneSnap.data()?.uid === params.uid) {
      tx.delete(doc(db, 'registeredPhones', oldPhoneE164));
    }

    if (oldPhoneHash && oldPhoneHash !== newPhoneHash && oldPhoneSnap?.exists() && oldPhoneSnap.data()?.uid === params.uid) {
      tx.delete(doc(db, 'phoneRegistry', oldPhoneHash));
    }

    tx.update(userRef, {
      ...params.otherUpdates,
      phone: newPhoneE164,
      phoneE164: newPhoneE164,
      phoneHash: newPhoneHash,
      updatedAt: serverTimestamp(),
    });
  });

  return { phoneE164: newPhoneE164, phoneHash: newPhoneHash };
}

export async function deletePhoneRegistryIfOwned(
  uid: string,
  phoneOrHash?: string,
  phoneE164?: string
): Promise<void> {
  if (!phoneOrHash && !phoneE164) return;
  try {
    let hash = '';
    let resolvedE164 = '';
    if (phoneE164 && /^\+[1-9]\d{6,14}$/.test(phoneE164)) {
      resolvedE164 = phoneE164;
    }
    if (phoneOrHash) {
      if (/^[a-f0-9]{64}$/.test(phoneOrHash)) {
        hash = phoneOrHash;
      } else {
        const norm = normalizePhoneToE164(phoneOrHash);
        if (norm.valid) {
          resolvedE164 = resolvedE164 || norm.e164;
          hash = await hashE164Phone(norm.e164);
        }
      }
    }
    if (!hash && resolvedE164) {
      hash = await hashE164Phone(resolvedE164);
    }
    if (hash) {
      const ref = doc(db, 'phoneRegistry', hash);
      const snap = await getDoc(ref);
      if (snap.exists() && snap.data()?.uid === uid) {
        await deleteDoc(ref);
      }
    }
    if (resolvedE164) {
      const regRef = doc(db, 'registeredPhones', resolvedE164);
      const regSnap = await getDoc(regRef);
      if (regSnap.exists() && regSnap.data()?.uid === uid) {
        await deleteDoc(regRef);
      }
    }
  } catch {
    // Non-blocking cleanup
  }
}

export async function ensureUserProfile(
  fbUser: FirebaseUser,
  extra?: RegistrationExtra
): Promise<{ user: User; fintech: Partial<UserFintechState> }> {
  const existingPromise = inFlightProfileSync.get(fbUser.uid);
  if (existingPromise) return existingPromise;

  const emailKey = (fbUser.email || '').trim().toLowerCase();
  const mergedExtra: RegistrationExtra | undefined = extra || pendingRegistrationExtras.get(emailKey);

  const syncPromise = (async () => {
    const userPath = `users/${fbUser.uid}`;
    let snap;
    try {
      snap = await getDoc(doc(db, 'users', fbUser.uid));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }

    const adminFlag = await resolveAdminFlag(fbUser);

    if (snap.exists()) {
      const data = snap.data();
      let resolvedFullName = data.fullName;
      let resolvedPhone = data.phoneE164 || data.phone;
      let resolvedPhoneE164 = data.phoneE164;
      let resolvedPhoneHash = data.phoneHash;
      let resolvedCountry = data.country;
      let resolvedOwnCode = data.ownReferralCode;
      const existingCustomerId = data.customerId || generateCustomerId(fbUser.uid);

      const profileFixes: Record<string, any> = {};
      if (mergedExtra?.fullName && mergedExtra.fullName.trim() && data.fullName !== mergedExtra.fullName.trim()) {
        const cleanName = mergedExtra.fullName.trim().slice(0, 120);
        resolvedFullName = cleanName;
        profileFixes.fullName = cleanName;
      }
      if (mergedExtra?.phone && mergedExtra.phone.trim() && !data.phone) {
        const cleanPhone = mergedExtra.phone.trim().slice(0, 40);
        resolvedPhone = cleanPhone;
        profileFixes.phone = cleanPhone;
      }
      if (
        mergedExtra?.country &&
        mergedExtra.country.trim() &&
        data.country !== mergedExtra.country.trim() &&
        (!data.country || data.country === 'United Kingdom')
      ) {
        const cleanCountry = mergedExtra.country.trim().slice(0, 80);
        resolvedCountry = cleanCountry;
        profileFixes.country = cleanCountry;
      }
      if (Object.keys(profileFixes).length > 0) {
        try {
          await updateDoc(doc(db, 'users', fbUser.uid), {
            ...profileFixes,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking
        }
      }

      // Safely backfill registeredPhones & phoneRegistry indexes for pre-existing users without blocking sign-in
      if ((!resolvedPhoneHash || !resolvedPhoneE164) && resolvedPhone) {
        const norm = normalizePhoneToE164(String(resolvedPhone));
        if (norm.valid) {
          try {
            const candidateHash = await hashE164Phone(norm.e164);
            await runTransaction(db, async (tx) => {
              const regRef = doc(db, 'registeredPhones', norm.e164);
              const phoneRef = doc(db, 'phoneRegistry', candidateHash);
              const userRef = doc(db, 'users', fbUser.uid);
              const [regSnap, pSnap] = await Promise.all([tx.get(regRef), tx.get(phoneRef)]);
              if (
                (regSnap.exists() && regSnap.data()?.uid !== fbUser.uid) ||
                (pSnap.exists() && pSnap.data()?.uid !== fbUser.uid)
              ) {
                return;
              }
              if (!regSnap.exists()) {
                tx.set(regRef, {
                  uid: fbUser.uid,
                  createdAt: serverTimestamp(),
                });
              }
              if (!pSnap.exists()) {
                tx.set(phoneRef, {
                  uid: fbUser.uid,
                  phoneHash: candidateHash,
                  createdAt: serverTimestamp(),
                });
              }
              tx.update(userRef, {
                phone: norm.e164,
                phoneE164: norm.e164,
                phoneHash: candidateHash,
                updatedAt: serverTimestamp(),
              });
            });
            resolvedPhone = norm.e164;
            resolvedPhoneE164 = norm.e164;
            resolvedPhoneHash = candidateHash;
          } catch {
            // Non-blocking backfill for legacy records
          }
        }
      }

      const neededReferralBackfill = !resolvedOwnCode;
      if (neededReferralBackfill) {
        resolvedOwnCode = generateOwnReferralCode(existingCustomerId, fbUser.uid);
        try {
          await updateDoc(doc(db, 'users', fbUser.uid), {
            ownReferralCode: resolvedOwnCode,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking
        }
      }

      if (adminFlag && data.role !== 'ADMIN') {
        try {
          await updateDoc(doc(db, 'users', fbUser.uid), {
            role: 'ADMIN',
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking
        }
      }

      const user = mapDocToUser(
        fbUser.uid,
        {
          ...data,
          fullName: resolvedFullName,
          phone: resolvedPhone,
          phoneE164: resolvedPhoneE164,
          phoneHash: resolvedPhoneHash,
          country: resolvedCountry,
          ownReferralCode: resolvedOwnCode,
        },
        adminFlag
      );
      if (neededReferralBackfill || Boolean(mergedExtra)) {
        const dirTask = syncAccountDirectory(
          fbUser.uid,
          user.customerId,
          user.fullName,
          user.email,
          user.status
        );
        const refTask = syncReferralCodeLookup(
          fbUser.uid,
          user.customerId,
          user.ownReferralCode || resolvedOwnCode,
          user.status
        );
        if (mergedExtra) {
          await Promise.allSettled([dirTask, refTask]);
        } else {
          void Promise.allSettled([dirTask, refTask]);
        }
      }
      if (user.kycStatus === 'VERIFIED' || user.isVerified) {
        syncFirebaseReferralVerification(fbUser.uid, true).catch(() => {});
      }
      if (adminFlag) {
        await ensureAdminDefaults(fbUser);
      }
      return {
        user,
        fintech: {
          sampleBalanceUSDT: typeof data.sampleBalanceUSDT === 'number' ? data.sampleBalanceUSDT : 0,
          investedBalanceUSDT: typeof data.investedBalanceUSDT === 'number' ? data.investedBalanceUSDT : 0,
          aethelBalance: typeof data.aethelBalance === 'number' ? data.aethelBalance : 0,
          referralsCount: typeof data.referralsCount === 'number' ? data.referralsCount : 0,
        },
      };
    }

    const customerId = generateCustomerId(fbUser.uid);
    const ownReferralCode = generateOwnReferralCode(customerId, fbUser.uid);
    const rawFullName =
      mergedExtra?.fullName?.trim() ||
      fbUser.displayName?.trim() ||
      (emailKey ? emailKey.split('@')[0] : '') ||
      'Client User';
    const fullName = rawFullName.slice(0, 120) || 'Client User';
    const safeEmail = (
      emailKey.length >= 3
        ? emailKey
        : `${fbUser.uid.slice(0, 12).toLowerCase()}@hsbc-client.local`
    ).slice(0, 200);

    const referral = await resolveReferralAttribution(fbUser.uid, ownReferralCode, mergedExtra?.referralCode);

    const profilePayload = stripUndefined({
      uid: fbUser.uid,
      customerId,
      fullName,
      email: safeEmail,
      phone: mergedExtra?.phone ? mergedExtra.phone.trim().slice(0, 40) : undefined,
      phoneE164: mergedExtra?.phoneE164,
      phoneHash: mergedExtra?.phoneHash,
      country: mergedExtra?.country ? mergedExtra.country.trim().slice(0, 80) : 'United Kingdom',
      role: 'CLIENT' as const,
      kycStatus: 'UNVERIFIED' as const,
      isVerified: false,
      status: 'ACTIVE' as const,
      twoFactorEnabled: false,
      referralCode: referral.requestedReferralCode ? referral.requestedReferralCode.slice(0, 40) : undefined,
      ownReferralCode,
      referredByUserId: referral.referredByUserId,
      referredByCustomerId: referral.referredByCustomerId,
      referredByCode: referral.referredByCode,
      referralEarningsUSD: 0,
      balance: 0,
      sampleBalanceUSDT: 0,
      investedBalanceUSDT: 0,
      aethelBalance: 0,
      referralsCount: 0,
      miningActive: false,
      miningStartedAt: null,
      miningLastCheckpointAt: null,
      miningPackageId: 'mp-standard',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await setDoc(doc(db, 'users', fbUser.uid), profilePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }

    await createPostRegistrationSupportDocs({
      uid: fbUser.uid,
      customerId,
      fullName: profilePayload.fullName,
      email: profilePayload.email,
      ownReferralCode,
      referredByUserId: referral.referredByUserId,
      referredByCustomerId: referral.referredByCustomerId,
      referredByCode: referral.referredByCode,
    });

    if (adminFlag) {
      await updateDoc(doc(db, 'users', fbUser.uid), {
        role: 'ADMIN',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await ensureAdminDefaults(fbUser);
    }

    const createdUser: User = {
      id: fbUser.uid,
      customerId,
      fullName: profilePayload.fullName,
      email: profilePayload.email,
      phone: profilePayload.phoneE164 || profilePayload.phone || '',
      phoneE164: profilePayload.phoneE164,
      phoneHash: profilePayload.phoneHash,
      country: profilePayload.country || 'United Kingdom',
      role: adminFlag ? 'ADMIN' : 'CLIENT',
      kycStatus: 'UNVERIFIED',
      isVerified: false,
      status: 'ACTIVE',
      twoFactorEnabled: false,
      referralCode: profilePayload.referralCode,
      ownReferralCode,
      referredByUserId: referral.referredByUserId,
      referredByCustomerId: referral.referredByCustomerId,
      referredByCode: referral.referredByCode,
      referralEarningsUSD: 0,
      createdAt: new Date().toISOString(),
    };

    return {
      user: createdUser,
      fintech: {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: 0,
      },
    };
  })();

  inFlightProfileSync.set(fbUser.uid, syncPromise);
  try {
    return await syncPromise;
  } finally {
    inFlightProfileSync.delete(fbUser.uid);
  }
}

export function requireCurrentUser(): FirebaseUser {
  const fbUser = auth.currentUser;
  if (!fbUser) throw new Error('Authentication required. Please sign in.');
  return fbUser;
}
