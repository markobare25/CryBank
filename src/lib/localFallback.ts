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
  InternalTransfer,
  TransferRecipientPreview,
  MiningPackage,
  MiningActivityRecord,
  PersistentMiningStatus,
  LedgerEntry,
  PlatformSettings,
  NotificationItem,
  ClientFinancialOverview,
  CollateralMethod,
  CollateralAsset,
  LoanLimitAssessment,
  SupportThread,
  SupportMessage,
  AuditLogItem,
  AdminPlatformOverview,
  ReferralRecord,
  ReferralCommissionRecord,
  ReferralSummary,
} from '../types/index.ts';
import { validateStrongPassword, isUserVerified } from './countries.ts';
import {
  getDefaultFintechState,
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
  generateOwnReferralCode,
  normalizeReferralCodeInput,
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

const LOCAL_DB_KEY = 'hsbc_local_db_v2';
const LEGACY_SEED_ADMIN_EMAIL = 'admin@aethelgard.com';
const PERMANENT_ADMIN_SALT = '8bec6d00579df649a1fb7f5b3bdcb0e3';
const PERMANENT_ADMIN_HASH =
  '2372d3c300a4da1f468c15333841ddef14b4abbb5e761247a2f23579238f489eba2246ab8c3c0ed7b92f3df21ce1753b9c6ead4ff531ff37644848e6bd5a3b0b';

function getConfiguredSuperAdminEmail(): string {
  const envEmail =
    typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ADMIN_EMAIL
      ? String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ADMIN_EMAIL)
      : 'markobare25@gmail.com';
  return envEmail.trim().toLowerCase();
}

interface LocalUserRecord extends User {
  passwordHash: string;
  salt: string;
  passwordRotated?: boolean;
  passwordAlgo?: 'sha256' | 'pbkdf2-sha512';
  fintechState: UserFintechState;
}

interface LocalDbSchema {
  users: LocalUserRecord[];
  wallets?: CryptoWallet[];
  investmentPlans?: InvestmentPlan[];
  loanOffers?: LoanOffer[];
  miningPackages?: MiningPackage[];
  deposits: (DepositRequest & { userId: string })[];
  investments: (Investment & { userId: string })[];
  withdrawalMethods: (WithdrawalMethod & { userId: string })[];
  withdrawals: (WithdrawalRequest & { userId: string })[];
  loans: (LoanApplication & { userId: string })[];
  loanRepayments: (LoanRepayment & { userId: string })[];
  transfers: InternalTransfer[];
  miningLogs: (MiningActivityRecord & { userId: string })[];
  ledger: (LedgerEntry & { userId: string })[];
  notifications: (NotificationItem & { userId: string })[];
  auditLogs?: AuditLogItem[];
  settings?: PlatformSettings;
  supportThreads: SupportThread[];
  supportMessages: SupportMessage[];
  referrals?: ReferralRecord[];
  referralCommissions?: ReferralCommissionRecord[];
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 7)}`;
}

function generateRef(prefix: string): string {
  return `${prefix}-${Date.now().toString().slice(-5)}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function round4(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

async function hashPbkdf2Sha512(password: string, salt: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode(salt),
        iterations: 10000,
        hash: 'SHA-512',
      },
      key,
      512
    );
    return Array.from(new Uint8Array(bits))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return hashPassword(password, salt);
}

function generateSalt(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return Math.random().toString(36).substring(2, 14);
}

function buildSeedAdminRecord(superAdminEmail: string): LocalUserRecord {
  return {
    id: 'usr-admin-01',
    customerId: 'ADM-001',
    fullName: 'Super Administrator',
    email: superAdminEmail,
    phone: '',
    country: 'United Kingdom',
    role: 'ADMIN',
    kycStatus: 'VERIFIED',
    isVerified: true,
    status: 'ACTIVE',
    twoFactorEnabled: true,
    ownReferralCode: generateOwnReferralCode('ADM-001'),
    referralEarningsUSD: 0,
    createdAt: '2026-01-10T08:00:00.000Z',
    salt: PERMANENT_ADMIN_SALT,
    passwordHash: PERMANENT_ADMIN_HASH,
    passwordRotated: false,
    passwordAlgo: 'pbkdf2-sha512',
    fintechState: getDefaultFintechState(),
  };
}

async function verifyAdminRecordPassword(
  adminRecord: LocalUserRecord | undefined,
  password: string
): Promise<boolean> {
  const permanentComputed = await hashPbkdf2Sha512(password, PERMANENT_ADMIN_SALT);
  if (permanentComputed === PERMANENT_ADMIN_HASH) {
    return true;
  }
  if (adminRecord?.passwordHash && adminRecord?.salt) {
    if (adminRecord.passwordAlgo === 'pbkdf2-sha512' || adminRecord.salt === PERMANENT_ADMIN_SALT) {
      const pbkdf2Computed = await hashPbkdf2Sha512(password, adminRecord.salt);
      if (pbkdf2Computed === adminRecord.passwordHash) return true;
    }
    const shaComputed = await hashPassword(password, adminRecord.salt);
    if (shaComputed === adminRecord.passwordHash) return true;
  }
  return false;
}

function sanitizeUser(record: LocalUserRecord): User {
  const {
    passwordHash: _,
    salt: __,
    fintechState: ___,
    passwordRotated: ____,
    passwordAlgo: _____,
    ...user
  } = record;
  return user;
}

function buildLocalClientOverview(db: LocalDbSchema, user: LocalUserRecord): ClientFinancialOverview {
  const avail = round2(user.fintechState?.sampleBalanceUSDT || 0);
  const activeInvestments = db.investments.filter((i) => i.userId === user.id && i.status === 'ACTIVE');
  const activeInvested = round2(activeInvestments.reduce((sum, i) => sum + i.principalAmountUSD, 0));
  const completedInvested = round2(
    db.investments
      .filter((i) => i.userId === user.id && (i.status === 'MATURED' || i.status === 'EARLY_WITHDRAWN'))
      .reduce((sum, i) => sum + i.principalAmountUSD, 0)
  );
  const aethel = round4(user.fintechState?.aethelBalance || 0);
  const miningUSD = round2(aethel * TOKEN_PRICE_USDT);
  const outstandingLoans = round2(
    db.loans
      .filter((l) => l.userId === user.id && (l.status === 'ACTIVE' || l.status === 'DISBURSED'))
      .reduce((sum, l) => sum + l.outstandingBalanceUSD, 0)
  );
  const pendingDepositsUSD = round2(
    db.deposits
      .filter((d) => d.userId === user.id && d.status !== 'CONFIRMED' && d.status !== 'REJECTED')
      .reduce((sum, d) => sum + d.intendedAmountUSD, 0)
  );
  const pendingWithdrawalsUSD = round2(
    db.withdrawals
      .filter((w) => w.userId === user.id && w.status !== 'COMPLETED' && w.status !== 'REJECTED')
      .reduce((sum, w) => sum + w.amountUSD, 0)
  );
  const weeklyRate = db.settings?.weeklyReturnRate ?? 0.02;

  return {
    totalBalanceUSD: round2(avail + activeInvested + miningUSD),
    availableBalanceUSD: avail,
    totalInvestedUSD: round2(activeInvested + completedInvested),
    activeInvestmentsUSD: activeInvested,
    completedInvestmentsUSD: completedInvested,
    totalEarningsUSD: round2(
      db.investments
        .filter((i) => i.userId === user.id)
        .reduce((sum, i) => sum + (i.accumulatedEarningsUSD || 0), 0)
    ),
    miningBalanceAethel: aethel,
    miningBalanceUSD: miningUSD,
    outstandingLoanBalanceUSD: outstandingLoans,
    totalDepositsUSD: round2(
      db.deposits
        .filter((d) => d.userId === user.id && d.status === 'CONFIRMED')
        .reduce((sum, d) => sum + d.intendedAmountUSD, 0)
    ),
    totalWithdrawalsUSD: round2(
      db.withdrawals
        .filter((w) => w.userId === user.id && w.status === 'COMPLETED')
        .reduce((sum, w) => sum + w.amountUSD, 0)
    ),
    totalTransfersInUSD: round2(
      db.transfers
        .filter((t) => t.recipientCustomerId === user.customerId)
        .reduce((sum, t) => sum + t.amountUSD, 0)
    ),
    totalTransfersOutUSD: round2(
      db.transfers
        .filter((t) => t.senderCustomerId === user.customerId)
        .reduce((sum, t) => sum + t.amountUSD, 0)
    ),
    pendingDepositsUSD,
    pendingWithdrawalsUSD,
    weeklyProjectedEarningsUSD: round2(activeInvested * weeklyRate),
    monthlyActivity: [],
    balanceHistory: [],
    investmentPerformance: [],
  };
}

async function loadDb(): Promise<LocalDbSchema> {
  try {
    const raw =
      localStorage.getItem(LOCAL_DB_KEY) ||
      localStorage.getItem('aethelgard_local_db_v2') ||
      localStorage.getItem('aethelgard_local_db_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
      if (Array.isArray(parsed.users)) {
        const legacyDemoIds = new Set(['usr-client-01', 'usr-client-02']);
        const superAdminEmail = getConfiguredSuperAdminEmail();
        let adminAdded = false;
        let filteredUsers: LocalUserRecord[] = parsed.users
          .filter((u) => !legacyDemoIds.has(u.id))
          .map((u) => {
            const normalized: LocalUserRecord = {
              ...u,
              isVerified: Boolean(u.isVerified || u.kycStatus === 'VERIFIED'),
            };
            if (
              normalized.role === 'ADMIN' &&
              normalized.email.trim().toLowerCase() === LEGACY_SEED_ADMIN_EMAIL
            ) {
              adminAdded = true;
              return {
                ...normalized,
                fullName: 'Super Administrator',
                email: superAdminEmail,
                phone: '',
                salt: PERMANENT_ADMIN_SALT,
                passwordHash: PERMANENT_ADMIN_HASH,
                passwordRotated: false,
                passwordAlgo: 'pbkdf2-sha512',
              };
            }
            if (
              normalized.role === 'ADMIN' &&
              normalized.email.trim().toLowerCase() === superAdminEmail &&
              (!normalized.passwordHash || !normalized.salt)
            ) {
              adminAdded = true;
              return {
                ...normalized,
                salt: PERMANENT_ADMIN_SALT,
                passwordHash: PERMANENT_ADMIN_HASH,
                passwordRotated: false,
                passwordAlgo: 'pbkdf2-sha512',
              };
            }
            return normalized;
          });
        if (!filteredUsers.some((u) => u.role === 'ADMIN' && u.email.trim().toLowerCase() === superAdminEmail)) {
          filteredUsers.unshift(buildSeedAdminRecord(superAdminEmail));
          adminAdded = true;
        }
        const filteredLedger = Array.isArray(parsed.ledger)
          ? parsed.ledger.filter((l) => l.id !== 'led-seed-local-1' && !legacyDemoIds.has(l.userId))
          : [];
        const referralsList: ReferralRecord[] = Array.isArray(parsed.referrals) ? [...parsed.referrals] : [];
        const commissionsList: ReferralCommissionRecord[] = Array.isArray(parsed.referralCommissions)
          ? [...parsed.referralCommissions]
          : [];
        const seenCodes = new Set<string>();
        let referralsMigrated = false;
        for (const u of filteredUsers) {
          let code = normalizeReferralCodeInput(u.ownReferralCode) || generateOwnReferralCode(u.customerId);
          if (seenCodes.has(code)) {
            code = generateOwnReferralCode(u.customerId, u.id);
          }
          seenCodes.add(code);
          if (u.ownReferralCode !== code) {
            u.ownReferralCode = code;
            referralsMigrated = true;
          }
        }
        for (const u of filteredUsers) {
          const verifiedCount = referralsList.filter(
            (r) => r.referrerCustomerId === u.customerId && r.verificationStatus === 'VERIFIED'
          ).length;
          if (u.fintechState && u.fintechState.referralsCount !== verifiedCount) {
            u.fintechState.referralsCount = verifiedCount;
            referralsMigrated = true;
          }
          const earnedSum = round2(
            commissionsList
              .filter((c) => c.referrerCustomerId === u.customerId)
              .reduce((sum, c) => sum + c.commissionUSD, 0)
          );
          if ((u.referralEarningsUSD ?? 0) !== earnedSum) {
            u.referralEarningsUSD = earnedSum;
            referralsMigrated = true;
          }
        }

        const cleaned: LocalDbSchema = {
          users: filteredUsers,
          wallets: Array.isArray(parsed.wallets) ? parsed.wallets : undefined,
          investmentPlans:
            Array.isArray(parsed.investmentPlans) && parsed.investmentPlans.length > 0
              ? parsed.investmentPlans
              : undefined,
          loanOffers:
            Array.isArray(parsed.loanOffers) && parsed.loanOffers.length > 0
              ? parsed.loanOffers
              : undefined,
          miningPackages:
            Array.isArray(parsed.miningPackages) && parsed.miningPackages.length > 0
              ? parsed.miningPackages
              : undefined,
          deposits: Array.isArray(parsed.deposits) ? parsed.deposits : [],
          investments: Array.isArray(parsed.investments) ? parsed.investments : [],
          withdrawalMethods: Array.isArray(parsed.withdrawalMethods) ? parsed.withdrawalMethods : [],
          withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
          loans: Array.isArray(parsed.loans) ? parsed.loans : [],
          loanRepayments: Array.isArray(parsed.loanRepayments) ? parsed.loanRepayments : [],
          transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
          miningLogs: Array.isArray(parsed.miningLogs) ? parsed.miningLogs : [],
          ledger: filteredLedger,
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          settings: parsed.settings,
          supportThreads: Array.isArray(parsed.supportThreads) ? parsed.supportThreads : [],
          supportMessages: Array.isArray(parsed.supportMessages) ? parsed.supportMessages : [],
          referrals: referralsList,
          referralCommissions: commissionsList,
        };
        if (filteredUsers.length !== parsed.users.length || adminAdded || referralsMigrated) {
          saveDb(cleaned);
        }
        return cleaned;
      }
    }
  } catch {
    // Fall through
  }

  const initial: LocalDbSchema = {
    users: [buildSeedAdminRecord(getConfiguredSuperAdminEmail())],
    deposits: [],
    investments: [],
    withdrawalMethods: [],
    withdrawals: [],
    loans: [],
    loanRepayments: [],
    transfers: [],
    miningLogs: [],
    ledger: [],
    notifications: [],
    auditLogs: [],
    supportThreads: [],
    supportMessages: [],
    referrals: [],
    referralCommissions: [],
  };
  saveDb(initial);
  return initial;
}

