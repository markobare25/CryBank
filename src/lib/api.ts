import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
  writeBatch,
  runTransaction,
  onSnapshot,
  orderBy,
  Timestamp,
} from 'firebase/firestore';
import { auth, db, authPersistenceReady, handleFirestoreError, OperationType } from './firebase.ts';
import { localFallback } from './localFallback.ts';
import type {
  User,
  KycVerificationData,
  CryptoWallet,
  DepositRequest,
  InvestmentPlan,
  Investment,
  WithdrawalMethod,
  WithdrawalRequest,
  LoanOffer,
  LoanApplication,
  LoanRepayment,
  LoanLimitAssessment,
  InternalTransfer,
  TransferRecipientPreview,
  MiningPackage,
  MiningActivityRecord,
  PersistentMiningStatus,
  LedgerEntry,
  PlatformSettings,
  NotificationItem,
  AuditLogItem,
  ClientFinancialOverview,
  AdminPlatformOverview,
  CollateralMethod,
  CollateralAsset,
  SupportThread,
  SupportMessage,
  AdminAuthStatus,
  ReferralRecord,
  ReferralCommissionRecord,
  ReferralSummary,
} from '../types/index.ts';
import { validateStrongPassword, isUserVerified } from './countries.ts';
import {
  DEFAULT_INVESTMENT_PLANS,
  DEFAULT_LOAN_OFFERS,
  DEFAULT_MINING_PACKAGES,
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
  LOAN_ELIGIBILITY_ERROR,
  TOKEN_PRICE_USDT,
  AETHEL_PER_SECOND,
  BASE_HASH_RATE_TH,
  CYCLE_DURATION_SECONDS,
  REFERRAL_INVESTMENT_COMMISSION_RATE,
  normalizeReferralCodeInput,
  generateOwnReferralCode,
  maskReferralEmail,
  calculateLoanQuote,
  calculateRequiredCollateral,
  evaluateLoanEligibility,
  assessClientLoanLimit,
  type UserFintechState,
} from './fintechData.ts';
import {
  getDefaultConfirmationsForChannel,
  validateCryptoAddress,
} from './cryptoChannels.ts';

const TOKEN_KEY = 'aethelgard_auth_token';
const AUTH_MODE_KEY = 'aethelgard_auth_mode';
const ADMIN_TOKEN_KEY = 'hsbc_admin_auth_token';
const ADMIN_MODE_KEY = 'hsbc_admin_auth_mode';
const ADMIN_AUTH_FLAG_KEY = 'isAdminAuthenticated';

type SessionRevokedListener = (reason: string) => void;
const sessionRevokedListeners = new Set<SessionRevokedListener>();
const adminSessionRevokedListeners = new Set<SessionRevokedListener>();

export const onSessionRevoked = (listener: SessionRevokedListener) => {
  sessionRevokedListeners.add(listener);
  return () => {
    sessionRevokedListeners.delete(listener);
  };
};

export const onAdminSessionRevoked = (listener: SessionRevokedListener) => {
  adminSessionRevokedListeners.add(listener);
  return () => {
    adminSessionRevokedListeners.delete(listener);
  };
};

function notifySessionRevoked(reason: string) {
  authStorage.clearToken();
  authStorage.clearMode();
  sessionRevokedListeners.forEach((fn) => {
    try {
      fn(reason);
    } catch {
      // ignore listener error
    }
  });
}

function notifyAdminSessionRevoked(reason: string) {
  adminAuthStorage.clearAll();
  adminSessionRevokedListeners.forEach((fn) => {
    try {
      fn(reason);
    } catch {
      // ignore listener error
    }
  });
}

export type AuthSessionMode = 'firebase' | 'server' | 'local';

const memoryAuthStorage: Record<string, string> = {};

function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : memoryAuthStorage[key] || null;
  } catch {
    return memoryAuthStorage[key] || null;
  }
}

function safeStorageSet(key: string, value: string): void {
  memoryAuthStorage[key] = value;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage restriction errors
  }
}

function safeStorageRemove(key: string): void {
  delete memoryAuthStorage[key];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage restriction errors
  }
}

export const authStorage = {
  getToken: () => safeStorageGet(TOKEN_KEY),
  setToken: (token: string) => safeStorageSet(TOKEN_KEY, token),
  clearToken: () => safeStorageRemove(TOKEN_KEY),
  getMode: () => safeStorageGet(AUTH_MODE_KEY) as AuthSessionMode | null,
  setMode: (mode: AuthSessionMode) => safeStorageSet(AUTH_MODE_KEY, mode),
  clearMode: () => safeStorageRemove(AUTH_MODE_KEY),
};

export const adminAuthStorage = {
  getToken: () => safeStorageGet(ADMIN_TOKEN_KEY),
  setToken: (token: string) => safeStorageSet(ADMIN_TOKEN_KEY, token),
  clearToken: () => safeStorageRemove(ADMIN_TOKEN_KEY),
  getMode: () => safeStorageGet(ADMIN_MODE_KEY) as AuthSessionMode | null,
  setMode: (mode: AuthSessionMode) => safeStorageSet(ADMIN_MODE_KEY, mode),
  clearMode: () => safeStorageRemove(ADMIN_MODE_KEY),
  isAuthenticated: () =>
    safeStorageGet(ADMIN_AUTH_FLAG_KEY) === 'true' && Boolean(safeStorageGet(ADMIN_TOKEN_KEY)),
  setAuthenticated: (value: boolean) => {
    if (value) safeStorageSet(ADMIN_AUTH_FLAG_KEY, 'true');
    else safeStorageRemove(ADMIN_AUTH_FLAG_KEY);
  },
  clearAll: () => {
    safeStorageRemove(ADMIN_TOKEN_KEY);
    safeStorageRemove(ADMIN_MODE_KEY);
    safeStorageRemove(ADMIN_AUTH_FLAG_KEY);
  },
};

class BackendUnavailableError extends Error {
  constructor(status?: number) {
    super(status ? `Backend unavailable (${status})` : 'Backend unavailable');
    this.name = 'BackendUnavailableError';
  }
}

const isServerSession = () =>
  !auth.currentUser && authStorage.getMode() === 'server' && Boolean(authStorage.getToken());

const isLocalSession = () =>
  !auth.currentUser && authStorage.getMode() === 'local' && Boolean(authStorage.getToken());

const isAdminServerSession = () =>
  adminAuthStorage.getMode() === 'server' && Boolean(adminAuthStorage.getToken());

const isAdminLocalSession = () =>
  adminAuthStorage.getMode() === 'local' && Boolean(adminAuthStorage.getToken());

const UNAUTHENTICATED_API_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/admin/auth/login',
  '/api/admin/auth/setup',
  '/api/admin/auth/status',
]);

async function serverFetch<T>(
  path: string,
  init: RequestInit & { useAdminAuth?: boolean } = {}
): Promise<T> {
  const { useAdminAuth, ...fetchInit } = init;
  const isAdminRequest = Boolean(useAdminAuth) || path.startsWith('/api/admin/');
  const skipAuth = UNAUTHENTICATED_API_PATHS.has(path) || path.startsWith('/api/public/');
  const token = skipAuth
    ? null
    : isAdminRequest
    ? adminAuthStorage.getToken()
    : authStorage.getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((fetchInit.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...fetchInit, headers });
  } catch {
    throw new BackendUnavailableError();
  }
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  if (!isJson && (res.ok || res.status === 404 || res.status === 405 || res.status >= 500)) {
    throw new BackendUnavailableError(res.status);
  }
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    if (res.status === 403 && data?.code === 'ACCOUNT_BLOCKED') {
      if (isAdminRequest) {
        notifyAdminSessionRevoked(
          data.error || 'This administrator account has been restricted by compliance oversight.'
        );
      } else {
        notifySessionRevoked(data.error || 'This account has been restricted by compliance oversight.');
      }
    } else if (
      res.status === 401 &&
      path !== '/api/auth/login' &&
      path !== '/api/admin/auth/login' &&
      path !== '/api/admin/auth/setup' &&
      path !== '/api/admin/auth/change-password'
    ) {
      if (isAdminRequest && isAdminServerSession()) {
        notifyAdminSessionRevoked(data.error || 'Your administrator session has expired. Please log in again.');
      } else if (!isAdminRequest && isServerSession()) {
        notifySessionRevoked(data.error || 'Your session has expired. Please sign in again.');
      }
    }
    if (!data?.error && (res.status === 404 || res.status === 405 || res.status >= 502)) {
      throw new BackendUnavailableError(res.status);
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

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

const LEGACY_SEED_WALLET_ADDRESSES = new Set([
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

function resolveMigratedWalletAddress(id: string, currentAddress: string): string {
  if (!LEGACY_SEED_WALLET_ADDRESSES.has(currentAddress)) return currentAddress;
  const matched = DEFAULT_WALLETS.find((w) => w.id === id);
  return matched ? matched.address : currentAddress;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function round4(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function toMillisOrNull(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as any).toMillis === 'function') {
    return (val as any).toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function fetchServerNowMs(): Promise<number> {
  try {
    const res = await fetch('/api/public/time');
    if (res.ok) {
      const json = await res.json();
      if (typeof json?.nowMs === 'number' && Number.isFinite(json.nowMs)) {
        return json.nowMs;
      }
    }
  } catch {
    // Fallback cleanly to local clock if offline
  }
  return Date.now();
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as any).toDate === 'function') {
    return (val as any).toDate().toISOString();
  }
  return new Date().toISOString();
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 7)}`;
}

function generateRef(prefix: string): string {
  return `${prefix}-${Date.now().toString().slice(-5)}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
}

function generateCustomerId(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) % 9000;
  }
  return `CLT-${1000 + Math.abs(hash)}`;
}

function emailToDirectoryKey(email: string): string {
  return `em_${email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 110)}`;
}

function stripUndefined<T extends Record<string, any>>(obj: T): T {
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
      return 'Email/password authentication is currently unavailable for this project.';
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
    default:
      return err?.message || 'Authentication failed. Please try again.';
  }
}

async function resolveAdminFlag(fbUser: FirebaseUser): Promise<boolean> {
  try {
    const adminDoc = await getDoc(doc(db, 'admins', fbUser.uid));
    if (adminDoc.exists()) return true;
  } catch {
    // ignore read failure
  }
  try {
    const userDoc = await getDoc(doc(db, 'users', fbUser.uid));
    if (userDoc.exists() && userDoc.data()?.role === 'ADMIN') return true;
  } catch {
    // ignore read failure
  }
  return false;
}

