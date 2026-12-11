import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  query,
  limit,
  serverTimestamp,
  writeBatch,
  Timestamp,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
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

export function mapFirebaseAuthError(err: any): string {
  const code = err?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/password authentication is disabled in Firebase Authentication for this project. Enable Email/Password under Authentication -> Sign-in method in Firebase Console.';
    case 'auth/email-already-in-use':
      return 'Email already in use. Please sign in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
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

export async function resolveAdminFlag(fbUser: FirebaseUser): Promise<boolean> {
  const cleanEmail = (fbUser.email || '').trim().toLowerCase();
  if (cleanEmail === 'markobare25@gmail.com' && fbUser.emailVerified) {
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

  if (cleanEmail === 'markobare25@gmail.com' && fbUser.emailVerified) {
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
    phone: data.phone || '',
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
  country?: string;
  referralCode?: string;
};

export const pendingRegistrationExtras = new Map<string, RegistrationExtra>();
export const inFlightProfileSync = new Map<string, Promise<{ user: User; fintech: Partial<UserFintechState> }>>();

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
      let resolvedPhone = data.phone;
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
      if (mergedExtra?.country && mergedExtra.country.trim() && data.country !== mergedExtra.country.trim() && (!data.country || data.country === 'United Kingdom')) {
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
    const safeEmail = (emailKey.length >= 3 ? emailKey : `${fbUser.uid.slice(0, 12).toLowerCase()}@hsbc-client.local`).slice(0, 200);

    const requestedReferralCode = normalizeReferralCodeInput(mergedExtra?.referralCode);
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
            candidateUserId !== fbUser.uid &&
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

    const profilePayload = stripUndefined({
      uid: fbUser.uid,
      customerId,
      fullName,
      email: safeEmail,
      phone: mergedExtra?.phone ? mergedExtra.phone.trim().slice(0, 40) : undefined,
      country: mergedExtra?.country ? mergedExtra.country.trim().slice(0, 80) : 'United Kingdom',
      role: 'CLIENT' as const,
      kycStatus: 'UNVERIFIED' as const,
      isVerified: false,
      status: 'ACTIVE' as const,
      twoFactorEnabled: false,
      referralCode: requestedReferralCode ? requestedReferralCode.slice(0, 40) : undefined,
      ownReferralCode,
      referredByUserId,
      referredByCustomerId,
      referredByCode,
      referralEarningsUSD: 0,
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

    await Promise.allSettled([
      syncAccountDirectory(fbUser.uid, customerId, profilePayload.fullName, profilePayload.email, 'ACTIVE'),
      syncReferralCodeLookup(fbUser.uid, customerId, ownReferralCode, 'ACTIVE'),
    ]);

    if (referredByUserId && referredByCustomerId && referredByCode) {
      const nowIso = new Date().toISOString();
      try {
        await setDoc(doc(db, 'referrals', `ref_${fbUser.uid}`), {
          referrerUserId: referredByUserId,
          referrerCustomerId: referredByCustomerId,
          referrerCode: referredByCode,
          refereeUserId: fbUser.uid,
          refereeCustomerId: customerId,
          refereeName: profilePayload.fullName,
          refereeIdentifier: `${customerId} · ${maskReferralEmail(profilePayload.email)}`,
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
        userId: fbUser.uid,
        customerId,
        title: 'Identity Verification Required',
        message: `Welcome to HSBC Capital (${customerId}). Complete your Identity Verification to unlock live trading, deposits, and withdrawals.`,
        type: 'SECURITY',
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // non-blocking
    }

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
      phone: profilePayload.phone || '',
      country: profilePayload.country || 'United Kingdom',
      role: adminFlag ? 'ADMIN' : 'CLIENT',
      kycStatus: 'UNVERIFIED',
      isVerified: false,
      status: 'ACTIVE',
      twoFactorEnabled: false,
      referralCode: profilePayload.referralCode,
      ownReferralCode,
      referredByUserId,
      referredByCustomerId,
      referredByCode,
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