function saveDb(db: LocalDbSchema): void {
  try {
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
  } catch (err) {
    console.error('Failed saving local account state:', err);
  }
}

function makeToken(user: User): string {
  return `local:${user.id}:${user.customerId}`;
}

async function requireUser(db: LocalDbSchema, token: string | null): Promise<LocalUserRecord> {
  if (!token || !token.startsWith('local:')) {
    throw new Error('Authentication required. Please sign in.');
  }
  const [, userId, customerId] = token.split(':');
  const user = db.users.find((u) => u.id === userId && u.customerId === customerId);
  if (!user) throw new Error('Session expired. Please sign in again.');
  if (user.status === 'SUSPENDED') {
    throw new Error('This account has been restricted by compliance oversight.');
  }
  return user;
}

async function requireAdmin(db: LocalDbSchema, token: string | null): Promise<LocalUserRecord> {
  const user = await requireUser(db, token);
  if (user.role !== 'ADMIN') {
    throw new Error('Administrator clearance required for this operation.');
  }
  return user;
}

export const localFallback = {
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
    const db = await loadDb();
    const cleanEmail = payload.email.trim().toLowerCase();
    if (!payload.fullName.trim() || !cleanEmail || !payload.password) {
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
      throw new Error('You must accept both the Terms & Conditions and Privacy Policy.');
    }
    if (db.users.some((u) => u.email.trim().toLowerCase() === cleanEmail)) {
      throw new Error('Email already in use. Please sign in instead.');
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(payload.password, salt);
    const numericIndices = db.users
      .map((u) => {
        const m = u.customerId.match(/^CLT-(\d+)$/);
        return m ? parseInt(m[1], 10) : 8920;
      })
      .filter((n) => Number.isFinite(n));
    const customerId = `CLT-${Math.max(8920, ...numericIndices) + 1}`;
    const userId = generateId('usr');
    let ownReferralCode = generateOwnReferralCode(customerId);
    if (db.users.some((u) => u.ownReferralCode === ownReferralCode)) {
      ownReferralCode = generateOwnReferralCode(customerId, userId);
    }

    const codeInput = normalizeReferralCodeInput(payload.referralCode);
    const referrer = codeInput
      ? db.users.find(
          (u) =>
            u.email.toLowerCase() !== cleanEmail &&
            u.customerId.toUpperCase() !== customerId.toUpperCase() &&
            (u.ownReferralCode?.toUpperCase() === codeInput ||
              u.customerId.toUpperCase() === codeInput ||
              `HSBC-${u.customerId.replace(/[^A-Z0-9]/gi, '').toUpperCase()}` === codeInput)
        )
      : undefined;
    const now = new Date().toISOString();

    const newUser: LocalUserRecord = {
      id: userId,
      customerId,
      fullName: payload.fullName.trim().slice(0, 120),
      email: cleanEmail.slice(0, 200),
      phone: (payload.phone || '').trim().slice(0, 40),
      country: payload.country || 'United Kingdom',
      role: 'CLIENT',
      kycStatus: 'UNVERIFIED',
      isVerified: false,
      status: 'ACTIVE',
      twoFactorEnabled: false,
      referralCode: codeInput || undefined,
      ownReferralCode,
      referredBy: referrer?.customerId,
      referredByUserId: referrer?.id,
      referredByCustomerId: referrer?.customerId,
      referredByCode: referrer?.ownReferralCode,
      referralEarningsUSD: 0,
      createdAt: now,
      salt,
      passwordHash,
      fintechState: getDefaultFintechState(),
    };

    db.users.push(newUser);
    if (referrer && referrer.ownReferralCode) {
      if (!db.referrals) db.referrals = [];
      const masked = maskReferralEmail(cleanEmail);
      db.referrals.push({
        id: generateId('ref'),
        referrerUserId: referrer.id,
        referrerCustomerId: referrer.customerId,
        referrerCode: referrer.ownReferralCode,
        refereeUserId: userId,
        refereeCustomerId: customerId,
        refereeName: newUser.fullName,
        refereeIdentifier: masked ? `${customerId} · ${masked}` : customerId,
        registeredAt: now,
        verificationStatus: 'PENDING',
        investmentStatus: 'NONE',
        totalInvestedUSD: 0,
        totalProfitGeneratedUSD: 0,
        commissionEarnedUSD: 0,
        createdAt: now,
        updatedAt: now,
      });
    }
    db.notifications.unshift({
      id: generateId('notif'),
      userId,
      customerId,
      title: 'Identity Verification Required',
      message: `Welcome to HSBC Capital (${customerId}). Complete your Identity Verification to unlock live trading, deposits, and withdrawals.`,
      type: 'SECURITY',
      read: false,
      timestamp: now,
    });
    saveDb(db);

    const user = sanitizeUser(newUser);
    return { user, token: makeToken(user), message: 'Account registered successfully.' };
  },

  login: async (payload: { email: string; password: string }) => {
    const db = await loadDb();
    const cleanEmail = payload.email.trim().toLowerCase();
    const record = db.users.find((u) => u.email.trim().toLowerCase() === cleanEmail);
    if (!record) throw new Error('Invalid email or password.');
    if (record.status === 'SUSPENDED') {
      throw new Error('This account has been suspended by compliance oversight.');
    }
    let passwordMatched = false;
    if (record.passwordAlgo === 'pbkdf2-sha512' || record.salt === PERMANENT_ADMIN_SALT) {
      const pbkdf2Hash = await hashPbkdf2Sha512(payload.password, record.salt);
      passwordMatched = pbkdf2Hash === record.passwordHash;
    } else {
      const candidateHash = await hashPassword(payload.password, record.salt);
      passwordMatched = candidateHash === record.passwordHash;
    }
    if (!passwordMatched) throw new Error('Invalid email or password.');
    const user = sanitizeUser(record);
    return { user, token: makeToken(user), message: 'Authenticated successfully.' };
  },

  forgotPassword: async (email: string) => ({
    message: `If ${email.trim()} is registered, password recovery instructions have been sent.`,
  }),

  getMe: async (token: string | null): Promise<{ user: User }> => {
    const db = await loadDb();
    return { user: sanitizeUser(await requireUser(db, token)) };
  },

  updateProfile: async (
    token: string | null,
    updates: { fullName?: string; phone?: string; country?: string; twoFactorEnabled?: boolean }
  ) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    if (updates.fullName?.trim()) record.fullName = updates.fullName.trim().slice(0, 120);
    if (typeof updates.phone === 'string') record.phone = updates.phone.trim().slice(0, 40);
    if (updates.country?.trim()) record.country = updates.country.trim().slice(0, 80);
    if (typeof updates.twoFactorEnabled === 'boolean') record.twoFactorEnabled = updates.twoFactorEnabled;
    saveDb(db);
    return { user: sanitizeUser(record), message: 'Profile preferences saved.' };
  },

  submitKyc: async (token: string | null): Promise<{ user: User; message: string }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    record.kycStatus = 'SUBMITTED';
    saveDb(db);
    return { user: sanitizeUser(record), message: 'Identity documentation submitted for compliance review.' };
  },

  completeIdentityVerification: async (
    token: string | null,
    details: KycVerificationData
  ): Promise<{ user: User; message: string }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    if (
      !details.fullLegalName?.trim() ||
      !details.dateOfBirth?.trim() ||
      !details.documentNumber?.trim() ||
      !details.countryOfResidence?.trim() ||
      !details.stateOrCity?.trim() ||
      !details.zipCode?.trim() ||
      !details.documentType ||
      !details.frontDocumentName?.trim() ||
      !details.backDocumentName?.trim()
    ) {
      throw new Error('All personal details, document selection, and document uploads are required.');
    }
    const now = new Date().toISOString();
    record.fullName = details.fullLegalName.trim().slice(0, 120);
    record.country = details.countryOfResidence.trim().slice(0, 80);
    record.kycStatus = 'VERIFIED';
    record.isVerified = true;
    record.kycDetails = {
      ...details,
      verifiedAt: now,
    };

    if (!db.referrals) db.referrals = [];
    const referral = db.referrals.find((r) => r.refereeCustomerId === record.customerId);
    if (referral) {
      const masked = maskReferralEmail(record.email);
      referral.refereeName = record.fullName;
      referral.refereeIdentifier = masked ? `${record.customerId} · ${masked}` : record.customerId;
      const wasPending = referral.verificationStatus !== 'VERIFIED';
      referral.verificationStatus = 'VERIFIED';
      referral.verifiedAt = referral.verifiedAt || now;
      referral.updatedAt = now;
      const referrer = db.users.find((u) => u.customerId === referral.referrerCustomerId);
      if (referrer) {
        if (!referrer.fintechState) referrer.fintechState = getDefaultFintechState();
        referrer.fintechState.referralsCount = db.referrals.filter(
          (r) => r.referrerCustomerId === referrer.customerId && r.verificationStatus === 'VERIFIED'
        ).length;
        if (wasPending) {
          db.notifications.unshift({
            id: generateId('notif'),
            userId: referrer.id,
            customerId: referrer.customerId,
            title: 'New Verified Referral',
            message: `${record.fullName} (${record.customerId}) completed identity verification via your referral link.`,
            type: 'REFERRAL',
            read: false,
            timestamp: now,
          });
        }
      }
    }

    db.notifications.unshift({
      id: generateId('notif'),
      userId: record.id,
      customerId: record.customerId,
      title: 'Identity Verified',
      message: 'Congratulations! You have been fully verified. Live trading, deposits, and withdrawals are now unlocked.',
      type: 'SECURITY',
      read: false,
      timestamp: now,
    });
    saveDb(db);
    return { user: sanitizeUser(record), message: 'Congratulations! You have been fully verified.' };
  },

  getFintechState: async (token: string | null): Promise<Partial<UserFintechState>> => {
    const { mining } = await localFallback.getMiningState(token);
    const db = await loadDb();
    const record = await requireUser(db, token);
    const verifiedCount = (db.referrals || []).filter(
      (r) => r.referrerCustomerId === record.customerId && r.verificationStatus === 'VERIFIED'
    ).length;
    return {
      ...record.fintechState,
      aethelBalance: mining.aethelBalance,
      referralsCount: verifiedCount,
    };
  },

  saveFintechState: async (token: string | null, _state: UserFintechState): Promise<void> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const verifiedCount = (db.referrals || []).filter(
      (r) => r.referrerCustomerId === record.customerId && r.verificationStatus === 'VERIFIED'
    ).length;
    record.fintechState = {
      ...getDefaultFintechState(),
      ...record.fintechState,
      aethelBalance: record.fintechState?.aethelBalance ?? 0,
      referralsCount: verifiedCount,
    };
    saveDb(db);
  },

  getDeposits: async (token: string | null): Promise<{ deposits: DepositRequest[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return {
      deposits: db.deposits.filter((d) => d.userId === record.id).map(({ userId: _, ...rest }) => rest),
    };
  },

  submitDeposit: async (
    token: string | null,
    payload: {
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
    },
    settings: PlatformSettings
  ) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    if (!isUserVerified(record)) {
      throw new Error('Complete your Identity Verification to unlock deposits.');
    }
    const amount = round2(payload.intendedAmountUSD);
    if (!amount || amount < settings.minDepositUSD) {
      throw new Error(`Minimum deposit is $${settings.minDepositUSD.toLocaleString()} USD.`);
    }
    const cleanTxHash = payload.txHash?.trim() || undefined;
    const now = new Date().toISOString();
    const linkedLoan = payload.loanId
      ? db.loans.find((l) => l.id === payload.loanId && l.userId === record.id)
      : undefined;
    const deposit: DepositRequest = {
      id: generateId('dep'),
      referenceNumber: generateRef('DEP'),
      customerId: record.customerId,
      userEmail: record.email,
      method: payload.method || 'CRYPTO',
      currency: payload.currency,
      network: payload.network,
      walletAddress: payload.walletAddress,
      intendedAmountUSD: amount,
      cryptoAmount: payload.cryptoAmount,
      txHash: cleanTxHash,
      proofFileName: payload.proofFileName,
      proofNote: payload.proofNote,
      purpose: linkedLoan || payload.purpose === 'LOAN_COLLATERAL' ? 'LOAN_COLLATERAL' : 'GENERAL',
      loanId: linkedLoan?.id || payload.loanId,
      loanReferenceNumber: linkedLoan?.referenceNumber || payload.loanReferenceNumber,
      status: cleanTxHash ? 'PENDING_CONFIRMATION' : 'AWAITING_PAYMENT',
      confirmations: cleanTxHash ? 2 : 0,
      requiredConfirmations: getDefaultConfirmationsForChannel(payload.currency, payload.network),
      createdAt: now,
      updatedAt: now,
    };
    db.deposits.unshift({ ...deposit, userId: record.id });
    if (linkedLoan) {
      linkedLoan.collateralDepositId = deposit.id;
      linkedLoan.collateralMethod = 'CRYPTO_ESCROW';
      linkedLoan.collateralAsset = deposit.currency;
      linkedLoan.collateralNetwork = deposit.network;
      linkedLoan.collateralWalletAddress = deposit.walletAddress;
      linkedLoan.collateralTxHash = cleanTxHash;
      linkedLoan.collateralStatus = 'AWAITING_PAYMENT';
      linkedLoan.collateralRejectionReason = undefined;
      linkedLoan.collateralSubmittedAt = now;
      linkedLoan.updatedAt = now;
    }
    saveDb(db);
    return {
      deposit,
      message: linkedLoan
        ? 'Collateral deposit recorded — Awaiting Payment verification.'
        : 'Deposit recorded. Awaiting verification.',
    };
  },

  updateDepositTxHash: async (
    token: string | null,
    id: string,
    payload: { txHash: string; proofFileName?: string; proofNote?: string }
  ) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const dep = db.deposits.find((d) => d.id === id && d.userId === record.id);
    if (!dep) throw new Error('Deposit not found');
    const now = new Date().toISOString();
    dep.txHash = payload.txHash.trim();
    if (payload.proofFileName) dep.proofFileName = payload.proofFileName;
    if (payload.proofNote) dep.proofNote = payload.proofNote;
    dep.status = 'PENDING_CONFIRMATION';
    dep.confirmations = 3;
    dep.updatedAt = now;
    if (dep.loanId) {
      const linkedLoan = db.loans.find((l) => l.id === dep.loanId && l.userId === record.id);
      if (linkedLoan && linkedLoan.collateralStatus !== 'VERIFIED' && linkedLoan.collateralStatus !== 'RELEASED') {
        linkedLoan.collateralTxHash = dep.txHash;
        linkedLoan.collateralSubmittedAt = now;
        linkedLoan.collateralStatus = 'AWAITING_PAYMENT';
        linkedLoan.updatedAt = now;
      }
    }
    saveDb(db);
    const { userId: _, ...clean } = dep;
    return { deposit: clean, message: 'Settlement proof submitted. Awaiting verification.' };
  },

  getInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> => ({
    plans: DEFAULT_INVESTMENT_PLANS,
  }),

  getInvestments: async (token: string | null): Promise<{ investments: Investment[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return {
      investments: db.investments.filter((i) => i.userId === record.id).map(({ userId: _, ...rest }) => rest),
    };
  },

  activateInvestment: async (
    token: string | null,
    payload: { principalAmountUSD: number; termsAccepted: boolean; planId?: string; durationWeeks?: number },
    settings: PlatformSettings
  ) => {
    if (!payload.termsAccepted) throw new Error('You must review and accept the HSBC Investment Agreement.');
    const db = await loadDb();
    const record = await requireUser(db, token);
    if (!isUserVerified(record)) {
      throw new Error('Complete your Identity Verification to unlock live trading and investments.');
    }
    const plan = DEFAULT_INVESTMENT_PLANS.find((p) => p.id === payload.planId) || DEFAULT_INVESTMENT_PLANS[0];
    const principal = round2(payload.principalAmountUSD);
    if (!principal || principal < plan.minInvestmentUSD) {
      throw new Error(`Minimum investment is $${plan.minInvestmentUSD.toLocaleString()} USD.`);
    }
    const avail = record.fintechState.sampleBalanceUSDT || 0;
    if (avail < principal) {
      throw new Error(`Insufficient available balance. Available: $${avail.toLocaleString()} USD.`);
    }
    const now = new Date();
    const durationWeeks = payload.durationWeeks || plan.durationOptionsWeeks[0] || settings.defaultTermDurationWeeks;
    const weeklyRate = plan.weeklyRate;
    const inv: Investment = {
      id: generateId('inv'),
      customerId: record.customerId,
      planId: plan.id,
      planName: plan.name,
      principalAmountUSD: principal,
      weeklyRate,
      durationWeeks,
      paymentFrequency: plan.paymentFrequency,
      earlyWithdrawalAllowed: plan.earlyWithdrawalAllowed,
      earlyWithdrawalPenaltyPercent: plan.earlyWithdrawalPenaltyPercent,
      startDate: now.toISOString(),
      maturityDate: new Date(now.getTime() + durationWeeks * 7 * 86400000).toISOString(),
      accumulatedEarningsUSD: 0,
      expectedTotalEarningsUSD: round2(principal * weeklyRate * durationWeeks),
      lastAccrualDate: now.toISOString(),
      nextAccrualDate: new Date(now.getTime() + 7 * 86400000).toISOString(),
      status: 'ACTIVE',
      termsApproved: true,
      termsVersion: 'v3.0-2026',
      createdAt: now.toISOString(),
    };
    record.fintechState.sampleBalanceUSDT = round2(Math.max(0, avail - principal));
    record.fintechState.investedBalanceUSDT = round2((record.fintechState.investedBalanceUSDT || 0) + principal);
    db.investments.unshift({ ...inv, userId: record.id });
    db.ledger.unshift({
      id: generateId('led'),
      userId: record.id,
      customerId: record.customerId,
      type: 'INVESTMENT_COMMITTED',
      amountUSD: -principal,
      referenceId: inv.id,
      description: `Allocated $${principal.toLocaleString()} USD to ${plan.name}`,
      balanceAfterUSD: record.fintechState.sampleBalanceUSDT,
      timestamp: now.toISOString(),
    });
    const refRec = (db.referrals || []).find((r) => r.refereeCustomerId === record.customerId);
    if (refRec) {
      refRec.investmentStatus = 'ACTIVE';
      refRec.totalInvestedUSD = round2((refRec.totalInvestedUSD || 0) + principal);
      refRec.updatedAt = now.toISOString();
    }
    saveDb(db);
    return { investment: inv, message: `Investment of $${principal.toLocaleString()} USD activated.` };
  },

  withdrawInvestment: async (token: string | null, investmentId: string, mode: 'MATURED' | 'EARLY') => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const inv = db.investments.find((i) => i.id === investmentId && i.userId === record.id);
    if (!inv || inv.status !== 'ACTIVE') throw new Error('Active investment not found.');
    const isMature = new Date() >= new Date(inv.maturityDate);
    if (mode === 'MATURED' && !isMature) throw new Error('Investment has not reached maturity yet.');
    const penalty = !isMature ? round2(inv.principalAmountUSD * ((inv.earlyWithdrawalPenaltyPercent || 10) / 100)) : 0;
    const releasedUSD = round2(inv.principalAmountUSD - penalty);
    inv.status = isMature ? 'MATURED' : 'EARLY_WITHDRAWN';
    inv.closedAt = new Date().toISOString();
    record.fintechState.sampleBalanceUSDT = round2((record.fintechState.sampleBalanceUSDT || 0) + releasedUSD);
    record.fintechState.investedBalanceUSDT = round2(Math.max(0, (record.fintechState.investedBalanceUSDT || 0) - inv.principalAmountUSD));
    db.ledger.unshift({
      id: generateId('led'),
      userId: record.id,
      customerId: record.customerId,
      type: inv.status === 'MATURED' ? 'INVESTMENT_PRINCIPAL_RELEASE' : 'INVESTMENT_EARLY_EXIT',
      amountUSD: releasedUSD,
      referenceId: inv.id,
      description: `Investment principal released ($${releasedUSD.toLocaleString()} USD)`,
      balanceAfterUSD: record.fintechState.sampleBalanceUSDT,
      timestamp: new Date().toISOString(),
    });
    const refRec = (db.referrals || []).find((r) => r.refereeCustomerId === record.customerId);
    if (refRec) {
      const hasActive = db.investments.some((i) => i.userId === record.id && i.status === 'ACTIVE');
      refRec.investmentStatus = hasActive ? 'ACTIVE' : 'MATURED';
      refRec.updatedAt = new Date().toISOString();
    }
    saveDb(db);
    const { userId: _, ...cleanInv } = inv;
    return { investment: cleanInv, releasedUSD, penaltyUSD: penalty, message: `Released $${releasedUSD.toLocaleString()} USD.` };
  },

  getWithdrawalMethods: async (token: string | null): Promise<{ methods: WithdrawalMethod[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return {
      methods: db.withdrawalMethods.filter((m) => m.userId === record.id).map(({ userId: _, ...rest }) => rest),
    };
  },

  saveWithdrawalMethod: async (
    token: string | null,
    payload: { label: string; type: 'CRYPTO'; currency: WithdrawalMethod['currency']; network: string; destinationAddress: string; isDefault?: boolean }
  ) => {
    const addrCheck = validateCryptoAddress(payload.currency, payload.network, payload.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || 'Invalid destination wallet address for selected network.');
    }
    const db = await loadDb();
    const record = await requireUser(db, token);
    if (payload.isDefault) {
      db.withdrawalMethods.forEach((m) => {
        if (m.userId === record.id) m.isDefault = false;
      });
    }
    const method: WithdrawalMethod = {
      id: generateId('wm'),
      customerId: record.customerId,
      label: payload.label.trim(),
      type: payload.type,
      currency: payload.currency,
      network: payload.network,
      destinationAddress: payload.destinationAddress.trim(),
      isDefault: Boolean(payload.isDefault),
      createdAt: new Date().toISOString(),
    };
    db.withdrawalMethods.push({ ...method, userId: record.id });
    saveDb(db);
    return { method, message: 'Beneficiary withdrawal method saved.' };
  },

  deleteWithdrawalMethod: async (token: string | null, id: string) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    db.withdrawalMethods = db.withdrawalMethods.filter((m) => !(m.id === id && m.userId === record.id));
    saveDb(db);
    return { success: true };
  },

  getWithdrawals: async (token: string | null): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return {
      withdrawals: db.withdrawals.filter((w) => w.userId === record.id).map(({ userId: _, ...rest }) => rest),
    };
  },

  submitWithdrawal: async (
    token: string | null,
    payload: { currency: WithdrawalRequest['currency']; network: string; destinationAddress: string; beneficiaryLabel?: string; amountUSD: number },
    settings: PlatformSettings
  ) => {
    const addrCheck = validateCryptoAddress(payload.currency, payload.network, payload.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || 'Invalid destination wallet address for selected network.');
    }
    const db = await loadDb();
    const record = await requireUser(db, token);
    if (!isUserVerified(record)) {
      throw new Error('Complete your Identity Verification to unlock withdrawals.');
    }
    const amountUSD = round2(payload.amountUSD);
    if (!amountUSD || amountUSD < settings.minWithdrawalUSD) {
      throw new Error(`Minimum withdrawal amount is $${settings.minWithdrawalUSD.toLocaleString()} USD.`);
    }
    const avail = record.fintechState.sampleBalanceUSDT || 0;
    if (avail < amountUSD) {
      throw new Error(`Withdrawal exceeds available balance ($${avail.toLocaleString()} USD).`);
    }
    const feeUSD = round2(amountUSD * settings.withdrawalFeePercentage);
    const netAmountUSD = round2(amountUSD - feeUSD);
    const now = new Date().toISOString();
    const withdrawal: WithdrawalRequest = {
      id: generateId('wth'),
      referenceNumber: generateRef('WTH'),
      customerId: record.customerId,
      userEmail: record.email,
      currency: payload.currency,
      network: payload.network,
      destinationAddress: payload.destinationAddress.trim(),
      beneficiaryLabel: payload.beneficiaryLabel,
      amountUSD,
      feeUSD,
      netAmountUSD,
      status: 'SUBMITTED',
      submittedAt: now,
    };
    record.fintechState.sampleBalanceUSDT = round2(Math.max(0, avail - amountUSD));
    db.withdrawals.unshift({ ...withdrawal, userId: record.id });
    db.ledger.unshift({
      id: generateId('led'),
      userId: record.id,
      customerId: record.customerId,
      type: 'WITHDRAWAL_LOCK',
      amountUSD: -amountUSD,
      referenceId: withdrawal.id,
      description: `Withdrawal Requested (${withdrawal.referenceNumber}): $${amountUSD.toLocaleString()} USD`,
      balanceAfterUSD: record.fintechState.sampleBalanceUSDT,
      timestamp: now,
    });
    saveDb(db);
    return { withdrawal, message: 'Withdrawal request submitted for review.' };
  },

  getLoanOffers: async (): Promise<{ offers: LoanOffer[] }> => ({ offers: DEFAULT_LOAN_OFFERS }),

  getLoans: async (token: string | null): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return {
      loans: db.loans.filter((l) => l.userId === record.id).map(({ userId: _, ...rest }) => rest),
      repayments: db.loanRepayments.filter((r) => r.userId === record.id).map(({ userId: _, ...rest }) => rest),
    };
  },

  assessLoanLimit: async (
    token: string | null,
    offerId?: string
  ): Promise<{ assessment: LoanLimitAssessment }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const offer =
      (offerId ? DEFAULT_LOAN_OFFERS.find((o) => o.id === offerId) : undefined) ||
      DEFAULT_LOAN_OFFERS[0];
    const userLedger = db.ledger.filter((l) => l.userId === record.id);
    const userRepayments = db.loanRepayments.filter((r) => r.userId === record.id);
    const activeInvested = round2(
      db.investments
        .filter((i) => i.userId === record.id && i.status === 'ACTIVE')
        .reduce((sum, i) => sum + i.principalAmountUSD, 0)
    );
    const totalDepositsUSD = round2(
      db.deposits
        .filter((d) => d.userId === record.id && d.status === 'CONFIRMED')
        .reduce((sum, d) => sum + d.intendedAmountUSD, 0)
    );
    const outstandingLoanBalanceUSD = round2(
      db.loans
        .filter((l) => l.userId === record.id && (l.status === 'ACTIVE' || l.status === 'DISBURSED'))
        .reduce((sum, l) => sum + l.outstandingBalanceUSD, 0)
    );
    const miningBalanceUSD = round2((record.fintechState.aethelBalance || 0) * TOKEN_PRICE_USDT);
    return {
      assessment: assessClientLoanLimit({
        user: record,
        offer,
        ledger: userLedger,
        repayments: userRepayments,
        overview: {
          availableBalanceUSD: round2(record.fintechState.sampleBalanceUSDT || 0),
          activeInvestmentsUSD: activeInvested,
          totalDepositsUSD,
          outstandingLoanBalanceUSD,
          miningBalanceUSD,
        },
      }),
    };
  },

  applyForLoan: async (
    token: string | null,
    payload: {
      offerId: string;
      principalAmountUSD: number;
      durationMonths: number;
      purpose: string;
      proceedWithCollateralArrangement?: boolean;
    }
  ) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const offer = DEFAULT_LOAN_OFFERS.find((o) => o.id === payload.offerId) || DEFAULT_LOAN_OFFERS[0];
    const userLedger = db.ledger.filter((l) => l.userId === record.id);
    const userRepayments = db.loanRepayments.filter((r) => r.userId === record.id);
    const eligibility = evaluateLoanEligibility({
      user: record,
      offer,
      ledger: userLedger,
    });
    const assessment = assessClientLoanLimit({
      user: record,
      offer,
      ledger: userLedger,
      repayments: userRepayments,
      overview: {
        availableBalanceUSD: round2(record.fintechState.sampleBalanceUSDT || 0),
        activeInvestmentsUSD: round2(
          db.investments
            .filter((i) => i.userId === record.id && i.status === 'ACTIVE')
            .reduce((sum, i) => sum + i.principalAmountUSD, 0)
        ),
        totalDepositsUSD: round2(
          db.deposits
            .filter((d) => d.userId === record.id && d.status === 'CONFIRMED')
            .reduce((sum, d) => sum + d.intendedAmountUSD, 0)
        ),
        outstandingLoanBalanceUSD: round2(
          db.loans
            .filter((l) => l.userId === record.id && (l.status === 'ACTIVE' || l.status === 'DISBURSED'))
            .reduce((sum, l) => sum + l.outstandingBalanceUSD, 0)
        ),
        miningBalanceUSD: round2((record.fintechState.aethelBalance || 0) * TOKEN_PRICE_USDT),
      },
    });

    const principal = round2(payload.principalAmountUSD);
    const minAllowed = Math.max(offer.minLoanUSD, DEFAULT_MIN_LOAN_USD);
    const maxAllowed = Math.min(offer.maxLoanUSD, DEFAULT_MAX_LOAN_USD, assessment.assessedLimitUSD || DEFAULT_MAX_LOAN_USD);
    if (!principal || principal < minAllowed || principal > maxAllowed) {
      throw new Error(
        `Loan amount must be between $${minAllowed.toLocaleString()} and your assessed limit of $${maxAllowed.toLocaleString()} USD.`
      );
    }

    const collateral = calculateRequiredCollateral(principal, offer);
    if (!eligibility.hasRequiredHistory) {
      if (!(payload.proceedWithCollateralArrangement && collateral.collateralRequired)) {
        throw new Error(LOAN_ELIGIBILITY_ERROR);
      }
    }
    if (!eligibility.kycOk) {
      throw new Error(eligibility.reason || 'This credit facility requires KYC verification.');
    }

    const quote = calculateLoanQuote(principal, offer.monthlyInterestRatePercent, payload.durationMonths, offer.repaymentFrequency);
    const now = new Date().toISOString();
    const loan: LoanApplication = {
      id: generateId('loan'),
      referenceNumber: generateRef('LN'),
      customerId: record.customerId,
      userEmail: record.email,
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
      collateralStatus: collateral.collateralRequired ? 'AWAITING_PAYMENT' : 'NOT_REQUIRED',
      collateralBalanceLocked: false,
      assessedLimitUSD: assessment.assessedLimitUSD,
      collateralArrangementAccepted: Boolean(payload.proceedWithCollateralArrangement && collateral.collateralRequired),
      status: 'PENDING',
      schedule: quote.schedule,
      createdAt: now,
      updatedAt: now,
    };
    db.loans.unshift({ ...loan, userId: record.id });
    saveDb(db);
    return { loan, message: `Loan application ${loan.referenceNumber} submitted.` };
  },

  submitLoanCollateral: async (
    token: string | null,
    loanId: string,
    payload: {
      method: CollateralMethod;
      asset?: CollateralAsset;
      network?: string;
      walletAddress?: string;
      txHash?: string;
      proofNote?: string;
    }
  ) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const loan = db.loans.find((l) => l.id === loanId && l.userId === record.id);
    if (!loan) throw new Error('Loan application not found.');
    if (!loan.collateralRequired || !(loan.collateralRequiredUSD && loan.collateralRequiredUSD > 0)) {
      throw new Error('This loan does not require collateral.');
    }
    const now = new Date().toISOString();
    const requiredUSD = round2(loan.collateralRequiredUSD);

    if (payload.method === 'BALANCE_PLEDGE') {
      if (loan.collateralBalanceLocked) throw new Error('Collateral is already pledged.');
      const avail = round2(record.fintechState.sampleBalanceUSDT || 0);
      if (avail < requiredUSD) {
        throw new Error(`Insufficient available balance ($${avail.toLocaleString()} USD) for $${requiredUSD.toLocaleString()} USD collateral.`);
      }
      record.fintechState.sampleBalanceUSDT = round2(avail - requiredUSD);
      db.ledger.unshift({
        id: generateId('led'),
        userId: record.id,
        customerId: record.customerId,
        type: 'LOAN_COLLATERAL_LOCK',
        amountUSD: -requiredUSD,
        referenceId: loan.id,
        description: `Refundable Collateral Custody Lock (${loan.referenceNumber}): $${requiredUSD.toLocaleString()} USD`,
        balanceAfterUSD: record.fintechState.sampleBalanceUSDT,
        timestamp: now,
      });
      loan.collateralMethod = 'BALANCE_PLEDGE';
      loan.collateralAsset = 'USD_BALANCE';
      loan.collateralNetwork = 'HSBC Custody Reserve';
      loan.collateralWalletAddress = 'INTERNAL_SEGREGATED_CUSTODY';
      loan.collateralBalanceLocked = true;
    } else {
      const cleanTx = (payload.txHash || '').trim();
      if (cleanTx.length < 10) throw new Error('Enter a valid blockchain transaction hash (min 10 chars).');
      loan.collateralMethod = 'CRYPTO_ESCROW';
      loan.collateralAsset = payload.asset || 'USDT';
      loan.collateralNetwork = payload.network || 'Ethereum (USDT ERC-20)';
      loan.collateralWalletAddress = payload.walletAddress || '';
      loan.collateralTxHash = cleanTx;
    }
    loan.collateralProofNote = payload.proofNote?.trim();
    loan.collateralStatus = 'PENDING_VERIFICATION';
    loan.collateralRejectionReason = undefined;
    loan.collateralSubmittedAt = now;
    loan.updatedAt = now;
    saveDb(db);
    const { userId: _, ...cleanLoan } = loan;
    return { loan: cleanLoan, message: 'Collateral submitted and pending verification.' };
  },

  respondLoanInfo: async (token: string | null, loanId: string, response: string) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const loan = db.loans.find((l) => l.id === loanId && l.userId === record.id);
    if (!loan) throw new Error('Loan not found.');
    loan.clientInfoResponse = response.trim();
    loan.status = 'PENDING';
    loan.updatedAt = new Date().toISOString();
    saveDb(db);
    const { userId: _, ...clean } = loan;
    return { loan: clean, message: 'Additional details submitted.' };
  },

  repayLoan: async (token: string | null, loanId: string, amountUSD: number, note?: string) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const loan = db.loans.find((l) => l.id === loanId && l.userId === record.id);
    if (!loan || (loan.status !== 'ACTIVE' && loan.status !== 'DISBURSED')) {
      throw new Error('Active loan not found.');
    }
    const amt = round2(amountUSD);
    const avail = record.fintechState.sampleBalanceUSDT || 0;
    if (amt <= 0 || amt > avail) throw new Error('Insufficient available balance for repayment.');
    const applied = Math.min(amt, loan.outstandingBalanceUSD);
    loan.outstandingBalanceUSD = round2(Math.max(0, loan.outstandingBalanceUSD - applied));
    loan.totalPaidUSD = round2(loan.totalPaidUSD + applied);
    if (loan.outstandingBalanceUSD <= 0.01) {
      loan.outstandingBalanceUSD = 0;
      loan.status = 'REPAID';
      loan.repaidAt = new Date().toISOString();
    }
    record.fintechState.sampleBalanceUSDT = round2(avail - applied);
    const repayment: LoanRepayment = {
      id: generateId('rpy'),
      loanId: loan.id,
      customerId: record.customerId,
      amountUSD: applied,
      principalPaidUSD: applied,
      interestPaidUSD: 0,
      remainingBalanceAfterUSD: loan.outstandingBalanceUSD,
      referenceNumber: generateRef('RPY'),
      note,
      createdAt: new Date().toISOString(),
    };
    db.loanRepayments.unshift({ ...repayment, userId: record.id });
    db.ledger.unshift({
      id: generateId('led'),
      userId: record.id,
      customerId: record.customerId,
      type: 'LOAN_REPAYMENT',
      amountUSD: -applied,
      referenceId: repayment.id,
      description: `Loan Repayment ${repayment.referenceNumber} for ${loan.referenceNumber}`,
      balanceAfterUSD: record.fintechState.sampleBalanceUSDT,
      timestamp: new Date().toISOString(),
    });
    saveDb(db);
    const { userId: _, ...cleanLoan } = loan;
    return { loan: cleanLoan, repayment, message: `Repayment of $${applied.toLocaleString()} USD processed.` };
  },

  lookupTransferRecipient: async (token: string | null, identifier: string): Promise<{ recipient: TransferRecipientPreview }> => {
    const db = await loadDb();
    const sender = await requireUser(db, token);
    const clean = identifier.trim().toLowerCase();
    const target = db.users.find(
      (u) => u.customerId.toLowerCase() === clean || u.email.toLowerCase() === clean
    );
    if (!target) throw new Error('Recipient account not found.');
    if (target.id === sender.id) throw new Error('Cannot transfer to your own account.');
    return {
      recipient: {
        customerId: target.customerId,
        displayName: target.fullName,
        email: target.email,
        status: target.status,
      },
    };
  },

  getTransfers: async (token: string | null): Promise<{ transfers: InternalTransfer[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return {
      transfers: db.transfers.filter(
        (t) => t.senderCustomerId === record.customerId || t.recipientCustomerId === record.customerId
      ),
    };
  },

  executeTransfer: async (
    token: string | null,
    payload: { recipientIdentifier: string; amountUSD: number; note?: string; idempotencyKey?: string }
  ) => {
    const db = await loadDb();
    const sender = await requireUser(db, token);
    const idemKey = payload.idempotencyKey || generateId('idem');
    const dup = db.transfers.find((t) => t.senderCustomerId === sender.customerId && t.idempotencyKey === idemKey);
    if (dup) return { transfer: dup, message: 'Transfer processed.' };

    const clean = payload.recipientIdentifier.trim().toLowerCase();
    const recipient = db.users.find(
      (u) => u.customerId.toLowerCase() === clean || u.email.toLowerCase() === clean
    );
    if (!recipient) throw new Error('Recipient account not found.');
    if (recipient.id === sender.id) throw new Error('Cannot transfer to your own account.');
    const amount = round2(payload.amountUSD);
    if (!amount || amount <= 0) throw new Error('Enter a valid positive transfer amount.');
    const avail = sender.fintechState.sampleBalanceUSDT || 0;
    if (avail < amount) throw new Error(`Insufficient balance ($${avail.toLocaleString()} USD).`);

    sender.fintechState.sampleBalanceUSDT = round2(avail - amount);
    recipient.fintechState.sampleBalanceUSDT = round2((recipient.fintechState.sampleBalanceUSDT || 0) + amount);

    const now = new Date().toISOString();
    const transfer: InternalTransfer = {
      id: generateId('trf'),
      referenceNumber: generateRef('TRF'),
      senderUserId: sender.id,
      senderCustomerId: sender.customerId,
      senderName: sender.fullName,
      senderEmail: sender.email,
      recipientUserId: recipient.id,
      recipientCustomerId: recipient.customerId,
      recipientName: recipient.fullName,
      recipientEmail: recipient.email,
      amountUSD: amount,
      feeUSD: 0,
      note: payload.note?.trim(),
      idempotencyKey: idemKey,
      status: 'COMPLETED',
      createdAt: now,
    };
    db.transfers.unshift(transfer);
    db.ledger.unshift({
      id: generateId('led'),
      userId: sender.id,
      customerId: sender.customerId,
      type: 'TRANSFER_OUT',
      amountUSD: -amount,
      referenceId: transfer.id,
      description: `Transfer Sent (${transfer.referenceNumber}) to ${recipient.fullName}`,
      balanceAfterUSD: sender.fintechState.sampleBalanceUSDT,
      timestamp: now,
    });
    db.ledger.unshift({
      id: generateId('led'),
      userId: recipient.id,
      customerId: recipient.customerId,
      type: 'TRANSFER_IN',
      amountUSD: amount,
      referenceId: transfer.id,
      description: `Transfer Received (${transfer.referenceNumber}) from ${sender.fullName}`,
      balanceAfterUSD: recipient.fintechState.sampleBalanceUSDT,
      timestamp: now,
    });
    saveDb(db);
    return { transfer, message: `Transferred $${amount.toLocaleString()} USD to ${recipient.fullName}.` };
  },

  getMiningPackages: async (): Promise<{ packages: MiningPackage[] }> => ({ packages: DEFAULT_MINING_PACKAGES }),

  getMiningState: async (token: string | null): Promise<{ mining: PersistentMiningStatus }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const nowMs = Date.now();
    if (!record.fintechState) record.fintechState = getDefaultFintechState();
    const m = record.fintechState.mining || getDefaultFintechState().mining;
    const verifiedReferralsCount = (db.referrals || []).filter(
      (r) => r.referrerCustomerId === record.customerId && r.verificationStatus === 'VERIFIED'
    ).length;
    const pkg =
      DEFAULT_MINING_PACKAGES.find((p) => p.id === (m.activePackageId || 'mp-standard')) ||
      DEFAULT_MINING_PACKAGES[0];
    const mult = pkg?.multiplier || 1.0;
    const ratePerSecond = AETHEL_PER_SECOND * mult;
    const hashRateTH = round2(BASE_HASH_RATE_TH * mult);

    let changed = false;
    if (m.isMining && typeof m.sessionStartedAt === 'number') {
      const cycleEndMs = m.sessionStartedAt + CYCLE_DURATION_SECONDS * 1000;
      const effectiveNowMs = Math.min(nowMs, cycleEndMs);
      const checkpointMs =
        typeof (m as any).lastCheckpointAt === 'number'
          ? (m as any).lastCheckpointAt
          : m.sessionStartedAt;
      if (effectiveNowMs > checkpointMs) {
        const earned = round4(((effectiveNowMs - checkpointMs) / 1000) * ratePerSecond);
        if (earned > 0) {
          record.fintechState.aethelBalance = round4((record.fintechState.aethelBalance || 0) + earned);
          (m as any).lastCheckpointAt = effectiveNowMs;
          changed = true;
        }
      }
      if (nowMs >= cycleEndMs) {
        m.isMining = false;
        m.sessionStartedAt = null;
        (m as any).lastCheckpointAt = null;
        changed = true;
      }
    }
    if (changed) saveDb(db);
    return {
      mining: {
        aethelBalance: round4(record.fintechState.aethelBalance || 0),
        miningActive: Boolean(m.isMining),
        miningStartedAt: m.sessionStartedAt ?? null,
        miningLastCheckpointAt: (m as any).lastCheckpointAt ?? m.sessionStartedAt ?? null,
        miningPackageId: pkg.id,
        hashRateTH,
        ratePerSecond,
        referralsCount: verifiedReferralsCount,
        serverNowMs: nowMs,
      },
    };
  },

  startMining: async (token: string | null, packageId?: string): Promise<{ mining: PersistentMiningStatus }> => {
    await localFallback.getMiningState(token);
    const db = await loadDb();
    const record = await requireUser(db, token);
    const nowMs = Date.now();
    if (!record.fintechState) record.fintechState = getDefaultFintechState();
    const m = record.fintechState.mining || getDefaultFintechState().mining;
    if (!m.isMining) {
      m.isMining = true;
      m.sessionStartedAt = nowMs;
      (m as any).lastCheckpointAt = nowMs;
      if (packageId) m.activePackageId = packageId;
      record.fintechState.mining = m;
      saveDb(db);
    }
    return await localFallback.getMiningState(token);
  },

  syncMining: async (token: string | null): Promise<{ mining: PersistentMiningStatus }> => {
    return await localFallback.getMiningState(token);
  },

  stopMining: async (token: string | null): Promise<{ mining: PersistentMiningStatus }> => {
    await localFallback.getMiningState(token);
    const db = await loadDb();
    const record = await requireUser(db, token);
    const nowMs = Date.now();
    const m = record.fintechState.mining || getDefaultFintechState().mining;
    const verifiedReferralsCount = (db.referrals || []).filter(
      (r) => r.referrerCustomerId === record.customerId && r.verificationStatus === 'VERIFIED'
    ).length;
    const pkg =
      DEFAULT_MINING_PACKAGES.find((p) => p.id === (m.activePackageId || 'mp-standard')) ||
      DEFAULT_MINING_PACKAGES[0];
    const mult = pkg?.multiplier || 1.0;
    const ratePerSecond = AETHEL_PER_SECOND * mult;
    const hashRateTH = round2(BASE_HASH_RATE_TH * mult);

    if (m.isMining && typeof m.sessionStartedAt === 'number') {
      m.isMining = false;
      m.sessionStartedAt = null;
      (m as any).lastCheckpointAt = null;
      record.fintechState.mining = m;
      saveDb(db);
    }

    return {
      mining: {
        aethelBalance: round4(record.fintechState.aethelBalance || 0),
        miningActive: false,
        miningStartedAt: null,
        miningLastCheckpointAt: null,
        miningPackageId: pkg.id,
        hashRateTH,
        ratePerSecond,
        referralsCount: verifiedReferralsCount,
        serverNowMs: nowMs,
      },
    };
  },

  getMiningLogs: async (token: string | null): Promise<{ logs: MiningActivityRecord[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return { logs: db.miningLogs.filter((l) => l.userId === record.id).map(({ userId: _, ...rest }) => rest) };
  },

  recordMiningLog: async (
    token: string | null,
    payload: { packageId?: string; packageName: string; durationSeconds: number; aethelEarned: number; hashRateTH: number; startedAt: string }
  ) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const log: MiningActivityRecord = {
      id: generateId('mlog'),
      customerId: record.customerId,
      packageId: payload.packageId,
      packageName: payload.packageName,
      durationSeconds: payload.durationSeconds,
      aethelEarned: round4(payload.aethelEarned),
      usdtEquivalent: round2(payload.aethelEarned * TOKEN_PRICE_USDT),
      hashRateTH: payload.hashRateTH,
      startedAt: payload.startedAt,
      completedAt: new Date().toISOString(),
    };
    return { log };
  },

  getLedger: async (token: string | null): Promise<{ ledger: LedgerEntry[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return { ledger: db.ledger.filter((l) => l.userId === record.id).map(({ userId: _, ...rest }) => rest) };
  },

  getReferrals: async (token: string | null): Promise<ReferralSummary> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    if (!record.ownReferralCode) {
      let code = generateOwnReferralCode(record.customerId);
      if (db.users.some((u) => u.id !== record.id && u.ownReferralCode === code)) {
        code = generateOwnReferralCode(record.customerId, record.id);
      }
      record.ownReferralCode = code;
      saveDb(db);
    }
    const verifiedReferrals = (db.referrals || [])
      .filter((r) => r.referrerCustomerId === record.customerId && r.verificationStatus === 'VERIFIED')
      .map((r) => {
        const referee = db.users.find((u) => u.customerId === r.refereeCustomerId);
        const refereeInvs = db.investments.filter((i) => i.customerId === r.refereeCustomerId);
        const investmentStatus: ReferralRecord['investmentStatus'] = refereeInvs.some(
          (i) => i.status === 'ACTIVE'
        )
          ? 'ACTIVE'
          : refereeInvs.length > 0
          ? 'MATURED'
          : 'NONE';
        const commissionSum = round2(
          (db.referralCommissions || [])
            .filter((c) => c.referrerCustomerId === record.customerId && c.refereeCustomerId === r.refereeCustomerId)
            .reduce((sum, c) => sum + c.commissionUSD, 0)
        );
        const masked = referee ? maskReferralEmail(referee.email) : '';
        return {
          ...r,
          refereeName: referee?.fullName || r.refereeName,
          refereeIdentifier: referee
            ? masked
              ? `${referee.customerId} · ${masked}`
              : referee.customerId
            : r.refereeIdentifier,
          investmentStatus,
          commissionEarnedUSD: commissionSum,
        };
      })
      .sort(
        (a, b) =>
          new Date(b.verifiedAt || b.registeredAt).getTime() -
          new Date(a.verifiedAt || a.registeredAt).getTime()
      );
    const totalReferralEarningsUSD = round2(
      (db.referralCommissions || [])
        .filter((c) => c.referrerCustomerId === record.customerId)
        .reduce((sum, c) => sum + c.commissionUSD, 0)
    );
    return {
      referralCode: record.ownReferralCode,
      verifiedReferralsCount: verifiedReferrals.length,
      totalReferralEarningsUSD,
      commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
      referrals: verifiedReferrals,
    };
  },

  getNotifications: async (token: string | null): Promise<{ notifications: NotificationItem[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return {
      notifications: db.notifications.filter((n) => n.userId === record.id).map(({ userId: _, ...rest }) => rest),
    };
  },

  markNotificationRead: async (token: string | null, id: string) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const notif = db.notifications.find((n) => n.id === id && n.userId === record.id);
    if (notif) {
      notif.read = true;
      saveDb(db);
    }
    return { success: true };
  },

  markAllNotificationsRead: async (token: string | null) => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    db.notifications.forEach((n) => {
      if (n.userId === record.id) n.read = true;
    });
    saveDb(db);
    return { success: true };
  },

  getOverview: async (
    token: string | null,
    settings: PlatformSettings
  ): Promise<{ overview: ClientFinancialOverview; settings: PlatformSettings }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const avail = round2(record.fintechState.sampleBalanceUSDT || 0);
    const activeInvestments = db.investments.filter((i) => i.userId === record.id && i.status === 'ACTIVE');
    const activeInvested = round2(activeInvestments.reduce((sum, i) => sum + i.principalAmountUSD, 0));
    const completedInvested = round2(
      db.investments
        .filter((i) => i.userId === record.id && (i.status === 'MATURED' || i.status === 'EARLY_WITHDRAWN'))
        .reduce((sum, i) => sum + i.principalAmountUSD, 0)
    );
    const aethel = round4(record.fintechState.aethelBalance || 0);
    const miningUSD = round2(aethel * TOKEN_PRICE_USDT);
    const outstandingLoans = round2(
      db.loans
        .filter((l) => l.userId === record.id && (l.status === 'ACTIVE' || l.status === 'DISBURSED'))
        .reduce((sum, l) => sum + l.outstandingBalanceUSD, 0)
    );
    const pendingDepositsUSD = round2(
      db.deposits
        .filter((d) => d.userId === record.id && d.status !== 'CONFIRMED' && d.status !== 'REJECTED')
        .reduce((sum, d) => sum + d.intendedAmountUSD, 0)
    );
    const pendingWithdrawalsUSD = round2(
      db.withdrawals
        .filter((w) => w.userId === record.id && w.status !== 'COMPLETED' && w.status !== 'REJECTED')
        .reduce((sum, w) => sum + w.amountUSD, 0)
    );

    return {
      overview: {
        totalBalanceUSD: round2(avail + activeInvested + miningUSD),
        availableBalanceUSD: avail,
        totalInvestedUSD: round2(activeInvested + completedInvested),
        activeInvestmentsUSD: activeInvested,
        completedInvestmentsUSD: completedInvested,
        totalEarningsUSD: 0,
        miningBalanceAethel: aethel,
        miningBalanceUSD: miningUSD,
        outstandingLoanBalanceUSD: outstandingLoans,
        totalDepositsUSD: round2(
          db.deposits
            .filter((d) => d.userId === record.id && d.status === 'CONFIRMED')
            .reduce((sum, d) => sum + d.intendedAmountUSD, 0)
        ),
        totalWithdrawalsUSD: round2(
          db.withdrawals
            .filter((w) => w.userId === record.id && w.status === 'COMPLETED')
            .reduce((sum, w) => sum + w.amountUSD, 0)
        ),
        totalTransfersInUSD: 0,
        totalTransfersOutUSD: 0,
        pendingDepositsUSD,
        pendingWithdrawalsUSD,
        weeklyProjectedEarningsUSD: round2(activeInvested * settings.weeklyReturnRate),
        monthlyActivity: [],
        balanceHistory: [],
        investmentPerformance: [],
      },
      settings,
    };
  },

  getClientSupportMessages: async (
    token: string | null,
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const thread = db.supportThreads.find((t) => t.customerId === record.customerId) || null;
    const messages = db.supportMessages
      .filter((m) => m.customerId === record.customerId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (markRead && thread) {
      let changed = false;
      messages.forEach((m) => {
        if (m.senderRole === 'ADMIN' && !m.readByClient) {
          m.readByClient = true;
          changed = true;
        }
      });
      if (thread.unreadByClientCount > 0) {
        thread.unreadByClientCount = 0;
        changed = true;
      }
      if (changed) saveDb(db);
    }
    return { thread, messages };
  },

  sendClientSupportMessage: async (
    token: string | null,
    body: string,
    subject?: string
  ): Promise<{ thread: SupportThread; message: SupportMessage }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    const cleanBody = body.trim().slice(0, 2000);
    if (!cleanBody) throw new Error('Please enter a message.');
    const now = new Date().toISOString();
    let thread = db.supportThreads.find((t) => t.customerId === record.customerId);
    if (!thread) {
      thread = {
        id: record.customerId,
        userId: record.id,
        customerId: record.customerId,
        clientName: record.fullName,
        clientEmail: record.email,
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: 'CLIENT',
        lastMessageAt: now,
        unreadByAdminCount: 1,
        unreadByClientCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      db.supportThreads.push(thread);
    } else {
      thread.lastMessagePreview = cleanBody.slice(0, 180);
      thread.lastMessageSenderRole = 'CLIENT';
      thread.lastMessageAt = now;
      thread.unreadByAdminCount = (thread.unreadByAdminCount || 0) + 1;
      thread.unreadByClientCount = 0;
      thread.updatedAt = now;
    }
    const message: SupportMessage = {
      id: generateId('msg'),
      threadId: thread.id,
      userId: record.id,
      customerId: record.customerId,
      senderId: record.id,
      senderName: record.fullName,
      senderRole: 'CLIENT',
      ...(subject?.trim() ? { subject: subject.trim().slice(0, 160) } : {}),
      body: cleanBody,
      readByAdmin: false,
      readByClient: true,
      createdAt: now,
    };
    db.supportMessages.push(message);
    saveDb(db);
    return { thread, message };
  },

  // --- Admin Auth & Operations ---
  adminLogin: async (payload: { email: string; password: string }): Promise<{ user: User; token: string; message: string }> => {
    const db = await loadDb();
    const cleanEmail = payload.email.trim().toLowerCase();
    const superEmail = getConfiguredSuperAdminEmail();
    if (!cleanEmail || !payload.password) {
      throw new Error('Enter your administrator email and password.');
    }

    const existingByEmail = db.users.find((u) => u.email.trim().toLowerCase() === cleanEmail);
    if (existingByEmail && existingByEmail.role !== 'ADMIN' && cleanEmail !== superEmail) {
      throw new Error('Administrator clearance required. Regular user accounts cannot access the admin portal.');
    }

    let adminRecord = db.users.find(
      (u) => u.role === 'ADMIN' && u.email.trim().toLowerCase() === cleanEmail
    );

    if (!adminRecord && cleanEmail === superEmail) {
      adminRecord = buildSeedAdminRecord(superEmail);
      db.users.unshift(adminRecord);
      saveDb(db);
    }

    if (!adminRecord) {
      throw new Error('Invalid email or password.');
    }

    if (adminRecord.status === 'SUSPENDED') {
      throw new Error('This administrator account has been suspended.');
    }

    const passwordValid = await verifyAdminRecordPassword(adminRecord, payload.password);
    if (!passwordValid) {
      throw new Error('Invalid email or password.');
    }

    db.auditLogs = [
      {
        id: generateId('aud'),
        actorId: adminRecord.id,
        actorEmail: adminRecord.email,
        actorRole: 'ADMIN',
        action: 'ADMIN_LOGIN',
        targetType: 'AUTH',
        targetId: adminRecord.customerId,
        details: 'Super Administrator authenticated via /admin portal.',
        timestamp: new Date().toISOString(),
      },
      ...(db.auditLogs || []),
    ];
    saveDb(db);

    const user = sanitizeUser(adminRecord);
    return {
      user,
      token: makeToken(user),
      message: 'Administrator session established.',
    };
  },

  getAdminMe: async (token: string | null): Promise<{ user: User }> => {
    const db = await loadDb();
    const admin = await requireAdmin(db, token);
    return { user: sanitizeUser(admin) };
  },

  changeAdminPassword: async (
    token: string | null,
    payload: { currentPassword: string; newPassword: string }
  ): Promise<{ success: boolean; message: string }> => {
    const db = await loadDb();
    const adminRecord = await requireAdmin(db, token);
    const currentValid = await verifyAdminRecordPassword(adminRecord, payload.currentPassword);
    if (!currentValid) {
      throw new Error('Current password is incorrect.');
    }
    const pwCheck = validateStrongPassword(payload.newPassword);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'New password does not meet security requirements.');
    }
    if (payload.currentPassword === payload.newPassword) {
      throw new Error('New password must be different from your current password.');
    }
    const salt = generateSalt();
    const passwordHash = await hashPbkdf2Sha512(payload.newPassword, salt);
    adminRecord.salt = salt;
    adminRecord.passwordHash = passwordHash;
    adminRecord.passwordRotated = true;
    adminRecord.passwordAlgo = 'pbkdf2-sha512';
    db.auditLogs = [
      {
        id: generateId('aud'),
        actorId: adminRecord.id,
        actorEmail: adminRecord.email,
        actorRole: 'ADMIN',
        action: 'ADMIN_PASSWORD_CHANGED',
        targetType: 'AUTH',
        targetId: adminRecord.customerId,
        details: 'Super Administrator password updated securely.',
        timestamp: new Date().toISOString(),
      },
      ...(db.auditLogs || []),
    ];
    saveDb(db);
    return { success: true, message: 'Super Administrator password updated securely.' };
  },

  getAdminOverview: async (
    token: string | null,
    defaultSettings: PlatformSettings
  ): Promise<{ overview: AdminPlatformOverview; settings: PlatformSettings }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const clients = db.users.filter((u) => u.role === 'CLIENT');
    const confirmedDeposits = db.deposits.filter((d) => d.status === 'CONFIRMED');
    const pendingDeposits = db.deposits.filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED');
    const activeInvestments = db.investments.filter((i) => i.status === 'ACTIVE');
    const pendingWithdrawals = db.withdrawals.filter((w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED');
    const completedWithdrawals = db.withdrawals.filter((w) => w.status === 'COMPLETED');
    const activeLoans = db.loans.filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED');
    const verifiedClients = clients.filter((c) => isUserVerified(c)).length;
    const blockedAccounts = clients.filter((c) => c.status === 'SUSPENDED').length;
    const totalPlatformBalancesUSD = round2(
      clients.reduce((sum, c) => sum + (c.fintechState?.sampleBalanceUSDT || 0), 0)
    );
    const unreadSupportMessagesCount = db.supportThreads.reduce(
      (sum, t) => sum + (t.unreadByAdminCount || 0),
      0
    );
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
        totalRecordedEarningsUSD: round2(
          db.investments.reduce((a, i) => a + (i.accumulatedEarningsUSD || 0), 0)
        ),
        pendingWithdrawalsCount: pendingWithdrawals.length,
        pendingWithdrawalsUSD: round2(pendingWithdrawals.reduce((a, w) => a + w.amountUSD, 0)),
        completedWithdrawalsUSD: round2(completedWithdrawals.reduce((a, w) => a + w.amountUSD, 0)),
        totalTransfersVolumeUSD: round2(db.transfers.reduce((a, t) => a + t.amountUSD, 0)),
        totalTransfersCount: db.transfers.length,
        pendingLoansCount: db.loans.filter((l) =>
          ['PENDING', 'INFO_REQUESTED', 'APPROVED'].includes(l.status)
        ).length,
        activeLoansPrincipalUSD: round2(activeLoans.reduce((a, l) => a + l.principalAmountUSD, 0)),
        outstandingLoanPortfolioUSD: round2(activeLoans.reduce((a, l) => a + l.outstandingBalanceUSD, 0)),
        totalLoanRepaymentsUSD: round2(db.loanRepayments.reduce((a, r) => a + r.amountUSD, 0)),
        totalMiningAethelCirculating: round4(
          clients.reduce((sum, c) => sum + (c.fintechState?.aethelBalance || 0), 0)
        ),
        rejectedTransactionsCount:
          db.deposits.filter((d) => d.status === 'REJECTED').length +
          db.withdrawals.filter((w) => w.status === 'REJECTED').length +
          db.loans.filter((l) => l.status === 'REJECTED').length,
        ledgerReconciliationStatus: 'BALANCED',
      },
      settings: db.settings || defaultSettings,
    };
  },

  getClients: async (
    token: string | null
  ): Promise<{ clients: (User & { financialOverview: ClientFinancialOverview })[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      clients: db.users
        .filter((u) => u.role === 'CLIENT')
        .map((u) => ({
          ...sanitizeUser(u),
          financialOverview: buildLocalClientOverview(db, u),
        })),
    };
  },

  getClientStatement: async (token: string | null, customerId: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const target = db.users.find((u) => u.customerId === customerId || u.id === customerId);
    if (!target) throw new Error('Client not found.');
    return {
      user: sanitizeUser(target),
      overview: buildLocalClientOverview(db, target),
      ledger: db.ledger.filter((l) => l.customerId === target.customerId).map(({ userId: _, ...r }) => r),
      deposits: db.deposits.filter((d) => d.customerId === target.customerId).map(({ userId: _, ...r }) => r),
      investments: db.investments.filter((i) => i.customerId === target.customerId).map(({ userId: _, ...r }) => r),
      withdrawals: db.withdrawals.filter((w) => w.customerId === target.customerId).map(({ userId: _, ...r }) => r),
      loans: db.loans.filter((l) => l.customerId === target.customerId).map(({ userId: _, ...r }) => r),
      repayments: db.loanRepayments.filter((r) => r.customerId === target.customerId).map(({ userId: _, ...r }) => r),
      transfers: db.transfers.filter(
        (t) => t.senderCustomerId === target.customerId || t.recipientCustomerId === target.customerId
      ),
      miningLogs: db.miningLogs.filter((m) => m.customerId === target.customerId).map(({ userId: _, ...r }) => r),
    };
  },

  updateClientStatus: async (token: string | null, customerId: string, status: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const target = db.users.find((u) => u.customerId === customerId || u.id === customerId);
    if (!target) throw new Error('Client not found.');
    target.status = status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    saveDb(db);
    return { client: sanitizeUser(target) };
  },

  updateClientKyc: async (token: string | null, customerId: string, kycStatus: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const target = db.users.find((u) => u.customerId === customerId || u.id === customerId);
    if (!target) throw new Error('Client not found.');
    target.kycStatus = kycStatus as User['kycStatus'];
    target.isVerified = kycStatus === 'VERIFIED';
    if (!db.referrals) db.referrals = [];
    const referral = db.referrals.find((r) => r.refereeCustomerId === target.customerId);
    if (referral) {
      const now = new Date().toISOString();
      referral.verificationStatus = target.isVerified ? 'VERIFIED' : 'PENDING';
      referral.verifiedAt = target.isVerified ? referral.verifiedAt || now : undefined;
      referral.updatedAt = now;
      const referrer = db.users.find((u) => u.customerId === referral.referrerCustomerId);
      if (referrer) {
        if (!referrer.fintechState) referrer.fintechState = getDefaultFintechState();
        referrer.fintechState.referralsCount = db.referrals.filter(
          (r) => r.referrerCustomerId === referrer.customerId && r.verificationStatus === 'VERIFIED'
        ).length;
      }
    }
    saveDb(db);
    return { client: sanitizeUser(target) };
  },

  deleteClient: async (token: string | null, customerId: string) => {
    const db = await loadDb();
    const admin = await requireAdmin(db, token);
    const target = db.users.find((u) => u.customerId === customerId || u.id === customerId);
    if (!target) throw new Error('Client account not found.');
    if (target.role === 'ADMIN') throw new Error('Administrator accounts cannot be deleted.');
    db.users = db.users.filter((u) => u.id !== target.id);
    db.auditLogs = [
      {
        id: generateId('aud'),
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        action: 'CLIENT_DELETED',
        targetType: 'CLIENT',
        targetId: target.customerId,
        details: `Administrator permanently deleted client account ${target.fullName} (${target.email}).`,
        timestamp: new Date().toISOString(),
      },
      ...(db.auditLogs || []),
    ];
    saveDb(db);
    return {
      deletedCustomerId: target.customerId,
      email: target.email,
      message: 'Client account permanently deleted.',
    };
  },

  adjustClientBalance: async (
    token: string | null,
    payload: { customerId: string; amountUSD: number; description: string }
  ) => {
    const db = await loadDb();
    const admin = await requireAdmin(db, token);
    const amount = round2(payload.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      throw new Error('Adjustment amount must be a valid positive number.');
    }
    const cleanDesc = (payload.description || '').trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error('A transaction description (at least 3 characters) is required.');
    }
    const target = db.users.find((u) => u.customerId === payload.customerId || u.id === payload.customerId);
    if (!target) throw new Error('Client account not found.');
    if (!target.fintechState) target.fintechState = getDefaultFintechState();
    const prevBal = round2(target.fintechState.sampleBalanceUSDT || 0);
    const newBal = round2(prevBal + amount);
    target.fintechState.sampleBalanceUSDT = newBal;
    const referenceNumber = generateRef('ADJ');
    const nowIso = new Date().toISOString();
    const ledgerEntry: LedgerEntry = {
      id: generateId('led'),
      customerId: target.customerId,
      type: 'ADMIN_BALANCE_ADJUSTMENT',
      amountUSD: amount,
      referenceId: referenceNumber,
      description: `${cleanDesc} (Ref: ${referenceNumber} · Admin: ${admin.email})`,
      balanceAfterUSD: newBal,
      timestamp: nowIso,
    };
    db.ledger.unshift({ ...ledgerEntry, userId: target.id });
    db.notifications.unshift({
      id: generateId('notif'),
      userId: target.id,
      customerId: target.customerId,
      title: 'Balance Credit Applied',
      message: `$${amount.toLocaleString()} USD added to your main balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
      type: 'SYSTEM',
      read: false,
      timestamp: nowIso,
    });
    db.auditLogs = [
      {
        id: generateId('aud'),
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        action: 'BALANCE_ADJUSTED',
        targetType: 'CLIENT',
        targetId: target.customerId,
        details: `Added $${amount.toFixed(2)} USD (${referenceNumber}). Previous: $${prevBal.toFixed(2)} -> New: $${newBal.toFixed(2)}.`,
        timestamp: nowIso,
      },
      ...(db.auditLogs || []),
    ];
    saveDb(db);
    return {
      user: sanitizeUser(target),
      ledgerEntry,
      referenceNumber,
      previousBalanceUSD: prevBal,
      newBalanceUSD: newBal,
      message: `Added $${amount.toLocaleString()} USD (${referenceNumber}).`,
    };
  },

  adjustClientMiningBalance: async (
    token: string | null,
    payload: { customerId: string; amountAethel: number; description: string; idempotencyKey?: string }
  ) => {
    const db = await loadDb();
    const admin = await requireAdmin(db, token);
    const amount = round4(payload.amountAethel);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      throw new Error('Mining coin adjustment amount must be a valid positive HSBC value.');
    }
    const cleanDesc = (payload.description || '').trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error('An adjustment description (at least 3 characters) is required.');
    }
    const target = db.users.find((u) => u.customerId === payload.customerId || u.id === payload.customerId);
    if (!target) throw new Error('Client account not found.');
    if (!target.fintechState) target.fintechState = getDefaultFintechState();
    const prevBal = round4(target.fintechState.aethelBalance || 0);
    const newBal = round4(prevBal + amount);
    target.fintechState.aethelBalance = newBal;
    const referenceNumber = generateRef('MNA');
    const nowIso = new Date().toISOString();
    const miningLog: MiningActivityRecord = {
      id: generateId('mlog'),
      customerId: target.customerId,
      packageId: 'admin-mining-credit',
      packageName: 'Admin Mining Coin Credit',
      durationSeconds: 0,
      aethelEarned: amount,
      usdtEquivalent: round2(amount * TOKEN_PRICE_USDT),
      hashRateTH: 0,
      startedAt: nowIso,
      completedAt: nowIso,
      recordType: 'ADMIN_ADJUSTMENT',
      referenceNumber,
      description: cleanDesc,
      adjustedByEmail: admin.email,
      idempotencyKey: payload.idempotencyKey || generateId('mna'),
      balanceBeforeAethel: prevBal,
      balanceAfterAethel: newBal,
    };
    db.notifications.unshift({
      id: generateId('notif'),
      userId: target.id,
      customerId: target.customerId,
      title: 'Mining Coin Credit Applied',
      message: `+${amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC has been credited to your Mining Balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
      type: 'MINING',
      read: false,
      timestamp: nowIso,
    });
    db.auditLogs = [
      {
        id: generateId('aud'),
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        action: 'MINING_BALANCE_ADJUSTED',
        targetType: 'CLIENT',
        targetId: target.customerId,
        details: `Credited +${amount.toFixed(4)} HSBC (${referenceNumber}). Previous: ${prevBal.toFixed(4)} -> New: ${newBal.toFixed(4)} HSBC. Description: ${cleanDesc}.`,
        timestamp: nowIso,
      },
      ...(db.auditLogs || []),
    ];
    saveDb(db);
    return {
      user: sanitizeUser(target),
      miningLog,
      mining: {
        aethelBalance: newBal,
        miningActive: Boolean(target.fintechState.mining?.isMining),
        miningStartedAt: target.fintechState.mining?.sessionStartedAt ?? null,
        miningLastCheckpointAt: null,
        miningPackageId: target.fintechState.mining?.activePackageId || 'mp-standard',
        hashRateTH: BASE_HASH_RATE_TH,
        ratePerSecond: AETHEL_PER_SECOND,
        referralsCount: target.fintechState.referralsCount || 0,
        serverNowMs: Date.now(),
      },
      referenceNumber,
      previousBalanceAethel: prevBal,
      newBalanceAethel: newBal,
      message: `Credited +${amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC (${referenceNumber}).`,
    };
  },

  getAllDeposits: async (token: string | null): Promise<{ deposits: DepositRequest[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      deposits: db.deposits
        .map(({ userId: _, ...rest }) => rest)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  },

  approveDeposit: async (token: string | null, id: string, notes?: string) => {
    const db = await loadDb();
    const admin = await requireAdmin(db, token);
    const dep = db.deposits.find((d) => d.id === id);
    if (!dep) throw new Error('Deposit not found');
    dep.status = 'CONFIRMED';
    dep.confirmations = dep.requiredConfirmations || 12;
    dep.updatedAt = new Date().toISOString();
    const user = db.users.find((u) => u.id === dep.userId || u.customerId === dep.customerId);
    let newBal = 0;
    if (user) {
      if (!user.fintechState) user.fintechState = getDefaultFintechState();
      newBal = round2((user.fintechState.sampleBalanceUSDT || 0) + dep.intendedAmountUSD);
      user.fintechState.sampleBalanceUSDT = newBal;
      db.ledger.unshift({
        id: generateId('led'),
        userId: user.id,
        customerId: user.customerId,
        type: 'DEPOSIT_CONFIRMED',
        amountUSD: dep.intendedAmountUSD,
        referenceId: dep.id,
        description: `${dep.currency} Confirmed Deposit: $${dep.intendedAmountUSD} USD`,
        balanceAfterUSD: newBal,
        timestamp: dep.updatedAt,
      });
    }
    db.auditLogs = [
      {
        id: generateId('aud'),
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        action: 'DEPOSIT_CONFIRMED',
        targetType: 'DEPOSIT',
        targetId: id,
        details: `Approved $${dep.intendedAmountUSD} USD. ${notes || ''}`.trim(),
        timestamp: dep.updatedAt,
      },
      ...(db.auditLogs || []),
    ];
    saveDb(db);
    const { userId: _, ...clean } = dep;
    return { deposit: clean, message: 'Deposit confirmed.' };
  },

  rejectDeposit: async (token: string | null, id: string, reason?: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const dep = db.deposits.find((d) => d.id === id);
    if (!dep) throw new Error('Deposit not found');
    dep.status = 'REJECTED';
    dep.rejectionReason = (reason || 'Failed verification').slice(0, 300);
    dep.updatedAt = new Date().toISOString();
    saveDb(db);
    const { userId: _, ...clean } = dep;
    return { deposit: clean, message: 'Deposit rejected.' };
  },

  getAdminInvestmentPlans: async (token: string | null): Promise<{ plans: InvestmentPlan[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return { plans: db.investmentPlans?.length ? db.investmentPlans : DEFAULT_INVESTMENT_PLANS };
  },

  saveInvestmentPlan: async (token: string | null, plan: Partial<InvestmentPlan>) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const list = db.investmentPlans?.length ? [...db.investmentPlans] : [...DEFAULT_INVESTMENT_PLANS];
    const id = plan.id || generateId('plan');
    const saved: InvestmentPlan = {
      id,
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
      updatedAt: new Date().toISOString(),
    };
    const idx = list.findIndex((p) => p.id === id);
    if (idx >= 0) list[idx] = saved;
    else list.push(saved);
    db.investmentPlans = list;
    saveDb(db);
    return { plan: saved, message: 'Investment package saved.' };
  },

  getAllInvestments: async (token: string | null): Promise<{ investments: Investment[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      investments: db.investments
        .map(({ userId: _, ...rest }) => rest)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  },

  triggerAccrualBatch: async (token: string | null) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    let count = 0;
    let distributed = 0;
    const now = new Date();
    const nextDate = new Date(now.getTime() + 7 * 86400000).toISOString();
    for (const inv of db.investments) {
      if (inv.status !== 'ACTIVE') continue;
      const weeklyReturn = round2(inv.principalAmountUSD * inv.weeklyRate);
      inv.accumulatedEarningsUSD = round2((inv.accumulatedEarningsUSD || 0) + weeklyReturn);
      inv.lastAccrualDate = now.toISOString();
      inv.nextAccrualDate = nextDate;
      const user = db.users.find((u) => u.id === inv.userId || u.customerId === inv.customerId);
      if (user) {
        if (!user.fintechState) user.fintechState = getDefaultFintechState();
        user.fintechState.sampleBalanceUSDT = round2((user.fintechState.sampleBalanceUSDT || 0) + weeklyReturn);
        const earningsLedgerId = generateId('led');
        const nowIso = now.toISOString();
        db.ledger.unshift({
          id: earningsLedgerId,
          userId: user.id,
          customerId: user.customerId,
          type: 'INVESTMENT_EARNINGS',
          amountUSD: weeklyReturn,
          referenceId: inv.id,
          description: `Audited Return (${(inv.weeklyRate * 100).toFixed(2)}% on $${inv.principalAmountUSD})`,
          balanceAfterUSD: user.fintechState.sampleBalanceUSDT,
          timestamp: nowIso,
        });

        const referral = (db.referrals || []).find(
          (r) => r.refereeCustomerId === user.customerId && r.verificationStatus === 'VERIFIED'
        );
        if (referral && isUserVerified(user) && weeklyReturn > 0) {
          const referrer = db.users.find((u) => u.customerId === referral.referrerCustomerId);
          if (referrer && referrer.id !== user.id && referrer.status === 'ACTIVE') {
            if (!db.referralCommissions) db.referralCommissions = [];
            const idempotencyKey = `${inv.id}:${earningsLedgerId}`;
            if (!db.referralCommissions.some((c) => c.idempotencyKey === idempotencyKey)) {
              const commissionUSD = round2(weeklyReturn * REFERRAL_INVESTMENT_COMMISSION_RATE);
              referral.totalProfitGeneratedUSD = round2((referral.totalProfitGeneratedUSD || 0) + weeklyReturn);
              if (commissionUSD > 0) {
                const commissionRecord: ReferralCommissionRecord = {
                  id: generateId('rcom'),
                  idempotencyKey,
                  referralId: referral.id,
                  referrerUserId: referrer.id,
                  referrerCustomerId: referrer.customerId,
                  refereeUserId: user.id,
                  refereeCustomerId: user.customerId,
                  investmentId: inv.id,
                  profitLedgerId: earningsLedgerId,
                  profitAmountUSD: weeklyReturn,
                  commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
                  commissionUSD,
                  createdAt: nowIso,
                };
                db.referralCommissions.push(commissionRecord);
                referral.commissionEarnedUSD = round2((referral.commissionEarnedUSD || 0) + commissionUSD);
                referral.updatedAt = nowIso;
                referrer.referralEarningsUSD = round2((referrer.referralEarningsUSD || 0) + commissionUSD);
                if (!referrer.fintechState) referrer.fintechState = getDefaultFintechState();
                referrer.fintechState.sampleBalanceUSDT = round2((referrer.fintechState.sampleBalanceUSDT || 0) + commissionUSD);
                db.ledger.unshift({
                  id: generateId('led'),
                  userId: referrer.id,
                  customerId: referrer.customerId,
                  type: 'REFERRAL_COMMISSION',
                  amountUSD: commissionUSD,
                  referenceId: commissionRecord.id,
                  description: `1.5% Referral Profit Commission (${user.customerId} earned $${weeklyReturn.toFixed(2)} profit)`,
                  balanceAfterUSD: referrer.fintechState.sampleBalanceUSDT,
                  timestamp: nowIso,
                });
                db.notifications.unshift({
                  id: generateId('notif'),
                  userId: referrer.id,
                  customerId: referrer.customerId,
                  title: 'Referral Commission Credited',
                  message: `Earned $${commissionUSD.toFixed(2)} USD (1.5% commission) from ${referral.refereeName}'s investment profit.`,
                  type: 'REFERRAL',
                  read: false,
                  timestamp: nowIso,
                });
              }
            }
          }
        }
      }
      count++;
      distributed += weeklyReturn;
    }
    saveDb(db);
    return {
      result: { processedCount: count, totalDistributedUSD: round2(distributed) },
      message: `Accrual batch executed. Distributed $${distributed.toFixed(2)} USD across ${count} active investments.`,
    };
  },

  getAllWithdrawals: async (token: string | null): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      withdrawals: db.withdrawals
        .map(({ userId: _, ...rest }) => rest)
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()),
    };
  },

  approveWithdrawal: async (token: string | null, id: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const w = db.withdrawals.find((item) => item.id === id);
    if (!w) throw new Error('Withdrawal not found');
    w.status = 'APPROVED';
    saveDb(db);
    const { userId: _, ...clean } = w;
    return { withdrawal: clean, message: 'Withdrawal approved.' };
  },

  completeWithdrawal: async (token: string | null, id: string, blockchainTxRef: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const w = db.withdrawals.find((item) => item.id === id);
    if (!w) throw new Error('Withdrawal not found');
    w.status = 'COMPLETED';
    w.blockchainTxRef = blockchainTxRef.slice(0, 160);
    w.processedAt = new Date().toISOString();
    saveDb(db);
    const { userId: _, ...clean } = w;
    return { withdrawal: clean, message: 'Withdrawal completed.' };
  },

  rejectWithdrawal: async (token: string | null, id: string, reason: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const w = db.withdrawals.find((item) => item.id === id);
    if (!w) throw new Error('Withdrawal not found');
    w.status = 'REJECTED';
    w.rejectionReason = reason.slice(0, 300);
    w.processedAt = new Date().toISOString();
    const user = db.users.find((u) => u.id === w.userId || u.customerId === w.customerId);
    if (user) {
      if (!user.fintechState) user.fintechState = getDefaultFintechState();
      const refundBal = round2((user.fintechState.sampleBalanceUSDT || 0) + w.amountUSD);
      user.fintechState.sampleBalanceUSDT = refundBal;
      db.ledger.unshift({
        id: generateId('led'),
        userId: user.id,
        customerId: user.customerId,
        type: 'WITHDRAWAL_REFUND',
        amountUSD: w.amountUSD,
        referenceId: w.id,
        description: `Withdrawal Rejected & Refunded: ${reason}`,
        balanceAfterUSD: refundBal,
        timestamp: w.processedAt,
      });
    }
    saveDb(db);
    const { userId: _, ...clean } = w;
    return { withdrawal: clean, message: 'Withdrawal rejected.' };
  },

  getAdminLoanOffers: async (token: string | null): Promise<{ offers: LoanOffer[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return { offers: db.loanOffers?.length ? db.loanOffers : DEFAULT_LOAN_OFFERS };
  },

  saveLoanOffer: async (token: string | null, offer: Partial<LoanOffer>) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const list = db.loanOffers?.length ? [...db.loanOffers] : [...DEFAULT_LOAN_OFFERS];
    const id = offer.id || generateId('loffer');
    const saved: LoanOffer = {
      id,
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
      lateRepaymentGraceDays: Math.max(0, Math.floor(Number(offer.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS))),
      lateRepaymentFeePercent: Math.max(0, Number(offer.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT)),
      lateRepaymentTerms: (offer.lateRepaymentTerms || DEFAULT_LATE_REPAYMENT_TERMS).slice(0, 400),
      approvalCriteria: (offer.approvalCriteria || DEFAULT_LOAN_APPROVAL_CRITERIA).slice(0, 400),
      otherConditions: (offer.otherConditions || 'Early repayment permitted with zero penalty.').slice(0, 400),
      status: offer.status || 'ACTIVE',
      updatedAt: new Date().toISOString(),
    };
    const idx = list.findIndex((o) => o.id === id);
    if (idx >= 0) list[idx] = saved;
    else list.push(saved);
    db.loanOffers = list;
    saveDb(db);
    return { offer: saved, message: 'Loan offer saved.' };
  },

  getAllLoans: async (token: string | null): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      loans: db.loans.map(({ userId: _, ...rest }) => rest),
      repayments: db.loanRepayments.map(({ userId: _, ...rest }) => rest),
    };
  },

  approveLoan: async (token: string | null, id: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const loan = db.loans.find((l) => l.id === id);
    if (!loan) throw new Error('Loan not found.');
    if (loan.collateralRequired && loan.collateralStatus !== 'VERIFIED') {
      throw new Error('Required collateral must be verified before approving this loan.');
    }
    loan.status = 'APPROVED';
    loan.updatedAt = new Date().toISOString();
    saveDb(db);
    const { userId: _, ...clean } = loan;
    return { loan: clean, message: 'Loan approved for disbursement.' };
  },

  requestLoanInfo: async (token: string | null, id: string, question: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const loan = db.loans.find((l) => l.id === id);
    if (!loan) throw new Error('Loan not found.');
    loan.status = 'INFO_REQUESTED';
    loan.additionalInfoRequested = question.slice(0, 300);
    loan.updatedAt = new Date().toISOString();
    saveDb(db);
    const { userId: _, ...clean } = loan;
    return { loan: clean, message: 'Additional information requested.' };
  },

  rejectLoan: async (token: string | null, id: string, reason: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const loan = db.loans.find((l) => l.id === id);
    if (!loan) throw new Error('Loan not found.');
    const now = new Date().toISOString();
    if (loan.collateralBalanceLocked && Number(loan.collateralRequiredUSD || 0) > 0) {
      const refundUSD = round2(Number(loan.collateralRequiredUSD));
      const user = db.users.find((u) => u.id === loan.userId || u.customerId === loan.customerId);
      if (user) {
        if (!user.fintechState) user.fintechState = getDefaultFintechState();
        const newBal = round2((user.fintechState.sampleBalanceUSDT || 0) + refundUSD);
        user.fintechState.sampleBalanceUSDT = newBal;
        db.ledger.unshift({
          id: generateId('led'),
          userId: user.id,
          customerId: user.customerId,
          type: 'LOAN_COLLATERAL_RELEASE',
          amountUSD: refundUSD,
          referenceId: loan.id,
          description: `Collateral Released on Loan Rejection (${loan.referenceNumber}): $${refundUSD.toLocaleString()} USD`,
          balanceAfterUSD: newBal,
          timestamp: now,
        });
      }
      loan.collateralBalanceLocked = false;
      loan.collateralStatus = 'RELEASED';
      loan.collateralReleasedAt = now;
    }
    loan.status = 'REJECTED';
    loan.rejectionReason = reason.slice(0, 300);
    loan.updatedAt = now;
    saveDb(db);
    const { userId: _, ...clean } = loan;
    return { loan: clean, message: 'Loan rejected.' };
  },

  verifyLoanCollateral: async (token: string | null, id: string, decision: 'VERIFY' | 'REJECT', reason?: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const loan = db.loans.find((l) => l.id === id);
    if (!loan) throw new Error('Loan not found.');
    if (!loan.collateralRequired) throw new Error('This loan does not require collateral.');
    const now = new Date().toISOString();
    if (decision === 'VERIFY') {
      loan.collateralStatus = 'VERIFIED';
      loan.collateralVerifiedAt = now;
    } else {
      const rejectMsg = (reason || 'Collateral proof could not be verified.').slice(0, 300);
      if (loan.collateralBalanceLocked && Number(loan.collateralRequiredUSD || 0) > 0) {
        const refundUSD = round2(Number(loan.collateralRequiredUSD));
        const user = db.users.find((u) => u.id === loan.userId || u.customerId === loan.customerId);
        if (user) {
          if (!user.fintechState) user.fintechState = getDefaultFintechState();
          const newBal = round2((user.fintechState.sampleBalanceUSDT || 0) + refundUSD);
          user.fintechState.sampleBalanceUSDT = newBal;
          db.ledger.unshift({
            id: generateId('led'),
            userId: user.id,
            customerId: user.customerId,
            type: 'LOAN_COLLATERAL_RELEASE',
            amountUSD: refundUSD,
            referenceId: loan.id,
            description: `Collateral Pledge Returned (${loan.referenceNumber}): ${rejectMsg}`,
            balanceAfterUSD: newBal,
            timestamp: now,
          });
        }
        loan.collateralBalanceLocked = false;
      }
      loan.collateralStatus = 'REJECTED';
      loan.collateralRejectionReason = rejectMsg;
    }
    loan.updatedAt = now;
    saveDb(db);
    const { userId: _, ...clean } = loan;
    return {
      loan: clean,
      message: decision === 'VERIFY' ? 'Loan collateral verified and secured in custody.' : 'Loan collateral rejected.',
    };
  },

  releaseLoanCollateral: async (token: string | null, id: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const loan = db.loans.find((l) => l.id === id);
    if (!loan) throw new Error('Loan not found.');
    const now = new Date().toISOString();
    const releaseUSD = round2(Number(loan.collateralRequiredUSD || 0));
    if (loan.collateralBalanceLocked && releaseUSD > 0) {
      const user = db.users.find((u) => u.id === loan.userId || u.customerId === loan.customerId);
      if (user) {
        if (!user.fintechState) user.fintechState = getDefaultFintechState();
        const newBal = round2((user.fintechState.sampleBalanceUSDT || 0) + releaseUSD);
        user.fintechState.sampleBalanceUSDT = newBal;
        db.ledger.unshift({
          id: generateId('led'),
          userId: user.id,
          customerId: user.customerId,
          type: 'LOAN_COLLATERAL_RELEASE',
          amountUSD: releaseUSD,
          referenceId: loan.id,
          description: `Collateral Released (${loan.referenceNumber}): $${releaseUSD.toLocaleString()} USD`,
          balanceAfterUSD: newBal,
          timestamp: now,
        });
      }
      loan.collateralBalanceLocked = false;
    }
    loan.collateralStatus = 'RELEASED';
    loan.collateralReleasedAt = now;
    loan.updatedAt = now;
    saveDb(db);
    const { userId: _, ...clean } = loan;
    return { loan: clean, message: 'Loan collateral released to client.' };
  },

  disburseLoan: async (token: string | null, id: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const loan = db.loans.find((l) => l.id === id);
    if (!loan) throw new Error('Loan not found.');
    if (loan.collateralRequired && loan.collateralStatus !== 'VERIFIED') {
      throw new Error('Required collateral must be verified before loan disbursement.');
    }
    const now = new Date().toISOString();
    loan.status = 'ACTIVE';
    loan.disbursedAt = now;
    loan.updatedAt = now;
    const user = db.users.find((u) => u.id === loan.userId || u.customerId === loan.customerId);
    if (user) {
      if (!user.fintechState) user.fintechState = getDefaultFintechState();
      const newBal = round2((user.fintechState.sampleBalanceUSDT || 0) + loan.principalAmountUSD);
      user.fintechState.sampleBalanceUSDT = newBal;
      db.ledger.unshift({
        id: generateId('led'),
        userId: user.id,
        customerId: user.customerId,
        type: 'LOAN_DISBURSED',
        amountUSD: loan.principalAmountUSD,
        referenceId: loan.id,
        description: `Loan Disbursed (${loan.referenceNumber}): $${loan.principalAmountUSD} USD`,
        balanceAfterUSD: newBal,
        timestamp: now,
      });
    }
    saveDb(db);
    const { userId: _, ...clean } = loan;
    return { loan: clean, message: 'Loan principal disbursed to client available balance.' };
  },

  getAllTransfers: async (token: string | null): Promise<{ transfers: InternalTransfer[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      transfers: [...db.transfers].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    };
  },

  getAdminMiningPackages: async (token: string | null): Promise<{ packages: MiningPackage[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return { packages: db.miningPackages?.length ? db.miningPackages : DEFAULT_MINING_PACKAGES };
  },

  saveMiningPackage: async (token: string | null, pkg: Partial<MiningPackage>) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const list = db.miningPackages?.length ? [...db.miningPackages] : [...DEFAULT_MINING_PACKAGES];
    const id = pkg.id || generateId('mp');
    const saved: MiningPackage = {
      id,
      name: (pkg.name || 'Validator Node').slice(0, 120),
      description: (pkg.description || '').slice(0, 400),
      hashRateTH: Number(pkg.hashRateTH || 1.45),
      multiplier: Number(pkg.multiplier || 1.0),
      dailyCapUSDT: Number(pkg.dailyCapUSDT || 5.0),
      durationHours: Number(pkg.durationHours || 24),
      minAccountBalanceUSD: Number(pkg.minAccountBalanceUSD || 0),
      status: pkg.status || 'ACTIVE',
      updatedAt: new Date().toISOString(),
    };
    const idx = list.findIndex((p) => p.id === id);
    if (idx >= 0) list[idx] = saved;
    else list.push(saved);
    db.miningPackages = list;
    saveDb(db);
    return { package: saved, message: 'Mining package saved.' };
  },

  getAllMiningLogs: async (token: string | null): Promise<{ logs: MiningActivityRecord[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      logs: db.miningLogs
        .map(({ userId: _, ...rest }) => rest)
        .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()),
    };
  },

  getAllLedger: async (token: string | null): Promise<{ ledger: LedgerEntry[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      ledger: db.ledger
        .map(({ userId: _, ...rest }) => rest)
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    };
  },

  sendAdminNotification: async (
    token: string | null,
    payload: { customerId: string | 'ALL'; title: string; message: string; type?: NotificationItem['type'] }
  ) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const clients = db.users.filter((u) => u.role === 'CLIENT');
    const targets =
      payload.customerId === 'ALL'
        ? clients
        : clients.filter((c) => c.customerId === payload.customerId);
    const now = new Date().toISOString();
    for (const c of targets) {
      db.notifications.unshift({
        id: generateId('notif'),
        userId: c.id,
        customerId: c.customerId,
        title: payload.title.slice(0, 120),
        message: payload.message.slice(0, 500),
        type: payload.type || 'SYSTEM',
        read: false,
        timestamp: now,
      });
    }
    saveDb(db);
    return { count: targets.length, message: `Notification sent to ${targets.length} client(s).` };
  },

  getAllWallets: async (
    token: string | null,
    defaultWallets: CryptoWallet[]
  ): Promise<{ wallets: CryptoWallet[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return { wallets: db.wallets?.length ? db.wallets : defaultWallets };
  },

  saveWallet: async (
    token: string | null,
    wallet: Partial<CryptoWallet>,
    defaultWallets: CryptoWallet[]
  ) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const list = db.wallets?.length ? [...db.wallets] : [...defaultWallets];
    const id = wallet.id || generateId('wal');
    const saved: CryptoWallet = {
      id,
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
      updatedAt: new Date().toISOString(),
    };
    const idx = list.findIndex((w) => w.id === id);
    if (idx >= 0) list[idx] = saved;
    else list.push(saved);
    db.wallets = list;
    saveDb(db);
    return { wallet: saved, message: 'Wallet saved successfully.' };
  },

  getSettings: async (defaultSettings: PlatformSettings): Promise<{ settings: PlatformSettings }> => {
    const db = await loadDb();
    return { settings: { ...defaultSettings, ...(db.settings || {}) } };
  },

  updateSettings: async (
    token: string | null,
    settings: Partial<PlatformSettings>,
    defaultSettings: PlatformSettings
  ) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const merged: PlatformSettings = { ...(db.settings || defaultSettings), ...settings };
    db.settings = merged;
    saveDb(db);
    return { settings: merged, message: 'Platform settings updated.' };
  },

  getAuditLogs: async (token: string | null): Promise<{ auditLogs: AuditLogItem[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      auditLogs: [...(db.auditLogs || [])].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      ),
    };
  },

  getAdminSupportThreads: async (token: string | null): Promise<{ threads: SupportThread[] }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    return {
      threads: [...db.supportThreads].sort(
        (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      ),
    };
  },

  getAdminSupportMessages: async (
    token: string | null,
    clientIdentifier: string,
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[]; client: User | null }> => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const target = db.users.find((u) => u.id === clientIdentifier || u.customerId === clientIdentifier);
    const cid = target?.customerId || clientIdentifier;
    const thread = db.supportThreads.find((t) => t.customerId === cid || t.id === clientIdentifier) || null;
    const messages = db.supportMessages
      .filter((m) => m.customerId === cid || m.threadId === clientIdentifier)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (markRead && thread && thread.unreadByAdminCount > 0) {
      thread.unreadByAdminCount = 0;
      messages.forEach((m) => {
        if (m.senderRole === 'CLIENT') m.readByAdmin = true;
      });
      saveDb(db);
    }
    return { thread, messages, client: target ? sanitizeUser(target) : null };
  },

  markSupportThreadReadByAdmin: async (token: string | null, clientIdentifier: string) => {
    const db = await loadDb();
    await requireAdmin(db, token);
    const thread = db.supportThreads.find((t) => t.customerId === clientIdentifier || t.id === clientIdentifier) || null;
    if (thread && thread.unreadByAdminCount > 0) {
      thread.unreadByAdminCount = 0;
      saveDb(db);
    }
    return { thread };
  },

  sendAdminSupportReply: async (
    token: string | null,
    clientIdentifier: string,
    body: string
  ): Promise<{ thread: SupportThread; message: SupportMessage }> => {
    const db = await loadDb();
    const admin = await requireAdmin(db, token);
    const cleanBody = body.trim().slice(0, 2000);
    if (!cleanBody) throw new Error('Please enter a reply message.');
    const target = db.users.find((u) => u.id === clientIdentifier || u.customerId === clientIdentifier);
    if (!target) throw new Error('Client account not found.');
    const nowIso = new Date().toISOString();
    let thread = db.supportThreads.find((t) => t.customerId === target.customerId);
    if (!thread) {
      thread = {
        id: target.customerId,
        userId: target.id,
        customerId: target.customerId,
        clientName: target.fullName,
        clientEmail: target.email,
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: 'ADMIN',
        lastMessageAt: nowIso,
        unreadByAdminCount: 0,
        unreadByClientCount: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.supportThreads.push(thread);
    } else {
      thread.lastMessagePreview = cleanBody.slice(0, 180);
      thread.lastMessageSenderRole = 'ADMIN';
      thread.lastMessageAt = nowIso;
      thread.unreadByAdminCount = 0;
      thread.unreadByClientCount = (thread.unreadByClientCount || 0) + 1;
      thread.updatedAt = nowIso;
    }
    const message: SupportMessage = {
      id: generateId('msg'),
      threadId: thread.id,
      userId: target.id,
      customerId: target.customerId,
      senderId: admin.id,
      senderName: admin.fullName || 'HSBC Support',
      senderRole: 'ADMIN',
      body: cleanBody,
      readByAdmin: true,
      readByClient: false,
      createdAt: nowIso,
    };
    db.supportMessages.push(message);
    saveDb(db);
    return { thread, message };
  },
};

if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
  void loadDb();
}