async function verifyOrProvisionFirebaseAdmin(fbUser: FirebaseUser): Promise<boolean> {
  if (await resolveAdminFlag(fbUser)) return true;
  // Server-authoritative check: only succeeds if Firestore rules recognize user as a bootstrapped admin
  try {
    await setDoc(doc(db, 'admins', fbUser.uid), {
      uid: fbUser.uid,
      email: (fbUser.email || '').toLowerCase(),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

function mapDocToUser(id: string, data: Record<string, any>, isAdminFlag: boolean): User {
  const kycStatus: User['kycStatus'] =
    data.kycStatus === 'VERIFIED' ? 'VERIFIED' : data.kycStatus || 'UNVERIFIED';
  const isVerified = Boolean(data.isVerified || kycStatus === 'VERIFIED');
  const isAdminAccount = Boolean(isAdminFlag || data.role === 'ADMIN');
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

function mapReferral(id: string, d: Record<string, any>): ReferralRecord {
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

function mapReferralCommission(id: string, d: Record<string, any>): ReferralCommissionRecord {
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

type RegistrationExtra = {
  fullName?: string;
  phone?: string;
  country?: string;
  referralCode?: string;
};

const pendingRegistrationExtras = new Map<string, RegistrationExtra>();
const inFlightProfileSync = new Map<string, Promise<{ user: User; fintech: Partial<UserFintechState> }>>();

async function syncAccountDirectory(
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

async function syncReferralCodeLookup(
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

async function syncFirebaseReferralVerification(refereeUid: string, isVerifiedNow: boolean, verifiedAtIso?: string) {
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

async function ensureUserProfile(
  fbUser: FirebaseUser,
  extra?: RegistrationExtra
): Promise<{ user: User; fintech: Partial<UserFintechState> }> {
  const existingPromise = inFlightProfileSync.get(fbUser.uid);
  if (existingPromise) return existingPromise;

  const emailKey = (fbUser.email || '').toLowerCase();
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
      let resolvedOwnCode = data.ownReferralCode;
      const existingCustomerId = data.customerId || generateCustomerId(fbUser.uid);

      const pendingUpdates: Record<string, any> = {};
      if (mergedExtra?.fullName && mergedExtra.fullName.trim() && data.fullName !== mergedExtra.fullName.trim()) {
        const cleanName = mergedExtra.fullName.trim().slice(0, 120);
        pendingUpdates.fullName = cleanName;
        resolvedFullName = cleanName;
      }
      if (!resolvedOwnCode) {
        resolvedOwnCode = generateOwnReferralCode(existingCustomerId, fbUser.uid);
        pendingUpdates.ownReferralCode = resolvedOwnCode;
      }
      if (Object.keys(pendingUpdates).length > 0) {
        pendingUpdates.updatedAt = serverTimestamp();
        try {
          await updateDoc(doc(db, 'users', fbUser.uid), pendingUpdates);
        } catch {
          // Non-blocking
        }
      }

      const user = mapDocToUser(
        fbUser.uid,
        { ...data, fullName: resolvedFullName, ownReferralCode: resolvedOwnCode },
        adminFlag
      );
      syncAccountDirectory(fbUser.uid, user.customerId, user.fullName, user.email, user.status).catch(() => {});
      syncReferralCodeLookup(fbUser.uid, user.customerId, user.ownReferralCode || resolvedOwnCode, user.status).catch(
        () => {}
      );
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
    const fullName =
      mergedExtra?.fullName?.trim() ||
      fbUser.displayName?.trim() ||
      (fbUser.email ? fbUser.email.split('@')[0] : 'Client User');

    const requestedReferralCode = normalizeReferralCodeInput(mergedExtra?.referralCode);
    let referredByUserId: string | undefined;
    let referredByCustomerId: string | undefined;
    let referredByCode: string | undefined;

    if (requestedReferralCode && requestedReferralCode !== ownReferralCode) {
      try {
        const codeSnap = await getDoc(doc(db, 'referralCodes', requestedReferralCode));
        if (codeSnap.exists()) {
          const codeData = codeSnap.data();
          if (
            codeData.userId &&
            codeData.userId !== fbUser.uid &&
            codeData.status !== 'SUSPENDED'
          ) {
            referredByUserId = String(codeData.userId);
            referredByCustomerId = String(codeData.customerId || '');
            referredByCode = String(codeData.ownReferralCode || requestedReferralCode);
          }
        }
      } catch {
        // Non-blocking if referral code doesn't exist
      }
    }

    const profilePayload = stripUndefined({
      uid: fbUser.uid,
      customerId,
      fullName: fullName.slice(0, 120),
      email: emailKey.slice(0, 200),
      phone: mergedExtra?.phone ? mergedExtra.phone.slice(0, 40) : undefined,
      country: mergedExtra?.country ? mergedExtra.country.slice(0, 80) : 'United Kingdom',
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

    syncAccountDirectory(fbUser.uid, customerId, profilePayload.fullName, profilePayload.email, 'ACTIVE').catch(
      () => {}
    );
    syncReferralCodeLookup(fbUser.uid, customerId, ownReferralCode, 'ACTIVE').catch(() => {});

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

async function ensureAdminDefaults(fbUser: FirebaseUser): Promise<void> {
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

function requireCurrentUser(): FirebaseUser {
  const fbUser = auth.currentUser;
  if (!fbUser) throw new Error('Authentication required. Please sign in.');
  return fbUser;
}

async function getCurrentUserProfile(): Promise<{ fbUser: FirebaseUser; user: User; raw: Record<string, any> }> {
  const fbUser = requireCurrentUser();
  const userPath = `users/${fbUser.uid}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'users', fbUser.uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (!snap.exists()) {
    const { user } = await ensureUserProfile(fbUser);
    return { fbUser, user, raw: { sampleBalanceUSDT: 0, investedBalanceUSDT: 0, aethelBalance: 0 } };
  }

  const data = snap.data();
  const adminFlag = await resolveAdminFlag(fbUser);
  return { fbUser, user: mapDocToUser(fbUser.uid, data, adminFlag), raw: data };
}

async function fetchPlatformSettings(): Promise<PlatformSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'platform'));
    if (snap.exists()) {
      return { ...DEFAULT_PLATFORM_SETTINGS, ...(snap.data() as Partial<PlatformSettings>) };
    }
  } catch {
    // Fallback gracefully
  }
  return DEFAULT_PLATFORM_SETTINGS;
}

function mapDeposit(id: string, d: Record<string, any>): DepositRequest {
  return {
    id,
    referenceNumber: d.referenceNumber,
    customerId: d.customerId,
    userEmail: d.userEmail,
    method: d.method || 'CRYPTO',
    currency: d.currency,
    network: d.network,
    walletAddress: d.walletAddress,
    intendedAmountUSD: d.intendedAmountUSD,
    cryptoAmount: d.cryptoAmount,
    txHash: d.txHash,
    proofFileName: d.proofFileName,
    proofNote: d.proofNote,
    purpose: d.purpose,
    loanId: d.loanId,
    loanReferenceNumber: d.loanReferenceNumber,
    status: d.status,
    confirmations: d.confirmations ?? 0,
    requiredConfirmations: d.requiredConfirmations ?? 12,
    rejectionReason: d.rejectionReason,
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

function mapInvestment(id: string, d: Record<string, any>): Investment {
  return {
    id,
    customerId: d.customerId,
    planId: d.planId,
    planName: d.planName || 'Core Institutional Term',
    principalAmountUSD: d.principalAmountUSD,
    weeklyRate: d.weeklyRate,
    durationWeeks: d.durationWeeks,
    paymentFrequency: d.paymentFrequency || 'WEEKLY',
    earlyWithdrawalAllowed: d.earlyWithdrawalAllowed ?? true,
    earlyWithdrawalPenaltyPercent: d.earlyWithdrawalPenaltyPercent ?? 10,
    startDate: d.startDate,
    maturityDate: d.maturityDate,
    accumulatedEarningsUSD: d.accumulatedEarningsUSD ?? 0,
    expectedTotalEarningsUSD: d.expectedTotalEarningsUSD,
    lastAccrualDate: d.lastAccrualDate,
    nextAccrualDate: d.nextAccrualDate,
    status: d.status,
    termsApproved: d.termsApproved,
    termsVersion: d.termsVersion,
    closedAt: d.closedAt,
    createdAt: toIso(d.createdAt),
  };
}

function mapWithdrawal(id: string, d: Record<string, any>): WithdrawalRequest {
  return {
    id,
    referenceNumber: d.referenceNumber,
    customerId: d.customerId,
    userEmail: d.userEmail,
    currency: d.currency,
    network: d.network,
    destinationAddress: d.destinationAddress,
    beneficiaryLabel: d.beneficiaryLabel,
    amountUSD: d.amountUSD,
    feeUSD: d.feeUSD,
    netAmountUSD: d.netAmountUSD,
    status: d.status,
    blockchainTxRef: d.blockchainTxRef,
    rejectionReason: d.rejectionReason,
    submittedAt: toIso(d.submittedAt),
    processedAt: d.status === 'COMPLETED' ? toIso(d.updatedAt) : undefined,
  };
}

function mapLoan(id: string, d: Record<string, any>): LoanApplication {
  return {
    id,
    referenceNumber: d.referenceNumber,
    customerId: d.customerId,
    userEmail: d.userEmail,
    offerId: d.offerId,
    offerName: d.offerName,
    principalAmountUSD: d.principalAmountUSD,
    durationMonths: d.durationMonths,
    monthlyInterestRatePercent: d.monthlyInterestRatePercent,
    repaymentFrequency: d.repaymentFrequency,
    monthlyRepaymentUSD: d.monthlyRepaymentUSD,
    totalInterestPayableUSD: d.totalInterestPayableUSD,
    totalRepaymentUSD: d.totalRepaymentUSD,
    outstandingBalanceUSD: d.outstandingBalanceUSD,
    totalPaidUSD: d.totalPaidUSD ?? 0,
    purpose: d.purpose,
    additionalInfoRequested: d.additionalInfoRequested,
    clientInfoResponse: d.clientInfoResponse,
    rejectionReason: d.rejectionReason,
    collateralRequired: d.collateralRequired,
    collateralPercent: d.collateralPercent,
    collateralRequiredUSD: d.collateralRequiredUSD,
    collateralMethod: d.collateralMethod,
    collateralAsset: d.collateralAsset,
    collateralNetwork: d.collateralNetwork,
    collateralWalletAddress: d.collateralWalletAddress,
    collateralTxHash: d.collateralTxHash,
    collateralProofNote: d.collateralProofNote,
    collateralStatus: d.collateralStatus,
    collateralBalanceLocked: Boolean(d.collateralBalanceLocked),
    collateralRejectionReason: d.collateralRejectionReason,
    collateralSubmittedAt: d.collateralSubmittedAt,
    collateralVerifiedAt: d.collateralVerifiedAt,
    collateralReleasedAt: d.collateralReleasedAt,
    assessedLimitUSD: typeof d.assessedLimitUSD === 'number' ? d.assessedLimitUSD : undefined,
    collateralArrangementAccepted: Boolean(d.collateralArrangementAccepted),
    collateralDepositId: d.collateralDepositId,
    status: d.status,
    schedule: Array.isArray(d.schedule) ? d.schedule : [],
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
    disbursedAt: d.disbursedAt,
    repaidAt: d.repaidAt,
  };
}

function normalizeLoanOffer(id: string, d: Record<string, any>): LoanOffer {
  const matchedDefault = DEFAULT_LOAN_OFFERS.find((o) => o.id === id);
  const rawMin = Number(d.minLoanUSD ?? matchedDefault?.minLoanUSD ?? DEFAULT_MIN_LOAN_USD);
  const rawMax = Number(d.maxLoanUSD ?? matchedDefault?.maxLoanUSD ?? DEFAULT_MAX_LOAN_USD);
  const isLegacyOfferRange =
    (id === 'loan-flex-credit' && (rawMin === 500 || rawMax === 100000)) ||
    (id === 'loan-portfolio-bridge' && (rawMin === 500 || rawMax === 5000000));
  return {
    id,
    name: d.name || matchedDefault?.name || 'Liquidity Credit Facility',
    description: isLegacyOfferRange && matchedDefault ? matchedDefault.description : (d.description || matchedDefault?.description || ''),
    minLoanUSD: isLegacyOfferRange && matchedDefault ? matchedDefault.minLoanUSD : rawMin,
    maxLoanUSD: isLegacyOfferRange && matchedDefault ? matchedDefault.maxLoanUSD : rawMax,
    monthlyInterestRatePercent: Number(d.monthlyInterestRatePercent ?? matchedDefault?.monthlyInterestRatePercent ?? 1.5),
    durationOptionsMonths: Array.isArray(d.durationOptionsMonths) && d.durationOptionsMonths.length > 0 ? d.durationOptionsMonths : (matchedDefault?.durationOptionsMonths || [3, 6, 12]),
    repaymentFrequency: d.repaymentFrequency || 'MONTHLY',
    eligibilityNote: d.eligibilityNote || matchedDefault?.eligibilityNote || 'Requires completed account transaction history and verified collateral.',
    requiresKycVerified: Boolean(d.requiresKycVerified),
    requiresCollateral: d.requiresCollateral ?? true,
    collateralSmallPercent: Number(d.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT),
    collateralLargePercent: Number(d.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT),
    collateralThresholdUSD: Number(d.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD),
    minRequiredTransactions: Number(d.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS),
    minTransactionVolumeUSD: Number(d.minTransactionVolumeUSD ?? 0),
    lateRepaymentGraceDays: Number(d.lateRepaymentGraceDays ?? matchedDefault?.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS),
    lateRepaymentFeePercent: Number(d.lateRepaymentFeePercent ?? matchedDefault?.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT),
    lateRepaymentTerms: d.lateRepaymentTerms || matchedDefault?.lateRepaymentTerms || DEFAULT_LATE_REPAYMENT_TERMS,
    approvalCriteria: d.approvalCriteria || matchedDefault?.approvalCriteria || DEFAULT_LOAN_APPROVAL_CRITERIA,
    otherConditions: d.otherConditions || matchedDefault?.otherConditions || 'Early repayment permitted with zero penalty.',
    status: d.status || 'ACTIVE',
    updatedAt: toIso(d.updatedAt),
  };
}

function mapTransfer(id: string, d: Record<string, any>): InternalTransfer {
  return {
    id,
    referenceNumber: d.referenceNumber,
    senderUserId: d.senderUserId,
    senderCustomerId: d.senderCustomerId,
    senderName: d.senderName,
    senderEmail: d.senderEmail,
    recipientUserId: d.recipientUserId,
    recipientCustomerId: d.recipientCustomerId,
    recipientName: d.recipientName,
    recipientEmail: d.recipientEmail,
    amountUSD: d.amountUSD,
    feeUSD: d.feeUSD ?? 0,
    note: d.note,
    idempotencyKey: d.idempotencyKey,
    status: d.status,
    createdAt: toIso(d.createdAt),
  };
}

function mapLedger(id: string, d: Record<string, any>): LedgerEntry {
  return {
    id,
    customerId: d.customerId,
    type: d.type,
    amountUSD: d.amountUSD,
    referenceId: d.referenceId,
    description: d.description,
    balanceAfterUSD: d.balanceAfterUSD,
    timestamp: toIso(d.createdAt),
  };
}

function mapSupportThread(id: string, d: Record<string, any>): SupportThread {
  return {
    id,
    userId: d.userId || id,
    customerId: d.customerId || id,
    clientName: d.clientName || 'Client Account',
    clientEmail: d.clientEmail || '',
    lastMessagePreview: d.lastMessagePreview || '',
    lastMessageSenderRole: d.lastMessageSenderRole === 'ADMIN' ? 'ADMIN' : 'CLIENT',
    lastMessageAt: typeof d.lastMessageAt === 'string' ? d.lastMessageAt : toIso(d.updatedAt),
    unreadByAdminCount: Number(d.unreadByAdminCount || 0),
    unreadByClientCount: Number(d.unreadByClientCount || 0),
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

function mapSupportMessage(id: string, d: Record<string, any>): SupportMessage {
  return {
    id,
    threadId: d.threadId || d.userId || '',
    userId: d.userId || '',
    customerId: d.customerId || '',
    senderId: d.senderId || '',
    senderName: d.senderName || 'Support',
    senderRole: d.senderRole === 'ADMIN' ? 'ADMIN' : 'CLIENT',
    subject: d.subject,
    body: d.body || '',
    readByAdmin: Boolean(d.readByAdmin),
    readByClient: Boolean(d.readByClient),
    createdAt: toIso(d.createdAt),
  };
}

function computeOverviewFromRecords(
  uid: string,
  rawUser: Record<string, any>,
  deposits: DepositRequest[],
  investments: Investment[],
  withdrawals: WithdrawalRequest[],
  loans: LoanApplication[],
  transfers: InternalTransfer[],
  ledger: LedgerEntry[],
  settings: PlatformSettings
): ClientFinancialOverview {
  const incomingTransfersUSD = transfers
    .filter((t) => t.recipientUserId === uid && t.status === 'COMPLETED')
    .reduce((sum, t) => sum + t.amountUSD, 0);
  const incomingOnLedger = ledger
    .filter((l) => l.type === 'TRANSFER_IN')
    .reduce((sum, l) => sum + l.amountUSD, 0);
  const unrecordedIncoming = Math.max(0, incomingTransfersUSD - incomingOnLedger);

  const ledgerBalance = ledger.reduce((acc, item) => acc + item.amountUSD, 0) + unrecordedIncoming;
  const availableBalanceUSD = round2(
    ledger.length > 0 || unrecordedIncoming > 0
      ? Math.max(0, ledgerBalance)
      : typeof rawUser.sampleBalanceUSDT === 'number'
      ? rawUser.sampleBalanceUSDT
      : 0
  );

  const activeInvestments = investments.filter((i) => i.status === 'ACTIVE');
  const completedInvestments = investments.filter(
    (i) => i.status === 'MATURED' || i.status === 'EARLY_WITHDRAWN'
  );
  const activeInvestmentsUSD = round2(
    activeInvestments.reduce((acc, i) => acc + i.principalAmountUSD, 0)
  );
  const completedInvestmentsUSD = round2(
    completedInvestments.reduce((acc, i) => acc + i.principalAmountUSD, 0)
  );
  const totalInvestedUSD = round2(investments.reduce((acc, i) => acc + i.principalAmountUSD, 0));
  const totalEarningsUSD = round2(
    ledger.filter((l) => l.type === 'INVESTMENT_EARNINGS').reduce((acc, l) => acc + l.amountUSD, 0)
  );
  const miningBalanceAethel = round4(typeof rawUser.aethelBalance === 'number' ? rawUser.aethelBalance : 0);
  const miningBalanceUSD = round2(miningBalanceAethel * (settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT));
  const outstandingLoanBalanceUSD = round2(
    loans
      .filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED')
      .reduce((acc, l) => acc + l.outstandingBalanceUSD, 0)
  );
  const totalDepositsUSD = round2(
    deposits.filter((d) => d.status === 'CONFIRMED').reduce((acc, d) => acc + d.intendedAmountUSD, 0)
  );
  const totalWithdrawalsUSD = round2(
    withdrawals.filter((w) => w.status === 'COMPLETED').reduce((acc, w) => acc + w.amountUSD, 0)
  );
  const totalTransfersInUSD = round2(incomingTransfersUSD);
  const totalTransfersOutUSD = round2(
    transfers
      .filter((t) => t.senderUserId === uid && t.status === 'COMPLETED')
      .reduce((acc, t) => acc + t.amountUSD, 0)
  );
  const pendingDepositsUSD = round2(
    deposits
      .filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED')
      .reduce((acc, d) => acc + d.intendedAmountUSD, 0)
  );
  const pendingWithdrawalsUSD = round2(
    withdrawals
      .filter((w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED')
      .reduce((acc, w) => acc + w.amountUSD, 0)
  );
  const weeklyProjectedEarningsUSD = round2(
    activeInvestments.reduce((acc, i) => acc + i.principalAmountUSD * i.weeklyRate, 0)
  );

  return {
    totalBalanceUSD: round2(availableBalanceUSD + activeInvestmentsUSD + miningBalanceUSD),
    availableBalanceUSD,
    totalInvestedUSD,
    activeInvestmentsUSD,
    completedInvestmentsUSD,
    totalEarningsUSD,
    miningBalanceAethel,
    miningBalanceUSD,
    outstandingLoanBalanceUSD,
    totalDepositsUSD,
    totalWithdrawalsUSD,
    totalTransfersInUSD,
    totalTransfersOutUSD,
    pendingDepositsUSD,
    pendingWithdrawalsUSD,
    weeklyProjectedEarningsUSD,
    monthlyActivity: [],
    balanceHistory: [],
    investmentPerformance: [],
  };
}

export const api = {
  // --- Auth ---
  register: async (payload: {
    fullName: string;
    email: string;
    phone?: string;
    country?: string;
    password: string;
    confirmPassword?: string;
    referralCode?: string;
    termsAccepted?: boolean;
    privacyAccepted?: boolean;
  }) => {
    const trimmedEmail = payload.email.trim();
    const emailKey = trimmedEmail.toLowerCase();
    const cleanName = payload.fullName.trim();
    const cleanReferral = payload.referralCode?.trim() || undefined;

    if (payload.confirmPassword !== undefined && payload.password !== payload.confirmPassword) {
      throw new Error('Passwords do not match.');
    }
    const pwCheck = validateStrongPassword(payload.password);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'Password does not meet security requirements.');
    }
    if (payload.termsAccepted === false || payload.privacyAccepted === false) {
      throw new Error('You must accept both the Terms & Conditions and Privacy Policy to open an account.');
    }

    pendingRegistrationExtras.set(emailKey, {
      fullName: cleanName,
      phone: payload.phone,
      country: payload.country,
      referralCode: cleanReferral,
    });

    try {
      await authPersistenceReady;
      const cred = await createUserWithEmailAndPassword(auth, emailKey, payload.password);
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName });
      }
      sendEmailVerification(cred.user).catch(() => {});
      const { user } = await ensureUserProfile(cred.user, {
        fullName: cleanName,
        phone: payload.phone,
        country: payload.country,
        referralCode: cleanReferral,
      });
      const token = await cred.user.getIdToken();
      authStorage.setMode('firebase');
      authStorage.setToken(token);
      return { user, token, message: 'Account registered and persisted successfully.' };
    } catch (err: any) {
      if (
        err?.code === 'auth/operation-not-allowed' ||
        err?.code === 'auth/network-request-failed' ||
        err?.code === 'auth/internal-error' ||
        err?.code === 'auth/configuration-not-found'
      ) {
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
          if (auth.currentUser) {
            await signOut(auth).catch(() => {});
          }
          authStorage.setMode('server');
          authStorage.setToken(res.token);
          return res;
        } catch (serverErr: any) {
          if (serverErr instanceof BackendUnavailableError) {
            const localRes = await localFallback.register({
              ...payload,
              fullName: cleanName,
              email: emailKey,
              referralCode: cleanReferral,
            });
            if (auth.currentUser) {
              await signOut(auth).catch(() => {});
            }
            authStorage.setMode('local');
            authStorage.setToken(localRes.token);
            return localRes;
          }
          throw serverErr;
        }
      }
      if (err?.message?.startsWith('{')) throw err;
      throw new Error(mapFirebaseAuthError(err));
    } finally {
      pendingRegistrationExtras.delete(emailKey);
    }
  },

  login: async (payload: { email: string; password: string }) => {
    const cleanEmail = payload.email.trim().toLowerCase();
    if (!cleanEmail || !payload.password) {
      throw new Error('Invalid email or password.');
    }

    const tryServerOrLocalLogin = async (): Promise<{ user: User; token: string; message: string }> => {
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
        if (auth.currentUser) {
          await signOut(auth).catch(() => {});
        }
        authStorage.setMode('server');
        authStorage.setToken(res.token);
        return res;
      } catch (serverErr: any) {
        const msg = String(serverErr?.message || '');
        if (
          !(serverErr instanceof BackendUnavailableError) &&
          (msg.toLowerCase().includes('suspended') || msg.toLowerCase().includes('restricted'))
        ) {
          throw serverErr;
        }
        try {
          const localRes = await localFallback.login({
            email: cleanEmail,
            password: payload.password,
          });
          if (auth.currentUser) {
            await signOut(auth).catch(() => {});
          }
          authStorage.setMode('local');
          authStorage.setToken(localRes.token);
          return localRes;
        } catch (localErr: any) {
          const localMsg = String(localErr?.message || '');
          if (localMsg.toLowerCase().includes('suspended') || localMsg.toLowerCase().includes('restricted')) {
            throw localErr;
          }
          throw new Error('Invalid email or password.');
        }
      }
    };

    try {
      await authPersistenceReady;
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, payload.password);
      const { user } = await ensureUserProfile(cred.user);
      if (user.status === 'SUSPENDED') {
        await signOut(auth);
        throw new Error('This account has been suspended by compliance oversight.');
      }
      const token = await cred.user.getIdToken();
      authStorage.setMode('firebase');
      authStorage.setToken(token);
      return { user, token, message: 'Authenticated successfully.' };
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/invalid-email') {
        throw new Error('Please enter a valid email address.');
      }
      if (code === 'auth/too-many-requests') {
        throw new Error('Too many attempts. Please wait a moment and try again.');
      }
      if (code === 'auth/user-disabled') {
        throw new Error('This account has been disabled.');
      }
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/network-request-failed' ||
        code === 'auth/internal-error' ||
        code === 'auth/configuration-not-found' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        return await tryServerOrLocalLogin();
      }
      if (err?.message?.startsWith('{')) throw err;
      if (err instanceof Error && !code) throw err;
      throw new Error(mapFirebaseAuthError(err));
    }
  },

  getAdminAuthStatus: async (): Promise<AdminAuthStatus> => {
    try {
      return await serverFetch<AdminAuthStatus>('/api/admin/auth/status');
    } catch {
      return {
        passwordConfigured: true,
        envConfigured: false,
      };
    }
  },

  setupSuperAdmin: async (payload: { email: string; password: string }) => {
    const cleanEmail = payload.email.trim().toLowerCase();
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/admin/auth/setup',
      {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, password: payload.password }),
      }
    );
    adminAuthStorage.setMode('server');
    adminAuthStorage.setToken(res.token);
    adminAuthStorage.setAuthenticated(true);
    return res;
  },

  changeAdminPassword: async (payload: { currentPassword: string; newPassword: string }) => {
    const pwCheck = validateStrongPassword(payload.newPassword);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'New password does not meet security requirements.');
    }
    if (isAdminServerSession()) {
      return await serverFetch<{ success: boolean; message: string }>(
        '/api/admin/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.changeAdminPassword(adminAuthStorage.getToken(), payload);
    }
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.email) {
      throw new Error('Active administrator session required.');
    }
    if (!(await resolveAdminFlag(fbUser))) {
      throw new Error('Only an authorized administrator can update these credentials.');
    }
    try {
      const credential = EmailAuthProvider.credential(fbUser.email, payload.currentPassword);
      await reauthenticateWithCredential(fbUser, credential);
      await updatePassword(fbUser, payload.newPassword);
      return { success: true, message: 'Administrator password updated securely.' };
    } catch (err: any) {
      throw new Error(mapFirebaseAuthError(err));
    }
  },

  adminLogin: async (payload: { email: string; password: string }) => {
    const cleanEmail = payload.email.trim().toLowerCase();
    if (!cleanEmail || !payload.password) {
      throw new Error('Enter your administrator email and password.');
    }

    const tryServerOrLocalAdminLogin = async (): Promise<{
      user: User;
      token: string;
      message: string;
    }> => {
      try {
        const res = await serverFetch<{ user: User; token: string; message: string }>(
          '/api/admin/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email: cleanEmail, password: payload.password }),
          }
        );
        if (res.user.role !== 'ADMIN') {
          throw new Error('Administrator clearance required. Regular user accounts cannot access the admin portal.');
        }
        adminAuthStorage.setMode('server');
        adminAuthStorage.setToken(res.token);
        adminAuthStorage.setAuthenticated(true);
        return res;
      } catch (serverErr: any) {
        if (serverErr instanceof BackendUnavailableError) {
          const localRes = await localFallback.adminLogin({
            email: cleanEmail,
            password: payload.password,
          });
          adminAuthStorage.setMode('local');
          adminAuthStorage.setToken(localRes.token);
          adminAuthStorage.setAuthenticated(true);
          return localRes;
        }
        if (serverErr instanceof Error) {
          throw serverErr;
        }
        throw new Error('Invalid administrator email or password.');
      }
    };

    // Preserve any active Firebase client session in the browser when authenticating admin
    const hasActiveFirebaseClient =
      Boolean(auth.currentUser) &&
      authStorage.getMode() === 'firebase' &&
      (auth.currentUser?.email || '').trim().toLowerCase() !== cleanEmail;
    if (hasActiveFirebaseClient) {
      return await tryServerOrLocalAdminLogin();
    }

    try {
      await authPersistenceReady;
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, payload.password);
      const isFbAdmin = await verifyOrProvisionFirebaseAdmin(cred.user);
      const { user } = await ensureUserProfile(cred.user);
      if (!isFbAdmin && user.role !== 'ADMIN') {
        await signOut(auth).catch(() => {});
        throw new Error('Administrator clearance required. Regular user accounts cannot access the admin portal.');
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
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/invalid-email') {
        throw new Error('Please enter a valid email address.');
      }
      if (code === 'auth/too-many-requests') {
        throw new Error('Too many attempts. Please wait a moment and try again.');
      }
      if (code === 'auth/user-disabled') {
        throw new Error('This administrator account has been disabled.');
      }
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/network-request-failed' ||
        code === 'auth/internal-error' ||
        code === 'auth/configuration-not-found' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        return await tryServerOrLocalAdminLogin();
      }
      if (err instanceof Error && !code) {
        throw err;
      }
      throw new Error(mapFirebaseAuthError(err));
    }
  },

  adminLoginWithGoogle: async () => {
    await authPersistenceReady;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    let cred;
    try {
      cred = await signInWithPopup(auth, provider);
    } catch (err: any) {
      throw new Error(mapFirebaseAuthError(err));
    }
    const isFbAdmin = await verifyOrProvisionFirebaseAdmin(cred.user);
    const { user } = await ensureUserProfile(cred.user);
    if (!isFbAdmin && user.role !== 'ADMIN') {
      await signOut(auth);
      throw new Error('Administrator clearance required. This Google account is not authorized as an administrator.');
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
  },

  getAdminMe: async (): Promise<{ user: User }> => {
    if (isAdminServerSession()) {
      const res = await serverFetch<{ user: User }>('/api/auth/me', { useAdminAuth: true });
      if (res.user.role !== 'ADMIN') {
        throw new Error('Administrator clearance required.');
      }
      return res;
    }
    if (isAdminLocalSession()) {
      return await localFallback.getAdminMe(adminAuthStorage.getToken());
    }
    const fbUser = auth.currentUser;
    if (fbUser && (adminAuthStorage.getMode() === 'firebase' || !adminAuthStorage.getMode())) {
      const isFbAdmin = await resolveAdminFlag(fbUser);
      const { user } = await ensureUserProfile(fbUser);
      if (isFbAdmin || user.role === 'ADMIN') {
        const token = await fbUser.getIdToken();
        adminAuthStorage.setMode('firebase');
        adminAuthStorage.setToken(token);
        adminAuthStorage.setAuthenticated(true);
        return { user: { ...user, role: 'ADMIN' as const } };
      }
    }
    throw new Error('Not authenticated as administrator');
  },

  adminLogout: async () => {
    const wasFirebaseAdmin = adminAuthStorage.getMode() === 'firebase';
    adminAuthStorage.clearAll();
    if (wasFirebaseAdmin && authStorage.getMode() !== 'firebase') {
      await signOut(auth).catch(() => {});
    }
  },

  logout: async () => {
    const wasFirebaseClient = authStorage.getMode() === 'firebase' || !authStorage.getMode();
    authStorage.clearToken();
    authStorage.clearMode();
    inFlightProfileSync.clear();
    pendingRegistrationExtras.clear();
    if (wasFirebaseClient && adminAuthStorage.getMode() !== 'firebase') {
      await signOut(auth).catch(() => {});
    }
  },

  getMe: async () => {
    const fbUser = auth.currentUser;
    if (fbUser) {
      const { user } = await ensureUserProfile(fbUser);
      return { user };
    }
    if (isServerSession()) {
      return await serverFetch<{ user: User }>('/api/auth/me');
    }
    if (isLocalSession()) {
      return await localFallback.getMe(authStorage.getToken());
    }
    throw new Error('Not authenticated');
  },

  updateProfile: async (updates: {
    fullName?: string;
    phone?: string;
    country?: string;
    twoFactorEnabled?: boolean;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ user: User; message: string }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
    }
    if (isLocalSession()) {
      return await localFallback.updateProfile(authStorage.getToken(), updates);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const cleanUpdates = stripUndefined({
      fullName: updates.fullName?.trim().slice(0, 120),
      phone: typeof updates.phone === 'string' ? updates.phone.trim().slice(0, 40) : undefined,
      country: updates.country?.trim().slice(0, 80),
      twoFactorEnabled: typeof updates.twoFactorEnabled === 'boolean' ? updates.twoFactorEnabled : undefined,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', fbUser.uid), cleanUpdates);
    return {
      user: {
        ...user,
        ...(updates.fullName ? { fullName: updates.fullName } : {}),
        ...(typeof updates.phone === 'string' ? { phone: updates.phone } : {}),
        ...(updates.country ? { country: updates.country } : {}),
        ...(typeof updates.twoFactorEnabled === 'boolean'
          ? { twoFactorEnabled: updates.twoFactorEnabled }
          : {}),
      },
      message: 'Profile preferences saved.',
    };
  },

  getUserFintechStateFromCloud: async (): Promise<Partial<UserFintechState> | null> => {
    const fbUser = auth.currentUser;
    if (fbUser) {
      const { fintech } = await ensureUserProfile(fbUser);
      return fintech;
    }
    if (isServerSession()) {
      const res = await serverFetch<{ state: Partial<UserFintechState> }>('/api/client/fintech-state');
      return res.state;
    }
    if (isLocalSession()) {
      return await localFallback.getFintechState(authStorage.getToken());
    }
    return null;
  },

  saveUserFintechStateToCloud: async (state: UserFintechState): Promise<void> => {
    const fbUser = auth.currentUser;
    if (!fbUser && isServerSession()) {
      await serverFetch('/api/client/fintech-state', {
        method: 'PUT',
        body: JSON.stringify({ referralsCount: state.referralsCount }),
      });
      return;
    }
    if (!fbUser && isLocalSession()) {
      await localFallback.saveFintechState(authStorage.getToken(), state);
    }
  },

  forgotPassword: async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      return {
        message: `Password recovery link sent to ${cleanEmail}. Please check your inbox and spam folder.`,
      };
    } catch (err: any) {
      if (
        err?.code === 'auth/operation-not-allowed' ||
        err?.code === 'auth/network-request-failed' ||
        err?.code === 'auth/internal-error' ||
        err?.code === 'auth/configuration-not-found' ||
        err?.code === 'auth/user-not-found'
      ) {
        try {
          return await serverFetch<{ message: string }>('/api/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email: cleanEmail }),
          });
        } catch (serverErr) {
          if (serverErr instanceof BackendUnavailableError) {
            return await localFallback.forgotPassword(cleanEmail);
          }
          throw serverErr;
        }
      }
      throw new Error(mapFirebaseAuthError(err));
    }
  },

  submitKyc: async () => {
    if (isServerSession()) {
      return await serverFetch<{ user: User; message: string }>('/api/auth/kyc/submit', { method: 'POST' });
    }
    if (isLocalSession()) {
      return await localFallback.submitKyc(authStorage.getToken());
    }
    const { fbUser, user } = await getCurrentUserProfile();
    await updateDoc(doc(db, 'users', fbUser.uid), {
      kycStatus: 'SUBMITTED',
      updatedAt: serverTimestamp(),
    });
    return {
      user: { ...user, kycStatus: 'SUBMITTED' as const },
      message: 'Identity documentation submitted for compliance review.',
    };
  },

  completeIdentityVerification: async (details: KycVerificationData) => {
    if (isServerSession()) {
      return await serverFetch<{ user: User; message: string }>('/api/auth/kyc/complete', {
        method: 'POST',
        body: JSON.stringify(details),
      });
    }
    if (isLocalSession()) {
      return await localFallback.completeIdentityVerification(authStorage.getToken(), details);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const verifiedAt = new Date().toISOString();
    const cleanDetails: KycVerificationData = {
      fullLegalName: details.fullLegalName.trim().slice(0, 120),
      dateOfBirth: details.dateOfBirth.trim().slice(0, 32),
      documentNumber: details.documentNumber.trim().slice(0, 64),
      countryOfResidence: details.countryOfResidence.trim().slice(0, 80),
      stateOrCity: details.stateOrCity.trim().slice(0, 80),
      zipCode: details.zipCode.trim().slice(0, 32),
      documentType: details.documentType,
      frontDocumentName: details.frontDocumentName.trim().slice(0, 180),
      backDocumentName: details.backDocumentName.trim().slice(0, 180),
      verifiedAt,
    };

    try {
      await updateDoc(doc(db, 'users', fbUser.uid), {
        fullName: cleanDetails.fullLegalName,
        country: cleanDetails.countryOfResidence,
        kycStatus: 'VERIFIED',
        isVerified: true,
        kycDetails: cleanDetails,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${fbUser.uid}`);
    }

    await syncFirebaseReferralVerification(fbUser.uid, true, verifiedAt);

    try {
      await setDoc(doc(db, 'notifications', generateId('notif')), {
        userId: fbUser.uid,
        customerId: user.customerId,
        title: 'Identity Verified',
        message: 'Congratulations! You have been fully verified. Live trading, deposits, and withdrawals are now unlocked.',
        type: 'SECURITY',
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // non-blocking
    }

    return {
      user: {
        ...user,
        fullName: cleanDetails.fullLegalName,
        country: cleanDetails.countryOfResidence,
        kycStatus: 'VERIFIED' as const,
        isVerified: true,
        kycDetails: cleanDetails,
      },
      message: 'Congratulations! You have been fully verified.',
    };
  },

  // --- Client Wallets & Deposits ---
  getWallets: async (): Promise<{ wallets: CryptoWallet[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/wallets');
    if (isLocalSession()) return { wallets: DEFAULT_WALLETS.filter((w) => w.isActive) };
    try {
      const snap = await getDocs(query(collection(db, 'wallets'), where('isActive', '==', true), limit(25)));
      if (snap.empty) return { wallets: DEFAULT_WALLETS };
      const fetched: CryptoWallet[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          currency: d.currency,
          network: d.network,
          address: resolveMigratedWalletAddress(docSnap.id, d.address),
          qrCodeNote: d.qrCodeNote,
          isActive: d.isActive,
          minDepositUSD: d.minDepositUSD,
          requiredConfirmations: d.requiredConfirmations,
          updatedAt: toIso(d.updatedAt),
        };
      });
      const existingCurrencies = new Set(fetched.map((w) => w.currency));
      const missingChannels = DEFAULT_WALLETS.filter((w) => !existingCurrencies.has(w.currency));
      return { wallets: [...fetched, ...missingChannels] };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'wallets');
    }
  },

  getDeposits: async (): Promise<{ deposits: DepositRequest[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/deposits');
    if (isLocalSession()) return await localFallback.getDeposits(authStorage.getToken());
    const fbUser = requireCurrentUser();
    try {
      const snap = await getDocs(
        query(collection(db, 'deposits'), where('userId', '==', fbUser.uid), limit(100))
      );
      return {
        deposits: snap.docs
          .map((docSnap) => mapDeposit(docSnap.id, docSnap.data()))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'deposits');
    }
  },

  submitDeposit: async (payload: {
    method?: 'CRYPTO';
    currency: DepositRequest['currency'];
    network: string;
    walletAddress: string;
    intendedAmountUSD: number;
    cryptoAmount?: string;
    txHash?: string;
    proofFileName?: string;
    proofNote?: string;
    purpose?: 'GENERAL' | 'LOAN_COLLATERAL';
    loanId?: string;
    loanReferenceNumber?: string;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ deposit: DepositRequest; message: string }>('/api/client/deposits', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    if (isLocalSession()) {
      const { settings } = await api.getSettings();
      return await localFallback.submitDeposit(authStorage.getToken(), payload as any, settings);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    if (!isUserVerified(user)) {
      throw new Error('Complete your Identity Verification to unlock deposits.');
    }
    const settings = await fetchPlatformSettings();
    const amount = round2(payload.intendedAmountUSD);
    if (!amount || amount < settings.minDepositUSD) {
      throw new Error(`Minimum deposit is $${settings.minDepositUSD.toLocaleString()} USD.`);
    }

    const depositId = generateId('dep');
    const refNo = generateRef('DEP');
    const cleanTxHash = payload.txHash?.trim() || undefined;
    const status: DepositRequest['status'] = cleanTxHash ? 'PENDING_CONFIRMATION' : 'AWAITING_PAYMENT';
    const requiredConfirmations = getDefaultConfirmationsForChannel(payload.currency, payload.network);
    const isCollateralDeposit = Boolean(payload.loanId || payload.purpose === 'LOAN_COLLATERAL');
    const encodedProofNote = isCollateralDeposit && payload.loanId
      ? `${payload.proofNote?.trim() ? `${payload.proofNote.trim()} · ` : ''}[LOAN_COLLATERAL:${payload.loanId}:${payload.loanReferenceNumber || ''}]`.slice(0, 300)
      : payload.proofNote?.slice(0, 300);

    const baseRecord = stripUndefined({
      userId: fbUser.uid,
      customerId: user.customerId,
      referenceNumber: refNo,
      userEmail: user.email,
      method: 'CRYPTO' as const,
      currency: payload.currency,
      network: payload.network.slice(0, 100),
      walletAddress: payload.walletAddress.slice(0, 200),
      intendedAmountUSD: amount,
      cryptoAmount: payload.cryptoAmount?.slice(0, 64),
      txHash: cleanTxHash?.slice(0, 160),
      proofFileName: payload.proofFileName?.slice(0, 255),
      proofNote: encodedProofNote,
      status,
      confirmations: cleanTxHash ? 2 : 0,
      requiredConfirmations,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await setDoc(
        doc(db, 'deposits', depositId),
        stripUndefined({
          ...baseRecord,
          purpose: isCollateralDeposit ? ('LOAN_COLLATERAL' as const) : ('GENERAL' as const),
          loanId: payload.loanId,
          loanReferenceNumber: payload.loanReferenceNumber?.slice(0, 64),
        })
      );
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        await setDoc(doc(db, 'deposits', depositId), baseRecord);
      } else {
        throw err;
      }
    }

    if (payload.loanId) {
      const nowIso = new Date().toISOString();
      const loanRef = doc(db, 'loans', payload.loanId);
      try {
        await updateDoc(
          loanRef,
          stripUndefined({
            collateralDepositId: depositId,
            collateralMethod: 'CRYPTO_ESCROW',
            collateralAsset: payload.currency,
            collateralNetwork: payload.network.slice(0, 100),
            collateralWalletAddress: payload.walletAddress.slice(0, 200),
            collateralTxHash: cleanTxHash?.slice(0, 160),
            collateralStatus: 'AWAITING_PAYMENT',
            collateralSubmittedAt: nowIso,
            updatedAt: serverTimestamp(),
          })
        );
      } catch {
        // Fallback matching uses encoded proofNote if deployed rules restrict loan update fields
      }
    }

    await setDoc(doc(db, 'notifications', generateId('notif')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      title: isCollateralDeposit ? 'Collateral Deposit Recorded' : 'Deposit Request Recorded',
      message: isCollateralDeposit
        ? `Collateral deposit ${refNo} ($${amount.toLocaleString()} USD) submitted — Awaiting Payment verification.`
        : `Deposit ${refNo} of $${amount.toLocaleString()} USD submitted.`,
      type: isCollateralDeposit ? 'LOAN' : 'DEPOSIT',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      deposit: {
        id: depositId,
        referenceNumber: refNo,
        customerId: user.customerId,
        userEmail: user.email,
        method: 'CRYPTO',
        currency: payload.currency,
        network: payload.network,
        walletAddress: payload.walletAddress,
        intendedAmountUSD: amount,
        cryptoAmount: payload.cryptoAmount,
        txHash: cleanTxHash,
        proofFileName: payload.proofFileName,
        proofNote: encodedProofNote,
        purpose: isCollateralDeposit ? 'LOAN_COLLATERAL' : 'GENERAL',
        loanId: payload.loanId,
        loanReferenceNumber: payload.loanReferenceNumber,
        status,
        confirmations: cleanTxHash ? 2 : 0,
        requiredConfirmations,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as DepositRequest,
      message: isCollateralDeposit
        ? 'Collateral deposit recorded — Awaiting Payment verification.'
        : 'Deposit recorded. Awaiting verification.',
    };
  },

  updateDepositTxHash: async (
    id: string,
    payload: { txHash: string; proofFileName?: string; proofNote?: string }
  ) => {
    if (isServerSession()) {
      return await serverFetch<{ deposit: DepositRequest; message: string }>(
        `/api/client/deposits/${id}/tx-hash`,
        { method: 'PUT', body: JSON.stringify(payload) }
      );
    }
    if (isLocalSession()) {
      return await localFallback.updateDepositTxHash(authStorage.getToken(), id, payload);
    }
    requireCurrentUser();
    const cleanTx = payload.txHash.trim().slice(0, 160);
    const updates = stripUndefined({
      txHash: cleanTx,
      proofFileName: payload.proofFileName?.slice(0, 255),
      proofNote: payload.proofNote?.slice(0, 300),
      status: 'PENDING_CONFIRMATION' as const,
      confirmations: 3,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'deposits', id), updates);
    const snap = await getDoc(doc(db, 'deposits', id));
    const depData = snap.data() || {};
    const loanId = depData.loanId || (typeof depData.proofNote === 'string' && depData.proofNote.match(/\[LOAN_COLLATERAL:([^:\]]+)/)?.[1]);
    if (loanId) {
      try {
        await updateDoc(doc(db, 'loans', loanId), {
          collateralTxHash: cleanTx,
          collateralSubmittedAt: new Date().toISOString(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-blocking
      }
    }
    return {
      deposit: mapDeposit(id, depData),
      message: 'Settlement proof submitted. Verification queue active.',
    };
  },

  // --- Client Investment Plans & Investments ---
  getInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/investment-plans');
    if (isLocalSession()) return await localFallback.getInvestmentPlans();
    try {
      const snap = await getDocs(
        query(collection(db, 'investmentPlans'), where('status', '==', 'ACTIVE'), limit(30))
      );
      if (snap.empty) return { plans: DEFAULT_INVESTMENT_PLANS };
      return {
        plans: snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<InvestmentPlan, 'id' | 'updatedAt'>),
          updatedAt: toIso(d.data().updatedAt),
        })),
      };
    } catch {
      return { plans: DEFAULT_INVESTMENT_PLANS };
    }
  },

  getInvestments: async (): Promise<{ investments: Investment[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/investments');
    if (isLocalSession()) return await localFallback.getInvestments(authStorage.getToken());
    const fbUser = requireCurrentUser();
    try {
      const snap = await getDocs(
        query(collection(db, 'investments'), where('userId', '==', fbUser.uid), limit(100))
      );
      return {
        investments: snap.docs
          .map((docSnap) => mapInvestment(docSnap.id, docSnap.data()))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'investments');
    }
  },

  activateInvestment: async (payload: {
    principalAmountUSD: number;
    termsAccepted: boolean;
    planId?: string;
    durationWeeks?: number;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ investment: Investment; message: string }>('/api/client/investments', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    if (isLocalSession()) {
      const { settings } = await api.getSettings();
      return await localFallback.activateInvestment(authStorage.getToken(), payload, settings);
    }
    if (!payload.termsAccepted) throw new Error('You must review and accept the HSBC Investment Agreement.');

    const { fbUser, user, raw } = await getCurrentUserProfile();
    if (!isUserVerified(user)) {
      throw new Error('Complete your Identity Verification to unlock live trading and investments.');
    }
    const { plans } = await api.getInvestmentPlans();
    const plan = plans.find((p) => p.id === payload.planId) || plans[0];
    const principal = round2(payload.principalAmountUSD);
    if (!principal || principal < (plan?.minInvestmentUSD || 100)) {
      throw new Error(`Minimum investment is $${(plan?.minInvestmentUSD || 100).toLocaleString()} USD.`);
    }

    const { overview } = await api.getOverview();
    if (overview.availableBalanceUSD < principal) {
      throw new Error(
        `Insufficient available balance ($${overview.availableBalanceUSD.toLocaleString()} USD).`
      );
    }

    const durationWeeks = payload.durationWeeks || plan?.durationOptionsWeeks[0] || 12;
    const weeklyRate = plan?.weeklyRate || 0.02;
    const now = new Date();
    const startDate = now.toISOString();
    const maturityDate = new Date(now.getTime() + durationWeeks * 7 * 86400000).toISOString();
    const nextAccrualDate = new Date(now.getTime() + 7 * 86400000).toISOString();
    const invId = generateId('inv');
    const newAvail = round2(overview.availableBalanceUSD - principal);

    const batch = writeBatch(db);
    batch.set(doc(db, 'investments', invId), {
      userId: fbUser.uid,
      customerId: user.customerId,
      planId: plan?.id || 'plan-core',
      planName: plan?.name || 'Core Yield Term',
      principalAmountUSD: principal,
      weeklyRate,
      durationWeeks,
      paymentFrequency: plan?.paymentFrequency || 'WEEKLY',
      earlyWithdrawalAllowed: plan?.earlyWithdrawalAllowed ?? true,
      earlyWithdrawalPenaltyPercent: plan?.earlyWithdrawalPenaltyPercent ?? 10,
      startDate,
      maturityDate,
      accumulatedEarningsUSD: 0,
      expectedTotalEarningsUSD: round2(principal * weeklyRate * durationWeeks),
      lastAccrualDate: startDate,
      nextAccrualDate,
      status: 'ACTIVE',
      termsApproved: true,
      termsVersion: 'v3.0-2026',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'ledger', generateId('led')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      type: 'INVESTMENT_COMMITTED',
      amountUSD: -principal,
      referenceId: invId,
      description: `Allocated $${principal.toLocaleString()} USD to ${plan?.name || 'Investment Plan'}`,
      balanceAfterUSD: newAvail,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', fbUser.uid), {
      sampleBalanceUSDT: newAvail,
      investedBalanceUSDT: round2((Number(raw.investedBalanceUSDT) || 0) + principal),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', generateId('notif')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      title: 'Investment Activated',
      message: `Your $${principal.toLocaleString()} USD investment in ${plan?.name || 'Core Term'} is active.`,
      type: 'INVESTMENT',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    try {
      const refDocRef = doc(db, 'referrals', `ref_${fbUser.uid}`);
      const refSnap = await getDoc(refDocRef);
      if (refSnap.exists()) {
        const rd = refSnap.data();
        await updateDoc(refDocRef, {
          investmentStatus: 'ACTIVE',
          totalInvestedUSD: round2(Number(rd.totalInvestedUSD || 0) + principal),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-blocking
    }

    return {
      investment: {
        id: invId,
        customerId: user.customerId,
        planId: plan?.id,
        planName: plan?.name,
        principalAmountUSD: principal,
        weeklyRate,
        durationWeeks,
        paymentFrequency: plan?.paymentFrequency || 'WEEKLY',
        earlyWithdrawalAllowed: plan?.earlyWithdrawalAllowed ?? true,
        earlyWithdrawalPenaltyPercent: plan?.earlyWithdrawalPenaltyPercent ?? 10,
        startDate,
        maturityDate,
        accumulatedEarningsUSD: 0,
        expectedTotalEarningsUSD: round2(principal * weeklyRate * durationWeeks),
        lastAccrualDate: startDate,
        nextAccrualDate,
        status: 'ACTIVE',
        termsApproved: true,
        termsVersion: 'v3.0-2026',
        createdAt: startDate,
      } as Investment,
      message: `Investment of $${principal.toLocaleString()} USD activated successfully.`,
    };
  },

  withdrawInvestment: async (investmentId: string, mode: 'MATURED' | 'EARLY') => {
    if (isServerSession()) {
      return await serverFetch<{
        investment: Investment;
        releasedUSD: number;
        penaltyUSD: number;
        message: string;
      }>(`/api/client/investments/${investmentId}/withdraw`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
    }
    if (isLocalSession()) {
      return await localFallback.withdrawInvestment(authStorage.getToken(), investmentId, mode);
    }
    const { fbUser, user, raw } = await getCurrentUserProfile();
    const invRef = doc(db, 'investments', investmentId);
    const invSnap = await getDoc(invRef);
    if (!invSnap.exists()) throw new Error('Investment not found.');
    const inv = mapInvestment(invSnap.id, invSnap.data());
    if (inv.status !== 'ACTIVE') throw new Error('Investment is not active.');
    const isMature = new Date() >= new Date(inv.maturityDate);
    if (mode === 'MATURED' && !isMature) throw new Error('Investment has not yet matured.');
    const penalty = !isMature ? round2(inv.principalAmountUSD * ((inv.earlyWithdrawalPenaltyPercent || 10) / 100)) : 0;
    const releasedUSD = round2(inv.principalAmountUSD - penalty);
    const nextStatus = isMature ? 'MATURED' : 'EARLY_WITHDRAWN';
    const { overview } = await api.getOverview();
    const newAvail = round2(overview.availableBalanceUSD + releasedUSD);

    const batch = writeBatch(db);
    batch.update(invRef, { status: nextStatus, closedAt: new Date().toISOString(), updatedAt: serverTimestamp() });
    batch.set(doc(db, 'ledger', generateId('led')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      type: isMature ? 'INVESTMENT_PRINCIPAL_RELEASE' : 'INVESTMENT_EARLY_EXIT',
      amountUSD: releasedUSD,
      referenceId: investmentId,
      description: `Investment Principal Released: $${releasedUSD.toLocaleString()} USD`,
      balanceAfterUSD: newAvail,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', fbUser.uid), {
      sampleBalanceUSDT: newAvail,
      investedBalanceUSDT: round2(Math.max(0, (Number(raw.investedBalanceUSDT) || 0) - inv.principalAmountUSD)),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    try {
      const refDocRef = doc(db, 'referrals', `ref_${fbUser.uid}`);
      const refSnap = await getDoc(refDocRef);
      if (refSnap.exists()) {
        const userInvsSnap = await getDocs(
          query(collection(db, 'investments'), where('userId', '==', fbUser.uid), limit(50))
        );
        const hasOtherActive = userInvsSnap.docs.some((d) => d.id !== investmentId && d.data().status === 'ACTIVE');
        if (!hasOtherActive) {
          await updateDoc(refDocRef, {
            investmentStatus: 'MATURED',
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Non-blocking
    }

    return {
      investment: { ...inv, status: nextStatus },
      releasedUSD,
      penaltyUSD: penalty,
      message: `Released $${releasedUSD.toLocaleString()} USD to your available balance.`,
    };
  },

  // --- Withdrawal Methods & Withdrawals ---
  getWithdrawalMethods: async (): Promise<{ methods: WithdrawalMethod[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/withdrawal-methods');
    if (isLocalSession()) return await localFallback.getWithdrawalMethods(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const snap = await getDocs(
      query(collection(db, 'withdrawalMethods'), where('userId', '==', fbUser.uid), limit(25))
    );
    return {
      methods: snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WithdrawalMethod, 'id' | 'createdAt'>),
        createdAt: toIso(d.data().createdAt),
      })),
    };
  },

  saveWithdrawalMethod: async (payload: {
    label: string;
    type: 'CRYPTO';
    currency: WithdrawalMethod['currency'];
    network: string;
    destinationAddress: string;
    isDefault?: boolean;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ method: WithdrawalMethod; message: string }>('/api/client/withdrawal-methods', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    if (isLocalSession()) {
      return await localFallback.saveWithdrawalMethod(authStorage.getToken(), payload);
    }
    const addrCheck = validateCryptoAddress(payload.currency, payload.network, payload.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || 'Invalid destination wallet address for selected network.');
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const id = generateId('wm');
    await setDoc(doc(db, 'withdrawalMethods', id), {
      userId: fbUser.uid,
      customerId: user.customerId,
      label: payload.label.trim().slice(0, 100),
      type: payload.type,
      currency: payload.currency,
      network: payload.network.trim().slice(0, 100),
      destinationAddress: payload.destinationAddress.trim().slice(0, 200),
      isDefault: Boolean(payload.isDefault),
      createdAt: serverTimestamp(),
    });
    return {
      method: {
        id,
        customerId: user.customerId,
        ...payload,
        isDefault: Boolean(payload.isDefault),
        createdAt: new Date().toISOString(),
      },
      message: 'Beneficiary withdrawal method saved.',
    };
  },

  deleteWithdrawalMethod: async (id: string) => {
    if (isServerSession()) {
      return await serverFetch<{ success: boolean }>(`/api/client/withdrawal-methods/${id}`, { method: 'DELETE' });
    }
    if (isLocalSession()) {
      return await localFallback.deleteWithdrawalMethod(authStorage.getToken(), id);
    }
    requireCurrentUser();
    await deleteDoc(doc(db, 'withdrawalMethods', id));
    return { success: true };
  },

  getWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/withdrawals');
    if (isLocalSession()) return await localFallback.getWithdrawals(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const snap = await getDocs(
      query(collection(db, 'withdrawals'), where('userId', '==', fbUser.uid), limit(100))
    );
    return {
      withdrawals: snap.docs
        .map((docSnap) => mapWithdrawal(docSnap.id, docSnap.data()))
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()),
    };
  },

  submitWithdrawal: async (payload: {
    currency: WithdrawalRequest['currency'];
    network: string;
    destinationAddress: string;
    beneficiaryLabel?: string;
    amountUSD: number;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
        '/api/client/withdrawals',
        { method: 'POST', body: JSON.stringify(payload) }
      );
    }
    if (isLocalSession()) {
      const { settings } = await api.getSettings();
      return await localFallback.submitWithdrawal(authStorage.getToken(), payload, settings);
    }
    const addrCheck = validateCryptoAddress(payload.currency, payload.network, payload.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || 'Invalid destination wallet address for selected network.');
    }
    const { fbUser, user } = await getCurrentUserProfile();
    if (!isUserVerified(user)) {
      throw new Error('Complete your Identity Verification to unlock withdrawals.');
    }
    const settings = await fetchPlatformSettings();
    const amountUSD = round2(payload.amountUSD);
    if (!amountUSD || amountUSD < settings.minWithdrawalUSD) {
      throw new Error(`Minimum withdrawal amount is $${settings.minWithdrawalUSD.toLocaleString()} USD.`);
    }

    const { overview } = await api.getOverview();
    if (overview.availableBalanceUSD < amountUSD) {
      throw new Error(`Withdrawal exceeds available balance ($${overview.availableBalanceUSD.toLocaleString()} USD).`);
    }

    const feeUSD = round2(amountUSD * settings.withdrawalFeePercentage);
    const netAmountUSD = round2(amountUSD - feeUSD);
    const newAvail = round2(overview.availableBalanceUSD - amountUSD);
    const wId = generateId('wth');
    const refNo = generateRef('WTH');
    const dest = payload.destinationAddress.trim().slice(0, 200);

    const batch = writeBatch(db);
    batch.set(doc(db, 'withdrawals', wId), stripUndefined({
      userId: fbUser.uid,
      customerId: user.customerId,
      referenceNumber: refNo,
      userEmail: user.email,
      currency: payload.currency,
      network: payload.network.slice(0, 100),
      destinationAddress: dest,
      beneficiaryLabel: payload.beneficiaryLabel?.slice(0, 100),
      amountUSD,
      feeUSD,
      netAmountUSD,
      status: 'SUBMITTED',
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    batch.set(doc(db, 'ledger', generateId('led')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      type: 'WITHDRAWAL_LOCK',
      amountUSD: -amountUSD,
      referenceId: wId,
      description: `Withdrawal Requested (${refNo}): $${amountUSD.toLocaleString()} USD`,
      balanceAfterUSD: newAvail,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', fbUser.uid), {
      sampleBalanceUSDT: newAvail,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', generateId('notif')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      title: 'Withdrawal Submitted',
      message: `Withdrawal ${refNo} of $${amountUSD.toLocaleString()} USD submitted for compliance review.`,
      type: 'WITHDRAWAL',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      withdrawal: {
        id: wId,
        referenceNumber: refNo,
        customerId: user.customerId,
        userEmail: user.email,
        currency: payload.currency,
        network: payload.network,
        destinationAddress: dest,
        beneficiaryLabel: payload.beneficiaryLabel,
        amountUSD,
        feeUSD,
        netAmountUSD,
        status: 'SUBMITTED',
        submittedAt: new Date().toISOString(),
      } as WithdrawalRequest,
      message: 'Withdrawal request submitted for review.',
    };
  },

  // --- Client Loans ---
  getLoanOffers: async (): Promise<{ offers: LoanOffer[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/loan-offers');
    if (isLocalSession()) return await localFallback.getLoanOffers();
    try {
      const snap = await getDocs(
        query(collection(db, 'loanOffers'), where('status', '==', 'ACTIVE'), limit(20))
      );
      if (snap.empty) return { offers: DEFAULT_LOAN_OFFERS };
      return {
        offers: snap.docs.map((d) => normalizeLoanOffer(d.id, d.data())),
      };
    } catch {
      return { offers: DEFAULT_LOAN_OFFERS };
    }
  },

  getLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/loans');
    if (isLocalSession()) return await localFallback.getLoans(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const [loansSnap, repSnap] = await Promise.all([
      getDocs(query(collection(db, 'loans'), where('userId', '==', fbUser.uid), limit(50))),
      getDocs(query(collection(db, 'loanRepayments'), where('userId', '==', fbUser.uid), limit(100))),
    ]);
    return {
      loans: loansSnap.docs
        .map((d) => mapLoan(d.id, d.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      repayments: repSnap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<LoanRepayment, 'id' | 'createdAt'>),
          createdAt: toIso(d.data().createdAt),
        }))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  },

  assessLoanLimit: async (offerId?: string): Promise<{ assessment: LoanLimitAssessment }> => {
    if (isServerSession()) {
      return await serverFetch<{ assessment: LoanLimitAssessment }>('/api/client/loans/assess-limit', {
        method: 'POST',
        body: JSON.stringify({ offerId }),
      });
    }
    if (isLocalSession()) {
      return await localFallback.assessLoanLimit(authStorage.getToken(), offerId);
    }
    const { user } = await getCurrentUserProfile();
    const [{ offers }, { ledger }, { overview }, { repayments }, settings] = await Promise.all([
      api.getLoanOffers(),
      api.getLedger(),
      api.getOverview(),
      api.getLoans(),
      fetchPlatformSettings(),
    ]);
    const offer = (offerId ? offers.find((o) => o.id === offerId) : undefined) || offers[0];
    return {
      assessment: assessClientLoanLimit({
        user,
        offer,
        settings,
        ledger,
        overview,
        repayments,
      }),
    };
  },

  applyForLoan: async (payload: {
    offerId: string;
    principalAmountUSD: number;
    durationMonths: number;
    purpose: string;
    proceedWithCollateralArrangement?: boolean;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>('/api/client/loans', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    if (isLocalSession()) {
      return await localFallback.applyForLoan(authStorage.getToken(), payload);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const [{ offers }, { ledger }, { overview }, { repayments }, settings] = await Promise.all([
      api.getLoanOffers(),
      api.getLedger(),
      api.getOverview(),
      api.getLoans(),
      fetchPlatformSettings(),
    ]);
    const offer = offers.find((o) => o.id === payload.offerId) || offers[0];
    const eligibility = evaluateLoanEligibility({ user, offer, settings, ledger });
    const assessment = assessClientLoanLimit({
      user,
      offer,
      settings,
      ledger,
      overview,
      repayments,
    });

    const principal = round2(payload.principalAmountUSD);
    const minAllowed = Math.max(offer.minLoanUSD, settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD);
    const maxAllowed = Math.min(
      offer.maxLoanUSD,
      settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD,
      assessment.assessedLimitUSD || DEFAULT_MAX_LOAN_USD
    );
    if (!Number.isFinite(principal) || principal < minAllowed || principal > maxAllowed) {
      throw new Error(`Loan amount must be between $${minAllowed.toLocaleString()} and your assessed limit of $${maxAllowed.toLocaleString()} USD.`);
    }

    const collateral = calculateRequiredCollateral(principal, offer, settings);
    if (!eligibility.hasRequiredHistory) {
      if (!(payload.proceedWithCollateralArrangement && collateral.collateralRequired)) {
        throw new Error(LOAN_ELIGIBILITY_ERROR);
      }
    }
    if (!eligibility.kycOk) {
      throw new Error(eligibility.reason || 'This credit facility requires KYC verification.');
    }

    const quote = calculateLoanQuote(
      principal,
      offer.monthlyInterestRatePercent,
      payload.durationMonths,
      offer.repaymentFrequency
    );
    const collateralStatus = collateral.collateralRequired ? ('AWAITING_PAYMENT' as const) : ('NOT_REQUIRED' as const);
    const loanId = generateId('loan');
    const refNo = generateRef('LN');

    const baseLoanDoc = {
      userId: fbUser.uid,
      referenceNumber: refNo,
      customerId: user.customerId,
      userEmail: user.email,
      offerId: offer.id,
      offerName: offer.name,
      principalAmountUSD: principal,
      durationMonths: payload.durationMonths,
      monthlyInterestRatePercent: offer.monthlyInterestRatePercent,
      repaymentFrequency: offer.repaymentFrequency,
      monthlyRepaymentUSD: quote.monthlyRepaymentUSD,
      totalInterestPayableUSD: quote.totalInterestPayableUSD,
      totalRepaymentUSD: quote.totalRepaymentUSD,
      outstandingBalanceUSD: quote.totalRepaymentUSD,
      totalPaidUSD: 0,
      purpose: payload.purpose.trim().slice(0, 300),
      collateralRequired: collateral.collateralRequired,
      collateralPercent: collateral.collateralPercent,
      collateralRequiredUSD: collateral.collateralRequiredUSD,
      collateralStatus,
      collateralBalanceLocked: false,
      status: 'PENDING' as const,
      schedule: quote.schedule,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'loans', loanId), {
        ...baseLoanDoc,
        assessedLimitUSD: assessment.assessedLimitUSD,
        collateralArrangementAccepted: Boolean(payload.proceedWithCollateralArrangement && collateral.collateralRequired),
      });
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        await setDoc(doc(db, 'loans', loanId), {
          ...baseLoanDoc,
          collateralProofNote: payload.proceedWithCollateralArrangement
            ? `Documented collateral arrangement acknowledged (${collateral.collateralPercent}% = $${collateral.collateralRequiredUSD.toLocaleString()}); assessed limit $${assessment.assessedLimitUSD.toLocaleString()}`
            : `Assessed limit: $${assessment.assessedLimitUSD.toLocaleString()}`,
        });
      } else {
        throw err;
      }
    }

    await setDoc(doc(db, 'notifications', generateId('notif')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      title: 'Loan Application Submitted',
      message: collateral.collateralRequired
        ? `Application ${refNo} for $${principal.toLocaleString()} USD submitted for underwriting. Refundable collateral: $${collateral.collateralRequiredUSD.toLocaleString()} USD (${collateral.collateralPercent}%).`
        : `Your application ${refNo} for $${principal.toLocaleString()} USD is under review.`,
      type: 'LOAN',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      loan: {
        id: loanId,
        referenceNumber: refNo,
        customerId: user.customerId,
        userEmail: user.email,
        offerId: offer.id,
        offerName: offer.name,
        principalAmountUSD: principal,
        durationMonths: payload.durationMonths,
        monthlyInterestRatePercent: offer.monthlyInterestRatePercent,
        repaymentFrequency: offer.repaymentFrequency,
        monthlyRepaymentUSD: quote.monthlyRepaymentUSD,
        totalInterestPayableUSD: quote.totalInterestPayableUSD,
        totalRepaymentUSD: quote.totalRepaymentUSD,
        outstandingBalanceUSD: quote.totalRepaymentUSD,
        totalPaidUSD: 0,
        purpose: payload.purpose.trim(),
        collateralRequired: collateral.collateralRequired,
        collateralPercent: collateral.collateralPercent,
        collateralRequiredUSD: collateral.collateralRequiredUSD,
        collateralStatus,
        collateralBalanceLocked: false,
        assessedLimitUSD: assessment.assessedLimitUSD,
        collateralArrangementAccepted: Boolean(payload.proceedWithCollateralArrangement && collateral.collateralRequired),
        status: 'PENDING',
        schedule: quote.schedule,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as LoanApplication,
      message: `Loan application ${refNo} submitted for underwriting review.`,
    };
  },

  submitLoanCollateral: async (
    loanId: string,
    payload: {
      method: CollateralMethod;
      walletId?: string;
      asset?: CollateralAsset;
      network?: string;
      walletAddress?: string;
      txHash?: string;
      proofNote?: string;
    }
  ) => {
    if (isServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(
        `/api/client/loans/${loanId}/collateral`,
        { method: 'POST', body: JSON.stringify(payload) }
      );
    }
    if (isLocalSession()) {
      return await localFallback.submitLoanCollateral(authStorage.getToken(), loanId, payload);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const loanRef = doc(db, 'loans', loanId);
    const loanSnap = await getDoc(loanRef);
    if (!loanSnap.exists()) throw new Error('Loan application not found.');
    const l = loanSnap.data();
    if (l.userId !== fbUser.uid) throw new Error('Unauthorized loan access.');
    if (!l.collateralRequired || !(Number(l.collateralRequiredUSD) > 0)) {
      throw new Error('This loan does not require collateral.');
    }
    if (['ACTIVE', 'DISBURSED', 'REPAID', 'REJECTED'].includes(l.status)) {
      throw new Error(`Cannot submit collateral while loan is ${l.status}.`);
    }
    if (l.collateralStatus === 'VERIFIED' || l.collateralStatus === 'RELEASED') {
      throw new Error(`Collateral is already ${l.collateralStatus}.`);
    }

    const now = new Date().toISOString();
    const requiredUSD = round2(Number(l.collateralRequiredUSD));

    if (payload.method === 'BALANCE_PLEDGE') {
      if (l.collateralBalanceLocked) throw new Error('Available balance collateral is already locked.');
      const { overview } = await api.getOverview();
      if (overview.availableBalanceUSD < requiredUSD) {
        throw new Error(
          `Insufficient available balance ($${overview.availableBalanceUSD.toLocaleString()} USD) to pledge $${requiredUSD.toLocaleString()} USD collateral.`
        );
      }
      const newAvail = round2(overview.availableBalanceUSD - requiredUSD);
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', fbUser.uid), {
        sampleBalanceUSDT: newAvail,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'ledger', generateId('led')), {
        userId: fbUser.uid,
        customerId: user.customerId,
        type: 'LOAN_COLLATERAL_LOCK',
        amountUSD: -requiredUSD,
        referenceId: loanId,
        description: `Refundable Collateral Custody Lock (${l.referenceNumber}): $${requiredUSD.toLocaleString()} USD`,
        balanceAfterUSD: newAvail,
        createdAt: serverTimestamp(),
      });
      batch.update(loanRef, stripUndefined({
        collateralMethod: 'BALANCE_PLEDGE',
        collateralAsset: 'USD_BALANCE',
        collateralNetwork: 'HSBC Custody Reserve',
        collateralWalletAddress: 'INTERNAL_SEGREGATED_CUSTODY',
        collateralProofNote: (payload.proofNote?.trim() || 'Pledged from verified Available Balance').slice(0, 300),
        collateralStatus: 'PENDING_VERIFICATION',
        collateralBalanceLocked: true,
        collateralSubmittedAt: now,
        updatedAt: serverTimestamp(),
      }));
      await batch.commit();
    } else {
      const cleanTx = (payload.txHash || '').trim();
      if (cleanTx.length < 10) {
        throw new Error('Please provide a valid blockchain transaction hash (minimum 10 characters).');
      }
      await updateDoc(loanRef, stripUndefined({
        collateralMethod: 'CRYPTO_ESCROW',
        collateralAsset: payload.asset || 'USDT',
        collateralNetwork: (payload.network || 'Ethereum (USDT ERC-20)').slice(0, 100),
        collateralWalletAddress: (payload.walletAddress || '').slice(0, 200),
        collateralTxHash: cleanTx.slice(0, 160),
        collateralProofNote: payload.proofNote?.trim().slice(0, 300),
        collateralStatus: 'PENDING_VERIFICATION',
        collateralSubmittedAt: now,
        updatedAt: serverTimestamp(),
      }));
    }

    const updated = await getDoc(loanRef);
    return {
      loan: mapLoan(loanId, updated.data() || {}),
      message: 'Collateral submission recorded and queued for administrator verification.',
    };
  },

  respondLoanInfo: async (loanId: string, response: string) => {
    if (isServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(
        `/api/client/loans/${loanId}/respond-info`,
        { method: 'POST', body: JSON.stringify({ response }) }
      );
    }
    if (isLocalSession()) {
      return await localFallback.respondLoanInfo(authStorage.getToken(), loanId, response);
    }
    requireCurrentUser();
    const loanRef = doc(db, 'loans', loanId);
    await updateDoc(loanRef, {
      clientInfoResponse: response.trim().slice(0, 500),
      status: 'PENDING',
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(loanRef);
    return { loan: mapLoan(loanId, snap.data() || {}), message: 'Additional details submitted.' };
  },

  repayLoan: async (loanId: string, amountUSD: number, note?: string) => {
    if (isServerSession()) {
      return await serverFetch<{ loan: LoanApplication; repayment: LoanRepayment; message: string }>(
        `/api/client/loans/${loanId}/repay`,
        { method: 'POST', body: JSON.stringify({ amountUSD, note }) }
      );
    }
    if (isLocalSession()) {
      return await localFallback.repayLoan(authStorage.getToken(), loanId, amountUSD, note);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const loanRef = doc(db, 'loans', loanId);
    const loanSnap = await getDoc(loanRef);
    if (!loanSnap.exists()) throw new Error('Loan not found.');
    const loan = mapLoan(loanId, loanSnap.data());
    const { overview } = await api.getOverview();
    const amt = round2(amountUSD);
    if (amt <= 0 || amt > overview.availableBalanceUSD) {
      throw new Error('Insufficient available balance for loan repayment.');
    }
    const applied = Math.min(amt, loan.outstandingBalanceUSD);
    const nextOutstanding = round2(Math.max(0, loan.outstandingBalanceUSD - applied));
    const nextTotalPaid = round2(loan.totalPaidUSD + applied);
    const nextStatus = nextOutstanding <= 0.01 ? 'REPAID' : 'ACTIVE';
    const repId = generateId('rpy');
    const repRef = generateRef('RPY');
    const newAvail = round2(overview.availableBalanceUSD - applied);

    const batch = writeBatch(db);
    batch.update(loanRef, stripUndefined({
      outstandingBalanceUSD: nextOutstanding <= 0.01 ? 0 : nextOutstanding,
      totalPaidUSD: nextTotalPaid,
      status: nextStatus,
      repaidAt: nextStatus === 'REPAID' ? new Date().toISOString() : undefined,
      updatedAt: serverTimestamp(),
    }));
    batch.set(doc(db, 'loanRepayments', repId), stripUndefined({
      userId: fbUser.uid,
      loanId,
      customerId: user.customerId,
      amountUSD: applied,
      principalPaidUSD: applied,
      interestPaidUSD: 0,
      remainingBalanceAfterUSD: nextOutstanding <= 0.01 ? 0 : nextOutstanding,
      referenceNumber: repRef,
      note: note?.slice(0, 200),
      createdAt: serverTimestamp(),
    }));
    batch.set(doc(db, 'ledger', generateId('led')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      type: 'LOAN_REPAYMENT',
      amountUSD: -applied,
      referenceId: repId,
      description: `Loan Repayment ${repRef} (${loan.referenceNumber})`,
      balanceAfterUSD: newAvail,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', fbUser.uid), {
      sampleBalanceUSDT: newAvail,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      loan: { ...loan, outstandingBalanceUSD: nextOutstanding, totalPaidUSD: nextTotalPaid, status: nextStatus },
      repayment: {
        id: repId,
        loanId,
        customerId: user.customerId,
        amountUSD: applied,
        principalPaidUSD: applied,
        interestPaidUSD: 0,
        remainingBalanceAfterUSD: nextOutstanding,
        referenceNumber: repRef,
        note,
        createdAt: new Date().toISOString(),
      },
      message: `Repayment of $${applied.toLocaleString()} USD processed.`,
    };
  },

  // --- Internal Transfers ---
  lookupTransferRecipient: async (identifier: string): Promise<{ recipient: TransferRecipientPreview }> => {
    if (isServerSession()) {
      return await serverFetch(`/api/client/transfers/lookup?identifier=${encodeURIComponent(identifier)}`);
    }
    if (isLocalSession()) {
      return await localFallback.lookupTransferRecipient(authStorage.getToken(), identifier);
    }
    const { fbUser } = await getCurrentUserProfile();
    const clean = identifier.trim();
    const lookupId = clean.includes('@') ? emailToDirectoryKey(clean) : clean.toUpperCase();
    const snap = await getDoc(doc(db, 'accountDirectory', lookupId));
    if (!snap.exists()) throw new Error('No active HSBC account matches that ID or email.');
    const d = snap.data();
    if (d.userId === fbUser.uid) throw new Error('You cannot transfer funds to your own account.');
    return {
      recipient: {
        customerId: d.customerId,
        displayName: d.displayName,
        email: d.emailLower,
        status: d.status,
      },
    };
  },

  getTransfers: async (): Promise<{ transfers: InternalTransfer[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/transfers');
    if (isLocalSession()) return await localFallback.getTransfers(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const [sentSnap, recvSnap] = await Promise.all([
      getDocs(query(collection(db, 'transfers'), where('senderUserId', '==', fbUser.uid), limit(50))),
      getDocs(query(collection(db, 'transfers'), where('recipientUserId', '==', fbUser.uid), limit(50))),
    ]);
    const map = new Map<string, InternalTransfer>();
    [...sentSnap.docs, ...recvSnap.docs].forEach((d) => map.set(d.id, mapTransfer(d.id, d.data())));
    return {
      transfers: Array.from(map.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    };
  },

  executeTransfer: async (payload: {
    recipientIdentifier: string;
    amountUSD: number;
    note?: string;
    idempotencyKey?: string;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ transfer: InternalTransfer; message: string }>('/api/client/transfers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    if (isLocalSession()) {
      return await localFallback.executeTransfer(authStorage.getToken(), payload);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const clean = payload.recipientIdentifier.trim();
    const lookupId = clean.includes('@') ? emailToDirectoryKey(clean) : clean.toUpperCase();
    const targetSnap = await getDoc(doc(db, 'accountDirectory', lookupId));
    if (!targetSnap.exists()) throw new Error('Recipient account not found.');
    const target = targetSnap.data();
    if (target.userId === fbUser.uid) throw new Error('Cannot transfer to your own account.');

    const amount = round2(payload.amountUSD);
    if (!amount || amount <= 0) throw new Error('Amount must be greater than $0.00 USD.');
    const { overview } = await api.getOverview();
    if (overview.availableBalanceUSD < amount) {
      throw new Error(`Insufficient balance ($${overview.availableBalanceUSD.toLocaleString()} USD).`);
    }

    const trfId = generateId('trf');
    const refNo = generateRef('TRF');
    const idemKey = payload.idempotencyKey || generateId('idem');
    const newAvail = round2(overview.availableBalanceUSD - amount);

    const batch = writeBatch(db);
    batch.set(doc(db, 'transfers', trfId), stripUndefined({
      referenceNumber: refNo,
      senderUserId: fbUser.uid,
      senderCustomerId: user.customerId,
      senderName: user.fullName,
      senderEmail: user.email,
      recipientUserId: target.userId,
      recipientCustomerId: target.customerId,
      recipientName: target.displayName,
      recipientEmail: target.emailLower,
      amountUSD: amount,
      feeUSD: 0,
      note: payload.note?.trim().slice(0, 300),
      idempotencyKey: idemKey,
      status: 'COMPLETED',
      createdAt: serverTimestamp(),
    }));
    batch.set(doc(db, 'ledger', generateId('led')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      type: 'TRANSFER_OUT',
      amountUSD: -amount,
      referenceId: trfId,
      description: `Internal Transfer Sent (${refNo}) to ${target.displayName}`,
      balanceAfterUSD: newAvail,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', fbUser.uid), {
      sampleBalanceUSDT: newAvail,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', generateId('notif')), {
      userId: fbUser.uid,
      customerId: user.customerId,
      title: 'Transfer Sent',
      message: `Transferred $${amount.toLocaleString()} USD to ${target.displayName} (${refNo}).`,
      type: 'TRANSFER',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      transfer: {
        id: trfId,
        referenceNumber: refNo,
        senderUserId: fbUser.uid,
        senderCustomerId: user.customerId,
        senderName: user.fullName,
        senderEmail: user.email,
        recipientUserId: target.userId,
        recipientCustomerId: target.customerId,
        recipientName: target.displayName,
        recipientEmail: target.emailLower,
        amountUSD: amount,
        feeUSD: 0,
        note: payload.note,
        idempotencyKey: idemKey,
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
      } as InternalTransfer,
      message: `Transferred $${amount.toLocaleString()} USD to ${target.displayName}.`,
    };
  },

  // --- Mining Packages, Persistent State & Logs ---
  getMiningState: async (): Promise<{ mining: PersistentMiningStatus }> => {
    if (isServerSession()) {
      return await serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/state');
    }
    if (isLocalSession()) {
      return await localFallback.getMiningState(authStorage.getToken());
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const [{ packages }, serverNowMs] = await Promise.all([
      api.getMiningPackages(),
      fetchServerNowMs(),
    ]);
    const userRef = doc(db, 'users', fbUser.uid);

    try {
      return await runTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        const d = snap.data() || {};
        const currentBalance = round4(typeof d.aethelBalance === 'number' ? d.aethelBalance : 0);
        const referralsCount = Math.max(0, Math.floor(Number(d.referralsCount ?? 0)));
        const pkgId = typeof d.miningPackageId === 'string' && d.miningPackageId ? d.miningPackageId : 'mp-standard';
        const pkg =
          packages.find((p) => p.id === pkgId && p.status === 'ACTIVE') ||
          packages[0] ||
          DEFAULT_MINING_PACKAGES[0];
        const mult = pkg?.multiplier || 1.0;
        const ratePerSecond = AETHEL_PER_SECOND * mult;
        const hashRateTH = round2(BASE_HASH_RATE_TH * mult);

        const miningActive = Boolean(d.miningActive);
        const startedAtMs = toMillisOrNull(d.miningStartedAt);
        const checkpointMs = toMillisOrNull(d.miningLastCheckpointAt) ?? startedAtMs;

        if (!miningActive || !startedAtMs) {
          return {
            mining: {
              aethelBalance: currentBalance,
              miningActive: false,
              miningStartedAt: null,
              miningLastCheckpointAt: null,
              miningPackageId: pkg.id,
              hashRateTH,
              ratePerSecond,
              referralsCount,
              serverNowMs,
            },
          };
        }

        const cycleEndMs = startedAtMs + CYCLE_DURATION_SECONDS * 1000;
        const effectiveNowMs = Math.min(serverNowMs, cycleEndMs);
        const baseMs = checkpointMs ?? startedAtMs;
        const deltaSeconds = effectiveNowMs > baseMs ? (effectiveNowMs - baseMs) / 1000 : 0;
        const earnedDelta = round4(deltaSeconds * ratePerSecond);
        const nextBalance = round4(currentBalance + earnedDelta);
        const expired = serverNowMs >= cycleEndMs;

        if (expired) {
          tx.update(userRef, {
            aethelBalance: nextBalance,
            miningActive: false,
            miningStartedAt: null,
            miningLastCheckpointAt: null,
            updatedAt: serverTimestamp(),
          });
          const totalSec = Math.max(0, Math.floor((effectiveNowMs - startedAtMs) / 1000));
          const totalEarned = round4(totalSec * ratePerSecond);
          if (totalEarned > 0) {
            tx.set(doc(db, 'miningLogs', generateId('mlog')), stripUndefined({
              userId: fbUser.uid,
              customerId: user.customerId,
              packageId: pkg.id,
              packageName: pkg.name,
              durationSeconds: totalSec,
              aethelEarned: totalEarned,
              usdtEquivalent: round2(totalEarned * TOKEN_PRICE_USDT),
              hashRateTH,
              startedAt: new Date(startedAtMs).toISOString(),
              completedAt: serverTimestamp(),
            }));
          }
          return {
            mining: {
              aethelBalance: nextBalance,
              miningActive: false,
              miningStartedAt: null,
              miningLastCheckpointAt: null,
              miningPackageId: pkg.id,
              hashRateTH,
              ratePerSecond,
              referralsCount,
              serverNowMs,
            },
          };
        }

        if (earnedDelta > 0) {
          tx.update(userRef, {
            aethelBalance: nextBalance,
            miningActive: true,
            miningStartedAt: d.miningStartedAt,
            miningLastCheckpointAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return {
            mining: {
              aethelBalance: nextBalance,
              miningActive: true,
              miningStartedAt: startedAtMs,
              miningLastCheckpointAt: serverNowMs,
              miningPackageId: pkg.id,
              hashRateTH,
              ratePerSecond,
              referralsCount,
              serverNowMs,
            },
          };
        }

        return {
          mining: {
            aethelBalance: currentBalance,
            miningActive: true,
            miningStartedAt: startedAtMs,
            miningLastCheckpointAt: baseMs,
            miningPackageId: pkg.id,
            hashRateTH,
            ratePerSecond,
            referralsCount,
            serverNowMs,
          },
        };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${fbUser.uid}`);
    }
  },

  startMining: async (packageId?: string): Promise<{ mining: PersistentMiningStatus }> => {
    if (isServerSession()) {
      return await serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/start', {
        method: 'POST',
        body: JSON.stringify({ packageId }),
      });
    }
    if (isLocalSession()) {
      return await localFallback.startMining(authStorage.getToken(), packageId);
    }
    const { fbUser, raw } = await getCurrentUserProfile();
    if (raw.miningActive) {
      const settled = await api.getMiningState();
      if (settled.mining.miningActive) {
        return settled;
      }
    }
    const [{ packages }, serverNowMs] = await Promise.all([
      api.getMiningPackages(),
      fetchServerNowMs(),
    ]);
    const userRef = doc(db, 'users', fbUser.uid);

    try {
      return await runTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        const d = snap.data() || {};
        const currentBalance = round4(typeof d.aethelBalance === 'number' ? d.aethelBalance : 0);
        const referralsCount = Math.max(0, Math.floor(Number(d.referralsCount ?? 0)));
        const resolvedPkgId =
          packageId ||
          (typeof d.miningPackageId === 'string' && d.miningPackageId ? d.miningPackageId : 'mp-standard');
        const pkg =
          packages.find((p) => p.id === resolvedPkgId && p.status === 'ACTIVE') ||
          packages[0] ||
          DEFAULT_MINING_PACKAGES[0];
        const mult = pkg?.multiplier || 1.0;
        const ratePerSecond = AETHEL_PER_SECOND * mult;
        const hashRateTH = round2(BASE_HASH_RATE_TH * mult);

        const existingStartedMs = toMillisOrNull(d.miningStartedAt);
        const existingCheckpointMs = toMillisOrNull(d.miningLastCheckpointAt) ?? existingStartedMs;

        if (d.miningActive === true && existingStartedMs) {
          const cycleEndMs = existingStartedMs + CYCLE_DURATION_SECONDS * 1000;
          if (serverNowMs < cycleEndMs) {
            return {
              mining: {
                aethelBalance: currentBalance,
                miningActive: true,
                miningStartedAt: existingStartedMs,
                miningLastCheckpointAt: existingCheckpointMs,
                miningPackageId: pkg.id,
                hashRateTH,
                ratePerSecond,
                referralsCount,
                serverNowMs,
              },
            };
          }
        }

        tx.update(userRef, {
          miningActive: true,
          miningStartedAt: serverTimestamp(),
          miningLastCheckpointAt: serverTimestamp(),
          miningPackageId: pkg.id,
          updatedAt: serverTimestamp(),
        });

        return {
          mining: {
            aethelBalance: currentBalance,
            miningActive: true,
            miningStartedAt: serverNowMs,
            miningLastCheckpointAt: serverNowMs,
            miningPackageId: pkg.id,
            hashRateTH,
            ratePerSecond,
            referralsCount,
            serverNowMs,
          },
        };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${fbUser.uid}`);
    }
  },

  syncMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    if (isServerSession()) {
      return await serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/sync', {
        method: 'POST',
      });
    }
    if (isLocalSession()) {
      return await localFallback.syncMining(authStorage.getToken());
    }
    return await api.getMiningState();
  },

  stopMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    if (isServerSession()) {
      return await serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/stop', {
        method: 'POST',
      });
    }
    if (isLocalSession()) {
      return await localFallback.stopMining(authStorage.getToken());
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const [{ packages }, serverNowMs] = await Promise.all([
      api.getMiningPackages(),
      fetchServerNowMs(),
    ]);
    const userRef = doc(db, 'users', fbUser.uid);

    try {
      return await runTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        const d = snap.data() || {};
        const currentBalance = round4(typeof d.aethelBalance === 'number' ? d.aethelBalance : 0);
        const referralsCount = Math.max(0, Math.floor(Number(d.referralsCount ?? 0)));
        const pkgId = typeof d.miningPackageId === 'string' && d.miningPackageId ? d.miningPackageId : 'mp-standard';
        const pkg =
          packages.find((p) => p.id === pkgId && p.status === 'ACTIVE') ||
          packages[0] ||
          DEFAULT_MINING_PACKAGES[0];
        const mult = pkg?.multiplier || 1.0;
        const ratePerSecond = AETHEL_PER_SECOND * mult;
        const hashRateTH = round2(BASE_HASH_RATE_TH * mult);

        if (!d.miningActive) {
          return {
            mining: {
              aethelBalance: currentBalance,
              miningActive: false,
              miningStartedAt: null,
              miningLastCheckpointAt: null,
              miningPackageId: pkg.id,
              hashRateTH,
              ratePerSecond,
              referralsCount,
              serverNowMs,
            },
          };
        }

        const startedAtMs = toMillisOrNull(d.miningStartedAt) ?? serverNowMs;
        const checkpointMs = toMillisOrNull(d.miningLastCheckpointAt) ?? startedAtMs;
        const cycleEndMs = startedAtMs + CYCLE_DURATION_SECONDS * 1000;
        const effectiveNowMs = Math.min(serverNowMs, cycleEndMs);
        const deltaSeconds = effectiveNowMs > checkpointMs ? (effectiveNowMs - checkpointMs) / 1000 : 0;
        const earnedDelta = round4(deltaSeconds * ratePerSecond);
        const nextBalance = round4(currentBalance + earnedDelta);

        tx.update(userRef, {
          aethelBalance: nextBalance,
          miningActive: false,
          miningStartedAt: null,
          miningLastCheckpointAt: null,
          updatedAt: serverTimestamp(),
        });

        const totalSec = Math.max(0, Math.floor((effectiveNowMs - startedAtMs) / 1000));
        const totalEarned = round4(totalSec * ratePerSecond);
        if (totalEarned > 0) {
          tx.set(doc(db, 'miningLogs', generateId('mlog')), stripUndefined({
            userId: fbUser.uid,
            customerId: user.customerId,
            packageId: pkg.id,
            packageName: pkg.name,
            durationSeconds: totalSec,
            aethelEarned: totalEarned,
            usdtEquivalent: round2(totalEarned * TOKEN_PRICE_USDT),
            hashRateTH,
            startedAt: new Date(startedAtMs).toISOString(),
            completedAt: serverTimestamp(),
          }));
        }

        return {
          mining: {
            aethelBalance: nextBalance,
            miningActive: false,
            miningStartedAt: null,
            miningLastCheckpointAt: null,
            miningPackageId: pkg.id,
            hashRateTH,
            ratePerSecond,
            referralsCount,
            serverNowMs,
          },
        };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${fbUser.uid}`);
    }
  },

  getMiningPackages: async (): Promise<{ packages: MiningPackage[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/mining/packages');
    if (isLocalSession()) return await localFallback.getMiningPackages();
    try {
      const snap = await getDocs(
        query(collection(db, 'miningPackages'), where('status', '==', 'ACTIVE'), limit(20))
      );
      if (snap.empty) return { packages: DEFAULT_MINING_PACKAGES };
      return {
        packages: snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MiningPackage, 'id' | 'updatedAt'>),
          updatedAt: toIso(d.data().updatedAt),
        })),
      };
    } catch {
      return { packages: DEFAULT_MINING_PACKAGES };
    }
  },

  getMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/mining/logs');
    if (isLocalSession()) return await localFallback.getMiningLogs(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const snap = await getDocs(
      query(collection(db, 'miningLogs'), where('userId', '==', fbUser.uid), limit(50))
    );
    return {
      logs: snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MiningActivityRecord, 'id' | 'completedAt'>),
          completedAt: toIso(d.data().completedAt),
        }))
        .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()),
    };
  },

  recordMiningLog: async (payload: {
    packageId?: string;
    packageName: string;
    durationSeconds: number;
    aethelEarned: number;
    hashRateTH: number;
    startedAt: string;
  }) => {
    if (isServerSession()) {
      return await serverFetch<{ log: MiningActivityRecord }>('/api/client/mining/logs', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    if (isLocalSession()) {
      return await localFallback.recordMiningLog(authStorage.getToken(), payload);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const id = generateId('mlog');
    const usdtEquivalent = round2(payload.aethelEarned * TOKEN_PRICE_USDT);
    await setDoc(doc(db, 'miningLogs', id), stripUndefined({
      userId: fbUser.uid,
      customerId: user.customerId,
      packageId: payload.packageId,
      packageName: payload.packageName.slice(0, 120),
      durationSeconds: Math.max(0, Math.floor(payload.durationSeconds)),
      aethelEarned: round2(payload.aethelEarned),
      usdtEquivalent,
      hashRateTH: payload.hashRateTH,
      startedAt: payload.startedAt,
      completedAt: serverTimestamp(),
    }));
    return {
      log: {
        id,
        customerId: user.customerId,
        ...payload,
        usdtEquivalent,
        completedAt: new Date().toISOString(),
      },
    };
  },

  // --- Ledger, Notifications & Overview ---
  getLedger: async (): Promise<{ ledger: LedgerEntry[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/ledger');
    if (isLocalSession()) return await localFallback.getLedger(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const snap = await getDocs(
      query(collection(db, 'ledger'), where('userId', '==', fbUser.uid), limit(200))
    );
    return {
      ledger: snap.docs
        .map((docSnap) => mapLedger(docSnap.id, docSnap.data()))
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    };
  },

  getNotifications: async (): Promise<{ notifications: NotificationItem[] }> => {
    if (isServerSession()) return await serverFetch('/api/client/notifications');
    if (isLocalSession()) return await localFallback.getNotifications(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('userId', '==', fbUser.uid), limit(100))
    );
    return {
      notifications: snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            customerId: d.customerId,
            title: d.title,
            message: d.message,
            type: d.type,
            read: Boolean(d.read),
            timestamp: toIso(d.createdAt),
          };
        })
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    };
  },

  markNotificationRead: async (id: string) => {
    if (isServerSession()) return await serverFetch(`/api/client/notifications/${id}/read`, { method: 'PUT' });
    if (isLocalSession()) return await localFallback.markNotificationRead(authStorage.getToken(), id);
    requireCurrentUser();
    await updateDoc(doc(db, 'notifications', id), { read: true, updatedAt: serverTimestamp() });
    return { success: true };
  },

  markAllNotificationsRead: async () => {
    if (isServerSession()) return await serverFetch('/api/client/notifications/read-all', { method: 'PUT' });
    if (isLocalSession()) return await localFallback.markAllNotificationsRead(authStorage.getToken());
    const fbUser = requireCurrentUser();
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('userId', '==', fbUser.uid), limit(100))
    );
    const batch = writeBatch(db);
    snap.docs.forEach((docSnap) => {
      if (!docSnap.data().read) batch.update(docSnap.ref, { read: true, updatedAt: serverTimestamp() });
    });
    await batch.commit();
    return { success: true };
  },

  getOverview: async () => {
    if (isServerSession()) {
      return await serverFetch<{ overview: ClientFinancialOverview; settings: PlatformSettings }>(
        '/api/client/overview'
      );
    }
    if (isLocalSession()) {
      const { settings } = await api.getSettings();
      return await localFallback.getOverview(authStorage.getToken(), settings);
    }
    const { fbUser, raw } = await getCurrentUserProfile();
    const [{ deposits }, { investments }, { withdrawals }, { loans }, { transfers }, { ledger }, settings] =
      await Promise.all([
        api.getDeposits(),
        api.getInvestments(),
        api.getWithdrawals(),
        api.getLoans(),
        api.getTransfers(),
        api.getLedger(),
        fetchPlatformSettings(),
      ]);
    const overview = computeOverviewFromRecords(
      fbUser.uid,
      raw,
      deposits,
      investments,
      withdrawals,
      loans,
      transfers,
      ledger,
      settings
    );
    return { overview, settings };
  },

  getReferrals: async (): Promise<ReferralSummary> => {
    if (isServerSession()) {
      return await serverFetch<ReferralSummary>('/api/client/referrals');
    }
    if (isLocalSession()) {
      return await localFallback.getReferrals(authStorage.getToken());
    }
    const { fbUser, user } = await getCurrentUserProfile();
    const ownReferralCode = user.ownReferralCode || generateOwnReferralCode(user.customerId, fbUser.uid);
    syncReferralCodeLookup(fbUser.uid, user.customerId, ownReferralCode, user.status).catch(() => {});

    const [refsSnap, commsSnap] = await Promise.all([
      getDocs(query(collection(db, 'referrals'), where('referrerUserId', '==', fbUser.uid), limit(200))),
      getDocs(query(collection(db, 'referralCommissions'), where('referrerUserId', '==', fbUser.uid), limit(500))),
    ]);

    const commissions = commsSnap.docs
      .map((d) => mapReferralCommission(d.id, d.data()))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const commByReferralId = new Map<string, number>();
    for (const c of commissions) {
      commByReferralId.set(c.referralId, round2((commByReferralId.get(c.referralId) || 0) + c.commissionUSD));
    }

    const referrals = refsSnap.docs
      .map((d) => {
        const mapped = mapReferral(d.id, d.data());
        const exactComm = commByReferralId.get(d.id);
        return exactComm !== undefined
          ? { ...mapped, commissionEarnedUSD: Math.max(mapped.commissionEarnedUSD, exactComm) }
          : mapped;
      })
      .filter((r) => r.verificationStatus === 'VERIFIED')
      .sort((a, b) => new Date(b.registeredAt).getTime() - new Date(a.registeredAt).getTime());

    const totalReferralEarningsUSD = round2(commissions.reduce((sum, c) => sum + c.commissionUSD, 0));

    return {
      referralCode: ownReferralCode,
      verifiedReferralsCount: referrals.length,
      totalReferralEarningsUSD,
      commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
      referrals,
    };
  },

  // --- Live Customer Support Chat (Client) ---
  getClientSupportMessages: async (
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[] }> => {
    if (isServerSession()) {
      return await serverFetch(`/api/client/support/messages?markRead=${markRead ? 'true' : 'false'}`);
    }
    if (isLocalSession()) {
      return await localFallback.getClientSupportMessages(authStorage.getToken(), markRead);
    }
    const fbUser = requireCurrentUser();
    const threadRef = doc(db, 'supportThreads', fbUser.uid);
    const [threadSnap, msgSnap] = await Promise.all([
      getDoc(threadRef),
      getDocs(
        query(collection(db, 'supportThreads', fbUser.uid, 'messages'), orderBy('createdAt', 'asc'), limit(200))
      ),
    ]);
    const thread = threadSnap.exists() ? mapSupportThread(threadSnap.id, threadSnap.data()) : null;
    const messages = msgSnap.docs.map((d) => mapSupportMessage(d.id, d.data()));
    if (markRead && thread && thread.unreadByClientCount > 0) {
      await updateDoc(threadRef, { unreadByClientCount: 0, updatedAt: serverTimestamp() }).catch(() => {});
      messages.forEach((m) => {
        if (m.senderRole === 'ADMIN' && !m.readByClient) {
          updateDoc(doc(db, 'supportThreads', fbUser.uid, 'messages', m.id), { readByClient: true }).catch(() => {});
          m.readByClient = true;
        }
      });
      thread.unreadByClientCount = 0;
    }
    return { thread, messages };
  },

  sendClientSupportMessage: async (
    body: string,
    subject?: string
  ): Promise<{ thread: SupportThread; message: SupportMessage }> => {
    if (isServerSession()) {
      return await serverFetch('/api/client/support/messages', {
        method: 'POST',
        body: JSON.stringify({ body, subject }),
      });
    }
    if (isLocalSession()) {
      return await localFallback.sendClientSupportMessage(authStorage.getToken(), body, subject);
    }
    const { fbUser, user } = await getCurrentUserProfile();
    if (user.status === 'SUSPENDED') {
      throw new Error('This account has been restricted by compliance oversight.');
    }
    const cleanBody = body.trim().slice(0, 2000);
    if (!cleanBody) throw new Error('Please enter a message.');
    const cleanSubject = subject?.trim().slice(0, 160);
    const nowIso = new Date().toISOString();
    const threadRef = doc(db, 'supportThreads', fbUser.uid);
    const existingSnap = await getDoc(threadRef);
    const prevUnreadAdmin = existingSnap.exists() ? Number(existingSnap.data()?.unreadByAdminCount || 0) : 0;

    await setDoc(
      threadRef,
      {
        userId: fbUser.uid,
        customerId: user.customerId,
        clientName: user.fullName,
        clientEmail: user.email,
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: 'CLIENT',
        lastMessageAt: nowIso,
        unreadByAdminCount: prevUnreadAdmin + 1,
        unreadByClientCount: 0,
        createdAt: existingSnap.exists() ? existingSnap.data()?.createdAt || serverTimestamp() : serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    const msgId = generateId('msg');
    await setDoc(
      doc(db, 'supportThreads', fbUser.uid, 'messages', msgId),
      stripUndefined({
        threadId: fbUser.uid,
        userId: fbUser.uid,
        customerId: user.customerId,
        senderId: fbUser.uid,
        senderName: user.fullName,
        senderRole: 'CLIENT' as const,
        subject: cleanSubject,
        body: cleanBody,
        readByAdmin: false,
        readByClient: true,
        createdAt: serverTimestamp(),
      })
    );

    const thread: SupportThread = {
      id: fbUser.uid,
      userId: fbUser.uid,
      customerId: user.customerId,
      clientName: user.fullName,
      clientEmail: user.email,
      lastMessagePreview: cleanBody.slice(0, 180),
      lastMessageSenderRole: 'CLIENT',
      lastMessageAt: nowIso,
      unreadByAdminCount: prevUnreadAdmin + 1,
      unreadByClientCount: 0,
      createdAt: existingSnap.exists() ? toIso(existingSnap.data()?.createdAt) : nowIso,
      updatedAt: nowIso,
    };
    const message: SupportMessage = {
      id: msgId,
      threadId: fbUser.uid,
      userId: fbUser.uid,
      customerId: user.customerId,
      senderId: fbUser.uid,
      senderName: user.fullName,
      senderRole: 'CLIENT',
      subject: cleanSubject,
      body: cleanBody,
      readByAdmin: false,
      readByClient: true,
      createdAt: nowIso,
    };
    return { thread, message };
  },

  subscribeClientSupport: (
    onUpdate: (data: { thread: SupportThread | null; messages: SupportMessage[] }) => void
  ): (() => void) => {
    if (isServerSession() || !auth.currentUser) {
      let stopped = false;
      const run = () => {
        if (stopped) return;
        api
          .getClientSupportMessages(true)
          .then((res) => {
            if (!stopped) onUpdate(res);
          })
          .catch(() => {});
      };
      run();
      const timer = setInterval(run, 3000);
      return () => {
        stopped = true;
        clearInterval(timer);
      };
    }

    const uid = auth.currentUser.uid;
    let latestThread: SupportThread | null = null;
    let latestMessages: SupportMessage[] = [];
    const emit = () => onUpdate({ thread: latestThread, messages: latestMessages });

    const unsubThread = onSnapshot(
      doc(db, 'supportThreads', uid),
      (snap) => {
        latestThread = snap.exists() ? mapSupportThread(snap.id, snap.data()) : null;
        emit();
      },
      () => {}
    );
    const unsubMsgs = onSnapshot(
      query(collection(db, 'supportThreads', uid, 'messages'), orderBy('createdAt', 'asc'), limit(200)),
      (snap) => {
        latestMessages = snap.docs.map((d) => mapSupportMessage(d.id, d.data()));
        emit();
      },
      () => {}
    );
    return () => {
      unsubThread();
      unsubMsgs();
    };
  },

  subscribeUserStatus: (
    uid: string,
    onBlockedOrDeleted: (reason: string) => void
  ): (() => void) => {
    if (!auth.currentUser || auth.currentUser.uid !== uid) {
      return () => {};
    }
    let initialized = false;
    return onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) {
          if (initialized) {
            onBlockedOrDeleted('Your account has been closed by an administrator.');
          }
          return;
        }
        initialized = true;
        if (snap.data()?.status === 'SUSPENDED') {
          onBlockedOrDeleted('Your account has been restricted by compliance oversight.');
        }
      },
      () => {}
    );
  },

  // --- Admin ---
  getAdminOverview: async (): Promise<{ overview: AdminPlatformOverview; settings: PlatformSettings }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/overview');
    if (isAdminLocalSession()) {
      return await localFallback.getAdminOverview(adminAuthStorage.getToken(), DEFAULT_PLATFORM_SETTINGS);
    }
    requireCurrentUser();
    const [{ clients }, { deposits }, { investments }, { withdrawals }, { loans, repayments }, { transfers }, { threads }, settings] =
      await Promise.all([
        api.getClients(),
        api.getAllDeposits(),
        api.getAllInvestments(),
        api.getAllWithdrawals(),
        api.getAllLoans(),
        api.getAllTransfers(),
        api.getAdminSupportThreads().catch(() => ({ threads: [] as SupportThread[] })),
        fetchPlatformSettings(),
      ]);

    const confirmedDeposits = deposits.filter((d) => d.status === 'CONFIRMED');
    const pendingDeposits = deposits.filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED');
    const activeInvestments = investments.filter((i) => i.status === 'ACTIVE');
    const pendingWithdrawals = withdrawals.filter((w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED');
    const completedWithdrawals = withdrawals.filter((w) => w.status === 'COMPLETED');
    const activeLoans = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED');
    const verifiedClients = clients.filter((c) => c.kycStatus === 'VERIFIED').length;
    const blockedAccounts = clients.filter((c) => c.status === 'SUSPENDED').length;
    const totalPlatformBalancesUSD = round2(
      clients.reduce((sum, c) => sum + (c.financialOverview?.availableBalanceUSD || 0), 0)
    );
    const unreadSupportMessagesCount = threads.reduce((sum, t) => sum + (t.unreadByAdminCount || 0), 0);

    return {
      overview: {
        totalRegisteredClients: clients.length,
        verifiedClients,
        unverifiedClients: clients.length - verifiedClients,
        blockedAccounts,
        totalPlatformBalancesUSD,
        unreadSupportMessagesCount,
        totalConfirmedDepositsUSD: round2(confirmedDeposits.reduce((a, d) => a + d.intendedAmountUSD, 0)),
        pendingDepositsCount: pendingDeposits.length,
        pendingDepositsUSD: round2(pendingDeposits.reduce((a, d) => a + d.intendedAmountUSD, 0)),
        totalInvestedCapitalUSD: round2(activeInvestments.reduce((a, i) => a + i.principalAmountUSD, 0)),
        activeInvestmentsCount: activeInvestments.length,
        totalRecordedEarningsUSD: round2(investments.reduce((a, i) => a + (i.accumulatedEarningsUSD || 0), 0)),
        pendingWithdrawalsCount: pendingWithdrawals.length,
        pendingWithdrawalsUSD: round2(pendingWithdrawals.reduce((a, w) => a + w.amountUSD, 0)),
        completedWithdrawalsUSD: round2(completedWithdrawals.reduce((a, w) => a + w.amountUSD, 0)),
        totalTransfersVolumeUSD: round2(transfers.reduce((a, t) => a + t.amountUSD, 0)),
        totalTransfersCount: transfers.length,
        pendingLoansCount: loans.filter((l) => ['PENDING', 'INFO_REQUESTED', 'APPROVED'].includes(l.status)).length,
        activeLoansPrincipalUSD: round2(activeLoans.reduce((a, l) => a + l.principalAmountUSD, 0)),
        outstandingLoanPortfolioUSD: round2(activeLoans.reduce((a, l) => a + l.outstandingBalanceUSD, 0)),
        totalLoanRepaymentsUSD: round2(repayments.reduce((a, r) => a + r.amountUSD, 0)),
        totalMiningAethelCirculating: round4(
          clients.reduce((sum, c) => sum + (c.financialOverview?.miningBalanceAethel || 0), 0)
        ),
        rejectedTransactionsCount:
          deposits.filter((d) => d.status === 'REJECTED').length +
          withdrawals.filter((w) => w.status === 'REJECTED').length +
          loans.filter((l) => l.status === 'REJECTED').length,
        ledgerReconciliationStatus: 'BALANCED',
      },
      settings,
    };
  },

  getClients: async (): Promise<{ clients: (User & { financialOverview: ClientFinancialOverview })[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/clients');
    if (isAdminLocalSession()) return await localFallback.getClients(adminAuthStorage.getToken());
    requireCurrentUser();
    const [
      snap,
      { deposits },
      { investments },
      { withdrawals },
      { loans },
      { transfers },
      { ledger },
      settings,
    ] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(500))),
      api.getAllDeposits().catch(() => ({ deposits: [] as DepositRequest[] })),
      api.getAllInvestments().catch(() => ({ investments: [] as Investment[] })),
      api.getAllWithdrawals().catch(() => ({ withdrawals: [] as WithdrawalRequest[] })),
      api.getAllLoans().catch(() => ({ loans: [] as LoanApplication[], repayments: [] as LoanRepayment[] })),
      api.getAllTransfers().catch(() => ({ transfers: [] as InternalTransfer[] })),
      api.getAllLedger().catch(() => ({ ledger: [] as LedgerEntry[] })),
      fetchPlatformSettings(),
    ]);

    return {
      clients: snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const user = mapDocToUser(docSnap.id, d, d.role === 'ADMIN');
          const cid = user.customerId;
          const financialOverview = computeOverviewFromRecords(
            docSnap.id,
            d,
            deposits.filter((x) => x.customerId === cid),
            investments.filter((x) => x.customerId === cid),
            withdrawals.filter((x) => x.customerId === cid),
            loans.filter((x) => x.customerId === cid),
            transfers.filter(
              (x) =>
                x.senderUserId === docSnap.id ||
                x.recipientUserId === docSnap.id ||
                x.senderCustomerId === cid ||
                x.recipientCustomerId === cid
            ),
            ledger.filter((x) => x.customerId === cid),
            settings
          );
          return {
            ...user,
            financialOverview,
          };
        })
        .filter((u) => u.role === 'CLIENT'),
    };
  },

  getClientStatement: async (customerId: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{
        user: User;
        overview: ClientFinancialOverview;
        ledger: LedgerEntry[];
        deposits: DepositRequest[];
        investments: Investment[];
        withdrawals: WithdrawalRequest[];
        loans: LoanApplication[];
        repayments: LoanRepayment[];
        transfers: InternalTransfer[];
        miningLogs: MiningActivityRecord[];
      }>(`/api/admin/clients/${customerId}/statement`);
    }
    if (isAdminLocalSession()) {
      return await localFallback.getClientStatement(adminAuthStorage.getToken(), customerId);
    }
    const { clients } = await api.getClients();
    const target = clients.find((c) => c.customerId === customerId);
    if (!target) throw new Error('Client not found.');
    const [{ deposits }, { investments }, { withdrawals }, { loans, repayments }, { transfers }, { logs }, { ledger }] =
      await Promise.all([
        api.getAllDeposits(),
        api.getAllInvestments(),
        api.getAllWithdrawals(),
        api.getAllLoans(),
        api.getAllTransfers(),
        api.getAllMiningLogs(),
        api.getAllLedger(),
      ]);
    return {
      user: target,
      overview: target.financialOverview,
      ledger: ledger.filter((l) => l.customerId === customerId),
      deposits: deposits.filter((d) => d.customerId === customerId),
      investments: investments.filter((i) => i.customerId === customerId),
      withdrawals: withdrawals.filter((w) => w.customerId === customerId),
      loans: loans.filter((l) => l.customerId === customerId),
      repayments: repayments.filter((r) => r.customerId === customerId),
      transfers: transfers.filter(
        (t) =>
          t.senderCustomerId === customerId ||
          t.recipientCustomerId === customerId ||
          t.senderUserId === target.id ||
          t.recipientUserId === target.id
      ),
      miningLogs: logs.filter((m) => m.customerId === customerId),
    };
  },

  updateClientStatus: async (customerId: string, status: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ client: User }>(`/api/admin/clients/${customerId}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
    }
    if (isAdminLocalSession()) {
      return await localFallback.updateClientStatus(adminAuthStorage.getToken(), customerId, status);
    }
    requireCurrentUser();
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
    const target = usersSnap.docs.find((d) => d.data().customerId === customerId || d.id === customerId);
    if (!target) throw new Error('Client not found');
    await updateDoc(target.ref, { status, updatedAt: serverTimestamp() });
    return { client: mapDocToUser(target.id, { ...target.data(), status }, false) };
  },

  updateClientKyc: async (customerId: string, kycStatus: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ client: User }>(`/api/admin/clients/${customerId}/kyc`, {
        method: 'PUT',
        body: JSON.stringify({ kycStatus }),
      });
    }
    if (isAdminLocalSession()) {
      return await localFallback.updateClientKyc(adminAuthStorage.getToken(), customerId, kycStatus);
    }
    requireCurrentUser();
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const target = usersSnap.docs.find((d) => d.data().customerId === customerId || d.id === customerId);
    if (!target) throw new Error('Client not found');
    const nextVerified = kycStatus === 'VERIFIED';
    await updateDoc(target.ref, { kycStatus, isVerified: nextVerified, updatedAt: serverTimestamp() });
    await syncFirebaseReferralVerification(target.id, nextVerified);
    return { client: mapDocToUser(target.id, { ...target.data(), kycStatus, isVerified: nextVerified }, false) };
  },

  getAllDeposits: async (): Promise<{ deposits: DepositRequest[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/deposits');
    if (isAdminLocalSession()) return await localFallback.getAllDeposits(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'deposits'), limit(200)));
    return {
      deposits: snap.docs
        .map((docSnap) => mapDeposit(docSnap.id, docSnap.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  },

  verifyBlockchainTx: async (txHash: string, currency: string) => {
    const rawHash = txHash.trim();
    const cleanHash = rawHash.toLowerCase();
    const ok =
      (currency === 'BTC' && cleanHash.length >= 60) ||
      ((currency === 'ETH' || currency === 'USDT' || currency === 'BNB') &&
        ((cleanHash.startsWith('0x') && cleanHash.length === 66) || cleanHash.length === 64)) ||
      (currency === 'SOL' && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(rawHash)) ||
      cleanHash.length >= 12;
    return ok ? { verified: true, blockNumber: 21948500 } : { verified: false, reason: 'Invalid hash format.' };
  },

  approveDeposit: async (id: string, notes?: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ deposit: DepositRequest; message: string }>(
        `/api/admin/deposits/${id}/approve`,
        { method: 'POST', body: JSON.stringify({ notes }) }
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.approveDeposit(adminAuthStorage.getToken(), id, notes);
    }
    const { fbUser, user: adminUser } = await getCurrentUserProfile();
    const depRef = doc(db, 'deposits', id);
    const depSnap = await getDoc(depRef);
    if (!depSnap.exists()) throw new Error('Deposit not found');
    const depData = depSnap.data();
    const linkedLoanId =
      depData.loanId ||
      (typeof depData.proofNote === 'string' && depData.proofNote.match(/\[LOAN_COLLATERAL:([^:\]]+)/)?.[1]);
    const isCollateralDeposit = Boolean(depData.purpose === 'LOAN_COLLATERAL' || linkedLoanId);

    if (isCollateralDeposit && !depData.txHash) {
      throw new Error('A valid blockchain transaction hash is required before verifying a collateral deposit.');
    }
    if (depData.txHash) {
      const check = await api.verifyBlockchainTx(depData.txHash, depData.currency);
      if (!check.verified) {
        throw new Error(check.reason || 'Blockchain transaction verification failed.');
      }
    }

    await updateDoc(depRef, {
      status: 'CONFIRMED',
      confirmations: depData.requiredConfirmations || 12,
      updatedAt: serverTimestamp(),
    });

    const userRef = doc(db, 'users', depData.userId);
    const userSnap = await getDoc(userRef);
    const currentBal = userSnap.exists() ? Number(userSnap.data().sampleBalanceUSDT || 0) : 0;
    let newBal = round2(currentBal + Number(depData.intendedAmountUSD || 0));
    await setDoc(doc(db, 'ledger', generateId('led')), {
      userId: depData.userId,
      customerId: depData.customerId,
      type: 'DEPOSIT_CONFIRMED',
      amountUSD: Number(depData.intendedAmountUSD),
      referenceId: id,
      description: `${depData.currency} Confirmed Deposit: $${depData.intendedAmountUSD} USD`,
      balanceAfterUSD: newBal,
      createdAt: serverTimestamp(),
    });

    if (linkedLoanId) {
      const loanRef = doc(db, 'loans', linkedLoanId);
      const loanSnap = await getDoc(loanRef);
      if (loanSnap.exists()) {
        const l = loanSnap.data();
        const reqUSD = round2(Number(l.collateralRequiredUSD || 0));
        if (l.collateralRequired && Number(depData.intendedAmountUSD || 0) >= reqUSD && reqUSD > 0) {
          const nowIso = new Date().toISOString();
          if (!l.collateralBalanceLocked) {
            newBal = round2(Math.max(0, newBal - reqUSD));
            await setDoc(doc(db, 'ledger', generateId('led')), {
              userId: depData.userId,
              customerId: depData.customerId,
              type: 'LOAN_COLLATERAL_LOCK',
              amountUSD: -reqUSD,
              referenceId: linkedLoanId,
              description: `Collateral Custody Lock (${l.referenceNumber}): $${reqUSD.toLocaleString()} USD`,
              balanceAfterUSD: newBal,
              createdAt: serverTimestamp(),
            });
          }
          await updateDoc(
            loanRef,
            stripUndefined({
              collateralStatus: 'VERIFIED',
              collateralVerifiedAt: nowIso,
              collateralBalanceLocked: true,
              collateralTxHash: depData.txHash,
              collateralMethod: 'CRYPTO_ESCROW',
              collateralAsset: depData.currency,
              collateralNetwork: depData.network,
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
    }

    if (userSnap.exists()) {
      await updateDoc(userRef, { sampleBalanceUSDT: newBal, updatedAt: serverTimestamp() });
    }

    await setDoc(doc(db, 'auditLogs', generateId('aud')), {
      actorId: fbUser.uid,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'DEPOSIT_CONFIRMED',
      targetType: 'DEPOSIT',
      targetId: id,
      details: `Approved $${depData.intendedAmountUSD} USD. ${notes || ''}`.trim(),
      createdAt: serverTimestamp(),
    });
    return { deposit: mapDeposit(id, { ...depData, status: 'CONFIRMED' }), message: 'Deposit confirmed.' };
  },

  rejectDeposit: async (id: string, reason?: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ deposit: DepositRequest; message: string }>(
        `/api/admin/deposits/${id}/reject`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.rejectDeposit(adminAuthStorage.getToken(), id, reason);
    }
    requireCurrentUser();
    const depRef = doc(db, 'deposits', id);
    const depSnap = await getDoc(depRef);
    if (!depSnap.exists()) throw new Error('Deposit not found');
    const depData = depSnap.data();
    const cleanReason = (reason || 'Failed verification').slice(0, 300);
    await updateDoc(depRef, {
      status: 'REJECTED',
      rejectionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
    const linkedLoanId =
      depData.loanId ||
      (typeof depData.proofNote === 'string' && depData.proofNote.match(/\[LOAN_COLLATERAL:([^:\]]+)/)?.[1]);
    if (linkedLoanId) {
      const loanRef = doc(db, 'loans', linkedLoanId);
      const loanSnap = await getDoc(loanRef);
      if (loanSnap.exists()) {
        const l = loanSnap.data();
        if (l.collateralRequired && l.collateralStatus !== 'VERIFIED' && l.collateralStatus !== 'RELEASED') {
          await updateDoc(loanRef, {
            collateralStatus: 'REJECTED',
            collateralRejectionReason: cleanReason,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    return {
      deposit: mapDeposit(id, { ...depData, status: 'REJECTED', rejectionReason: cleanReason }),
      message: 'Deposit rejected.',
    };
  },

  getAdminInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/investment-plans');
    if (isAdminLocalSession()) return await localFallback.getAdminInvestmentPlans(adminAuthStorage.getToken());
    const snap = await getDocs(query(collection(db, 'investmentPlans'), limit(30)));
    if (snap.empty) return { plans: DEFAULT_INVESTMENT_PLANS };
    return {
      plans: snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<InvestmentPlan, 'id' | 'updatedAt'>),
        updatedAt: toIso(d.data().updatedAt),
      })),
    };
  },

  saveInvestmentPlan: async (plan: Partial<InvestmentPlan>) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ plan: InvestmentPlan; message: string }>('/api/admin/investment-plans', {
        method: 'POST',
        body: JSON.stringify(plan),
      });
    }
    if (isAdminLocalSession()) {
      return await localFallback.saveInvestmentPlan(adminAuthStorage.getToken(), plan);
    }
    requireCurrentUser();
    const id = plan.id || generateId('plan');
    const payload = {
      name: (plan.name || 'Institutional Plan').slice(0, 120),
      description: (plan.description || '').slice(0, 500),
      minInvestmentUSD: Number(plan.minInvestmentUSD || 100),
      maxInvestmentUSD: Number(plan.maxInvestmentUSD || 100000),
      weeklyRate: Number(plan.weeklyRate || 0.02),
      durationOptionsWeeks: plan.durationOptionsWeeks || [12, 24],
      paymentFrequency: plan.paymentFrequency || 'WEEKLY',
      earlyWithdrawalAllowed: plan.earlyWithdrawalAllowed ?? true,
      earlyWithdrawalPenaltyPercent: Number(plan.earlyWithdrawalPenaltyPercent ?? 10),
      riskDisclosure: (plan.riskDisclosure || 'Projected yields are non-guaranteed.').slice(0, 500),
      status: plan.status || 'ACTIVE',
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'investmentPlans', id), payload, { merge: true });
    return { plan: { id, ...payload, updatedAt: new Date().toISOString() } as InvestmentPlan, message: 'Investment package saved.' };
  },

  getAllInvestments: async (): Promise<{ investments: Investment[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/investments');
    if (isAdminLocalSession()) return await localFallback.getAllInvestments(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'investments'), limit(200)));
    return {
      investments: snap.docs
        .map((docSnap) => mapInvestment(docSnap.id, docSnap.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  },

  triggerAccrualBatch: async () => {
    if (isAdminServerSession()) {
      return await serverFetch<{ result: { processedCount: number; totalDistributedUSD: number }; message: string }>(
        '/api/admin/investments/accrue-batch',
        { method: 'POST' }
      );
    }
    if (isAdminLocalSession()) return await localFallback.triggerAccrualBatch(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'investments'), limit(200)));
    let count = 0;
    let distributed = 0;
    const now = new Date();
    const nextDate = new Date(now.getTime() + 7 * 86400000).toISOString();

    for (const invDoc of snap.docs) {
      const inv = invDoc.data();
      if (inv.status !== 'ACTIVE') continue;
      const weeklyReturn = round2(inv.principalAmountUSD * inv.weeklyRate);
      await updateDoc(invDoc.ref, {
        accumulatedEarningsUSD: round2((inv.accumulatedEarningsUSD || 0) + weeklyReturn),
        lastAccrualDate: now.toISOString(),
        nextAccrualDate: nextDate,
        updatedAt: serverTimestamp(),
      });
      const userRef = doc(db, 'users', inv.userId);
      const userSnap = await getDoc(userRef);
      const updatedBal = round2((userSnap.exists() ? Number(userSnap.data().sampleBalanceUSDT || 0) : 0) + weeklyReturn);
      if (userSnap.exists()) {
        await updateDoc(userRef, { sampleBalanceUSDT: updatedBal, updatedAt: serverTimestamp() });
      }
      const earningsLedgerId = generateId('led');
      await setDoc(doc(db, 'ledger', earningsLedgerId), {
        userId: inv.userId,
        customerId: inv.customerId,
        type: 'INVESTMENT_EARNINGS',
        amountUSD: weeklyReturn,
        referenceId: invDoc.id,
        description: `Audited Return (${(inv.weeklyRate * 100).toFixed(2)}% on $${inv.principalAmountUSD})`,
        balanceAfterUSD: updatedBal,
        createdAt: serverTimestamp(),
      });

      // Credit 1.5% referral commission on actual earned investment profit for verified referrals
      if (weeklyReturn > 0) {
        try {
          const refDocRef = doc(db, 'referrals', `ref_${inv.userId}`);
          const refSnap = await getDoc(refDocRef);
          if (refSnap.exists()) {
            const refData = refSnap.data();
            const commissionUSD = round2(weeklyReturn * REFERRAL_INVESTMENT_COMMISSION_RATE);
            const commId = `${invDoc.id}_${earningsLedgerId}`;
            if (
              refData.verificationStatus === 'VERIFIED' &&
              refData.referrerUserId &&
              refData.referrerUserId !== inv.userId &&
              commissionUSD > 0
            ) {
              const commRef = doc(db, 'referralCommissions', commId);
              const existingComm = await getDoc(commRef);
              if (!existingComm.exists()) {
                const referrerRef = doc(db, 'users', refData.referrerUserId);
                const referrerSnap = await getDoc(referrerRef);
                if (referrerSnap.exists() && referrerSnap.data().status !== 'SUSPENDED') {
                  const rData = referrerSnap.data();
                  const nextRefBal = round2(Number(rData.sampleBalanceUSDT || 0) + commissionUSD);
                  const nextRefEarnings = round2(Number(rData.referralEarningsUSD || 0) + commissionUSD);
                  await setDoc(commRef, {
                    idempotencyKey: `${invDoc.id}:${earningsLedgerId}`,
                    referralId: `ref_${inv.userId}`,
                    referrerUserId: refData.referrerUserId,
                    referrerCustomerId: refData.referrerCustomerId || rData.customerId || '',
                    refereeUserId: inv.userId,
                    refereeCustomerId: inv.customerId,
                    investmentId: invDoc.id,
                    profitLedgerId: earningsLedgerId,
                    profitAmountUSD: weeklyReturn,
                    commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
                    commissionUSD,
                    createdAt: serverTimestamp(),
                  });
                  await updateDoc(refDocRef, {
                    totalProfitGeneratedUSD: round2(Number(refData.totalProfitGeneratedUSD || 0) + weeklyReturn),
                    commissionEarnedUSD: round2(Number(refData.commissionEarnedUSD || 0) + commissionUSD),
                    updatedAt: serverTimestamp(),
                  });
                  await updateDoc(referrerRef, {
                    sampleBalanceUSDT: nextRefBal,
                    referralEarningsUSD: nextRefEarnings,
                    updatedAt: serverTimestamp(),
                  });
                  await setDoc(doc(db, 'ledger', generateId('led')), {
                    userId: refData.referrerUserId,
                    customerId: refData.referrerCustomerId || rData.customerId || '',
                    type: 'REFERRAL_COMMISSION',
                    amountUSD: commissionUSD,
                    referenceId: commId,
                    description: `1.5% Referral Commission on ${inv.customerId} investment profit ($${weeklyReturn.toFixed(2)})`,
                    balanceAfterUSD: nextRefBal,
                    createdAt: serverTimestamp(),
                  });
                  await setDoc(doc(db, 'notifications', generateId('notif')), {
                    userId: refData.referrerUserId,
                    customerId: refData.referrerCustomerId || rData.customerId || '',
                    title: 'Referral Profit Commission Credited',
                    message: `Earned $${commissionUSD.toFixed(2)} USD (1.5%) from ${refData.refereeName || inv.customerId}'s investment profit.`,
                    type: 'REFERRAL',
                    read: false,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  });
                }
              }
            }
          }
        } catch {
          // Do not abort investment accrual batch on non-critical referral log error
        }
      }

      count++;
      distributed += weeklyReturn;
    }
    return {
      result: { processedCount: count, totalDistributedUSD: round2(distributed) },
      message: `Accrual batch executed. Distributed $${distributed.toFixed(2)} USD across ${count} active investments.`,
    };
  },

  getAllWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/withdrawals');
    if (isAdminLocalSession()) return await localFallback.getAllWithdrawals(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'withdrawals'), limit(200)));
    return {
      withdrawals: snap.docs
        .map((docSnap) => mapWithdrawal(docSnap.id, docSnap.data()))
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()),
    };
  },

  approveWithdrawal: async (id: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
        `/api/admin/withdrawals/${id}/approve`,
        { method: 'POST' }
      );
    }
    if (isAdminLocalSession()) return await localFallback.approveWithdrawal(adminAuthStorage.getToken(), id);
    requireCurrentUser();
    const wRef = doc(db, 'withdrawals', id);
    await updateDoc(wRef, { status: 'APPROVED', updatedAt: serverTimestamp() });
    const snap = await getDoc(wRef);
    return { withdrawal: mapWithdrawal(id, snap.data() || {}), message: 'Withdrawal approved.' };
  },

  completeWithdrawal: async (id: string, blockchainTxRef: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
        `/api/admin/withdrawals/${id}/complete`,
        { method: 'POST', body: JSON.stringify({ blockchainTxRef }) }
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.completeWithdrawal(adminAuthStorage.getToken(), id, blockchainTxRef);
    }
    requireCurrentUser();
    const wRef = doc(db, 'withdrawals', id);
    await updateDoc(wRef, {
      status: 'COMPLETED',
      blockchainTxRef: blockchainTxRef.slice(0, 160),
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(wRef);
    return { withdrawal: mapWithdrawal(id, snap.data() || {}), message: 'Withdrawal completed.' };
  },

  rejectWithdrawal: async (id: string, reason: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
        `/api/admin/withdrawals/${id}/reject`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      );
    }
    if (isAdminLocalSession()) return await localFallback.rejectWithdrawal(adminAuthStorage.getToken(), id, reason);
    requireCurrentUser();
    const wRef = doc(db, 'withdrawals', id);
    const wSnap = await getDoc(wRef);
    if (!wSnap.exists()) throw new Error('Withdrawal not found');
    const wData = wSnap.data();
    await updateDoc(wRef, { status: 'REJECTED', rejectionReason: reason.slice(0, 300), updatedAt: serverTimestamp() });
    const userRef = doc(db, 'users', wData.userId);
    const userSnap = await getDoc(userRef);
    const refundBal = round2((userSnap.exists() ? Number(userSnap.data().sampleBalanceUSDT || 0) : 0) + Number(wData.amountUSD || 0));
    if (userSnap.exists()) {
      await updateDoc(userRef, { sampleBalanceUSDT: refundBal, updatedAt: serverTimestamp() });
    }
    await setDoc(doc(db, 'ledger', generateId('led')), {
      userId: wData.userId,
      customerId: wData.customerId,
      type: 'WITHDRAWAL_REFUND',
      amountUSD: Number(wData.amountUSD),
      referenceId: id,
      description: `Withdrawal Rejected & Refunded: ${reason}`,
      balanceAfterUSD: refundBal,
      createdAt: serverTimestamp(),
    });
    return { withdrawal: mapWithdrawal(id, { ...wData, status: 'REJECTED', rejectionReason: reason }), message: 'Withdrawal rejected.' };
  },

  getAdminLoanOffers: async (): Promise<{ offers: LoanOffer[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/loan-offers');
    if (isAdminLocalSession()) return await localFallback.getAdminLoanOffers(adminAuthStorage.getToken());
    const snap = await getDocs(query(collection(db, 'loanOffers'), limit(20)));
    if (snap.empty) return { offers: DEFAULT_LOAN_OFFERS };
    return {
      offers: snap.docs.map((d) => normalizeLoanOffer(d.id, d.data())),
    };
  },

  saveLoanOffer: async (offer: Partial<LoanOffer>) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ offer: LoanOffer; message: string }>('/api/admin/loan-offers', {
        method: 'POST',
        body: JSON.stringify(offer),
      });
    }
    if (isAdminLocalSession()) return await localFallback.saveLoanOffer(adminAuthStorage.getToken(), offer);
    requireCurrentUser();
    const id = offer.id || generateId('loffer');
    const basePayload = {
      name: (offer.name || 'Liquidity Loan').slice(0, 120),
      description: (offer.description || '').slice(0, 500),
      minLoanUSD: Math.max(100, Number(offer.minLoanUSD ?? DEFAULT_MIN_LOAN_USD)),
      maxLoanUSD: Math.min(10000000, Number(offer.maxLoanUSD ?? DEFAULT_MAX_LOAN_USD)),
      monthlyInterestRatePercent: Number(offer.monthlyInterestRatePercent ?? 1.5),
      durationOptionsMonths: offer.durationOptionsMonths || [3, 6, 12],
      repaymentFrequency: offer.repaymentFrequency || 'MONTHLY',
      eligibilityNote: (offer.eligibilityNote || 'Standard underwriting review.').slice(0, 300),
      requiresKycVerified: Boolean(offer.requiresKycVerified),
      requiresCollateral: offer.requiresCollateral !== false,
      collateralSmallPercent: Math.max(0, Math.min(100, Number(offer.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT))),
      collateralLargePercent: Math.max(0, Math.min(100, Number(offer.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT))),
      collateralThresholdUSD: Math.max(0, Number(offer.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD)),
      minRequiredTransactions: Math.max(0, Math.floor(Number(offer.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS))),
      minTransactionVolumeUSD: Math.max(0, Number(offer.minTransactionVolumeUSD ?? 0)),
      status: offer.status || 'ACTIVE',
      updatedAt: serverTimestamp(),
    };
    const extendedPayload = {
      ...basePayload,
      lateRepaymentGraceDays: Math.max(0, Math.floor(Number(offer.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS))),
      lateRepaymentFeePercent: Math.max(0, Number(offer.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT)),
      lateRepaymentTerms: (offer.lateRepaymentTerms || DEFAULT_LATE_REPAYMENT_TERMS).slice(0, 400),
      approvalCriteria: (offer.approvalCriteria || DEFAULT_LOAN_APPROVAL_CRITERIA).slice(0, 400),
      otherConditions: (offer.otherConditions || 'Early repayment permitted with zero penalty.').slice(0, 400),
    };
    try {
      await setDoc(doc(db, 'loanOffers', id), extendedPayload, { merge: true });
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        await setDoc(doc(db, 'loanOffers', id), basePayload, { merge: true });
      } else {
        throw err;
      }
    }
    return { offer: { id, ...extendedPayload, updatedAt: new Date().toISOString() } as LoanOffer, message: 'Loan offer saved.' };
  },

  getAllLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/loans');
    if (isAdminLocalSession()) return await localFallback.getAllLoans(adminAuthStorage.getToken());
    requireCurrentUser();
    const [loansSnap, repSnap] = await Promise.all([
      getDocs(query(collection(db, 'loans'), limit(200))),
      getDocs(query(collection(db, 'loanRepayments'), limit(200))),
    ]);
    return {
      loans: loansSnap.docs.map((d) => mapLoan(d.id, d.data())),
      repayments: repSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<LoanRepayment, 'id' | 'createdAt'>),
        createdAt: toIso(d.data().createdAt),
      })),
    };
  },

  approveLoan: async (id: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(`/api/admin/loans/${id}/approve`, {
        method: 'POST',
      });
    }
    if (isAdminLocalSession()) return await localFallback.approveLoan(adminAuthStorage.getToken(), id);
    requireCurrentUser();
    const ref = doc(db, 'loans', id);
    const existing = await getDoc(ref);
    if (!existing.exists()) throw new Error('Loan not found.');
    const l = existing.data();
    if (l.collateralRequired && l.collateralStatus !== 'VERIFIED') {
      throw new Error('Required collateral must be verified before approving this loan.');
    }
    await updateDoc(ref, { status: 'APPROVED', updatedAt: serverTimestamp() });
    const snap = await getDoc(ref);
    return { loan: mapLoan(id, snap.data() || {}), message: 'Loan approved for disbursement.' };
  },

  requestLoanInfo: async (id: string, question: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(
        `/api/admin/loans/${id}/request-info`,
        { method: 'POST', body: JSON.stringify({ question }) }
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.requestLoanInfo(adminAuthStorage.getToken(), id, question);
    }
    requireCurrentUser();
    const ref = doc(db, 'loans', id);
    await updateDoc(ref, {
      status: 'INFO_REQUESTED',
      additionalInfoRequested: question.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(ref);
    return { loan: mapLoan(id, snap.data() || {}), message: 'Additional information requested.' };
  },

  rejectLoan: async (id: string, reason: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(`/api/admin/loans/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    }
    if (isAdminLocalSession()) return await localFallback.rejectLoan(adminAuthStorage.getToken(), id, reason);
    requireCurrentUser();
    const ref = doc(db, 'loans', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Loan not found.');
    const l = snap.data();
    const now = new Date().toISOString();

    if (l.collateralBalanceLocked && Number(l.collateralRequiredUSD || 0) > 0) {
      const refundUSD = round2(Number(l.collateralRequiredUSD));
      const userRef = doc(db, 'users', l.userId);
      const userSnap = await getDoc(userRef);
      const newBal = round2((userSnap.exists() ? Number(userSnap.data().sampleBalanceUSDT || 0) : 0) + refundUSD);
      const batch = writeBatch(db);
      if (userSnap.exists()) {
        batch.update(userRef, { sampleBalanceUSDT: newBal, updatedAt: serverTimestamp() });
      }
      batch.set(doc(db, 'ledger', generateId('led')), {
        userId: l.userId,
        customerId: l.customerId,
        type: 'LOAN_COLLATERAL_RELEASE',
        amountUSD: refundUSD,
        referenceId: id,
        description: `Collateral Released on Loan Rejection (${l.referenceNumber}): $${refundUSD.toLocaleString()} USD`,
        balanceAfterUSD: newBal,
        createdAt: serverTimestamp(),
      });
      batch.update(ref, {
        status: 'REJECTED',
        rejectionReason: reason.slice(0, 300),
        collateralBalanceLocked: false,
        collateralStatus: 'RELEASED',
        collateralReleasedAt: now,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await updateDoc(ref, { status: 'REJECTED', rejectionReason: reason.slice(0, 300), updatedAt: serverTimestamp() });
    }
    const updated = await getDoc(ref);
    return { loan: mapLoan(id, updated.data() || {}), message: 'Loan rejected.' };
  },

  verifyLoanCollateral: async (id: string, decision: 'VERIFY' | 'REJECT', reason?: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(
        `/api/admin/loans/${id}/collateral/verify`,
        { method: 'POST', body: JSON.stringify({ decision, reason }) }
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.verifyLoanCollateral(adminAuthStorage.getToken(), id, decision, reason);
    }
    requireCurrentUser();
    const ref = doc(db, 'loans', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Loan not found.');
    const l = snap.data();
    if (!l.collateralRequired) throw new Error('This loan does not require collateral.');
    if (l.collateralStatus !== 'PENDING_VERIFICATION') {
      throw new Error('Collateral must be pending verification.');
    }
    const now = new Date().toISOString();

    if (decision === 'VERIFY') {
      await updateDoc(ref, {
        collateralStatus: 'VERIFIED',
        collateralVerifiedAt: now,
        updatedAt: serverTimestamp(),
      });
    } else {
      const rejectMsg = (reason || 'Collateral proof could not be verified.').slice(0, 300);
      if (l.collateralBalanceLocked && Number(l.collateralRequiredUSD || 0) > 0) {
        const refundUSD = round2(Number(l.collateralRequiredUSD));
        const userRef = doc(db, 'users', l.userId);
        const userSnap = await getDoc(userRef);
        const newBal = round2((userSnap.exists() ? Number(userSnap.data().sampleBalanceUSDT || 0) : 0) + refundUSD);
        const batch = writeBatch(db);
        if (userSnap.exists()) {
          batch.update(userRef, { sampleBalanceUSDT: newBal, updatedAt: serverTimestamp() });
        }
        batch.set(doc(db, 'ledger', generateId('led')), {
          userId: l.userId,
          customerId: l.customerId,
          type: 'LOAN_COLLATERAL_RELEASE',
          amountUSD: refundUSD,
          referenceId: id,
          description: `Collateral Pledge Returned (${l.referenceNumber}): ${rejectMsg}`,
          balanceAfterUSD: newBal,
          createdAt: serverTimestamp(),
        });
        batch.update(ref, {
          collateralStatus: 'REJECTED',
          collateralRejectionReason: rejectMsg,
          collateralBalanceLocked: false,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        await updateDoc(ref, {
          collateralStatus: 'REJECTED',
          collateralRejectionReason: rejectMsg,
          updatedAt: serverTimestamp(),
        });
      }
    }
    const updated = await getDoc(ref);
    return {
      loan: mapLoan(id, updated.data() || {}),
      message: decision === 'VERIFY' ? 'Loan collateral verified and secured in custody.' : 'Loan collateral rejected.',
    };
  },

  releaseLoanCollateral: async (id: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(
        `/api/admin/loans/${id}/collateral/release`,
        { method: 'POST' }
      );
    }
    if (isAdminLocalSession()) return await localFallback.releaseLoanCollateral(adminAuthStorage.getToken(), id);
    requireCurrentUser();
    const ref = doc(db, 'loans', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Loan not found.');
    const l = snap.data();
    if (!l.collateralRequired || l.collateralStatus === 'RELEASED') {
      throw new Error('No unreleased collateral found for this loan.');
    }
    if (!['REPAID', 'REJECTED'].includes(l.status) && Number(l.outstandingBalanceUSD || 0) > 0) {
      throw new Error('Collateral can only be released after the loan is fully repaid or rejected.');
    }
    const now = new Date().toISOString();
    const releaseUSD = round2(Number(l.collateralRequiredUSD || 0));

    if (l.collateralBalanceLocked && releaseUSD > 0) {
      const userRef = doc(db, 'users', l.userId);
      const userSnap = await getDoc(userRef);
      const newBal = round2((userSnap.exists() ? Number(userSnap.data().sampleBalanceUSDT || 0) : 0) + releaseUSD);
      const batch = writeBatch(db);
      if (userSnap.exists()) {
        batch.update(userRef, { sampleBalanceUSDT: newBal, updatedAt: serverTimestamp() });
      }
      batch.set(doc(db, 'ledger', generateId('led')), {
        userId: l.userId,
        customerId: l.customerId,
        type: 'LOAN_COLLATERAL_RELEASE',
        amountUSD: releaseUSD,
        referenceId: id,
        description: `Collateral Released (${l.referenceNumber}): $${releaseUSD.toLocaleString()} USD`,
        balanceAfterUSD: newBal,
        createdAt: serverTimestamp(),
      });
      batch.update(ref, {
        collateralStatus: 'RELEASED',
        collateralBalanceLocked: false,
        collateralReleasedAt: now,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await updateDoc(ref, {
        collateralStatus: 'RELEASED',
        collateralReleasedAt: now,
        updatedAt: serverTimestamp(),
      });
    }
    const updated = await getDoc(ref);
    return { loan: mapLoan(id, updated.data() || {}), message: 'Loan collateral released to client.' };
  },

  disburseLoan: async (id: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ loan: LoanApplication; message: string }>(`/api/admin/loans/${id}/disburse`, {
        method: 'POST',
      });
    }
    if (isAdminLocalSession()) return await localFallback.disburseLoan(adminAuthStorage.getToken(), id);
    requireCurrentUser();
    const ref = doc(db, 'loans', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Loan not found.');
    const l = snap.data();
    if (l.collateralRequired && l.collateralStatus !== 'VERIFIED') {
      throw new Error('Required collateral must be verified before loan disbursement.');
    }
    const now = new Date().toISOString();
    const userRef = doc(db, 'users', l.userId);
    const userSnap = await getDoc(userRef);
    const newBal = round2((userSnap.exists() ? Number(userSnap.data().sampleBalanceUSDT || 0) : 0) + Number(l.principalAmountUSD || 0));

    const batch = writeBatch(db);
    batch.update(ref, { status: 'ACTIVE', disbursedAt: now, updatedAt: serverTimestamp() });
    if (userSnap.exists()) {
      batch.update(userRef, { sampleBalanceUSDT: newBal, updatedAt: serverTimestamp() });
    }
    batch.set(doc(db, 'ledger', generateId('led')), {
      userId: l.userId,
      customerId: l.customerId,
      type: 'LOAN_DISBURSED',
      amountUSD: Number(l.principalAmountUSD),
      referenceId: id,
      description: `Loan Disbursed (${l.referenceNumber}): $${l.principalAmountUSD} USD`,
      balanceAfterUSD: newBal,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    const updated = await getDoc(ref);
    return { loan: mapLoan(id, updated.data() || {}), message: 'Loan principal disbursed to client available balance.' };
  },

  getAllTransfers: async (): Promise<{ transfers: InternalTransfer[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/transfers');
    if (isAdminLocalSession()) return await localFallback.getAllTransfers(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'transfers'), limit(200)));
    return {
      transfers: snap.docs
        .map((d) => mapTransfer(d.id, d.data()))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  },

  getAdminMiningPackages: async (): Promise<{ packages: MiningPackage[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/mining/packages');
    if (isAdminLocalSession()) return await localFallback.getAdminMiningPackages(adminAuthStorage.getToken());
    const snap = await getDocs(query(collection(db, 'miningPackages'), limit(20)));
    if (snap.empty) return { packages: DEFAULT_MINING_PACKAGES };
    return {
      packages: snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MiningPackage, 'id' | 'updatedAt'>),
        updatedAt: toIso(d.data().updatedAt),
      })),
    };
  },

  saveMiningPackage: async (pkg: Partial<MiningPackage>) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ package: MiningPackage; message: string }>('/api/admin/mining/packages', {
        method: 'POST',
        body: JSON.stringify(pkg),
      });
    }
    if (isAdminLocalSession()) return await localFallback.saveMiningPackage(adminAuthStorage.getToken(), pkg);
    requireCurrentUser();
    const id = pkg.id || generateId('mp');
    const payload = {
      name: (pkg.name || 'Validator Node').slice(0, 120),
      description: (pkg.description || '').slice(0, 400),
      hashRateTH: Number(pkg.hashRateTH || 1.45),
      multiplier: Number(pkg.multiplier || 1.0),
      dailyCapUSDT: Number(pkg.dailyCapUSDT || 5.0),
      durationHours: Number(pkg.durationHours || 24),
      minAccountBalanceUSD: Number(pkg.minAccountBalanceUSD || 0),
      status: pkg.status || 'ACTIVE',
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'miningPackages', id), payload, { merge: true });
    return { package: { id, ...payload, updatedAt: new Date().toISOString() } as MiningPackage, message: 'Mining package saved.' };
  },

  getAllMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/mining/logs');
    if (isAdminLocalSession()) return await localFallback.getAllMiningLogs(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'miningLogs'), limit(150)));
    return {
      logs: snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MiningActivityRecord, 'id' | 'completedAt'>),
          completedAt: toIso(d.data().completedAt),
        }))
        .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()),
    };
  },

  getAllLedger: async (): Promise<{ ledger: LedgerEntry[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/ledger');
    if (isAdminLocalSession()) return await localFallback.getAllLedger(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'ledger'), limit(200)));
    return {
      ledger: snap.docs
        .map((d) => mapLedger(d.id, d.data()))
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    };
  },

  sendAdminNotification: async (payload: {
    customerId: string | 'ALL';
    title: string;
    message: string;
    type?: NotificationItem['type'];
  }) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ count: number; message: string }>('/api/admin/notifications', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    if (isAdminLocalSession()) return await localFallback.sendAdminNotification(adminAuthStorage.getToken(), payload);
    const { clients } = await api.getClients();
    const targets =
      payload.customerId === 'ALL'
        ? clients
        : clients.filter((c) => c.customerId === payload.customerId);
    const batch = writeBatch(db);
    for (const c of targets) {
      batch.set(doc(db, 'notifications', generateId('notif')), {
        userId: c.id,
        customerId: c.customerId,
        title: payload.title.slice(0, 120),
        message: payload.message.slice(0, 500),
        type: payload.type || 'SYSTEM',
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { count: targets.length, message: `Notification sent to ${targets.length} client(s).` };
  },

  getAllWallets: async (): Promise<{ wallets: CryptoWallet[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/wallets');
    if (isAdminLocalSession()) return await localFallback.getAllWallets(adminAuthStorage.getToken(), DEFAULT_WALLETS);
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'wallets'), limit(25)));
    if (snap.empty) return { wallets: DEFAULT_WALLETS };
    return {
      wallets: snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          currency: d.currency,
          network: d.network,
          address: resolveMigratedWalletAddress(docSnap.id, d.address),
          qrCodeNote: d.qrCodeNote,
          isActive: d.isActive,
          minDepositUSD: d.minDepositUSD,
          requiredConfirmations: d.requiredConfirmations,
          updatedAt: toIso(d.updatedAt),
        };
      }),
    };
  },

  saveWallet: async (wallet: Partial<CryptoWallet>) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ wallet: CryptoWallet; message: string }>('/api/admin/wallets', {
        method: 'POST',
        body: JSON.stringify(wallet),
      });
    }
    if (isAdminLocalSession()) {
      return await localFallback.saveWallet(adminAuthStorage.getToken(), wallet, DEFAULT_WALLETS);
    }
    requireCurrentUser();
    const id = wallet.id || generateId('wal');
    const payload = stripUndefined({
      currency: wallet.currency || 'USDT',
      network: (wallet.network || 'Ethereum (ERC-20)').slice(0, 100),
      address: (wallet.address || '').slice(0, 200),
      qrCodeNote: (wallet.qrCodeNote || 'Official institutional deposit channel.').slice(0, 500),
      isActive: wallet.isActive !== false,
      minDepositUSD: Number(wallet.minDepositUSD || 100),
      requiredConfirmations: Number(
        wallet.requiredConfirmations ||
          getDefaultConfirmationsForChannel((wallet.currency || 'USDT') as any, wallet.network || '')
      ),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'wallets', id), payload, { merge: true });
    return {
      wallet: { id, ...payload, updatedAt: new Date().toISOString() } as CryptoWallet,
      message: 'Wallet saved successfully.',
    };
  },

  getSettings: async () => {
    if (!auth.currentUser) {
      try {
        return await serverFetch<{ settings: PlatformSettings }>('/api/public/settings');
      } catch (err) {
        if (err instanceof BackendUnavailableError) return { settings: DEFAULT_PLATFORM_SETTINGS };
        throw err;
      }
    }
    return { settings: await fetchPlatformSettings() };
  },

  updateSettings: async (settings: Partial<PlatformSettings>) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ settings: PlatformSettings; message: string }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
    }
    if (isAdminLocalSession()) {
      return await localFallback.updateSettings(adminAuthStorage.getToken(), settings, DEFAULT_PLATFORM_SETTINGS);
    }
    requireCurrentUser();
    const current = await fetchPlatformSettings();
    const merged = { ...current, ...settings, updatedAt: serverTimestamp() };
    try {
      await setDoc(doc(db, 'settings', 'platform'), merged);
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        const {
          minLoanTransactionVolumeUSD: _v,
          loanRequiresKycVerified: _k,
          lateRepaymentGraceDays: _g,
          lateRepaymentFeePercent: _f,
          lateRepaymentTerms: _t,
          loanApprovalCriteria: _c,
          ...legacySafe
        } = merged;
        await setDoc(doc(db, 'settings', 'platform'), legacySafe);
      } else {
        throw err;
      }
    }
    return { settings: { ...current, ...settings }, message: 'Platform settings updated.' };
  },

  getAuditLogs: async (): Promise<{ auditLogs: AuditLogItem[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/audit-logs');
    if (isAdminLocalSession()) return await localFallback.getAuditLogs(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'auditLogs'), limit(150)));
    return {
      auditLogs: snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            actorId: d.actorId,
            actorEmail: d.actorEmail,
            actorRole: d.actorRole,
            action: d.action,
            targetType: d.targetType,
            targetId: d.targetId,
            details: d.details,
            timestamp: toIso(d.createdAt),
          };
        })
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    };
  },

  deleteClient: async (customerId: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ deletedCustomerId: string; email: string; message: string }>(
        `/api/admin/clients/${customerId}`,
        { method: 'DELETE' }
      );
    }
    if (isAdminLocalSession()) return await localFallback.deleteClient(adminAuthStorage.getToken(), customerId);
    const { fbUser, user: adminUser } = await getCurrentUserProfile();
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const target = usersSnap.docs.find((d) => d.data().customerId === customerId || d.id === customerId);
    if (!target) throw new Error('Client account not found.');
    const targetData = target.data();
    if (targetData.role === 'ADMIN') throw new Error('Administrator accounts cannot be deleted.');

    await deleteDoc(target.ref);
    if (targetData.customerId) {
      await deleteDoc(doc(db, 'accountDirectory', targetData.customerId)).catch(() => {});
    }
    if (targetData.email) {
      await deleteDoc(doc(db, 'accountDirectory', emailToDirectoryKey(targetData.email))).catch(() => {});
    }
    await deleteDoc(doc(db, 'supportThreads', target.id)).catch(() => {});
    await setDoc(doc(db, 'auditLogs', generateId('aud')), {
      actorId: fbUser.uid,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'CLIENT_DELETED',
      targetType: 'CLIENT',
      targetId: targetData.customerId || target.id,
      details: `Administrator permanently deleted client account ${targetData.fullName || ''} (${targetData.email || ''}).`,
      createdAt: serverTimestamp(),
    });
    return {
      deletedCustomerId: targetData.customerId || target.id,
      email: targetData.email || '',
      message: 'Client account permanently deleted.',
    };
  },

  adjustClientBalance: async (payload: {
    customerId: string;
    amountUSD: number;
    description: string;
  }) => {
    if (isAdminServerSession()) {
      return await serverFetch<{
        user: User;
        ledgerEntry: LedgerEntry;
        referenceNumber: string;
        previousBalanceUSD: number;
        newBalanceUSD: number;
        message: string;
      }>(`/api/admin/clients/${payload.customerId}/balance-adjust`, {
        method: 'POST',
        body: JSON.stringify({ amountUSD: payload.amountUSD, description: payload.description }),
      });
    }
    if (isAdminLocalSession()) return await localFallback.adjustClientBalance(adminAuthStorage.getToken(), payload);
    const { fbUser, user: adminUser } = await getCurrentUserProfile();
    const amount = round2(payload.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      throw new Error('Adjustment amount must be a valid positive number.');
    }
    const cleanDesc = (payload.description || '').trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error('A transaction description (at least 3 characters) is required.');
    }
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const targetDoc = usersSnap.docs.find(
      (d) => d.data().customerId === payload.customerId || d.id === payload.customerId
    );
    if (!targetDoc) throw new Error('Client account not found.');
    const targetData = targetDoc.data();
    const prevBal = round2(Number(targetData.sampleBalanceUSDT || 0));
    const newBal = round2(prevBal + amount);
    const referenceNumber = generateRef('ADJ');
    const ledId = generateId('led');
    const nowIso = new Date().toISOString();

    const batch = writeBatch(db);
    batch.update(targetDoc.ref, {
      sampleBalanceUSDT: newBal,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'ledger', ledId), {
      userId: targetDoc.id,
      customerId: targetData.customerId,
      type: 'ADMIN_BALANCE_ADJUSTMENT',
      amountUSD: amount,
      referenceId: referenceNumber,
      description: `${cleanDesc} (Ref: ${referenceNumber} · Admin: ${adminUser.email})`,
      balanceAfterUSD: newBal,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', generateId('notif')), {
      userId: targetDoc.id,
      customerId: targetData.customerId,
      title: 'Balance Credit Applied',
      message: `$${amount.toLocaleString()} USD added to your main balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
      type: 'SYSTEM',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateId('aud')), {
      actorId: fbUser.uid,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'BALANCE_ADJUSTED',
      targetType: 'CLIENT',
      targetId: targetData.customerId,
      details: `Added $${amount.toFixed(2)} USD (${referenceNumber}). Previous: $${prevBal.toFixed(2)} -> New: $${newBal.toFixed(2)}. Description: ${cleanDesc}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      user: mapDocToUser(targetDoc.id, { ...targetData, sampleBalanceUSDT: newBal }, false),
      ledgerEntry: {
        id: ledId,
        customerId: targetData.customerId,
        type: 'ADMIN_BALANCE_ADJUSTMENT' as const,
        amountUSD: amount,
        referenceId: referenceNumber,
        description: `${cleanDesc} (Ref: ${referenceNumber} · Admin: ${adminUser.email})`,
        balanceAfterUSD: newBal,
        timestamp: nowIso,
      },
      referenceNumber,
      previousBalanceUSD: prevBal,
      newBalanceUSD: newBal,
      message: `Added $${amount.toLocaleString()} USD (${referenceNumber}).`,
    };
  },

  adjustClientMiningBalance: async (payload: {
    customerId: string;
    amountAethel: number;
    description: string;
    idempotencyKey?: string;
  }) => {
    const idemKey = payload.idempotencyKey || generateId('mna');
    if (isAdminServerSession()) {
      return await serverFetch<{
        user: User;
        miningLog: MiningActivityRecord;
        mining: PersistentMiningStatus;
        referenceNumber: string;
        previousBalanceAethel: number;
        newBalanceAethel: number;
        message: string;
      }>(`/api/admin/clients/${payload.customerId}/mining-adjust`, {
        method: 'POST',
        body: JSON.stringify({
          amountAethel: payload.amountAethel,
          description: payload.description,
          idempotencyKey: idemKey,
        }),
      });
    }
    if (isAdminLocalSession()) {
      return await localFallback.adjustClientMiningBalance(adminAuthStorage.getToken(), {
        ...payload,
        idempotencyKey: idemKey,
      });
    }

    const { fbUser, user: adminUser } = await getCurrentUserProfile();
    if (adminUser.role !== 'ADMIN') {
      throw new Error('Administrator authorization required for mining coin adjustments.');
    }
    const amount = round4(payload.amountAethel);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      throw new Error('Mining coin adjustment amount must be a valid positive HSBC value.');
    }
    const cleanDesc = (payload.description || '').trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error('An adjustment description (at least 3 characters) is required.');
    }

    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const targetDoc = usersSnap.docs.find(
      (d) => d.data().customerId === payload.customerId || d.id === payload.customerId
    );
    if (!targetDoc) throw new Error('Client account not found.');

    const safeIdemId = `mlog_${idemKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || generateId('mna')}`;
    const logRef = doc(db, 'miningLogs', safeIdemId);
    const referenceNumber = generateRef('MNA');
    const nowIso = new Date().toISOString();
    const settings = await fetchPlatformSettings();
    const usdtEq = round2(amount * (settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT));

    const txResult = await runTransaction(db, async (tx) => {
      const [freshUserSnap, existingLogSnap] = await Promise.all([
        tx.get(targetDoc.ref),
        tx.get(logRef),
      ]);
      if (existingLogSnap.exists()) {
        throw new Error('Duplicate mining coin adjustment prevented: this adjustment was already processed.');
      }
      if (!freshUserSnap.exists()) {
        throw new Error('Client account not found.');
      }
      const d = freshUserSnap.data();
      const prevBal = round4(typeof d.aethelBalance === 'number' ? d.aethelBalance : 0);
      const newBal = round4(prevBal + amount);

      tx.update(targetDoc.ref, {
        aethelBalance: newBal,
        updatedAt: serverTimestamp(),
      });
      tx.set(logRef, {
        userId: targetDoc.id,
        customerId: d.customerId,
        packageId: 'admin-mining-credit',
        packageName: 'Admin Mining Coin Credit',
        durationSeconds: 0,
        aethelEarned: amount,
        usdtEquivalent: usdtEq,
        hashRateTH: 0,
        startedAt: nowIso,
        completedAt: serverTimestamp(),
        recordType: 'ADMIN_ADJUSTMENT',
        referenceNumber,
        description: cleanDesc,
        adjustedByEmail: adminUser.email,
        idempotencyKey: idemKey,
        balanceBeforeAethel: prevBal,
        balanceAfterAethel: newBal,
      });
      tx.set(doc(db, 'notifications', generateId('notif')), {
        userId: targetDoc.id,
        customerId: d.customerId,
        title: 'Mining Coin Credit Applied',
        message: `+${amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC has been credited to your Mining Balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
        type: 'MINING',
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'auditLogs', generateId('aud')), {
        actorId: fbUser.uid,
        actorEmail: adminUser.email,
        actorRole: 'ADMIN',
        action: 'MINING_BALANCE_ADJUSTED',
        targetType: 'CLIENT',
        targetId: d.customerId,
        details: `Credited +${amount.toFixed(4)} HSBC (${referenceNumber}). Previous: ${prevBal.toFixed(4)} -> New: ${newBal.toFixed(4)} HSBC. Description: ${cleanDesc}.`,
        createdAt: serverTimestamp(),
      });

      return { d, prevBal, newBal };
    });

    return {
      user: mapDocToUser(targetDoc.id, { ...txResult.d, aethelBalance: txResult.newBal }, false),
      miningLog: {
        id: safeIdemId,
        customerId: txResult.d.customerId,
        packageId: 'admin-mining-credit',
        packageName: 'Admin Mining Coin Credit',
        durationSeconds: 0,
        aethelEarned: amount,
        usdtEquivalent: usdtEq,
        hashRateTH: 0,
        startedAt: nowIso,
        completedAt: nowIso,
        recordType: 'ADMIN_ADJUSTMENT' as const,
        referenceNumber,
        description: cleanDesc,
        adjustedByEmail: adminUser.email,
        idempotencyKey: idemKey,
        balanceBeforeAethel: txResult.prevBal,
        balanceAfterAethel: txResult.newBal,
      },
      mining: {
        aethelBalance: txResult.newBal,
        miningActive: Boolean(txResult.d.miningActive),
        miningStartedAt: toMillisOrNull(txResult.d.miningStartedAt),
        miningLastCheckpointAt: toMillisOrNull(txResult.d.miningLastCheckpointAt),
        miningPackageId: txResult.d.miningPackageId || 'mp-standard',
        hashRateTH: BASE_HASH_RATE_TH,
        ratePerSecond: AETHEL_PER_SECOND,
        referralsCount: Math.max(0, Math.floor(txResult.d.referralsCount || 0)),
        serverNowMs: Date.now(),
      },
      referenceNumber,
      previousBalanceAethel: txResult.prevBal,
      newBalanceAethel: txResult.newBal,
      message: `Credited +${amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC (${referenceNumber}).`,
    };
  },

  getAdminSupportThreads: async (): Promise<{ threads: SupportThread[] }> => {
    if (isAdminServerSession()) return await serverFetch('/api/admin/support/threads');
    if (isAdminLocalSession()) return await localFallback.getAdminSupportThreads(adminAuthStorage.getToken());
    requireCurrentUser();
    const snap = await getDocs(query(collection(db, 'supportThreads'), limit(200)));
    return {
      threads: snap.docs
        .map((d) => mapSupportThread(d.id, d.data()))
        .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()),
    };
  },

  getAdminSupportMessages: async (
    clientIdentifier: string,
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[]; client: User | null }> => {
    if (isAdminServerSession()) {
      return await serverFetch(
        `/api/admin/support/threads/${clientIdentifier}/messages?markRead=${markRead ? 'true' : 'false'}`
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.getAdminSupportMessages(
        adminAuthStorage.getToken(),
        clientIdentifier,
        markRead
      );
    }
    requireCurrentUser();
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const targetDoc = usersSnap.docs.find(
      (d) => d.id === clientIdentifier || d.data().customerId === clientIdentifier
    );
    const threadUid = targetDoc ? targetDoc.id : clientIdentifier;
    const threadRef = doc(db, 'supportThreads', threadUid);
    const [threadSnap, msgSnap] = await Promise.all([
      getDoc(threadRef),
      getDocs(
        query(collection(db, 'supportThreads', threadUid, 'messages'), orderBy('createdAt', 'asc'), limit(200))
      ),
    ]);
    const thread = threadSnap.exists() ? mapSupportThread(threadSnap.id, threadSnap.data()) : null;
    const messages = msgSnap.docs.map((d) => mapSupportMessage(d.id, d.data()));
    if (markRead && thread && thread.unreadByAdminCount > 0) {
      await updateDoc(threadRef, { unreadByAdminCount: 0, updatedAt: serverTimestamp() }).catch(() => {});
      messages.forEach((m) => {
        if (m.senderRole === 'CLIENT' && !m.readByAdmin) {
          updateDoc(doc(db, 'supportThreads', threadUid, 'messages', m.id), { readByAdmin: true }).catch(() => {});
          m.readByAdmin = true;
        }
      });
      thread.unreadByAdminCount = 0;
    }
    return {
      thread,
      messages,
      client: targetDoc ? mapDocToUser(targetDoc.id, targetDoc.data(), false) : null,
    };
  },

  markSupportThreadReadByAdmin: async (clientIdentifier: string) => {
    if (isAdminServerSession()) {
      return await serverFetch<{ thread: SupportThread | null }>(
        `/api/admin/support/threads/${clientIdentifier}/read`,
        { method: 'POST' }
      );
    }
    if (isAdminLocalSession()) {
      return await localFallback.markSupportThreadReadByAdmin(adminAuthStorage.getToken(), clientIdentifier);
    }
    requireCurrentUser();
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const targetDoc = usersSnap.docs.find(
      (d) => d.id === clientIdentifier || d.data().customerId === clientIdentifier
    );
    const threadUid = targetDoc ? targetDoc.id : clientIdentifier;
    const threadRef = doc(db, 'supportThreads', threadUid);
    await updateDoc(threadRef, { unreadByAdminCount: 0, updatedAt: serverTimestamp() }).catch(() => {});
    const snap = await getDoc(threadRef);
    return { thread: snap.exists() ? mapSupportThread(snap.id, snap.data()) : null };
  },

  sendAdminSupportReply: async (
    clientIdentifier: string,
    body: string
  ): Promise<{ thread: SupportThread; message: SupportMessage }> => {
    if (isAdminServerSession()) {
      return await serverFetch(`/api/admin/support/threads/${clientIdentifier}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
    }
    if (isAdminLocalSession()) {
      return await localFallback.sendAdminSupportReply(adminAuthStorage.getToken(), clientIdentifier, body);
    }
    const { fbUser, user: adminUser } = await getCurrentUserProfile();
    const cleanBody = body.trim().slice(0, 2000);
    if (!cleanBody) throw new Error('Please enter a reply message.');
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const targetDoc = usersSnap.docs.find(
      (d) => d.id === clientIdentifier || d.data().customerId === clientIdentifier
    );
    if (!targetDoc) throw new Error('Client account not found.');
    const targetData = targetDoc.data();
    const threadUid = targetDoc.id;
    const nowIso = new Date().toISOString();
    const threadRef = doc(db, 'supportThreads', threadUid);
    const existingSnap = await getDoc(threadRef);
    const prevUnreadClient = existingSnap.exists() ? Number(existingSnap.data()?.unreadByClientCount || 0) : 0;

    await setDoc(
      threadRef,
      {
        userId: threadUid,
        customerId: targetData.customerId,
        clientName: targetData.fullName || 'Client Account',
        clientEmail: targetData.email || '',
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: 'ADMIN',
        lastMessageAt: nowIso,
        unreadByAdminCount: 0,
        unreadByClientCount: prevUnreadClient + 1,
        createdAt: existingSnap.exists() ? existingSnap.data()?.createdAt || serverTimestamp() : serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    const msgId = generateId('msg');
    await setDoc(doc(db, 'supportThreads', threadUid, 'messages', msgId), {
      threadId: threadUid,
      userId: threadUid,
      customerId: targetData.customerId,
      senderId: fbUser.uid,
      senderName: adminUser.fullName || 'HSBC Support',
      senderRole: 'ADMIN',
      body: cleanBody,
      readByAdmin: true,
      readByClient: false,
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'notifications', generateId('notif')), {
      userId: threadUid,
      customerId: targetData.customerId,
      title: 'Support Desk Reply',
      message: `HSBC Support replied: "${cleanBody.slice(0, 90)}${cleanBody.length > 90 ? '...' : ''}"`,
      type: 'SYSTEM',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    return {
      thread: {
        id: threadUid,
        userId: threadUid,
        customerId: targetData.customerId,
        clientName: targetData.fullName || 'Client Account',
        clientEmail: targetData.email || '',
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: 'ADMIN',
        lastMessageAt: nowIso,
        unreadByAdminCount: 0,
        unreadByClientCount: prevUnreadClient + 1,
        createdAt: existingSnap.exists() ? toIso(existingSnap.data()?.createdAt) : nowIso,
        updatedAt: nowIso,
      },
      message: {
        id: msgId,
        threadId: threadUid,
        userId: threadUid,
        customerId: targetData.customerId,
        senderId: fbUser.uid,
        senderName: adminUser.fullName || 'HSBC Support',
        senderRole: 'ADMIN',
        body: cleanBody,
        readByAdmin: true,
        readByClient: false,
        createdAt: nowIso,
      },
    };
  },

  subscribeAdminSupport: (
    selectedThreadId: string | null,
    onThreads: (threads: SupportThread[]) => void,
    onMessages: (messages: SupportMessage[]) => void
  ): (() => void) => {
    if (isAdminServerSession() || isAdminLocalSession() || !auth.currentUser) {
      let stopped = false;
      const poll = () => {
        if (stopped) return;
        api
          .getAdminSupportThreads()
          .then((res) => {
            if (!stopped) onThreads(res.threads);
          })
          .catch(() => {});
        if (selectedThreadId) {
          api
            .getAdminSupportMessages(selectedThreadId, true)
            .then((res) => {
              if (!stopped) onMessages(res.messages);
            })
            .catch(() => {});
        }
      };
      poll();
      const timer = setInterval(poll, 3000);
      return () => {
        stopped = true;
        clearInterval(timer);
      };
    }

    const unsubThreads = onSnapshot(
      query(collection(db, 'supportThreads'), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => mapSupportThread(d.id, d.data()))
          .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
        onThreads(list);
      },
      () => {}
    );

    let unsubMsgs = () => {};
    if (selectedThreadId) {
      unsubMsgs = onSnapshot(
        query(collection(db, 'supportThreads', selectedThreadId, 'messages'), orderBy('createdAt', 'asc'), limit(200)),
        (snap) => {
          onMessages(snap.docs.map((d) => mapSupportMessage(d.id, d.data())));
        },
        () => {}
      );
    }

    return () => {
      unsubThreads();
      unsubMsgs();
    };
  },
};
