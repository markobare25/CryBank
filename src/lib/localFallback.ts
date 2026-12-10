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
} from '../types/index.ts';
import { validateStrongPassword, isUserVerified } from './countries.ts';
import {
  getDefaultFintechState,
  DEFAULT_INVESTMENT_PLANS,
  DEFAULT_LOAN_OFFERS,
  DEFAULT_MINING_PACKAGES,
  DEFAULT_MIN_LOAN_USD,
  DEFAULT_MAX_LOAN_USD,
  LOAN_ELIGIBILITY_ERROR,
  TOKEN_PRICE_USDT,
  AETHEL_PER_SECOND,
  BASE_HASH_RATE_TH,
  CYCLE_DURATION_SECONDS,
  getReferralTierForCount,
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

interface LocalUserRecord extends User {
  passwordHash: string;
  salt: string;
  fintechState: UserFintechState;
}

interface LocalDbSchema {
  users: LocalUserRecord[];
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
  supportThreads: SupportThread[];
  supportMessages: SupportMessage[];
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

function sanitizeUser(record: LocalUserRecord): User {
  const { passwordHash: _, salt: __, fintechState: ___, ...user } = record;
  return user;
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
        return {
          users: parsed.users.map((u) => ({
            ...u,
            isVerified: Boolean(u.isVerified ?? u.kycStatus === 'VERIFIED'),
          })),
          deposits: Array.isArray(parsed.deposits) ? parsed.deposits : [],
          investments: Array.isArray(parsed.investments) ? parsed.investments : [],
          withdrawalMethods: Array.isArray(parsed.withdrawalMethods) ? parsed.withdrawalMethods : [],
          withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
          loans: Array.isArray(parsed.loans) ? parsed.loans : [],
          loanRepayments: Array.isArray(parsed.loanRepayments) ? parsed.loanRepayments : [],
          transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
          miningLogs: Array.isArray(parsed.miningLogs) ? parsed.miningLogs : [],
          ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          supportThreads: Array.isArray(parsed.supportThreads) ? parsed.supportThreads : [],
          supportMessages: Array.isArray(parsed.supportMessages) ? parsed.supportMessages : [],
        };
      }
    }
  } catch {
    // Fall through
  }

  const demoSalt = 'aethelgard-demo-salt';
  const demoHash = await hashPassword('Password123!', demoSalt);

  const initial: LocalDbSchema = {
    users: [
      {
        id: 'usr-client-01',
        customerId: 'CLT-8921',
        fullName: 'Jane Toni',
        email: 'janeatoni3@gmail.com',
        phone: '+1 (555) 382-9104',
        country: 'United States',
        role: 'CLIENT',
        kycStatus: 'VERIFIED',
        isVerified: true,
        status: 'ACTIVE',
        twoFactorEnabled: false,
        createdAt: '2026-02-01T10:15:00.000Z',
        salt: demoSalt,
        passwordHash: demoHash,
        fintechState: {
          ...getDefaultFintechState(),
          sampleBalanceUSDT: 5150,
          investedBalanceUSDT: 0,
          aethelBalance: 4820,
          referralsCount: 14,
        },
      },
      {
        id: 'usr-client-02',
        customerId: 'CLT-8922',
        fullName: 'Elena Rostova',
        email: 'elena.rostova@hsbc-capital.com',
        phone: '+41 44 580 2290',
        country: 'Switzerland',
        role: 'CLIENT',
        kycStatus: 'VERIFIED',
        isVerified: true,
        status: 'ACTIVE',
        twoFactorEnabled: false,
        createdAt: '2026-02-15T11:00:00.000Z',
        salt: demoSalt,
        passwordHash: demoHash,
        fintechState: {
          ...getDefaultFintechState(),
          sampleBalanceUSDT: 0,
          investedBalanceUSDT: 0,
          aethelBalance: 1200,
          referralsCount: 3,
        },
      },
    ],
    deposits: [],
    investments: [],
    withdrawalMethods: [],
    withdrawals: [],
    loans: [],
    loanRepayments: [],
    transfers: [],
    miningLogs: [],
    ledger: [
      {
        id: 'led-seed-local-1',
        userId: 'usr-client-01',
        customerId: 'CLT-8921',
        type: 'DEPOSIT_CONFIRMED',
        amountUSD: 5150,
        referenceId: 'dep-seed-01',
        description: 'Confirmed Account Capital Balance',
        balanceAfterUSD: 5150,
        timestamp: '2026-02-02T14:25:00.000Z',
      },
    ],
    notifications: [],
    supportThreads: [],
    supportMessages: [],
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
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      throw new Error('Email already in use. Please sign in instead.');
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(payload.password, salt);
    const count = db.users.filter((u) => u.role === 'CLIENT').length + 1;
    const customerId = `CLT-${8920 + count}`;
    const userId = generateId('usr');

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
      referralCode: payload.referralCode?.trim() || undefined,
      createdAt: new Date().toISOString(),
      salt,
      passwordHash,
      fintechState: getDefaultFintechState(),
    };

    db.users.push(newUser);
    db.notifications.unshift({
      id: generateId('notif'),
      userId,
      customerId,
      title: 'Identity Verification Required',
      message: `Welcome to HSBC Capital (${customerId}). Complete your Identity Verification to unlock live trading, deposits, and withdrawals.`,
      type: 'SECURITY',
      read: false,
      timestamp: new Date().toISOString(),
    });
    saveDb(db);

    const user = sanitizeUser(newUser);
    return { user, token: makeToken(user), message: 'Account registered successfully.' };
  },

  login: async (payload: { email: string; password: string }) => {
    const db = await loadDb();
    const cleanEmail = payload.email.trim().toLowerCase();
    const record = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!record) throw new Error('Incorrect email or password.');
    if (record.status === 'SUSPENDED') {
      throw new Error('This account has been suspended by compliance oversight.');
    }
    const candidateHash = await hashPassword(payload.password, record.salt);
    if (candidateHash !== record.passwordHash) throw new Error('Incorrect email or password.');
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
    return {
      ...record.fintechState,
      aethelBalance: mining.aethelBalance,
    };
  },

  saveFintechState: async (token: string | null, state: UserFintechState): Promise<void> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    record.fintechState = {
      ...getDefaultFintechState(),
      ...record.fintechState,
      // Never allow arbitrary overwrite/reset of persisted aethelBalance
      aethelBalance: record.fintechState?.aethelBalance ?? 0,
      referralsCount: Math.max(
        record.fintechState?.referralsCount ?? 0,
        Math.floor(state.referralsCount) || 0
      ),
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
    const tier = getReferralTierForCount(record.fintechState.referralsCount || 0);
    const pkg =
      DEFAULT_MINING_PACKAGES.find((p) => p.id === (m.activePackageId || 'mp-standard')) ||
      DEFAULT_MINING_PACKAGES[0];
    const mult = tier.miningRateMultiplier * (pkg?.multiplier || 1.0);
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
        referralsCount: record.fintechState.referralsCount || 0,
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
    const tier = getReferralTierForCount(record.fintechState.referralsCount || 0);
    const pkg =
      DEFAULT_MINING_PACKAGES.find((p) => p.id === (m.activePackageId || 'mp-standard')) ||
      DEFAULT_MINING_PACKAGES[0];
    const mult = tier.miningRateMultiplier * (pkg?.multiplier || 1.0);
    const ratePerSecond = AETHEL_PER_SECOND * mult;
    const hashRateTH = round2(BASE_HASH_RATE_TH * mult);

    if (m.isMining && typeof m.sessionStartedAt === 'number') {
      const totalSeconds = Math.max(0, Math.floor((nowMs - m.sessionStartedAt) / 1000));
      const totalEarned = round4(totalSeconds * ratePerSecond);
      if (totalEarned > 0) {
        db.miningLogs.unshift({
          id: generateId('mlog'),
          userId: record.id,
          customerId: record.customerId,
          packageId: pkg.id,
          packageName: pkg.name,
          durationSeconds: totalSeconds,
          aethelEarned: totalEarned,
          usdtEquivalent: round2(totalEarned * TOKEN_PRICE_USDT),
          hashRateTH,
          startedAt: new Date(m.sessionStartedAt).toISOString(),
          completedAt: new Date(nowMs).toISOString(),
        });
      }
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
        referralsCount: record.fintechState.referralsCount || 0,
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
    db.miningLogs.unshift({ ...log, userId: record.id });
    saveDb(db);
    return { log };
  },

  getLedger: async (token: string | null): Promise<{ ledger: LedgerEntry[] }> => {
    const db = await loadDb();
    const record = await requireUser(db, token);
    return { ledger: db.ledger.filter((l) => l.userId === record.id).map(({ userId: _, ...rest }) => rest) };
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
};
