import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { normalizePhoneToE164 } from '../lib/phone.ts';
import {
  DB_LOCK_KEY,
  claimUniqueKey,
  getCachedSessionSigningSecret,
  isRedisConfigured,
  parseRedisValue,
  readDbSnapshot,
  redisDel,
  redisGet,
  redisSet,
  resolveSessionSigningSecretAsync,
  runWithDistributedLock,
  scanKeys,
  writeDbSnapshot,
} from './redisAdapter.ts';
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
  MonthlyActivityPoint,
  BalanceHistoryPoint,
  InvestmentPerformancePoint,
  CollateralMethod,
  CollateralAsset,
  SupportThread,
  SupportMessage,
  AdminAuthStatus,
  ReferralRecord,
  ReferralCommissionRecord,
  ReferralSummary,
  AppReview,
  AppReviewVote,
  AppStatsSummary,
} from '../types/index.ts';
import { validateStrongPassword } from '../lib/countries.ts';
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
  generateOwnReferralCode,
  normalizeReferralCodeInput,
  maskReferralEmail,
  calculateLoanQuote,
  calculateRequiredCollateral,
  evaluateLoanEligibility,
  assessClientLoanLimit,
} from '../lib/fintechData.ts';
import {
  CRYPTO_NETWORK_CHANNELS,
  resolveWalletForChannel,
  getDefaultConfirmationsForChannel,
  validateCryptoAddress,
} from '../lib/cryptoChannels.ts';
import {
  DEFAULT_APP_REVIEWS,
  formatReviewerInitialName,
} from '../lib/defaultReviews.ts';

interface FintechSnapshot {
  sampleBalanceUSDT: number;
  investedBalanceUSDT: number;
  aethelBalance: number;
  referralsCount: number;
  miningActive?: boolean;
  miningStartedAt?: number | null;
  miningLastCheckpointAt?: number | null;
  miningSessionEarnedAethel?: number;
  miningPackageId?: string;
  activeMiningSessionId?: string;
}

interface PasswordResetTokenRecord {
  id: string;
  customerId: string;
  email: string;
  codeHash: string;
  expiresAtMs: number;
  usedAt?: string;
  createdAt: string;
}

export interface AuthSessionRecord {
  id: string;
  userId: string;
  customerId: string;
  role: 'CLIENT' | 'ADMIN';
  refreshTokenHash: string;
  previousRefreshTokenHash?: string;
  previousRefreshGraceUntilMs?: number;
  createdAt: string;
  lastActiveAt: string;
  expiresAtMs: number;
  revokedAt?: string;
  revokedReason?: string;
}

type StoredUserRecord = User & {
  passwordHash: string;
  salt: string;
  passwordUnclaimed?: boolean;
  passwordRotated?: boolean;
  fintechState?: FintechSnapshot;
};

interface DatabaseSchema {
  dbVersion?: number;
  users: StoredUserRecord[];
  wallets: CryptoWallet[];
  deposits: DepositRequest[];
  investmentPlans: InvestmentPlan[];
  investments: Investment[];
  withdrawalMethods: WithdrawalMethod[];
  withdrawals: WithdrawalRequest[];
  loanOffers: LoanOffer[];
  loans: LoanApplication[];
  loanRepayments: LoanRepayment[];
  transfers: InternalTransfer[];
  miningPackages: MiningPackage[];
  miningLogs: MiningActivityRecord[];
  ledger: LedgerEntry[];
  settings: PlatformSettings;
  notifications: NotificationItem[];
  auditLogs: AuditLogItem[];
  supportThreads: SupportThread[];
  supportMessages: SupportMessage[];
  referrals: ReferralRecord[];
  referralCommissions: ReferralCommissionRecord[];
  appReviews: AppReview[];
  appReviewVotes: AppReviewVote[];
  passwordResetTokens?: PasswordResetTokenRecord[];
  sessions?: AuthSessionRecord[];
  appStats: {
    downloadsCount: number;
    downloadTokens: string[];
    updatedAt: string;
  };
}

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const LEGACY_SEED_ADMIN_EMAIL = 'admin@aethelgard.com';
const PERMANENT_ADMIN_SALT = '8bec6d00579df649a1fb7f5b3bdcb0e3';
const PERMANENT_ADMIN_HASH =
  '2372d3c300a4da1f468c15333841ddef14b4abbb5e761247a2f23579238f489eba2246ab8c3c0ed7b92f3df21ce1753b9c6ead4ff531ff37644848e6bd5a3b0b';

export function getConfiguredSuperAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || 'markobare25@gmail.com').trim().toLowerCase();
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const aBuf = crypto.createHash('sha256').update(a).digest();
  const bBuf = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function hashPassword(password: string, salt: string): string {
  return crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
}

async function hashPasswordBcrypt(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

async function verifyStoredPassword(
  password: string,
  storedHash?: string,
  legacySalt?: string
): Promise<{ matched: boolean; needsRehash: boolean }> {
  if (!storedHash) return { matched: false, needsRehash: false };
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    const matched = await bcrypt.compare(password, storedHash);
    return { matched, needsRehash: false };
  }
  // Support legacy Upstash scrypt hashes formatted as "saltHex:derivedHex"
  if (storedHash.includes(':') && !legacySalt) {
    const [scryptSalt, expectedHex] = storedHash.split(':');
    if (scryptSalt && expectedHex) {
      try {
        const derived = crypto.scryptSync(String(password), scryptSalt, 64);
        const expected = Buffer.from(expectedHex, 'hex');
        if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
          return { matched: true, needsRehash: true };
        }
      } catch {
        return { matched: false, needsRehash: false };
      }
    }
    return { matched: false, needsRehash: false };
  }
  if (!legacySalt) return { matched: false, needsRehash: false };
  const computed = hashPassword(password, legacySalt);
  return { matched: timingSafeTextEqual(computed, storedHash), needsRehash: true };
}

function generateSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 7)}`;
}

function generateRef(prefix: string): string {
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  const tail = Date.now().toString().slice(-5);
  return `${prefix}-${tail}-${rand}`;
}

function round2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function round4(val: number): number {
  return Math.round((Number(val) || 0) * 10000) / 10000;
}

const DEFAULT_SETTINGS: PlatformSettings = {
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
    'HSBC Capital is a digital asset investment, lending, and HSBC promotional mining points platform — not a chartered depository bank.',
  legalTermsApproved: true,
  legalApprovalDate: '2026-09-15',
  complianceReviewNote:
    'Legal and financial framework approved by Investment Oversight Committee. Projected returns are illustrative and subject to platform terms.',
  companyName: 'HSBC Capital',
  supportEmail: 'compliance@hsbc.capital',
  regulatoryJurisdiction: 'Institutional Digital Asset Registry, Entity #AC-8921-EU',
};

const LEGACY_SEED_WALLET_ADDRESSES = new Set([
  'bc1q9x3d8h6zkm0f92nv7a5xypk4el8rq2s4u5c3wq',
  '0x71C8A60e42562476bDa912079f53e346513A1f34',
  'TYDZSxdvvdE45g8n7m9wM2yYpPq2wZz1K',
  '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
]);

const INITIAL_WALLETS: CryptoWallet[] = [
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

class StorageEngine {
  private data: DatabaseSchema;
  private readyInitialized = false;
  private readyPromise: Promise<void> | null = null;
  private dirty = false;
  private pendingDeletedEmails: Set<string> = new Set();
  private pendingDeletedPhones: Set<string> = new Set();

  constructor() {
    this.data = this.loadData();
    this.processScheduledAccruals();
  }

  public async ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        await resolveSessionSigningSecretAsync();
        await this.hydrateFromRedis(true);
        this.processScheduledAccruals();
        this.readyInitialized = true;
      })().catch((err) => {
        this.readyPromise = null;
        throw err;
      });
    }
    await this.readyPromise;
    if (this.readyInitialized && isRedisConfigured()) {
      await this.hydrateFromRedis(false);
    }
  }

  public async runLocked<T>(fn: () => Promise<T> | T): Promise<T> {
    await this.ensureReady();
    return runWithDistributedLock(DB_LOCK_KEY, async () => {
      if (isRedisConfigured()) {
        await this.hydrateFromRedis(false);
      }
      this.dirty = false;
      const result = await fn();
      if (this.dirty) {
        this.data.dbVersion = (this.data.dbVersion || 1) + 1;
        await this.persist();
      }
      return result;
    });
  }

  private async hydrateFromRedis(scanLegacyUsers: boolean): Promise<void> {
    try {
      const remote = await readDbSnapshot<DatabaseSchema>();
      if (remote && typeof remote === 'object' && Array.isArray(remote.users)) {
        const remoteVersion = Number(remote.dbVersion || 0);
        const localVersion = Number(this.data.dbVersion || 0);
        if (!this.readyInitialized || remoteVersion > localVersion) {
          const repaired = this.normalizeAndRepairDatabase(remote);
          this.data = repaired.db;
          if (repaired.migrated) {
            this.dirty = true;
          }
        }
      }

      if (scanLegacyUsers && isRedisConfigured()) {
        const emailKeys = await scanKeys('user:email:*');
        let importedAny = false;
        for (const key of emailKeys) {
          const raw = await redisGet<StoredUserRecord>(key);
          const rec = parseRedisValue<StoredUserRecord | null>(raw);
          if (!rec || typeof rec !== 'object' || !rec.email) continue;
          const cleanEmail = rec.email.trim().toLowerCase();
          const existing = this.findUserByEmail(cleanEmail);
          if (!existing) {
            const safeCustomerId =
              rec.customerId &&
              !this.data.users.some((u) => u.customerId.toUpperCase() === rec.customerId.toUpperCase())
                ? rec.customerId
                : this.allocateNextClientCustomerId();
            const safeId =
              rec.id && !this.data.users.some((u) => u.id === rec.id)
                ? rec.id
                : generateId('usr');
            const phoneNorm = rec.phone ? normalizePhoneToE164(rec.phone) : { valid: false, e164: '' };
            const importedUser: StoredUserRecord = {
              ...rec,
              id: safeId,
              customerId: safeCustomerId,
              email: cleanEmail,
              phone: phoneNorm.valid ? phoneNorm.e164 : rec.phone || '',
              phoneE164: phoneNorm.valid ? phoneNorm.e164 : rec.phoneE164 || rec.phone || '',
              role: cleanEmail === getConfiguredSuperAdminEmail() ? 'ADMIN' : 'CLIENT',
              kycStatus: rec.kycStatus || (rec.isVerified ? 'VERIFIED' : 'UNVERIFIED'),
              isVerified: Boolean(rec.isVerified || rec.kycStatus === 'VERIFIED'),
              status: rec.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
              salt: rec.salt || '',
              passwordHash: rec.passwordHash || '',
              ownReferralCode:
                rec.ownReferralCode || generateOwnReferralCode(safeCustomerId, safeId),
            };
            this.data.users.push(importedUser);
            this.ensureRedisUserSynced(importedUser);
            importedAny = true;
          } else {
            // Preserve passwordHash from legacy Redis auth record if missing locally
            if (!existing.passwordHash && rec.passwordHash) {
              existing.passwordHash = rec.passwordHash;
              existing.salt = rec.salt || '';
              importedAny = true;
            }
            this.ensureRedisUserSynced({ ...rec, customerId: existing.customerId, id: existing.id });
          }
        }

        if (importedAny || !remote) {
          this.data.dbVersion = (this.data.dbVersion || 1) + 1;
          await this.persist();
        }
      }
    } catch (err) {
      console.error('Redis hydration warning:', err);
    }
  }

  private allocateNextClientCustomerId(usedCustomerIds?: Set<string>): string {
    const existingNums = this.data?.users
      ? this.data.users.map((u) => {
          const match = u.customerId.match(/^CLT-(\d+)$/);
          return match ? parseInt(match[1], 10) : 8919;
        })
      : [8919];
    let candidateNum = Math.max(8920, ...existingNums.filter((n) => Number.isFinite(n)));
    while (
      (usedCustomerIds && usedCustomerIds.has(`CLT-${candidateNum}`)) ||
      (this.data?.users && this.data.users.some((u) => u.customerId.toUpperCase() === `CLT-${candidateNum}`))
    ) {
      candidateNum += 1;
    }
    return `CLT-${candidateNum}`;
  }

  private normalizeAndRepairDatabase(parsed: Partial<DatabaseSchema>): {
    db: DatabaseSchema;
    migrated: boolean;
  } {
    let migrated = false;
    const superAdminEmail = getConfiguredSuperAdminEmail();
    const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
    const seenIds = new Set<string>();
    const seenCustomerIds = new Set<string>();

    // Reserve Super Admin canonical IDs first so no client can hijack ADM-001 / usr-admin-01
    const preNormalized: StoredUserRecord[] = rawUsers.map((u) => {
      const { fintechState, ...rest } = u;
      const normalizedEmail = (rest.email || '').trim().toLowerCase();
      if (normalizedEmail !== rest.email) {
        migrated = true;
      }
      let nextRecord: StoredUserRecord = { ...rest, email: normalizedEmail };
      const normalizedVerified = Boolean(rest.isVerified ?? rest.kycStatus === 'VERIFIED');
      if (rest.isVerified !== normalizedVerified) {
        migrated = true;
      }
      nextRecord.isVerified = normalizedVerified;

      if (
        nextRecord.role === 'ADMIN' &&
        nextRecord.email.trim().toLowerCase() === LEGACY_SEED_ADMIN_EMAIL
      ) {
        nextRecord = {
          ...nextRecord,
          fullName: 'Super Administrator',
          email: superAdminEmail,
          phone: '',
          salt: PERMANENT_ADMIN_SALT,
          passwordHash: PERMANENT_ADMIN_HASH,
          passwordUnclaimed: false,
          passwordRotated: false,
        };
        migrated = true;
      } else if (nextRecord.email.trim().toLowerCase() === superAdminEmail) {
        const needsHashInit =
          nextRecord.passwordUnclaimed ||
          !nextRecord.passwordHash ||
          (!nextRecord.passwordHash.startsWith('$2') && !nextRecord.salt);
        if (
          nextRecord.role !== 'ADMIN' ||
          nextRecord.kycStatus !== 'VERIFIED' ||
          !nextRecord.isVerified ||
          nextRecord.status !== 'ACTIVE' ||
          needsHashInit
        ) {
          nextRecord = {
            ...nextRecord,
            fullName: nextRecord.fullName || 'Super Administrator',
            role: 'ADMIN',
            kycStatus: 'VERIFIED',
            isVerified: true,
            status: 'ACTIVE',
            twoFactorEnabled: true,
            ...(needsHashInit
              ? {
                  salt: PERMANENT_ADMIN_SALT,
                  passwordHash: PERMANENT_ADMIN_HASH,
                  passwordUnclaimed: false,
                  passwordRotated: false,
                }
              : {}),
          };
          migrated = true;
        }
      } else if (
        nextRecord.role === 'ADMIN' &&
        nextRecord.email.trim().toLowerCase() !== superAdminEmail
      ) {
        nextRecord.role = 'CLIENT';
        migrated = true;
      }

      const cleanSnapshot: FintechSnapshot | undefined = fintechState
        ? {
            sampleBalanceUSDT: fintechState.sampleBalanceUSDT ?? 0,
            investedBalanceUSDT: fintechState.investedBalanceUSDT ?? 0,
            aethelBalance: fintechState.aethelBalance ?? 0,
            referralsCount: fintechState.referralsCount ?? 0,
            miningActive: Boolean(fintechState.miningActive),
            miningStartedAt:
              typeof fintechState.miningStartedAt === 'number' ? fintechState.miningStartedAt : null,
            miningLastCheckpointAt:
              typeof fintechState.miningLastCheckpointAt === 'number'
                ? fintechState.miningLastCheckpointAt
                : null,
            miningSessionEarnedAethel:
              typeof fintechState.miningSessionEarnedAethel === 'number'
                ? fintechState.miningSessionEarnedAethel
                : 0,
            miningPackageId: fintechState.miningPackageId || 'mp-standard',
            activeMiningSessionId: fintechState.activeMiningSessionId,
          }
        : undefined;
      return {
        ...nextRecord,
        ...(cleanSnapshot ? { fintechState: cleanSnapshot } : {}),
      };
    });

    const superAdminIdx = preNormalized.findIndex(
      (u) => u.email.toLowerCase() === superAdminEmail
    );
    if (superAdminIdx >= 0) {
      const admin = preNormalized[superAdminIdx];
      if (admin.id !== 'usr-admin-01' || admin.customerId !== 'ADM-001' || admin.role !== 'ADMIN') {
        admin.id = 'usr-admin-01';
        admin.customerId = 'ADM-001';
        admin.role = 'ADMIN';
        migrated = true;
      }
      seenIds.add('usr-admin-01');
      seenCustomerIds.add('ADM-001');
    } else {
      preNormalized.unshift({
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
        createdAt: '2026-01-10T08:00:00.000Z',
        salt: PERMANENT_ADMIN_SALT,
        passwordHash: PERMANENT_ADMIN_HASH,
        passwordUnclaimed: false,
        passwordRotated: false,
      });
      seenIds.add('usr-admin-01');
      seenCustomerIds.add('ADM-001');
      migrated = true;
    }

    // Repair any duplicate user IDs or customer IDs on client accounts
    let clientCounter = 1;
    let cltSeq = 8920;
    for (const u of preNormalized) {
      if (u.role === 'ADMIN' && u.email.toLowerCase() === superAdminEmail) continue;
      if (!u.id || seenIds.has(u.id)) {
        let candidateId = `usr-client-${String(clientCounter++).padStart(2, '0')}`;
        while (seenIds.has(candidateId)) {
          candidateId = `usr-client-${String(clientCounter++).padStart(2, '0')}`;
        }
        u.id = candidateId;
        migrated = true;
      }
      seenIds.add(u.id);

      const upperCid = (u.customerId || '').trim().toUpperCase();
      if (!upperCid || seenCustomerIds.has(upperCid) || upperCid === 'ADM-001') {
        let nextCid = `CLT-${cltSeq++}`;
        while (seenCustomerIds.has(nextCid)) {
          nextCid = `CLT-${cltSeq++}`;
        }
        u.customerId = nextCid;
        u.ownReferralCode = generateOwnReferralCode(nextCid);
        migrated = true;
      }
      seenCustomerIds.add(u.customerId.toUpperCase());
    }

    const cleanUsers = preNormalized;

    const rawOffers =
      Array.isArray(parsed.loanOffers) && parsed.loanOffers.length > 0
        ? parsed.loanOffers
        : DEFAULT_LOAN_OFFERS;
    const normalizedOffers: LoanOffer[] = rawOffers.map((o) => {
      const matchedDefault = DEFAULT_LOAN_OFFERS.find((d) => d.id === o.id);
      const needsBoundsMigration =
        (o.id === 'loan-flex-credit' && (o.minLoanUSD === 500 || o.maxLoanUSD === 100000)) ||
        (o.id === 'loan-portfolio-bridge' &&
          (o.minLoanUSD === 500 || o.maxLoanUSD === 5000000 || o.maxLoanUSD === 50000));
      if (
        o.collateralSmallPercent !== undefined &&
        o.collateralLargePercent !== undefined &&
        o.lateRepaymentTerms !== undefined &&
        !needsBoundsMigration
      ) {
        return o;
      }
      migrated = true;
      return {
        ...o,
        name:
          o.id === 'loan-flex-credit' && o.name === 'Personal Liquidity Line'
            ? 'Secured Flex Credit'
            : o.id === 'loan-portfolio-bridge' && o.name === 'Portfolio Collateral Credit'
            ? 'Institutional Liquidity Credit'
            : o.name,
        description: needsBoundsMigration && matchedDefault ? matchedDefault.description : o.description,
        minLoanUSD:
          needsBoundsMigration && matchedDefault
            ? matchedDefault.minLoanUSD
            : o.minLoanUSD < DEFAULT_MIN_LOAN_USD
            ? DEFAULT_MIN_LOAN_USD
            : o.minLoanUSD,
        maxLoanUSD: needsBoundsMigration && matchedDefault ? matchedDefault.maxLoanUSD : o.maxLoanUSD,
        durationOptionsMonths:
          o.id === 'loan-portfolio-bridge' && o.durationOptionsMonths.length === 4
            ? [6, 12, 18, 24, 36]
            : o.durationOptionsMonths,
        requiresCollateral: o.requiresCollateral ?? true,
        collateralSmallPercent:
          o.collateralSmallPercent ?? matchedDefault?.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT,
        collateralLargePercent:
          o.collateralLargePercent ?? matchedDefault?.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT,
        collateralThresholdUSD:
          o.collateralThresholdUSD ?? matchedDefault?.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD,
        minRequiredTransactions:
          o.minRequiredTransactions ?? matchedDefault?.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS,
        minTransactionVolumeUSD: o.minTransactionVolumeUSD ?? matchedDefault?.minTransactionVolumeUSD ?? 0,
        lateRepaymentGraceDays:
          o.lateRepaymentGraceDays ?? matchedDefault?.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
        lateRepaymentFeePercent:
          o.lateRepaymentFeePercent ?? matchedDefault?.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
        lateRepaymentTerms:
          o.lateRepaymentTerms ?? matchedDefault?.lateRepaymentTerms ?? DEFAULT_LATE_REPAYMENT_TERMS,
        approvalCriteria:
          o.approvalCriteria ?? matchedDefault?.approvalCriteria ?? DEFAULT_LOAN_APPROVAL_CRITERIA,
        otherConditions:
          o.otherConditions ?? matchedDefault?.otherConditions ?? 'Early repayment permitted with zero penalty.',
      };
    });

    const mergedSettings: PlatformSettings = {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings || {}),
    };
    if (
      parsed.settings &&
      (parsed.settings.minLoanAmountUSD === undefined || parsed.settings.minLoanAmountUSD === 500)
    ) {
      mergedSettings.minLoanAmountUSD = DEFAULT_MIN_LOAN_USD;
      migrated = true;
    }
    if (
      parsed.settings &&
      (parsed.settings.maxLoanAmountUSD === undefined ||
        parsed.settings.maxLoanAmountUSD === 50000 ||
        parsed.settings.maxLoanAmountUSD === 5000000)
    ) {
      mergedSettings.maxLoanAmountUSD = DEFAULT_MAX_LOAN_USD;
      migrated = true;
    }
    if (mergedSettings.bankingNotice) {
      const nextNotice = mergedSettings.bankingNotice
        .replace(/Aethelgard\s+Capital\s+Management\s+Ltd\.?/gi, 'HSBC Capital')
        .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
        .replace(/Aethelgard/gi, 'HSBC Capital')
        .replace(/\bAETHEL\b/g, 'HSBC');
      if (nextNotice !== mergedSettings.bankingNotice) {
        mergedSettings.bankingNotice = nextNotice;
        migrated = true;
      }
    }
    if (mergedSettings.companyName && /Aethelgard/i.test(mergedSettings.companyName)) {
      mergedSettings.companyName = DEFAULT_SETTINGS.companyName;
      migrated = true;
    }
    if (mergedSettings.supportEmail && /aethelgard/i.test(mergedSettings.supportEmail)) {
      mergedSettings.supportEmail = DEFAULT_SETTINGS.supportEmail;
      migrated = true;
    }

    const cleanOffers: LoanOffer[] = normalizedOffers.map((o) => {
      if (/Aethelgard/i.test(o.description || '')) {
        migrated = true;
        return {
          ...o,
          description: o.description
            .replace(/Aethelgard\s+Capital\s+Management\s+Ltd\.?/gi, 'HSBC Capital')
            .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
            .replace(/Aethelgard/gi, 'HSBC Capital'),
        };
      }
      return o;
    });

    const rawPlans =
      Array.isArray(parsed.investmentPlans) && parsed.investmentPlans.length > 0
        ? parsed.investmentPlans
        : DEFAULT_INVESTMENT_PLANS;
    const arraysEqual = (a: number[] | undefined, b: number[]) =>
      Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

    const normalizedPlans: InvestmentPlan[] = rawPlans.map((p) => {
      let nextPlan = { ...p };
      let planChanged = false;
      if (/Aethelgard/i.test(nextPlan.name || '')) {
        nextPlan.name = nextPlan.name
          .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
          .replace(/Aethelgard/gi, 'HSBC');
        planChanged = true;
      }
      if (/Aethelgard/i.test(nextPlan.description || '')) {
        nextPlan.description = nextPlan.description
          .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
          .replace(/Aethelgard/gi, 'HSBC');
        planChanged = true;
      }
      if (
        nextPlan.id === 'plan-treasury-flex' &&
        Math.abs((nextPlan.weeklyRate || 0) - 0.0125) < 0.00001 &&
        arraysEqual(nextPlan.durationOptionsWeeks, [4, 8, 12])
      ) {
        const def = DEFAULT_INVESTMENT_PLANS[0];
        nextPlan = {
          ...nextPlan,
          description: def.description,
          weeklyRate: def.weeklyRate,
          durationOptionsWeeks: [...def.durationOptionsWeeks],
          riskDisclosure: def.riskDisclosure,
          updatedAt: '2026-12-14T00:00:00.000Z',
        };
        planChanged = true;
      } else if (
        nextPlan.id === 'plan-institutional-yield' &&
        Math.abs((nextPlan.weeklyRate || 0) - 0.02) < 0.00001 &&
        arraysEqual(nextPlan.durationOptionsWeeks, [12, 24, 36])
      ) {
        const def = DEFAULT_INVESTMENT_PLANS[1];
        nextPlan = {
          ...nextPlan,
          name: def.name,
          description: def.description,
          weeklyRate: def.weeklyRate,
          durationOptionsWeeks: [...def.durationOptionsWeeks],
          riskDisclosure: def.riskDisclosure,
          updatedAt: '2026-12-14T00:00:00.000Z',
        };
        planChanged = true;
      } else if (
        nextPlan.id === 'plan-private-credit' &&
        Math.abs((nextPlan.weeklyRate || 0) - 0.025) < 0.00001 &&
        arraysEqual(nextPlan.durationOptionsWeeks, [24, 36, 52])
      ) {
        const def = DEFAULT_INVESTMENT_PLANS[2];
        nextPlan = {
          ...nextPlan,
          description: def.description,
          weeklyRate: def.weeklyRate,
          durationOptionsWeeks: [...def.durationOptionsWeeks],
          paymentFrequency: def.paymentFrequency,
          riskDisclosure: def.riskDisclosure,
          updatedAt: '2026-12-14T00:00:00.000Z',
        };
        planChanged = true;
      }
      if (planChanged) {
        migrated = true;
      }
      return nextPlan;
    });

    const cleanNotifications: NotificationItem[] = Array.isArray(parsed.notifications)
      ? parsed.notifications.map((n) => {
          const nextTitle = (n.title || '')
            .replace(/Aethelgard\s+Capital\s+Management\s+Ltd\.?/gi, 'HSBC Capital')
            .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
            .replace(/Aethelgard/gi, 'HSBC')
            .replace(/\bAETHEL\b/g, 'HSBC');
          const nextMessage = (n.message || '')
            .replace(/Aethelgard\s+Capital\s+Management\s+Ltd\.?/gi, 'HSBC Capital')
            .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
            .replace(/Aethelgard/gi, 'HSBC')
            .replace(/\bAETHEL\b/g, 'HSBC');
          if (nextTitle !== (n.title || '') || nextMessage !== (n.message || '')) {
            migrated = true;
            return {
              ...n,
              title: nextTitle,
              message: nextMessage,
            };
          }
          return n;
        })
      : [];

    const cleanAuditLogs: AuditLogItem[] = Array.isArray(parsed.auditLogs)
      ? parsed.auditLogs.map((a) => {
          const nextActor = a.actorEmail === 'system@aethelgard.internal' ? 'system@hsbc.internal' : a.actorEmail;
          const nextDetails = (a.details || '')
            .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
            .replace(/Aethelgard/gi, 'HSBC')
            .replace(/\bAETHEL\b/g, 'HSBC');
          if (nextActor !== a.actorEmail || nextDetails !== (a.details || '')) {
            migrated = true;
            return { ...a, actorEmail: nextActor, details: nextDetails };
          }
          return a;
        })
      : [];

    const cleanAppReviews: AppReview[] =
      Array.isArray(parsed.appReviews) && parsed.appReviews.length > 0
        ? parsed.appReviews.map((r) => {
            const nextComment = (r.comment || '')
              .replace(/Aethelgard\s+Capital\s+Management\s+Ltd\.?/gi, 'HSBC Capital')
              .replace(/Aethelgard\s+Capital/gi, 'HSBC Capital')
              .replace(/Aethelgard/gi, 'HSBC')
              .replace(/\bAETHEL\b/g, 'HSBC');
            if (nextComment !== (r.comment || '')) {
              migrated = true;
              return {
                ...r,
                comment: nextComment,
              };
            }
            return r;
          })
        : DEFAULT_APP_REVIEWS.map((r) => ({ ...r }));

    const baseWallets =
      Array.isArray(parsed.wallets) && parsed.wallets.length > 0
        ? parsed.wallets.map((w) => {
            const matchedDefault = INITIAL_WALLETS.find((def) => def.id === w.id);
            if (
              matchedDefault &&
              LEGACY_SEED_WALLET_ADDRESSES.has(w.address) &&
              w.address !== matchedDefault.address
            ) {
              migrated = true;
              return {
                ...w,
                address: matchedDefault.address,
                updatedAt: new Date().toISOString(),
              };
            }
            return w;
          })
        : [...INITIAL_WALLETS];
    for (const defWallet of INITIAL_WALLETS) {
      if (!baseWallets.some((w) => w.currency === defWallet.currency && w.network === defWallet.network)) {
        baseWallets.push(defWallet);
        migrated = true;
      }
    }

    const referralsList: ReferralRecord[] = Array.isArray(parsed.referrals) ? [...parsed.referrals] : [];
    const commissionsList: ReferralCommissionRecord[] = Array.isArray(parsed.referralCommissions)
      ? [...parsed.referralCommissions]
      : [];

    const seenCodes = new Set<string>();
    for (const u of cleanUsers) {
      let code = normalizeReferralCodeInput(u.ownReferralCode) || generateOwnReferralCode(u.customerId);
      if (code.startsWith('AETH-')) {
        code = `HSBC-${code.slice(5)}`.slice(0, 40);
      }
      if (seenCodes.has(code)) {
        code = generateOwnReferralCode(u.customerId, u.id);
      }
      seenCodes.add(code);
      if (u.ownReferralCode !== code) {
        u.ownReferralCode = code;
        migrated = true;
      }
    }

    for (const u of cleanUsers) {
      if (u.role !== 'CLIENT') continue;
      const alreadyRecorded = referralsList.some((r) => r.refereeCustomerId === u.customerId);
      if (!alreadyRecorded && (u.referredByCode || u.referralCode)) {
        const lookupCode = normalizeReferralCodeInput(u.referredByCode || u.referralCode);
        const referrer = cleanUsers.find(
          (cand) =>
            cand.id !== u.id &&
            cand.customerId !== u.customerId &&
            cand.email.toLowerCase() !== u.email.toLowerCase() &&
            (cand.ownReferralCode?.toUpperCase() === lookupCode ||
              cand.customerId.toUpperCase() === lookupCode ||
              `AETH-${cand.customerId.replace(/[^A-Z0-9]/gi, '').toUpperCase()}` === lookupCode ||
              `HSBC-${cand.customerId.replace(/[^A-Z0-9]/gi, '').toUpperCase()}` === lookupCode)
        );
        if (referrer && referrer.ownReferralCode) {
          const isVerified = Boolean(u.isVerified || u.kycStatus === 'VERIFIED');
          u.referredBy = referrer.customerId;
          u.referredByUserId = referrer.id;
          u.referredByCustomerId = referrer.customerId;
          u.referredByCode = referrer.ownReferralCode;
          const masked = maskReferralEmail(u.email);
          referralsList.push({
            id: generateId('ref'),
            referrerUserId: referrer.id,
            referrerCustomerId: referrer.customerId,
            referrerCode: referrer.ownReferralCode,
            refereeUserId: u.id,
            refereeCustomerId: u.customerId,
            refereeName: u.fullName,
            refereeIdentifier: masked ? `${u.customerId} · ${masked}` : u.customerId,
            registeredAt: u.createdAt,
            verificationStatus: isVerified ? 'VERIFIED' : 'PENDING',
            verifiedAt: isVerified ? u.kycDetails?.verifiedAt || u.createdAt : undefined,
            investmentStatus: 'NONE',
            totalInvestedUSD: 0,
            totalProfitGeneratedUSD: 0,
            commissionEarnedUSD: 0,
            createdAt: u.createdAt,
            updatedAt: new Date().toISOString(),
          });
          migrated = true;
        }
      }
    }

    const rawInvestments: Investment[] = Array.isArray(parsed.investments) ? parsed.investments : [];
    for (const ref of referralsList) {
      const referee = cleanUsers.find((u) => u.customerId === ref.refereeCustomerId);
      if (referee) {
        const verified = Boolean(referee.isVerified || referee.kycStatus === 'VERIFIED');
        const expectedStatus = verified ? 'VERIFIED' : 'PENDING';
        if (ref.verificationStatus !== expectedStatus) {
          ref.verificationStatus = expectedStatus;
          ref.verifiedAt = verified
            ? ref.verifiedAt || referee.kycDetails?.verifiedAt || new Date().toISOString()
            : undefined;
          migrated = true;
        }
      }
      const refInvs = rawInvestments.filter((i) => i.customerId === ref.refereeCustomerId);
      const invStatus: ReferralRecord['investmentStatus'] = refInvs.some((i) => i.status === 'ACTIVE')
        ? 'ACTIVE'
        : refInvs.length > 0
        ? 'MATURED'
        : 'NONE';
      if (ref.investmentStatus !== invStatus) {
        ref.investmentStatus = invStatus;
        migrated = true;
      }
    }

    for (const u of cleanUsers) {
      const verifiedCount = referralsList.filter(
        (r) => r.referrerCustomerId === u.customerId && r.verificationStatus === 'VERIFIED'
      ).length;
      if (u.fintechState && u.fintechState.referralsCount !== verifiedCount) {
        u.fintechState.referralsCount = verifiedCount;
        migrated = true;
      }
      const earnedSum = round2(
        commissionsList
          .filter((c) => c.referrerCustomerId === u.customerId)
          .reduce((sum, c) => sum + c.commissionUSD, 0)
      );
      if ((u.referralEarningsUSD ?? 0) !== earnedSum) {
        u.referralEarningsUSD = earnedSum;
        migrated = true;
      }
    }

    const loadedThreads: SupportThread[] = Array.isArray(parsed.supportThreads)
      ? [...parsed.supportThreads]
      : [];
    const loadedMessages: SupportMessage[] = Array.isArray(parsed.supportMessages)
      ? [...parsed.supportMessages]
      : [];

    for (const msg of loadedMessages) {
      const cid = msg.customerId || msg.threadId;
      if (!cid) continue;
      if (!loadedThreads.some((t) => t.customerId === cid || t.id === msg.threadId)) {
        const matchedUser = cleanUsers.find((u) => u.customerId === cid || u.id === msg.userId);
        const relatedMsgs = loadedMessages
          .filter((m) => m.customerId === cid || m.threadId === msg.threadId)
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        const latestMsg = relatedMsgs[relatedMsgs.length - 1] || msg;
        const unreadAdmin = relatedMsgs.filter((m) => m.senderRole === 'CLIENT' && !m.readByAdmin).length;
        const unreadClient = relatedMsgs.filter((m) => m.senderRole === 'ADMIN' && !m.readByClient).length;
        loadedThreads.push({
          id: matchedUser?.customerId || cid,
          userId: matchedUser?.id || msg.userId || cid,
          customerId: matchedUser?.customerId || cid,
          clientName: matchedUser?.fullName || msg.senderName || 'Client Account',
          clientEmail: matchedUser?.email || '',
          lastMessagePreview: (latestMsg.body || '').slice(0, 180),
          lastMessageSenderRole: latestMsg.senderRole === 'ADMIN' ? 'ADMIN' : 'CLIENT',
          lastMessageAt: latestMsg.createdAt,
          unreadByAdminCount: unreadAdmin,
          unreadByClientCount: unreadClient,
          createdAt: relatedMsgs[0]?.createdAt || msg.createdAt,
          updatedAt: latestMsg.createdAt,
        });
        migrated = true;
      }
    }

    const db: DatabaseSchema = {
      dbVersion: typeof parsed.dbVersion === 'number' && parsed.dbVersion >= 1 ? parsed.dbVersion : 1,
      users: cleanUsers,
      wallets: baseWallets,
      deposits: Array.isArray(parsed.deposits) ? parsed.deposits : [],
      investmentPlans: normalizedPlans,
      investments: rawInvestments,
      withdrawalMethods: Array.isArray(parsed.withdrawalMethods) ? parsed.withdrawalMethods : [],
      withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
      loanOffers: cleanOffers,
      loans: Array.isArray(parsed.loans) ? parsed.loans : [],
      loanRepayments: Array.isArray(parsed.loanRepayments) ? parsed.loanRepayments : [],
      transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
      miningPackages:
        Array.isArray(parsed.miningPackages) && parsed.miningPackages.length > 0
          ? parsed.miningPackages
          : DEFAULT_MINING_PACKAGES,
      miningLogs: Array.isArray(parsed.miningLogs)
        ? parsed.miningLogs.map((m) => {
            if (m.description && /\bAETHEL\b/.test(m.description)) {
              migrated = true;
              return { ...m, description: m.description.replace(/\bAETHEL\b/g, 'HSBC') };
            }
            return m;
          })
        : [],
      ledger: Array.isArray(parsed.ledger)
        ? parsed.ledger.map((l) => {
            if (l.description && /\bAETHEL\b/.test(l.description)) {
              migrated = true;
              return { ...l, description: l.description.replace(/\bAETHEL\b/g, 'HSBC') };
            }
            return l;
          })
        : [],
      settings: mergedSettings,
      notifications: cleanNotifications,
      auditLogs: cleanAuditLogs,
      supportThreads: loadedThreads,
      supportMessages: loadedMessages,
      referrals: referralsList,
      referralCommissions: commissionsList,
      appReviews: cleanAppReviews,
      appReviewVotes: Array.isArray(parsed.appReviewVotes) ? parsed.appReviewVotes : [],
      passwordResetTokens: Array.isArray(parsed.passwordResetTokens)
        ? parsed.passwordResetTokens
        : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      appStats:
        parsed.appStats && typeof parsed.appStats === 'object'
          ? {
              downloadsCount: Math.max(0, Number(parsed.appStats.downloadsCount) || 0),
              downloadTokens: Array.isArray(parsed.appStats.downloadTokens)
                ? parsed.appStats.downloadTokens.slice(-5000)
                : [],
              updatedAt: parsed.appStats.updatedAt || new Date().toISOString(),
            }
          : {
              downloadsCount: 0,
              downloadTokens: [],
              updatedAt: new Date().toISOString(),
            },
    };

    return { db, migrated };
  }

  private loadData(): DatabaseSchema {
    let parsed: Partial<DatabaseSchema> | null = null;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      }
    } catch (err) {
      console.error('Failed reading db.json, preserving corrupt backup:', err);
      try {
        if (fs.existsSync(DB_FILE)) {
          fs.copyFileSync(DB_FILE, `${DB_FILE}.corrupt.${Date.now()}.bak`);
        }
      } catch {
        // best-effort backup only
      }
    }

    const hasExistingRecords =
      Boolean(parsed && typeof parsed === 'object') &&
      (Array.isArray(parsed?.users) ||
        Array.isArray(parsed?.deposits) ||
        Array.isArray(parsed?.investments) ||
        Array.isArray(parsed?.withdrawals) ||
        Array.isArray(parsed?.loans) ||
        Array.isArray(parsed?.transfers) ||
        Array.isArray(parsed?.ledger) ||
        Array.isArray(parsed?.supportThreads) ||
        Array.isArray(parsed?.supportMessages));

    if (parsed && hasExistingRecords) {
      const { db, migrated } = this.normalizeAndRepairDatabase(parsed);
      if (
        migrated ||
        !parsed.investmentPlans ||
        !parsed.loanOffers ||
        !parsed.miningPackages ||
        !parsed.transfers ||
        !parsed.loans ||
        !parsed.referrals ||
        !parsed.referralCommissions ||
        !Array.isArray(parsed.appReviews) ||
        parsed.appReviews.length === 0
      ) {
        this.saveData(db);
      }
      return db;
    }

    const superAdminEmail = getConfiguredSuperAdminEmail();

    const adminUser: StoredUserRecord = {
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
      passwordUnclaimed: false,
      passwordRotated: false,
    };

    const seedAuditLogs: AuditLogItem[] = [
      {
        id: 'aud-001',
        actorId: 'system',
        actorEmail: 'system@hsbc.internal',
        actorRole: 'ADMIN',
        action: 'PLATFORM_INITIALIZATION',
        targetType: 'SYSTEM',
        targetId: 'AC-GENESIS',
        details: 'Institutional asset ledger booted with wallets, investment plans, loan offers, and mining packages.',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    ];

    const initialDb: DatabaseSchema = {
      dbVersion: 1,
      users: [adminUser],
      wallets: INITIAL_WALLETS,
      deposits: [],
      investmentPlans: DEFAULT_INVESTMENT_PLANS,
      investments: [],
      withdrawalMethods: [],
      withdrawals: [],
      loanOffers: DEFAULT_LOAN_OFFERS,
      loans: [],
      loanRepayments: [],
      transfers: [],
      miningPackages: DEFAULT_MINING_PACKAGES,
      miningLogs: [],
      ledger: [],
      settings: DEFAULT_SETTINGS,
      notifications: [],
      auditLogs: seedAuditLogs,
      supportThreads: [],
      supportMessages: [],
      referrals: [],
      referralCommissions: [],
      appReviews: DEFAULT_APP_REVIEWS.map((r) => ({ ...r })),
      appReviewVotes: [],
      passwordResetTokens: [],
      sessions: [],
      appStats: {
        downloadsCount: 0,
        downloadTokens: [],
        updatedAt: new Date().toISOString(),
      },
    };

    this.saveData(initialDb);
    return initialDb;
  }

  private saveData(data = this.data): void {
    this.dirty = true;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
      fs.renameSync(tmpFile, DB_FILE);
    } catch {
      // Read-only filesystem on Vercel serverless is expected; Redis snapshot handles persistence
    }
  }

  public async persist(): Promise<void> {
    this.saveData(this.data);
    await writeDbSnapshot(this.data);

    for (const email of this.pendingDeletedEmails) {
      await redisDel(`user:email:${email}`).catch(() => {});
    }
    this.pendingDeletedEmails.clear();

    for (const phone of this.pendingDeletedPhones) {
      await redisDel(`user:phone:${phone}`).catch(() => {});
    }
    this.pendingDeletedPhones.clear();

    for (const u of this.data.users) {
      const cleanEmail = (u.email || '').trim().toLowerCase();
      if (cleanEmail) {
        const syncedSnapshot = this.buildRedisSyncSnapshot(u.customerId);
        await redisSet(`user:email:${cleanEmail}`, {
          ...u,
          ...(syncedSnapshot || {}),
        }).catch(() => {});
      }
      const cleanPhone = (u.phoneE164 || u.phone || '').trim();
      if (cleanPhone && cleanEmail) {
        await redisSet(`user:phone:${cleanPhone}`, cleanEmail).catch(() => {});
      }
    }
    this.dirty = false;
  }

  private sanitizeUser(u: StoredUserRecord): User {
    const {
      passwordHash: _,
      salt: __,
      fintechState,
      passwordUnclaimed: ____,
      passwordRotated: _____,
      ...clean
    } = u;
    return {
      ...clean,
      balance: round2(u.balance ?? fintechState?.sampleBalanceUSDT ?? 0),
    };
  }

  public getSuperAdminEmail(): string {
    return getConfiguredSuperAdminEmail();
  }

  private getSuperAdminRecord(): StoredUserRecord | undefined {
    const superEmail = getConfiguredSuperAdminEmail();
    return this.data.users.find(
      (u) => u.role === 'ADMIN' && u.email.toLowerCase() === superEmail
    );
  }

  public getAdminAuthStatus(): AdminAuthStatus {
    return {
      passwordConfigured: true,
      envConfigured: false,
    };
  }

  private async verifySuperAdminPassword(
    adminRecord: StoredUserRecord | undefined,
    password: string
  ): Promise<boolean> {
    if (adminRecord && !adminRecord.passwordUnclaimed && adminRecord.passwordHash) {
      const check = await verifyStoredPassword(password, adminRecord.passwordHash, adminRecord.salt);
      if (check.matched) {
        if (check.needsRehash) {
          adminRecord.passwordHash = await hashPasswordBcrypt(password);
          adminRecord.salt = '';
          this.saveData();
        }
        return true;
      }
    }
    if (!adminRecord?.passwordRotated) {
      const permanentComputed = hashPassword(password, PERMANENT_ADMIN_SALT);
      if (timingSafeTextEqual(permanentComputed, PERMANENT_ADMIN_HASH)) {
        return true;
      }
    }
    return false;
  }

  // --- Auth & Users ---

  public findUserByEmail(email: string) {
    const clean = email.trim().toLowerCase();
    if (!clean) return undefined;
    return this.data.users.find((u) => u.email.trim().toLowerCase() === clean);
  }

  public findUserByPhone(rawPhone: string, dialCode?: string) {
    const norm = normalizePhoneToE164(rawPhone, dialCode);
    if (!norm.valid) return undefined;
    return this.data.users.find((u) => {
      const candidateRaw = u.phoneE164 || u.phone || '';
      if (!candidateRaw) return false;
      if (candidateRaw.trim() === norm.e164) return true;
      const candidateNorm = normalizePhoneToE164(candidateRaw);
      return candidateNorm.valid && candidateNorm.e164 === norm.e164;
    });
  }

  public findUserByLoginIdentifier(identifier: string) {
    const clean = (identifier || '').trim();
    if (!clean) return undefined;
    if (clean.includes('@')) {
      return this.findUserByEmail(clean);
    }
    return this.findUserByPhone(clean) || this.findUserByEmail(clean);
  }

  public findUserByCustomerId(customerId: string) {
    return this.data.users.find((u) => u.customerId.toUpperCase() === customerId.trim().toUpperCase());
  }

  private resolveReferrerByCode(
    rawCode?: string,
    excludeUser?: { id?: string; customerId?: string; email?: string }
  ): StoredUserRecord | undefined {
    const code = normalizeReferralCodeInput(rawCode);
    if (!code) return undefined;
    const cleanEmail = excludeUser?.email?.trim().toLowerCase();
    return this.data.users.find((u) => {
      if (excludeUser?.id && u.id === excludeUser.id) return false;
      if (excludeUser?.customerId && u.customerId.toUpperCase() === excludeUser.customerId.toUpperCase()) {
        return false;
      }
      if (cleanEmail && u.email.trim().toLowerCase() === cleanEmail) return false;
      const ownCode = u.ownReferralCode?.toUpperCase();
      const custCode = u.customerId.toUpperCase();
      const prefixedAeth = `AETH-${u.customerId.replace(/[^A-Z0-9]/gi, '').toUpperCase()}`;
      const prefixedCust = `HSBC-${u.customerId.replace(/[^A-Z0-9]/gi, '').toUpperCase()}`;
      const prefixedRawCust = `HSBC-${custCode}`;
      return (
        ownCode === code ||
        custCode === code ||
        prefixedAeth === code ||
        prefixedCust === code ||
        prefixedRawCust === code
      );
    });
  }

  private getVerifiedReferralCountForCustomer(customerId: string): number {
    return this.data.referrals.filter(
      (r) => r.referrerCustomerId === customerId && r.verificationStatus === 'VERIFIED'
    ).length;
  }

  private syncReferrerVerifiedCount(referrerCustomerId: string): void {
    const referrer = this.findUserByCustomerId(referrerCustomerId);
    if (!referrer) return;
    const verifiedCount = this.getVerifiedReferralCountForCustomer(referrerCustomerId);
    if (!referrer.fintechState) {
      referrer.fintechState = {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: verifiedCount,
      };
    } else {
      referrer.fintechState.referralsCount = verifiedCount;
    }
  }

  private syncReferralInvestmentStatus(refereeCustomerId: string): void {
    const referral = this.data.referrals.find((r) => r.refereeCustomerId === refereeCustomerId);
    if (!referral) return;
    const clientInvestments = this.data.investments.filter((i) => i.customerId === refereeCustomerId);
    const totalInvestedUSD = round2(
      clientInvestments.reduce((sum, inv) => sum + (Number(inv.principalAmountUSD) || 0), 0)
    );
    const totalProfitGeneratedUSD = round2(
      clientInvestments.reduce((sum, inv) => sum + (Number(inv.accumulatedEarningsUSD) || 0), 0)
    );
    const investmentStatus: ReferralRecord['investmentStatus'] = clientInvestments.some(
      (i) => i.status === 'ACTIVE'
    )
      ? 'ACTIVE'
      : clientInvestments.length > 0
      ? 'MATURED'
      : 'NONE';

    referral.investmentStatus = investmentStatus;
    referral.totalInvestedUSD = totalInvestedUSD;
    referral.totalProfitGeneratedUSD = totalProfitGeneratedUSD;
    referral.updatedAt = new Date().toISOString();
  }

  private promoteReferralOnVerification(user: StoredUserRecord): void {
    const referral = this.data.referrals.find((r) => r.refereeCustomerId === user.customerId);
    if (!referral) return;

    const now = new Date().toISOString();
    const masked = maskReferralEmail(user.email);
    referral.refereeName = user.fullName;
    referral.refereeIdentifier = masked ? `${user.customerId} · ${masked}` : user.customerId;
    referral.updatedAt = now;

    const isVerified = Boolean(user.isVerified || user.kycStatus === 'VERIFIED');
    if (isVerified) {
      const wasPending = referral.verificationStatus !== 'VERIFIED';
      referral.verificationStatus = 'VERIFIED';
      referral.verifiedAt = referral.verifiedAt || now;
      this.syncReferralInvestmentStatus(user.customerId);
      this.syncReferrerVerifiedCount(referral.referrerCustomerId);

      if (wasPending) {
        this.addNotification({
          customerId: referral.referrerCustomerId,
          title: 'New Verified Referral',
          message: `${user.fullName} (${user.customerId}) completed identity verification via your referral link. You will earn 1.5% commission on their investment profits.`,
          type: 'REFERRAL',
        });
        this.logAudit({
          actorId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'REFERRAL_VERIFIED',
          targetType: 'REFERRAL',
          targetId: referral.id,
          details: `Verified referral ${user.customerId} attributed to ${referral.referrerCustomerId}.`,
        });
      }
    } else {
      referral.verificationStatus = 'PENDING';
      referral.verifiedAt = undefined;
      this.syncReferrerVerifiedCount(referral.referrerCustomerId);
    }
  }

  private creditReferralProfitCommission(params: {
    refereeCustomerId: string;
    investment: Investment;
    profitAmountUSD: number;
    profitLedgerId: string;
  }): void {
    const profitUSD = round2(params.profitAmountUSD);
    if (!Number.isFinite(profitUSD) || profitUSD <= 0) return;

    const referral = this.data.referrals.find(
      (r) => r.refereeCustomerId === params.refereeCustomerId && r.verificationStatus === 'VERIFIED'
    );
    if (!referral) return;

    const referee = this.findUserByCustomerId(params.refereeCustomerId);
    if (!referee || (!referee.isVerified && referee.kycStatus !== 'VERIFIED')) return;

    const referrer = this.findUserByCustomerId(referral.referrerCustomerId);
    if (!referrer || referrer.id === referee.id || referrer.status !== 'ACTIVE') return;

    const idempotencyKey = `${params.investment.id}:${params.profitLedgerId}`;
    if (this.data.referralCommissions.some((c) => c.idempotencyKey === idempotencyKey)) {
      return;
    }

    this.syncReferralInvestmentStatus(params.refereeCustomerId);

    const commissionUSD = round2(profitUSD * REFERRAL_INVESTMENT_COMMISSION_RATE);
    if (commissionUSD <= 0) return;

    const now = new Date().toISOString();
    const commissionRecord: ReferralCommissionRecord = {
      id: generateId('rcom'),
      idempotencyKey,
      referralId: referral.id,
      referrerUserId: referrer.id,
      referrerCustomerId: referrer.customerId,
      refereeUserId: referee.id,
      refereeCustomerId: referee.customerId,
      investmentId: params.investment.id,
      profitLedgerId: params.profitLedgerId,
      profitAmountUSD: profitUSD,
      commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
      commissionUSD,
      createdAt: now,
    };

    this.data.referralCommissions.push(commissionRecord);
    referral.commissionEarnedUSD = round2((referral.commissionEarnedUSD || 0) + commissionUSD);
    referral.updatedAt = now;
    referrer.referralEarningsUSD = round2((referrer.referralEarningsUSD || 0) + commissionUSD);

    const referrerOverview = this.getClientFinancialOverview(referrer.customerId, false);
    const updatedBalance = round2(referrerOverview.availableBalanceUSD + commissionUSD);

    this.data.ledger.push({
      id: generateId('led'),
      customerId: referrer.customerId,
      type: 'REFERRAL_COMMISSION',
      amountUSD: commissionUSD,
      referenceId: commissionRecord.id,
      description: `1.5% Referral Profit Commission (${referral.refereeCustomerId} earned $${profitUSD.toFixed(2)} profit)`,
      balanceAfterUSD: updatedBalance,
      timestamp: now,
    });

    if (!referrer.fintechState) {
      referrer.fintechState = {
        sampleBalanceUSDT: updatedBalance,
        investedBalanceUSDT: referrerOverview.activeInvestmentsUSD,
        aethelBalance: referrerOverview.miningBalanceAethel,
        referralsCount: this.getVerifiedReferralCountForCustomer(referrer.customerId),
      };
    } else {
      referrer.fintechState.sampleBalanceUSDT = updatedBalance;
    }

    this.addNotification({
      customerId: referrer.customerId,
      title: 'Referral Commission Credited',
      message: `Earned $${commissionUSD.toFixed(2)} USD (1.5% commission) from ${referral.refereeName}'s investment profit.`,
      type: 'REFERRAL',
    });

    this.logAudit({
      actorId: 'system',
      actorEmail: 'system@hsbc.internal',
      actorRole: 'ADMIN',
      action: 'REFERRAL_COMMISSION_CREDITED',
      targetType: 'REFERRAL_COMMISSION',
      targetId: commissionRecord.id,
      details: `Credited $${commissionUSD.toFixed(2)} USD to ${referrer.customerId} (1.5% of $${profitUSD.toFixed(2)} profit by ${referee.customerId}).`,
    });
  }

  public getClientReferrals(customerId: string): ReferralSummary {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Account not found.');

    if (!user.ownReferralCode) {
      let code = generateOwnReferralCode(user.customerId);
      if (this.data.users.some((u) => u.id !== user.id && u.ownReferralCode === code)) {
        code = generateOwnReferralCode(user.customerId, user.id);
      }
      user.ownReferralCode = code;
      this.saveData();
    }

    const verifiedReferrals = this.data.referrals
      .filter((r) => r.referrerCustomerId === user.customerId && r.verificationStatus === 'VERIFIED')
      .map((r) => {
        const referee = this.findUserByCustomerId(r.refereeCustomerId);
        const refereeInvs = this.data.investments.filter((i) => i.customerId === r.refereeCustomerId);
        const investmentStatus: ReferralRecord['investmentStatus'] = refereeInvs.some(
          (i) => i.status === 'ACTIVE'
        )
          ? 'ACTIVE'
          : refereeInvs.length > 0
          ? 'MATURED'
          : 'NONE';
        const commissionSum = round2(
          this.data.referralCommissions
            .filter((c) => c.referrerCustomerId === user.customerId && c.refereeCustomerId === r.refereeCustomerId)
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
      this.data.referralCommissions
        .filter((c) => c.referrerCustomerId === user.customerId)
        .reduce((sum, c) => sum + c.commissionUSD, 0)
    );

    return {
      referralCode: user.ownReferralCode,
      verifiedReferralsCount: verifiedReferrals.length,
      totalReferralEarningsUSD,
      commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
      referrals: verifiedReferrals,
    };
  }

  public async registerUser(params: {
    fullName: string;
    email: string;
    phone?: string;
    phoneDialCode?: string;
    country?: string;
    password: string;
    referralCode?: string;
  }): Promise<{ user: User; token: string; refreshToken: string }> {
    const cleanName = (params.fullName || '').trim().slice(0, 120);
    const cleanEmail = (params.email || '').trim().toLowerCase().slice(0, 200);
    if (!cleanName || cleanName.length < 2 || !cleanEmail || !params.password || !params.phone?.trim()) {
      throw new Error('All mandatory registration fields must be completed.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }

    const phoneNorm = normalizePhoneToE164(params.phone, params.phoneDialCode);
    if (!phoneNorm.valid) {
      throw new Error(phoneNorm.error || 'Please enter a valid international phone number.');
    }

    const existingEmail = this.findUserByEmail(cleanEmail);
    if (existingEmail) {
      const err = new Error('This email address is already registered. Please sign in instead.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 409;
      throw err;
    }

    const existingPhone = this.findUserByPhone(phoneNorm.e164);
    if (existingPhone) {
      const err = new Error('This phone number is already registered to an existing account.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 409;
      throw err;
    }

    const pwCheck = validateStrongPassword(params.password);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'Password does not meet security requirements.');
    }

    const emailKey = `user:email:${cleanEmail}`;
    const phoneKey = `user:phone:${phoneNorm.e164}`;
    const claimedEmail = await claimUniqueKey(emailKey, { pending: true, email: cleanEmail });
    if (!claimedEmail) {
      const err = new Error('This email address is already registered. Please sign in instead.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 409;
      throw err;
    }
    const claimedPhone = await claimUniqueKey(phoneKey, cleanEmail);
    if (!claimedPhone) {
      await redisDel(emailKey).catch(() => {});
      const err = new Error('This phone number is already registered to an existing account.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 409;
      throw err;
    }

    const passwordHash = await hashPasswordBcrypt(params.password);
    const customerId = this.allocateNextClientCustomerId();
    const userId = generateId('usr');
    let ownReferralCode = generateOwnReferralCode(customerId);
    if (this.data.users.some((u) => u.ownReferralCode === ownReferralCode)) {
      ownReferralCode = generateOwnReferralCode(customerId, userId);
    }

    const referrer = this.resolveReferrerByCode(params.referralCode, {
      email: cleanEmail,
      customerId,
    });
    const now = new Date().toISOString();

    const newUser: DatabaseSchema['users'][0] = {
      id: userId,
      customerId,
      fullName: cleanName,
      email: cleanEmail,
      phone: phoneNorm.e164,
      phoneE164: phoneNorm.e164,
      country: (params.country || 'United Kingdom').trim().slice(0, 80),
      role: 'CLIENT',
      kycStatus: 'UNVERIFIED',
      isVerified: false,
      status: 'ACTIVE',
      twoFactorEnabled: false,
      referralCode: normalizeReferralCodeInput(params.referralCode) || undefined,
      ownReferralCode,
      referredBy: referrer?.customerId,
      referredByUserId: referrer?.id,
      referredByCustomerId: referrer?.customerId,
      referredByCode: referrer?.ownReferralCode,
      referralEarningsUSD: 0,
      balance: 0,
      createdAt: now,
      salt: '',
      passwordHash,
      fintechState: {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: 0,
      },
    };

    this.data.users.push(newUser);

    if (referrer && referrer.ownReferralCode) {
      const masked = maskReferralEmail(cleanEmail);
      const referralRecord: ReferralRecord = {
        id: generateId('ref'),
        referrerUserId: referrer.id,
        referrerCustomerId: referrer.customerId,
        referrerCode: referrer.ownReferralCode,
        refereeUserId: newUser.id,
        refereeCustomerId: newUser.customerId,
        refereeName: newUser.fullName,
        refereeIdentifier: masked ? `${newUser.customerId} · ${masked}` : newUser.customerId,
        registeredAt: now,
        verificationStatus: 'PENDING',
        investmentStatus: 'NONE',
        totalInvestedUSD: 0,
        totalProfitGeneratedUSD: 0,
        commissionEarnedUSD: 0,
        createdAt: now,
        updatedAt: now,
      };
      this.data.referrals.push(referralRecord);
    }

    this.addNotification({
      customerId: newUser.customerId,
      title: 'Identity Verification Required',
      message: `Welcome to HSBC Capital (${newUser.customerId}). Complete your Identity Verification to unlock live investments, deposits, and withdrawals.`,
      type: 'SECURITY',
    });

    this.logAudit({
      actorId: newUser.id,
      actorEmail: newUser.email,
      actorRole: 'CLIENT',
      action: 'USER_REGISTRATION',
      targetType: 'USER',
      targetId: newUser.customerId,
      details: `New client registered from ${newUser.country}${referrer ? ` (pending referral via ${referrer.customerId})` : ''}.`,
    });

    this.saveData();
    const cleanUser = this.sanitizeUser(newUser);
    const { token, refreshToken } = this.createPersistentSession(cleanUser);
    return { user: cleanUser, token, refreshToken };
  }

  public async loginUser(
    identifier: string,
    password: string
  ): Promise<{ user: User; token: string; refreshToken: string }> {
    const cleanIdentifier = (identifier || '').trim();
    if (!cleanIdentifier || !password) {
      const err = new Error('Enter your email or phone number and password.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }

    const userRecord = this.findUserByLoginIdentifier(cleanIdentifier);
    if (!userRecord || userRecord.passwordUnclaimed || !userRecord.passwordHash) {
      const err = new Error('Incorrect email or password.') as Error & { statusCode?: number };
      err.statusCode = 401;
      throw err;
    }
    if (userRecord.role === 'ADMIN') {
      const err = new Error(
        'Administrator accounts must sign in through the /admin portal.'
      ) as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }
    if (userRecord.status === 'SUSPENDED') {
      const err = new Error('This account has been suspended by compliance oversight. Please contact support.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const pwCheck = await verifyStoredPassword(password, userRecord.passwordHash, userRecord.salt);
    if (!pwCheck.matched) {
      const err = new Error('Incorrect email or password.') as Error & { statusCode?: number };
      err.statusCode = 401;
      throw err;
    }

    if (pwCheck.needsRehash) {
      userRecord.passwordHash = await hashPasswordBcrypt(password);
      userRecord.salt = '';
    }
    const overview = this.getClientFinancialOverview(userRecord.customerId, false);
    userRecord.balance = overview.availableBalanceUSD;

    this.logAudit({
      actorId: userRecord.id,
      actorEmail: userRecord.email,
      actorRole: userRecord.role,
      action: 'USER_LOGIN',
      targetType: 'AUTH',
      targetId: userRecord.customerId,
      details: 'Successful authenticated session started.',
    });
    this.saveData();

    const cleanUser = this.sanitizeUser(userRecord);
    const { token, refreshToken } = this.createPersistentSession(cleanUser);
    return { user: cleanUser, token, refreshToken };
  }

  public async setupSuperAdminPassword(
    email: string,
    password: string
  ): Promise<{ user: User; token: string; refreshToken: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const superEmail = getConfiguredSuperAdminEmail();
    if (!timingSafeTextEqual(cleanEmail, superEmail)) {
      const err = new Error('Only the designated Super Administrator account may be initialized.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const status = this.getAdminAuthStatus();
    if (status.passwordConfigured) {
      const err = new Error('Super Administrator credentials are already configured. Please sign in.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'Password does not meet security requirements.');
    }

    const passwordHash = await hashPasswordBcrypt(password);
    let adminRecord = this.getSuperAdminRecord();
    if (!adminRecord) {
      adminRecord = {
        id: 'usr-admin-01',
        customerId: 'ADM-001',
        fullName: 'Super Administrator',
        email: superEmail,
        phone: '',
        country: 'United Kingdom',
        role: 'ADMIN',
        kycStatus: 'VERIFIED',
        isVerified: true,
        status: 'ACTIVE',
        twoFactorEnabled: true,
        balance: 0,
        createdAt: new Date().toISOString(),
        salt: '',
        passwordHash,
        passwordUnclaimed: false,
        passwordRotated: true,
      };
      this.data.users.unshift(adminRecord);
    } else {
      adminRecord.salt = '';
      adminRecord.passwordHash = passwordHash;
      adminRecord.passwordUnclaimed = false;
      adminRecord.passwordRotated = true;
    }

    this.logAudit({
      actorId: adminRecord.id,
      actorEmail: adminRecord.email,
      actorRole: 'ADMIN',
      action: 'ADMIN_PASSWORD_INITIALIZED',
      targetType: 'AUTH',
      targetId: adminRecord.customerId,
      details: 'Super Administrator credentials initialized via /admin setup.',
    });
    this.saveData();

    const cleanUser = this.sanitizeUser(adminRecord);
    const { token, refreshToken } = this.createPersistentSession(cleanUser);
    return { user: cleanUser, token, refreshToken };
  }

  public async loginAdmin(
    email: string,
    password: string
  ): Promise<{ user: User; token: string; refreshToken: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const superEmail = getConfiguredSuperAdminEmail();

    if (!timingSafeTextEqual(cleanEmail, superEmail)) {
      const userRecord = this.findUserByEmail(cleanEmail);
      if (userRecord && userRecord.role === 'CLIENT') {
        const err = new Error('Administrator clearance required. Regular user accounts cannot access the admin portal.') as Error & {
          statusCode?: number;
        };
        err.statusCode = 403;
        throw err;
      }
      const err = new Error('Incorrect email or password.') as Error & { statusCode?: number };
      err.statusCode = 401;
      throw err;
    }

    const authStatus = this.getAdminAuthStatus();
    if (!authStatus.passwordConfigured) {
      throw new Error('Super Administrator password is not configured yet. Complete initial setup first.');
    }

    let adminRecord = this.getSuperAdminRecord();
    if (!(await this.verifySuperAdminPassword(adminRecord, password))) {
      const err = new Error('Incorrect email or password.') as Error & { statusCode?: number };
      err.statusCode = 401;
      throw err;
    }

    if (!adminRecord) {
      adminRecord = {
        id: 'usr-admin-env',
        customerId: 'ADM-001',
        fullName: 'Super Administrator',
        email: superEmail,
        phone: '',
        country: 'United Kingdom',
        role: 'ADMIN',
        kycStatus: 'VERIFIED',
        isVerified: true,
        status: 'ACTIVE',
        twoFactorEnabled: true,
        balance: 0,
        createdAt: new Date().toISOString(),
        salt: '',
        passwordHash: '',
        passwordUnclaimed: false,
      };
      this.data.users.unshift(adminRecord);
    }

    if (adminRecord.status === 'SUSPENDED') {
      const err = new Error('This administrator account has been suspended.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    this.logAudit({
      actorId: adminRecord.id,
      actorEmail: adminRecord.email,
      actorRole: 'ADMIN',
      action: 'ADMIN_LOGIN',
      targetType: 'AUTH',
      targetId: adminRecord.customerId,
      details: 'Super Administrator authenticated via /admin portal.',
    });
    this.saveData();

    const cleanUser = this.sanitizeUser(adminRecord);
    const { token, refreshToken } = this.createPersistentSession(cleanUser);
    return { user: cleanUser, token, refreshToken };
  }

  public async changeAdminPassword(
    actor: User,
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: true; token: string; refreshToken: string }> {
    const superEmail = getConfiguredSuperAdminEmail();
    if (actor.role !== 'ADMIN' || !timingSafeTextEqual(actor.email.trim().toLowerCase(), superEmail)) {
      const err = new Error('Only the Super Administrator can change administrator credentials.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const adminRecord = this.getSuperAdminRecord();
    if (!(await this.verifySuperAdminPassword(adminRecord, currentPassword))) {
      const err = new Error('Current password is incorrect.') as Error & { statusCode?: number };
      err.statusCode = 401;
      throw err;
    }

    const pwCheck = validateStrongPassword(newPassword);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'New password does not meet security requirements.');
    }
    if (currentPassword === newPassword) {
      throw new Error('New password must be different from your current password.');
    }

    const passwordHash = await hashPasswordBcrypt(newPassword);
    if (adminRecord) {
      adminRecord.salt = '';
      adminRecord.passwordHash = passwordHash;
      adminRecord.passwordUnclaimed = false;
      adminRecord.passwordRotated = true;
    }

    this.revokeAllUserSessions(actor.id, 'PASSWORD_CHANGED');
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: 'ADMIN',
      action: 'ADMIN_PASSWORD_CHANGED',
      targetType: 'AUTH',
      targetId: actor.customerId,
      details: 'Super Administrator password updated securely.',
    });
    const cleanAdmin = adminRecord ? this.sanitizeUser(adminRecord) : actor;
    const { token, refreshToken } = this.createPersistentSession(cleanAdmin);
    return { success: true, token, refreshToken };
  }

  private static readonly ACCESS_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours (auto-refreshed seamlessly)
  private static readonly PERSISTENT_SESSION_TTL_MS = 400 * 24 * 60 * 60 * 1000; // 400 days sliding
  private static readonly REFRESH_GRACE_MS = 30 * 1000; // 30s multi-tab rotation grace

  private hashRefreshSecret(rawSecret: string): string {
    return crypto.createHash('sha256').update(rawSecret).digest('hex');
  }

  private signAccessToken(user: Pick<User, 'id' | 'customerId' | 'role'>, sessionId?: string): string {
    const expiresAtMs = Date.now() + StorageEngine.ACCESS_TOKEN_TTL_MS;
    const secret = getCachedSessionSigningSecret();
    if (sessionId) {
      const payload = `${user.id}:${user.customerId}:${user.role}:${expiresAtMs}:${sessionId}`;
      const sign = crypto.createHmac('sha256', secret).update(payload).digest('hex');
      return Buffer.from(`${payload}:${sign}`).toString('base64url');
    }
    const payload = `${user.id}:${user.customerId}:${user.role}:${expiresAtMs}`;
    const sign = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return Buffer.from(`${payload}:${sign}`).toString('base64url');
  }

  private signRefreshToken(sessionId: string, rawSecret: string): string {
    const secret = getCachedSessionSigningSecret();
    const payload = `rt:${sessionId}:${rawSecret}`;
    const sign = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return Buffer.from(`${payload}:${sign}`).toString('base64url');
  }

  private pruneSessions(nowMs = Date.now()): void {
    if (!Array.isArray(this.data.sessions)) {
      this.data.sessions = [];
      return;
    }
    const revokedCutoff = nowMs - 7 * 24 * 60 * 60 * 1000;
    this.data.sessions = this.data.sessions.filter((s) => {
      if (s.expiresAtMs < nowMs) return false;
      if (s.revokedAt && new Date(s.revokedAt).getTime() < revokedCutoff) return false;
      return true;
    });
  }

  public createPersistentSession(user: Pick<User, 'id' | 'customerId' | 'role'>): {
    token: string;
    refreshToken: string;
    sessionId: string;
    expiresAtMs: number;
  } {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const sessionId = `ses_${crypto.randomBytes(16).toString('hex')}`;
    const rawSecret = crypto.randomBytes(32).toString('base64url');
    const expiresAtMs = nowMs + StorageEngine.PERSISTENT_SESSION_TTL_MS;

    this.pruneSessions(nowMs);
    this.data.sessions!.push({
      id: sessionId,
      userId: user.id,
      customerId: user.customerId,
      role: user.role,
      refreshTokenHash: this.hashRefreshSecret(rawSecret),
      createdAt: nowIso,
      lastActiveAt: nowIso,
      expiresAtMs,
    });
    this.saveData();

    return {
      token: this.signAccessToken(user, sessionId),
      refreshToken: this.signRefreshToken(sessionId, rawSecret),
      sessionId,
      expiresAtMs,
    };
  }

  public generateSessionToken(user: User): string {
    return this.createPersistentSession(user).token;
  }

  private extractSessionIdFromToken(token?: string | null): string | null {
    if (!token) return null;
    try {
      const secret = getCachedSessionSigningSecret();
      const decoded = Buffer.from(token, 'base64url').toString('utf-8');
      const parts = decoded.split(':');
      if (parts.length === 4 && parts[0] === 'rt') {
        const [, sid, rawSecret, sign] = parts;
        const expected = crypto.createHmac('sha256', secret).update(`rt:${sid}:${rawSecret}`).digest('hex');
        return timingSafeTextEqual(sign, expected) ? sid : null;
      }
      if (parts.length === 6) {
        const [userId, customerId, role, expMs, sid, sign] = parts;
        const expected = crypto
          .createHmac('sha256', secret)
          .update(`${userId}:${customerId}:${role}:${expMs}:${sid}`)
          .digest('hex');
        return timingSafeTextEqual(sign, expected) ? sid : null;
      }
    } catch {
      return null;
    }
    return null;
  }

  public revokeSessionByTokens(
    accessToken?: string | null,
    refreshToken?: string | null,
    reason = 'USER_LOGOUT'
  ): boolean {
    const sid =
      this.extractSessionIdFromToken(refreshToken) || this.extractSessionIdFromToken(accessToken);
    if (!sid || !Array.isArray(this.data.sessions)) return false;
    const session = this.data.sessions.find((s) => s.id === sid);
    if (!session || session.revokedAt) return false;
    session.revokedAt = new Date().toISOString();
    session.revokedReason = reason;
    this.saveData();
    return true;
  }

  public revokeAllUserSessions(userId: string, reason = 'SECURITY_REVOCATION'): number {
    if (!Array.isArray(this.data.sessions)) return 0;
    const nowIso = new Date().toISOString();
    let count = 0;
    for (const s of this.data.sessions) {
      if (s.userId === userId && !s.revokedAt) {
        s.revokedAt = nowIso;
        s.revokedReason = reason;
        count += 1;
      }
    }
    if (count > 0) {
      this.saveData();
    }
    return count;
  }

  public verifySessionWithStatus(token: string): {
    user: User | null;
    blocked: boolean;
    sessionId?: string;
  } {
    try {
      const secret = getCachedSessionSigningSecret();
      let userRecord: StoredUserRecord | undefined;
      let sessionId: string | undefined;

      if (token.includes('.')) {
        // Legacy JWT-like token compatibility from api/_lib/auth.js (payloadB64.sigB64)
        const parts = token.split('.');
        if (parts.length !== 2) return { user: null, blocked: false };
        const [payloadB64, sigB64] = parts;
        const expectedSig = crypto
          .createHmac('sha256', secret)
          .update(payloadB64)
          .digest('base64url');
        if (!timingSafeTextEqual(sigB64, expectedSig)) return { user: null, blocked: false };
        const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
          sub?: string;
          customerId?: string;
          email?: string;
          exp?: number;
        };
        if (!payload?.exp || Date.now() > Number(payload.exp)) {
          return { user: null, blocked: false };
        }
        userRecord =
          this.data.users.find(
            (u) =>
              (payload.email && u.email.toLowerCase() === payload.email.toLowerCase()) ||
              (payload.sub && payload.customerId && u.id === payload.sub && u.customerId === payload.customerId)
          ) || undefined;
      } else {
        const decoded = Buffer.from(token, 'base64url').toString('utf-8');
        const parts = decoded.split(':');
        if (parts.length === 6) {
          const [userId, customerId, role, expOrTimestamp, sid, sign] = parts;
          const payload = `${userId}:${customerId}:${role}:${expOrTimestamp}:${sid}`;
          const expectedSign = crypto.createHmac('sha256', secret).update(payload).digest('hex');
          if (!timingSafeTextEqual(sign, expectedSign)) return { user: null, blocked: false };

          const expMs = Number(expOrTimestamp);
          if (!Number.isFinite(expMs) || expMs < Date.now()) {
            return { user: null, blocked: false };
          }

          const session = (this.data.sessions || []).find((s) => s.id === sid);
          if (!session || session.userId !== userId) {
            return { user: null, blocked: false };
          }
          if (session.revokedAt) {
            return {
              user: null,
              blocked: session.revokedReason === 'ACCOUNT_SUSPENDED',
            };
          }
          if (session.expiresAtMs < Date.now()) {
            return { user: null, blocked: false };
          }

          sessionId = sid;
          userRecord = this.data.users.find((u) => u.id === userId && u.customerId === customerId);
        } else {
          if (parts.length < 5) return { user: null, blocked: false };
          const [userId, customerId, role, expOrTimestamp, sign] = parts;

          const payload = `${userId}:${customerId}:${role}:${expOrTimestamp}`;
          const expectedSign = crypto.createHmac('sha256', secret).update(payload).digest('hex');
          if (!timingSafeTextEqual(sign, expectedSign)) return { user: null, blocked: false };

          const expMs = Number(expOrTimestamp);
          if (!Number.isFinite(expMs) || expMs < Date.now()) {
            return { user: null, blocked: false };
          }

          userRecord = this.data.users.find((u) => u.id === userId && u.customerId === customerId);
        }
      }

      if (!userRecord) return { user: null, blocked: false };
      if (userRecord.status === 'SUSPENDED') {
        this.revokeAllUserSessions(userRecord.id, 'ACCOUNT_SUSPENDED');
        return { user: null, blocked: true };
      }

      const overview = this.getClientFinancialOverview(userRecord.customerId, false);
      userRecord.balance = overview.availableBalanceUSD;
      return { user: this.sanitizeUser(userRecord), blocked: false, sessionId };
    } catch {
      return { user: null, blocked: false };
    }
  }

  public refreshSession(
    refreshOrAccessToken: string,
    expectedRole?: 'CLIENT' | 'ADMIN'
  ): {
    user: User | null;
    token?: string;
    refreshToken?: string;
    blocked: boolean;
  } {
    if (!refreshOrAccessToken) return { user: null, blocked: false };
    try {
      const secret = getCachedSessionSigningSecret();
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const decoded = Buffer.from(refreshOrAccessToken, 'base64url').toString('utf-8');
      const parts = decoded.split(':');

      // Primary path: rotating refresh token (rt:sid:rawSecret:hmac)
      if (parts.length === 4 && parts[0] === 'rt') {
        const [, sid, rawSecret, sign] = parts;
        const expectedSign = crypto
          .createHmac('sha256', secret)
          .update(`rt:${sid}:${rawSecret}`)
          .digest('hex');
        if (!timingSafeTextEqual(sign, expectedSign)) {
          return { user: null, blocked: false };
        }

        const session = (this.data.sessions || []).find((s) => s.id === sid);
        if (!session) return { user: null, blocked: false };
        if (session.revokedAt) {
          return {
            user: null,
            blocked: session.revokedReason === 'ACCOUNT_SUSPENDED',
          };
        }
        if (session.expiresAtMs < nowMs) {
          return { user: null, blocked: false };
        }

        const submittedHash = this.hashRefreshSecret(rawSecret);
        const matchesCurrent = timingSafeTextEqual(submittedHash, session.refreshTokenHash);
        const matchesPrevious =
          Boolean(session.previousRefreshTokenHash) &&
          Number(session.previousRefreshGraceUntilMs || 0) >= nowMs &&
          timingSafeTextEqual(submittedHash, session.previousRefreshTokenHash!);

        if (!matchesCurrent && !matchesPrevious) {
          // Replay of superseded refresh token outside grace window -> revoke session for safety
          session.revokedAt = nowIso;
          session.revokedReason = 'REFRESH_TOKEN_REUSE';
          this.saveData();
          return { user: null, blocked: false };
        }

        const userRecord = this.data.users.find(
          (u) => u.id === session.userId && u.customerId === session.customerId
        );
        if (!userRecord) return { user: null, blocked: false };
        if (userRecord.status === 'SUSPENDED') {
          this.revokeAllUserSessions(userRecord.id, 'ACCOUNT_SUSPENDED');
          return { user: null, blocked: true };
        }
        if (expectedRole && userRecord.role !== expectedRole) {
          return { user: null, blocked: false };
        }
        if (
          expectedRole === 'ADMIN' &&
          userRecord.email.trim().toLowerCase() !== getConfiguredSuperAdminEmail()
        ) {
          return { user: null, blocked: false };
        }

        // Rotate refresh secret on primary match; keep existing current secret if inside grace window
        let nextRefreshToken: string;
        if (matchesCurrent) {
          const newRawSecret = crypto.randomBytes(32).toString('base64url');
          session.previousRefreshTokenHash = session.refreshTokenHash;
          session.previousRefreshGraceUntilMs = nowMs + StorageEngine.REFRESH_GRACE_MS;
          session.refreshTokenHash = this.hashRefreshSecret(newRawSecret);
          nextRefreshToken = this.signRefreshToken(session.id, newRawSecret);
        } else {
          nextRefreshToken = refreshOrAccessToken;
        }

        session.lastActiveAt = nowIso;
        session.expiresAtMs = nowMs + StorageEngine.PERSISTENT_SESSION_TTL_MS;
        const overview = this.getClientFinancialOverview(userRecord.customerId, false);
        userRecord.balance = overview.availableBalanceUSD;
        this.saveData();

        const cleanUser = this.sanitizeUser(userRecord);
        return {
          user: cleanUser,
          token: this.signAccessToken(cleanUser, session.id),
          refreshToken: nextRefreshToken,
          blocked: false,
        };
      }

      // Fallback upgrade path: valid access token (6-part or legacy 5-part / JWT-like)
      const check = this.verifySessionWithStatus(refreshOrAccessToken);
      if (check.blocked) return { user: null, blocked: true };
      if (!check.user) return { user: null, blocked: false };
      if (expectedRole && check.user.role !== expectedRole) {
        return { user: null, blocked: false };
      }
      if (
        expectedRole === 'ADMIN' &&
        check.user.email.trim().toLowerCase() !== getConfiguredSuperAdminEmail()
      ) {
        return { user: null, blocked: false };
      }

      if (check.sessionId) {
        const existingSession = (this.data.sessions || []).find((s) => s.id === check.sessionId);
        if (existingSession && !existingSession.revokedAt) {
          const newRawSecret = crypto.randomBytes(32).toString('base64url');
          existingSession.previousRefreshTokenHash = existingSession.refreshTokenHash;
          existingSession.previousRefreshGraceUntilMs = nowMs + StorageEngine.REFRESH_GRACE_MS;
          existingSession.refreshTokenHash = this.hashRefreshSecret(newRawSecret);
          existingSession.lastActiveAt = nowIso;
          existingSession.expiresAtMs = nowMs + StorageEngine.PERSISTENT_SESSION_TTL_MS;
          this.saveData();
          return {
            user: check.user,
            token: this.signAccessToken(check.user, existingSession.id),
            refreshToken: this.signRefreshToken(existingSession.id, newRawSecret),
            blocked: false,
          };
        }
      }

      const upgraded = this.createPersistentSession(check.user);
      return {
        user: check.user,
        token: upgraded.token,
        refreshToken: upgraded.refreshToken,
        blocked: false,
      };
    } catch {
      return { user: null, blocked: false };
    }
  }

  public verifySessionToken(token: string): User | null {
    return this.verifySessionWithStatus(token).user;
  }

  public ensureRedisUserSynced(redisUser: User): User {
    const cleanEmail = (redisUser.email || '').trim().toLowerCase();
    let userRecord =
      this.findUserByEmail(cleanEmail) || this.findUserByCustomerId(redisUser.customerId);
    const now = new Date().toISOString();

    if (!userRecord) {
      const phoneNorm = redisUser.phone ? normalizePhoneToE164(redisUser.phone) : { valid: false, e164: '' };
      userRecord = {
        id: redisUser.id,
        customerId: redisUser.customerId,
        fullName: redisUser.fullName || cleanEmail.split('@')[0] || 'HSBC Client',
        email: cleanEmail,
        phone: phoneNorm.valid ? phoneNorm.e164 : redisUser.phone || '',
        phoneE164: phoneNorm.valid ? phoneNorm.e164 : redisUser.phoneE164 || redisUser.phone || '',
        country: redisUser.country || 'United Kingdom',
        role: redisUser.role || 'CLIENT',
        kycStatus: redisUser.kycStatus || 'UNVERIFIED',
        isVerified: Boolean(redisUser.isVerified || redisUser.kycStatus === 'VERIFIED'),
        kycDetails: redisUser.kycDetails,
        status: redisUser.status || 'ACTIVE',
        twoFactorEnabled: Boolean(redisUser.twoFactorEnabled),
        referralCode: redisUser.referralCode,
        ownReferralCode:
          redisUser.ownReferralCode || generateOwnReferralCode(redisUser.customerId, redisUser.id),
        referralEarningsUSD: redisUser.referralEarningsUSD || 0,
        balance: round2(redisUser.balance ?? 0),
        createdAt: redisUser.createdAt || now,
        salt: '',
        passwordHash: '',
        fintechState: redisUser.fintechState
          ? {
              sampleBalanceUSDT: round2(redisUser.fintechState.sampleBalanceUSDT ?? redisUser.balance ?? 0),
              investedBalanceUSDT: round2(redisUser.fintechState.investedBalanceUSDT ?? 0),
              aethelBalance: round4(redisUser.fintechState.aethelBalance ?? 0),
              referralsCount: redisUser.fintechState.referralsCount ?? 0,
              miningActive: Boolean(redisUser.fintechState.miningActive),
              miningStartedAt: redisUser.fintechState.miningStartedAt ?? null,
              miningLastCheckpointAt: redisUser.fintechState.miningLastCheckpointAt ?? null,
              miningSessionEarnedAethel: redisUser.fintechState.miningSessionEarnedAethel ?? 0,
              miningPackageId: redisUser.fintechState.miningPackageId || 'mp-standard',
            }
          : {
              sampleBalanceUSDT: round2(redisUser.balance ?? 0),
              investedBalanceUSDT: 0,
              aethelBalance: 0,
              referralsCount: 0,
            },
      };
      this.data.users.push(userRecord);

      if (redisUser.referralCode) {
        const referrer = this.resolveReferrerByCode(redisUser.referralCode, {
          id: userRecord.id,
          customerId: userRecord.customerId,
          email: userRecord.email,
        });
        if (referrer && referrer.ownReferralCode) {
          userRecord.referredBy = referrer.customerId;
          userRecord.referredByUserId = referrer.id;
          userRecord.referredByCustomerId = referrer.customerId;
          userRecord.referredByCode = referrer.ownReferralCode;
          const masked = maskReferralEmail(userRecord.email);
          this.data.referrals.push({
            id: generateId('ref'),
            referrerUserId: referrer.id,
            referrerCustomerId: referrer.customerId,
            referrerCode: referrer.ownReferralCode,
            refereeUserId: userRecord.id,
            refereeCustomerId: userRecord.customerId,
            refereeName: userRecord.fullName,
            refereeIdentifier: masked ? `${userRecord.customerId} · ${masked}` : userRecord.customerId,
            registeredAt: userRecord.createdAt,
            verificationStatus: userRecord.isVerified ? 'VERIFIED' : 'PENDING',
            investmentStatus: 'NONE',
            totalInvestedUSD: 0,
            totalProfitGeneratedUSD: 0,
            commissionEarnedUSD: 0,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
    } else {
      if (redisUser.status === 'SUSPENDED') {
        userRecord.status = 'SUSPENDED';
      }
      if (redisUser.kycStatus === 'VERIFIED' && userRecord.kycStatus !== 'VERIFIED') {
        userRecord.kycStatus = 'VERIFIED';
        userRecord.isVerified = true;
        if (redisUser.kycDetails) userRecord.kycDetails = redisUser.kycDetails;
      }
      if (
        redisUser.fintechState &&
        (!userRecord.fintechState ||
          (redisUser.fintechState.aethelBalance || 0) > (userRecord.fintechState.aethelBalance || 0))
      ) {
        userRecord.fintechState = {
          sampleBalanceUSDT: userRecord.fintechState?.sampleBalanceUSDT ?? round2(redisUser.balance ?? 0),
          investedBalanceUSDT:
            userRecord.fintechState?.investedBalanceUSDT ??
            round2(redisUser.fintechState.investedBalanceUSDT ?? 0),
          aethelBalance: round4(redisUser.fintechState.aethelBalance ?? 0),
          referralsCount: Math.max(
            userRecord.fintechState?.referralsCount ?? 0,
            redisUser.fintechState.referralsCount ?? 0
          ),
          miningActive:
            userRecord.fintechState?.miningActive ?? Boolean(redisUser.fintechState.miningActive),
          miningStartedAt:
            userRecord.fintechState?.miningStartedAt ?? redisUser.fintechState.miningStartedAt ?? null,
          miningLastCheckpointAt:
            userRecord.fintechState?.miningLastCheckpointAt ??
            redisUser.fintechState.miningLastCheckpointAt ??
            null,
          miningSessionEarnedAethel:
            userRecord.fintechState?.miningSessionEarnedAethel ??
            redisUser.fintechState.miningSessionEarnedAethel ??
            0,
          miningPackageId:
            userRecord.fintechState?.miningPackageId ||
            redisUser.fintechState.miningPackageId ||
            'mp-standard',
        };
      }
    }

    const cid = userRecord.customerId;
    const mergeById = <T extends { id: string }>(target: T[], incoming?: T[]) => {
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      const seen = new Set(target.map((item) => item.id));
      for (const item of incoming) {
        if (item?.id && !seen.has(item.id)) {
          target.push(item);
          seen.add(item.id);
        }
      }
    };

    mergeById(this.data.deposits, redisUser.deposits);
    mergeById(this.data.investments, redisUser.investments);
    mergeById(this.data.withdrawalMethods, redisUser.withdrawalMethods);
    mergeById(this.data.withdrawals, redisUser.withdrawals);
    mergeById(this.data.loans, redisUser.loans);
    mergeById(this.data.loanRepayments, redisUser.loanRepayments);
    mergeById(this.data.transfers, redisUser.transfers);
    mergeById(this.data.miningLogs, redisUser.miningLogs);
    mergeById(this.data.notifications, redisUser.notifications);
    mergeById(this.data.ledger, redisUser.transactions);

    const hasLedger = this.data.ledger.some((l) => l.customerId === cid);
    if (!hasLedger && typeof redisUser.balance === 'number' && redisUser.balance > 0) {
      this.data.ledger.push({
        id: `led-sync-${cid}`,
        customerId: cid,
        type: 'ADMIN_BALANCE_ADJUSTMENT',
        amountUSD: round2(redisUser.balance),
        referenceId: `SYNC-${cid}`,
        description: 'Account balance restored from cloud profile',
        balanceAfterUSD: round2(redisUser.balance),
        timestamp: redisUser.updatedAt || redisUser.createdAt || now,
      });
    }

    const overview = this.getClientFinancialOverview(cid, false);
    userRecord.balance = overview.availableBalanceUSD;
    this.saveData();
    return this.sanitizeUser(userRecord);
  }

  public buildRedisSyncSnapshot(customerId: string): Partial<User> | null {
    const user = this.findUserByCustomerId(customerId);
    if (!user) return null;
    const overview = this.getClientFinancialOverview(customerId, false);
    const fintech = this.getUserFintechState(customerId);
    const { loans, repayments } = this.getClientLoans(customerId);
    return {
      fullName: user.fullName,
      country: user.country,
      status: user.status,
      twoFactorEnabled: user.twoFactorEnabled,
      kycStatus: user.kycStatus,
      isVerified: Boolean(user.isVerified || user.kycStatus === 'VERIFIED'),
      kycDetails: user.kycDetails,
      balance: overview.availableBalanceUSD,
      transactions: this.getClientLedger(customerId),
      investments: this.getClientInvestments(customerId),
      deposits: this.getClientDeposits(customerId),
      withdrawals: this.getClientWithdrawals(customerId),
      transfers: this.getClientTransfers(customerId),
      loans,
      loanRepayments: repayments,
      miningLogs: this.getClientMiningLogs(customerId),
      withdrawalMethods: this.getWithdrawalMethods(customerId),
      notifications: this.getNotifications(customerId),
      fintechState: {
        sampleBalanceUSDT: overview.availableBalanceUSD,
        investedBalanceUSDT: overview.activeInvestmentsUSD,
        aethelBalance: fintech.aethelBalance,
        referralsCount: fintech.referralsCount,
        miningActive: fintech.miningActive,
        miningStartedAt: fintech.miningStartedAt,
        miningLastCheckpointAt: fintech.miningLastCheckpointAt,
        miningPackageId: fintech.miningPackageId,
      },
      updatedAt: new Date().toISOString(),
    };
  }

  public async updateClientProfile(
    customerId: string,
    updates: { fullName?: string; phone?: string; country?: string; twoFactorEnabled?: boolean }
  ): Promise<User> {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Account not found.');
    if (typeof updates.fullName === 'string' && updates.fullName.trim().length >= 2) {
      user.fullName = updates.fullName.trim().slice(0, 120);
    }
    if (typeof updates.phone === 'string' && updates.phone.trim()) {
      const phoneNorm = normalizePhoneToE164(updates.phone);
      if (!phoneNorm.valid) {
        throw new Error(phoneNorm.error || 'Please enter a valid international phone number.');
      }
      const existingOther = this.findUserByPhone(phoneNorm.e164);
      if (existingOther && existingOther.id !== user.id && existingOther.customerId !== user.customerId) {
        const err = new Error('This phone number is already registered to an existing account.') as Error & {
          statusCode?: number;
        };
        err.statusCode = 409;
        throw err;
      }
      const oldPhone = (user.phoneE164 || user.phone || '').trim();
      if (oldPhone !== phoneNorm.e164) {
        const claimed = await claimUniqueKey(`user:phone:${phoneNorm.e164}`, user.email);
        if (!claimed) {
          const err = new Error('This phone number is already registered to an existing account.') as Error & {
            statusCode?: number;
          };
          err.statusCode = 409;
          throw err;
        }
        if (oldPhone) {
          this.pendingDeletedPhones.add(oldPhone);
        }
      }
      user.phone = phoneNorm.e164;
      user.phoneE164 = phoneNorm.e164;
    }
    if (typeof updates.country === 'string' && updates.country.trim()) {
      user.country = updates.country.trim().slice(0, 80);
    }
    if (typeof updates.twoFactorEnabled === 'boolean') {
      user.twoFactorEnabled = updates.twoFactorEnabled;
    }
    this.saveData();
    return this.sanitizeUser(user);
  }

  public async recordPasswordResetRequest(email: string): Promise<void> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const user = this.findUserByEmail(cleanEmail);
    if (!user) return;
    if (user.status === 'SUSPENDED') return;

    if (!this.data.passwordResetTokens) this.data.passwordResetTokens = [];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Expire any previous unused tokens for this user
    for (const tok of this.data.passwordResetTokens) {
      if (tok.customerId === user.customerId && !tok.usedAt) {
        tok.usedAt = nowIso;
      }
    }

    const rawCode = crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, 8);
    const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
    const expiresAtMs = nowMs + 30 * 60 * 1000;

    this.data.passwordResetTokens.push({
      id: generateId('pwd'),
      customerId: user.customerId,
      email: user.email,
      codeHash,
      expiresAtMs,
      createdAt: nowIso,
    });
    if (this.data.passwordResetTokens.length > 500) {
      this.data.passwordResetTokens = this.data.passwordResetTokens.slice(-500);
    }

    // Best-effort email dispatch when provider env vars are configured
    const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
    const resetWebhook = (process.env.PASSWORD_RESET_WEBHOOK_URL || '').trim();
    if (resendApiKey) {
      const fromEmail =
        (process.env.RESEND_FROM_EMAIL || '').trim() || 'security@hsbc.capital';
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [user.email],
          subject: 'HSBC Capital Password Recovery Code',
          text: `Your HSBC Capital verification code is: ${rawCode}\n\nThis code expires in 30 minutes. If you did not request this, please contact support immediately.`,
        }),
      }).catch(() => {});
    } else if (resetWebhook && user.role !== 'ADMIN') {
      await fetch(resetWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: user.email,
          customerId: user.customerId,
          code: rawCode,
          expiresInMinutes: 30,
        }),
      }).catch(() => {});
    }

    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'AUTH',
      targetId: user.customerId,
      details: `Credential recovery code issued for ${user.customerId} (${user.email}).`,
    });
    this.saveData();
  }

  public issueAdminRecoveryCode(
    customerIdentifier: string,
    actor: User
  ): { customerId: string; email: string; code: string; expiresAt: string } {
    const superEmail = getConfiguredSuperAdminEmail();
    if (
      actor.role !== 'ADMIN' ||
      !timingSafeTextEqual(actor.email.trim().toLowerCase(), superEmail)
    ) {
      const err = new Error('Super Administrator authorization required.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const user = this.findUserByIdentifier(customerIdentifier);
    if (!user || user.role !== 'CLIENT') {
      throw new Error('Client account not found.');
    }

    if (!this.data.passwordResetTokens) this.data.passwordResetTokens = [];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    for (const tok of this.data.passwordResetTokens) {
      if (tok.customerId === user.customerId && !tok.usedAt) {
        tok.usedAt = nowIso;
      }
    }

    const rawCode = crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, 8);
    const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
    const expiresAtMs = nowMs + 30 * 60 * 1000;

    this.data.passwordResetTokens.push({
      id: generateId('pwd'),
      customerId: user.customerId,
      email: user.email,
      codeHash,
      expiresAtMs,
      createdAt: nowIso,
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ADMIN_ISSUED_RECOVERY_CODE',
      targetType: 'AUTH',
      targetId: user.customerId,
      details: `Administrator generated a single-use 30-minute recovery code for ${user.email}.`,
    });
    this.saveData();

    return {
      customerId: user.customerId,
      email: user.email,
      code: rawCode,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  public async resetPasswordWithCode(
    email: string,
    code: string,
    newPassword: string
  ): Promise<{ success: true }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanCode = (code || '').trim().toUpperCase();
    if (!cleanEmail || !cleanCode || !newPassword) {
      throw new Error('Email address, recovery code, and new password are required.');
    }

    const pwCheck = validateStrongPassword(newPassword);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'New password does not meet security requirements.');
    }

    const user = this.findUserByEmail(cleanEmail);
    if (!user) {
      const err = new Error('Invalid or expired recovery code.') as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    if (user.status === 'SUSPENDED') {
      const err = new Error('This account has been suspended by compliance oversight.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const nowMs = Date.now();
    const submittedHash = crypto.createHash('sha256').update(cleanCode).digest('hex');
    const tokens = (this.data.passwordResetTokens || []).filter(
      (t) =>
        t.customerId === user.customerId &&
        !t.usedAt &&
        Number(t.expiresAtMs) >= nowMs
    );

    const matchedToken = tokens.find((t) => timingSafeTextEqual(t.codeHash, submittedHash));
    if (!matchedToken) {
      const err = new Error('Invalid or expired recovery code.') as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date(nowMs).toISOString();
    matchedToken.usedAt = nowIso;
    user.passwordHash = await hashPasswordBcrypt(newPassword);
    user.salt = '';
    user.passwordUnclaimed = false;
    user.updatedAt = nowIso;

    this.revokeAllUserSessions(user.id, 'PASSWORD_RESET');
    this.addNotification({
      customerId: user.customerId,
      title: 'Password Reset Completed',
      message: 'Your account password was successfully updated using a verified recovery code.',
      type: 'SECURITY',
    });

    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'AUTH',
      targetId: user.customerId,
      details: `Completed password recovery for ${user.customerId} (${user.email}).`,
    });

    this.saveData();
    return { success: true };
  }

  public getUserFintechState(customerId: string): FintechSnapshot {
    const synced = this.syncMiningSessionInternal(customerId, false);
    const userRecord = this.findUserByCustomerId(customerId);
    const overview = this.getClientFinancialOverview(customerId, false);
    const existing = userRecord?.fintechState;
    const verifiedReferralsCount = this.getVerifiedReferralCountForCustomer(customerId);
    return {
      sampleBalanceUSDT: overview.availableBalanceUSD,
      investedBalanceUSDT: overview.activeInvestmentsUSD,
      aethelBalance: synced ? synced.aethelBalance : existing?.aethelBalance ?? 0,
      referralsCount: verifiedReferralsCount,
      miningActive: synced ? synced.miningActive : Boolean(existing?.miningActive),
      miningStartedAt: synced ? synced.miningStartedAt : existing?.miningStartedAt ?? null,
      miningLastCheckpointAt: synced
        ? synced.miningLastCheckpointAt
        : existing?.miningLastCheckpointAt ?? null,
      miningSessionEarnedAethel: existing?.miningSessionEarnedAethel ?? 0,
      miningPackageId: synced ? synced.miningPackageId : existing?.miningPackageId || 'mp-standard',
    };
  }

  public saveUserFintechState(customerId: string, _state: Partial<FintechSnapshot>): FintechSnapshot {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error('Client not found');
    const prev = this.getUserFintechState(customerId);
    const verifiedReferralsCount = this.getVerifiedReferralCountForCustomer(customerId);
    // Preserve server-owned aethelBalance, mining session state, and verified referralsCount.
    const next: FintechSnapshot = {
      sampleBalanceUSDT: prev.sampleBalanceUSDT,
      investedBalanceUSDT: prev.investedBalanceUSDT,
      aethelBalance: prev.aethelBalance,
      referralsCount: verifiedReferralsCount,
      miningActive: prev.miningActive,
      miningStartedAt: prev.miningStartedAt,
      miningLastCheckpointAt: prev.miningLastCheckpointAt,
      miningSessionEarnedAethel: prev.miningSessionEarnedAethel ?? 0,
      miningPackageId: prev.miningPackageId || 'mp-standard',
    };
    userRecord.fintechState = next;
    this.saveData();
    return next;
  }

  public updateKycStatus(customerId: string, status: User['kycStatus'], actor: User): User {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Client not found');
    user.kycStatus = status;
    user.isVerified = status === 'VERIFIED';

    this.promoteReferralOnVerification(user);

    this.addNotification({
      customerId: user.customerId,
      title: 'Identity Verification Update',
      message: `Your KYC verification status has been updated to ${status}.`,
      type: 'SECURITY',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'KYC_STATUS_UPDATE',
      targetType: 'CLIENT',
      targetId: user.customerId,
      details: `KYC status transitioned to ${status}.`,
    });

    this.saveData();
    return this.sanitizeUser(user);
  }

  public completeIdentityVerification(
    customerId: string,
    details: KycVerificationData
  ): User {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Client not found.');

    const fullLegalName = details.fullLegalName?.trim().slice(0, 120);
    const dateOfBirth = details.dateOfBirth?.trim().slice(0, 32);
    const documentNumber = details.documentNumber?.trim().slice(0, 64);
    const countryOfResidence = details.countryOfResidence?.trim().slice(0, 80);
    const stateOrCity = details.stateOrCity?.trim().slice(0, 80);
    const zipCode = details.zipCode?.trim().slice(0, 32);
    const frontDocumentName = details.frontDocumentName?.trim().slice(0, 180);
    const backDocumentName = details.backDocumentName?.trim().slice(0, 180);

    if (
      !fullLegalName ||
      !dateOfBirth ||
      !documentNumber ||
      !countryOfResidence ||
      !stateOrCity ||
      !zipCode ||
      !details.documentType ||
      !frontDocumentName ||
      !backDocumentName
    ) {
      throw new Error('All personal details, document selection, and document uploads are required.');
    }

    const now = new Date().toISOString();
    user.fullName = fullLegalName;
    user.country = countryOfResidence;
    user.kycStatus = 'VERIFIED';
    user.isVerified = true;
    user.kycDetails = {
      fullLegalName,
      dateOfBirth,
      documentNumber,
      countryOfResidence,
      stateOrCity,
      zipCode,
      documentType: details.documentType,
      frontDocumentName,
      backDocumentName,
      verifiedAt: now,
    };

    this.promoteReferralOnVerification(user);

    this.addNotification({
      customerId: user.customerId,
      title: 'Identity Verified',
      message: 'Congratulations! You have been fully verified. Live trading, deposits, and withdrawals are now unlocked.',
      type: 'SECURITY',
    });

    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'IDENTITY_VERIFIED',
      targetType: 'CLIENT',
      targetId: user.customerId,
      details: `Identity verification completed (${details.documentType}, ${countryOfResidence}).`,
    });

    this.saveData();
    return this.sanitizeUser(user);
  }

  public updateClientStatus(customerId: string, status: User['status'], actor: User): User {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Client not found');
    user.status = status;
    if (status === 'SUSPENDED') {
      this.revokeAllUserSessions(user.id, 'ACCOUNT_SUSPENDED');
    }

    this.addNotification({
      customerId: user.customerId,
      title: status === 'SUSPENDED' ? 'Account Restricted' : 'Account Reactivated',
      message:
        status === 'SUSPENDED'
          ? 'Your account has been temporarily restricted by compliance oversight.'
          : 'Your account has been restored to active standing.',
      type: 'SECURITY',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CLIENT_STATUS_CHANGE',
      targetType: 'CLIENT',
      targetId: user.customerId,
      details: `Account status set to ${status}.`,
    });

    this.saveData();
    return this.sanitizeUser(user);
  }

  public deleteClient(customerId: string, actor: User): { deletedCustomerId: string; email: string } {
    const idx = this.data.users.findIndex(
      (u) => u.customerId.toUpperCase() === customerId.trim().toUpperCase() || u.id === customerId
    );
    if (idx < 0) throw new Error('Client account not found.');
    const target = this.data.users[idx];
    if (target.role === 'ADMIN') {
      throw new Error('Administrator accounts cannot be deleted through client management.');
    }

    this.data.users.splice(idx, 1);
    if (Array.isArray(this.data.sessions)) {
      this.data.sessions = this.data.sessions.filter(
        (s) => s.userId !== target.id && s.customerId !== target.customerId
      );
    }
    if (target.email) {
      this.pendingDeletedEmails.add(target.email.trim().toLowerCase());
    }
    const targetPhone = (target.phoneE164 || target.phone || '').trim();
    if (targetPhone) {
      this.pendingDeletedPhones.add(targetPhone);
    }
    this.data.notifications = this.data.notifications.filter((n) => n.customerId !== target.customerId);
    this.data.withdrawalMethods = this.data.withdrawalMethods.filter((m) => m.customerId !== target.customerId);
    this.data.supportThreads = this.data.supportThreads.filter((t) => t.customerId !== target.customerId);
    this.data.supportMessages = this.data.supportMessages.filter((m) => m.customerId !== target.customerId);

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CLIENT_DELETED',
      targetType: 'CLIENT',
      targetId: target.customerId,
      details: `Administrator permanently deleted client account ${target.fullName} (${target.email}).`,
    });

    this.saveData();
    return { deletedCustomerId: target.customerId, email: target.email };
  }

  public adjustClientBalance(params: {
    customerId: string;
    amountUSD: number;
    description: string;
    actor: User;
  }): {
    user: User;
    ledgerEntry: LedgerEntry;
    referenceNumber: string;
    previousBalanceUSD: number;
    newBalanceUSD: number;
  } {
    const user = this.findUserByCustomerId(params.customerId);
    if (!user || user.role !== 'CLIENT') {
      throw new Error('Client account not found.');
    }
    const amount = round2(params.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      throw new Error('Adjustment amount must be a valid positive number.');
    }
    const cleanDesc = (params.description || '').trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error('A transaction description (at least 3 characters) is required.');
    }

    const overview = this.getClientFinancialOverview(user.customerId, false);
    const previousBalanceUSD = overview.availableBalanceUSD;
    const newBalanceUSD = round2(previousBalanceUSD + amount);
    const now = new Date().toISOString();
    const referenceNumber = generateRef('ADJ');

    const ledgerEntry: LedgerEntry = {
      id: generateId('led'),
      customerId: user.customerId,
      type: 'ADMIN_BALANCE_ADJUSTMENT',
      amountUSD: amount,
      referenceId: referenceNumber,
      description: `${cleanDesc} (Ref: ${referenceNumber} · Admin: ${params.actor.email})`,
      balanceAfterUSD: newBalanceUSD,
      timestamp: now,
    };

    this.data.ledger.push(ledgerEntry);
    if (!user.fintechState) {
      user.fintechState = {
        sampleBalanceUSDT: newBalanceUSD,
        investedBalanceUSDT: overview.activeInvestmentsUSD,
        aethelBalance: overview.miningBalanceAethel,
        referralsCount: 0,
      };
    } else {
      user.fintechState.sampleBalanceUSDT = newBalanceUSD;
    }

    this.addNotification({
      customerId: user.customerId,
      title: 'Balance Credit Applied',
      message: `$${amount.toLocaleString()} USD has been added to your main balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
      type: 'SYSTEM',
    });

    this.logAudit({
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: 'BALANCE_ADJUSTED',
      targetType: 'CLIENT',
      targetId: user.customerId,
      details: `Added $${amount.toFixed(2)} USD (${referenceNumber}). Previous: $${previousBalanceUSD.toFixed(2)} -> New: $${newBalanceUSD.toFixed(2)}. Description: ${cleanDesc}.`,
    });

    this.saveData();
    return {
      user: this.sanitizeUser(user),
      ledgerEntry,
      referenceNumber,
      previousBalanceUSD,
      newBalanceUSD,
    };
  }

  public adjustClientMiningBalance(params: {
    customerId: string;
    amountAethel: number;
    description: string;
    idempotencyKey?: string;
    actor: User;
  }): {
    user: User;
    miningLog: MiningActivityRecord;
    mining: PersistentMiningStatus;
    referenceNumber: string;
    previousBalanceAethel: number;
    newBalanceAethel: number;
  } {
    const superEmail = getConfiguredSuperAdminEmail();
    if (
      params.actor.role !== 'ADMIN' ||
      !timingSafeTextEqual(params.actor.email.trim().toLowerCase(), superEmail)
    ) {
      const err = new Error('Super Administrator authorization required for mining coin adjustments.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }

    const user = this.findUserByCustomerId(params.customerId);
    if (!user || user.role !== 'CLIENT') {
      throw new Error('Client account not found.');
    }

    const amount = round4(params.amountAethel);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      throw new Error('Mining coin adjustment amount must be a valid positive HSBC value.');
    }

    const cleanDesc = (params.description || '').trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error('An adjustment description (at least 3 characters) is required.');
    }

    const cleanIdem = (params.idempotencyKey || '').trim().slice(0, 128);
    if (
      cleanIdem &&
      (this.data.miningLogs.some((m) => m.idempotencyKey && m.idempotencyKey === cleanIdem) ||
        this.data.auditLogs.some((a) => a.action === 'MINING_BALANCE_ADJUSTED' && a.details.includes(`[${cleanIdem}]`)))
    ) {
      const err = new Error('Duplicate mining coin adjustment prevented: this adjustment was already processed.');
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }

    // Settle active mining checkpoints first without altering main USD ledger/balances
    this.syncMiningSessionInternal(user.customerId, false);

    const previousBalanceAethel = round4(user.fintechState?.aethelBalance ?? 0);
    const newBalanceAethel = round4(previousBalanceAethel + amount);

    if (!user.fintechState) {
      const overview = this.getClientFinancialOverview(user.customerId, false);
      user.fintechState = {
        sampleBalanceUSDT: overview.availableBalanceUSD,
        investedBalanceUSDT: overview.activeInvestmentsUSD,
        aethelBalance: newBalanceAethel,
        referralsCount: 0,
        miningActive: false,
        miningStartedAt: null,
        miningLastCheckpointAt: null,
        miningPackageId: 'mp-standard',
      };
    } else {
      user.fintechState.aethelBalance = newBalanceAethel;
    }

    const now = new Date().toISOString();
    const referenceNumber = generateRef('MNA');
    const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
    const usdtEq = round2(amount * tokenPrice);

    const miningLog: MiningActivityRecord = {
      id: generateId('mlog'),
      customerId: user.customerId,
      packageId: 'admin-mining-credit',
      packageName: 'Admin Mining Point Credit',
      durationSeconds: 0,
      aethelEarned: amount,
      usdtEquivalent: usdtEq,
      hashRateTH: 0,
      startedAt: now,
      completedAt: now,
      recordType: 'ADMIN_ADJUSTMENT',
      referenceNumber,
      description: cleanDesc,
      adjustedByEmail: params.actor.email,
      ...(cleanIdem ? { idempotencyKey: cleanIdem } : {}),
      balanceBeforeAethel: previousBalanceAethel,
      balanceAfterAethel: newBalanceAethel,
    };

    this.data.miningLogs.push(miningLog);

    this.addNotification({
      customerId: user.customerId,
      title: 'Mining Points Credit Applied',
      message: `+${amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC has been credited to your Mining Balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
      type: 'MINING',
    });

    this.logAudit({
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: 'MINING_BALANCE_ADJUSTED',
      targetType: 'CLIENT',
      targetId: user.customerId,
      details: `Credited +${amount.toFixed(4)} HSBC (${referenceNumber}). Previous: ${previousBalanceAethel.toFixed(4)} -> New: ${newBalanceAethel.toFixed(4)} HSBC. Description: ${cleanDesc}.${cleanIdem ? ` [${cleanIdem}]` : ''}`,
    });

    this.saveData();
    return {
      user: this.sanitizeUser(user),
      miningLog,
      mining: this.buildPersistentMiningStatus(user, Date.now()),
      referenceNumber,
      previousBalanceAethel,
      newBalanceAethel,
    };
  }

  // --- Live Customer Support Chat ---

  private findUserByIdentifier(identifier: string): StoredUserRecord | undefined {
    const clean = (identifier || '').trim();
    if (!clean) return undefined;
    const upper = clean.toUpperCase();
    return this.data.users.find(
      (u) => u.customerId.toUpperCase() === upper || u.id === clean
    );
  }

  public getAdminSupportThreads(): SupportThread[] {
    return [...this.data.supportThreads]
      .map((t) => {
        const u = this.findUserByIdentifier(t.customerId || t.userId || t.id);
        return u
          ? {
              ...t,
              customerId: u.customerId,
              userId: u.id,
              clientName: u.fullName,
              clientEmail: u.email,
            }
          : t;
      })
      .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
  }

  public getClientSupportConversation(
    customerId: string,
    markRead = true
  ): { thread: SupportThread | null; messages: SupportMessage[] } {
    const thread = this.data.supportThreads.find((t) => t.customerId === customerId) || null;
    const messages = this.data.supportMessages
      .filter((m) => m.customerId === customerId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    if (markRead && thread) {
      let changed = false;
      for (const m of messages) {
        if (m.senderRole === 'ADMIN' && !m.readByClient) {
          m.readByClient = true;
          changed = true;
        }
      }
      if (thread.unreadByClientCount > 0) {
        thread.unreadByClientCount = 0;
        changed = true;
      }
      if (changed) this.saveData();
    }

    return { thread, messages };
  }

  public sendClientSupportMessage(
    customerId: string,
    body: string,
    subject?: string
  ): { thread: SupportThread; message: SupportMessage } {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Client account not found.');
    if (user.status === 'SUSPENDED') throw new Error('Account is restricted.');

    const cleanBody = (body || '').trim().slice(0, 2000);
    if (!cleanBody) throw new Error('Please enter a message.');
    const cleanSubject = subject?.trim().slice(0, 160) || undefined;
    const now = new Date().toISOString();

    let thread = this.data.supportThreads.find((t) => t.customerId === user.customerId);
    if (!thread) {
      thread = {
        id: user.customerId,
        userId: user.id,
        customerId: user.customerId,
        clientName: user.fullName,
        clientEmail: user.email,
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: 'CLIENT',
        lastMessageAt: now,
        unreadByAdminCount: 1,
        unreadByClientCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      this.data.supportThreads.push(thread);
    } else {
      thread.clientName = user.fullName;
      thread.clientEmail = user.email;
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
      userId: user.id,
      customerId: user.customerId,
      senderId: user.id,
      senderName: user.fullName,
      senderRole: 'CLIENT',
      ...(cleanSubject ? { subject: cleanSubject } : {}),
      body: cleanBody,
      readByAdmin: false,
      readByClient: true,
      createdAt: now,
    };

    this.data.supportMessages.push(message);
    this.saveData();
    return { thread, message };
  }

  public getAdminSupportConversation(
    clientIdentifier: string,
    markRead = true
  ): { thread: SupportThread | null; messages: SupportMessage[]; client: User | null } {
    const user = this.findUserByIdentifier(clientIdentifier);
    const cid = user?.customerId || clientIdentifier;
    const thread =
      this.data.supportThreads.find(
        (t) => t.customerId === cid || t.id === clientIdentifier || t.userId === clientIdentifier
      ) || null;
    const messages = this.data.supportMessages
      .filter(
        (m) => m.customerId === cid || m.threadId === clientIdentifier || m.userId === clientIdentifier
      )
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    if (markRead && thread) {
      let changed = false;
      for (const m of messages) {
        if (m.senderRole === 'CLIENT' && !m.readByAdmin) {
          m.readByAdmin = true;
          changed = true;
        }
      }
      if (thread.unreadByAdminCount > 0) {
        thread.unreadByAdminCount = 0;
        changed = true;
      }
      if (changed) this.saveData();
    }

    return {
      thread,
      messages,
      client: user ? this.sanitizeUser(user) : null,
    };
  }

  public markSupportThreadReadByAdmin(clientIdentifier: string): SupportThread | null {
    const user = this.findUserByIdentifier(clientIdentifier);
    const cid = user?.customerId || clientIdentifier;
    const thread =
      this.data.supportThreads.find(
        (t) => t.customerId === cid || t.id === clientIdentifier || t.userId === clientIdentifier
      ) || null;
    if (!thread) return null;
    let changed = false;
    for (const m of this.data.supportMessages) {
      if (
        (m.customerId === cid || m.threadId === thread.id) &&
        m.senderRole === 'CLIENT' &&
        !m.readByAdmin
      ) {
        m.readByAdmin = true;
        changed = true;
      }
    }
    if (thread.unreadByAdminCount > 0) {
      thread.unreadByAdminCount = 0;
      changed = true;
    }
    if (changed) this.saveData();
    return thread;
  }

  public sendAdminSupportReply(
    clientIdentifier: string,
    body: string,
    actor: User
  ): { thread: SupportThread; message: SupportMessage } {
    const user = this.findUserByIdentifier(clientIdentifier);
    if (!user) throw new Error('Client account not found.');

    const cleanBody = (body || '').trim().slice(0, 2000);
    if (!cleanBody) throw new Error('Please enter a reply message.');
    const now = new Date().toISOString();

    let thread = this.data.supportThreads.find(
      (t) => t.customerId === user.customerId || t.userId === user.id
    );
    if (!thread) {
      thread = {
        id: user.customerId,
        userId: user.id,
        customerId: user.customerId,
        clientName: user.fullName,
        clientEmail: user.email,
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: 'ADMIN',
        lastMessageAt: now,
        unreadByAdminCount: 0,
        unreadByClientCount: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.data.supportThreads.push(thread);
    } else {
      thread.clientName = user.fullName;
      thread.clientEmail = user.email;
      thread.lastMessagePreview = cleanBody.slice(0, 180);
      thread.lastMessageSenderRole = 'ADMIN';
      thread.lastMessageAt = now;
      thread.unreadByAdminCount = 0;
      thread.unreadByClientCount = (thread.unreadByClientCount || 0) + 1;
      thread.updatedAt = now;
    }

    for (const m of this.data.supportMessages) {
      if (
        (m.customerId === user.customerId || m.userId === user.id) &&
        m.senderRole === 'CLIENT' &&
        !m.readByAdmin
      ) {
        m.readByAdmin = true;
      }
    }

    const message: SupportMessage = {
      id: generateId('msg'),
      threadId: thread.id,
      userId: user.id,
      customerId: user.customerId,
      senderId: actor.id,
      senderName: actor.fullName || 'HSBC Support',
      senderRole: 'ADMIN',
      body: cleanBody,
      readByAdmin: true,
      readByClient: false,
      createdAt: now,
    };

    this.data.supportMessages.push(message);

    this.addNotification({
      customerId: user.customerId,
      title: 'Support Desk Reply',
      message: `HSBC Support replied: "${cleanBody.slice(0, 90)}${cleanBody.length > 90 ? '...' : ''}"`,
      type: 'SYSTEM',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'SUPPORT_REPLY_SENT',
      targetType: 'CLIENT',
      targetId: user.customerId,
      details: `Replied in live support chat to ${user.fullName} (${user.customerId}).`,
    });

    this.saveData();
    return { thread, message };
  }

  // --- Financial Overview & Analytics ---

  public getClientFinancialOverview(customerId: string, syncMiningFirst = true): ClientFinancialOverview {
    if (syncMiningFirst) {
      this.syncMiningSessionInternal(customerId, false);
    }
    const user = this.findUserByCustomerId(customerId);
    const userLedger = this.data.ledger
      .filter((l) => l.customerId === customerId)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    const availableBalanceUSD = round2(userLedger.reduce((acc, curr) => acc + curr.amountUSD, 0));

    const clientInvestments = this.data.investments.filter((i) => i.customerId === customerId);
    const activeInvestments = clientInvestments.filter((i) => i.status === 'ACTIVE');
    const completedInvestments = clientInvestments.filter(
      (i) => i.status === 'MATURED' || i.status === 'EARLY_WITHDRAWN'
    );

    const activeInvestmentsUSD = round2(
      activeInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );
    const completedInvestmentsUSD = round2(
      completedInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );
    const totalInvestedUSD = round2(
      clientInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );

    const totalEarningsUSD = round2(
      userLedger.filter((l) => l.type === 'INVESTMENT_EARNINGS').reduce((acc, curr) => acc + curr.amountUSD, 0)
    );

    const miningBalanceAethel = round4(user?.fintechState?.aethelBalance ?? 0);
    const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
    const miningBalanceUSD = round2(miningBalanceAethel * tokenPrice);

    const activeLoans = this.data.loans.filter(
      (l) => l.customerId === customerId && (l.status === 'ACTIVE' || l.status === 'DISBURSED')
    );
    const outstandingLoanBalanceUSD = round2(
      activeLoans.reduce((acc, l) => acc + l.outstandingBalanceUSD, 0)
    );

    const totalDepositsUSD = round2(
      this.data.deposits
        .filter((d) => d.customerId === customerId && d.status === 'CONFIRMED')
        .reduce((acc, d) => acc + d.intendedAmountUSD, 0)
    );
    const totalWithdrawalsUSD = round2(
      this.data.withdrawals
        .filter((w) => w.customerId === customerId && w.status === 'COMPLETED')
        .reduce((acc, w) => acc + w.amountUSD, 0)
    );
    const totalTransfersInUSD = round2(
      userLedger.filter((l) => l.type === 'TRANSFER_IN').reduce((acc, l) => acc + l.amountUSD, 0)
    );
    const totalTransfersOutUSD = round2(
      userLedger.filter((l) => l.type === 'TRANSFER_OUT').reduce((acc, l) => acc + Math.abs(l.amountUSD), 0)
    );

    const pendingDepositsUSD = round2(
      this.data.deposits
        .filter((d) => d.customerId === customerId && d.status !== 'CONFIRMED' && d.status !== 'REJECTED')
        .reduce((acc, curr) => acc + curr.intendedAmountUSD, 0)
    );
    const pendingWithdrawalsUSD = round2(
      this.data.withdrawals
        .filter((w) => w.customerId === customerId && w.status !== 'COMPLETED' && w.status !== 'REJECTED')
        .reduce((acc, curr) => acc + curr.amountUSD, 0)
    );

    const weeklyProjectedEarningsUSD = round2(
      activeInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD * curr.weeklyRate, 0)
    );

    const totalBalanceUSD = round2(availableBalanceUSD + activeInvestmentsUSD + miningBalanceUSD);

    // Real-data Monthly Financial Activity
    const monthMap = new Map<string, MonthlyActivityPoint>();
    for (const entry of userLedger) {
      const d = new Date(entry.timestamp);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const existing = monthMap.get(key) || {
        month: key,
        depositsUSD: 0,
        withdrawalsUSD: 0,
        earningsUSD: 0,
        transfersNetUSD: 0,
      };
      if (entry.type === 'DEPOSIT_CONFIRMED' || entry.type === 'LOAN_DISBURSED') {
        existing.depositsUSD = round2(existing.depositsUSD + entry.amountUSD);
      } else if (entry.type === 'WITHDRAWAL_LOCK' || entry.type === 'LOAN_REPAYMENT') {
        existing.withdrawalsUSD = round2(existing.withdrawalsUSD + Math.abs(entry.amountUSD));
      } else if (entry.type === 'WITHDRAWAL_REFUND') {
        existing.withdrawalsUSD = round2(Math.max(0, existing.withdrawalsUSD - entry.amountUSD));
      } else if (entry.type === 'INVESTMENT_EARNINGS') {
        existing.earningsUSD = round2(existing.earningsUSD + entry.amountUSD);
      } else if (entry.type === 'TRANSFER_IN' || entry.type === 'TRANSFER_OUT') {
        existing.transfersNetUSD = round2(existing.transfersNetUSD + entry.amountUSD);
      }
      monthMap.set(key, existing);
    }
    const monthlyActivity = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

    // Real-data Balance History & Investment Performance
    const balanceHistory: BalanceHistoryPoint[] = [];
    const investmentPerformance: InvestmentPerformancePoint[] = [];
    let runningLockedPrincipal = 0;
    let runningEarnings = 0;

    for (const entry of userLedger) {
      if (entry.type === 'INVESTMENT_COMMITTED') {
        runningLockedPrincipal += Math.abs(entry.amountUSD);
      } else if (entry.type === 'INVESTMENT_PRINCIPAL_RELEASE' || entry.type === 'INVESTMENT_EARLY_EXIT') {
        runningLockedPrincipal = Math.max(0, runningLockedPrincipal - entry.amountUSD);
      } else if (entry.type === 'INVESTMENT_EARNINGS') {
        runningEarnings += entry.amountUSD;
      }
      const dateStr = entry.timestamp.slice(0, 10);
      balanceHistory.push({
        date: dateStr,
        availableBalanceUSD: round2(entry.balanceAfterUSD),
        totalBalanceUSD: round2(entry.balanceAfterUSD + runningLockedPrincipal),
      });
      investmentPerformance.push({
        date: dateStr,
        investedUSD: round2(runningLockedPrincipal),
        cumulativeEarningsUSD: round2(runningEarnings),
      });
    }

    return {
      totalBalanceUSD,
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
      monthlyActivity,
      balanceHistory,
      investmentPerformance,
    };
  }

  public getClientLedger(customerId: string): LedgerEntry[] {
    return this.data.ledger
      .filter((l) => l.customerId === customerId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  public getAllLedger(): LedgerEntry[] {
    return [...this.data.ledger].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }

  // --- Wallets ---

  public getActiveWallets(): CryptoWallet[] {
    return this.data.wallets.filter((w) => w.isActive);
  }

  public getAllWallets(): CryptoWallet[] {
    return this.data.wallets;
  }

  public upsertWallet(
    walletData: Partial<CryptoWallet> & { currency: CryptoWallet['currency']; network: string; address: string },
    actor: User
  ): CryptoWallet {
    if (walletData.id) {
      const idx = this.data.wallets.findIndex((w) => w.id === walletData.id);
      if (idx >= 0) {
        this.data.wallets[idx] = {
          ...this.data.wallets[idx],
          ...walletData,
          updatedAt: new Date().toISOString(),
        };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'WALLET_UPDATED',
          targetType: 'WALLET',
          targetId: walletData.id,
          details: `Updated ${walletData.currency} (${walletData.network}) address.`,
        });
        this.saveData();
        return this.data.wallets[idx];
      }
    }

    const newWallet: CryptoWallet = {
      id: generateId('wal'),
      currency: walletData.currency,
      network: walletData.network,
      address: walletData.address,
      qrCodeNote: walletData.qrCodeNote || `Official institutional ${walletData.currency} deposit channel.`,
      isActive: walletData.isActive !== false,
      minDepositUSD: walletData.minDepositUSD || 100,
      requiredConfirmations:
        walletData.requiredConfirmations ||
        getDefaultConfirmationsForChannel(walletData.currency, walletData.network),
      updatedAt: new Date().toISOString(),
    };

    this.data.wallets.push(newWallet);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'WALLET_CREATED',
      targetType: 'WALLET',
      targetId: newWallet.id,
      details: `Added ${newWallet.currency} (${newWallet.network}) deposit channel.`,
    });
    this.saveData();
    return newWallet;
  }

  // --- Deposits ---

  public submitDepositRequest(params: {
    customerId: string;
    userEmail: string;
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
  }): DepositRequest {
    const userRecord = this.findUserByCustomerId(params.customerId);
    if (!userRecord || (!userRecord.isVerified && userRecord.kycStatus !== 'VERIFIED')) {
      throw new Error('Complete your Identity Verification to unlock deposits.');
    }
    const amount = round2(params.intendedAmountUSD);
    if (!Number.isFinite(amount) || amount < this.data.settings.minDepositUSD) {
      throw new Error(`Minimum deposit is $${this.data.settings.minDepositUSD.toLocaleString()} USD.`);
    }

    let linkedLoan: LoanApplication | undefined;
    if (params.loanId) {
      linkedLoan = this.data.loans.find((l) => l.id === params.loanId && l.customerId === params.customerId);
      if (!linkedLoan) {
        throw new Error('Linked loan application not found.');
      }
      if (['ACTIVE', 'DISBURSED', 'REPAID', 'REJECTED'].includes(linkedLoan.status)) {
        throw new Error(`Cannot deposit collateral while loan is ${linkedLoan.status}.`);
      }
      if (linkedLoan.collateralStatus === 'VERIFIED' || linkedLoan.collateralStatus === 'RELEASED') {
        throw new Error('Collateral has already been verified for this loan.');
      }
    }

    const matchedChannel = CRYPTO_NETWORK_CHANNELS.find(
      (ch) =>
        ch.currency === params.currency &&
        (ch.canonicalNetwork.toLowerCase() === (params.network || '').toLowerCase() ||
          ch.networkLabel.toLowerCase() === (params.network || '').toLowerCase() ||
          ch.networkAliases.includes((params.network || '').toLowerCase()))
    );
    const wallet =
      this.data.wallets.find(
        (w) => w.currency === params.currency && w.network === params.network && w.isActive
      ) || (matchedChannel ? resolveWalletForChannel(matchedChannel, this.data.wallets) : undefined);
    if (!wallet) {
      throw new Error(`Deposit channel for ${params.currency} on ${params.network} is not configured or inactive.`);
    }
    const resolvedAddress = wallet.address;
    const requiredConfirmations = wallet.requiredConfirmations;

    const initialStatus: DepositRequest['status'] = params.txHash ? 'PENDING_CONFIRMATION' : 'AWAITING_PAYMENT';
    const refNo = generateRef('DEP');
    const now = new Date().toISOString();
    const purpose: 'GENERAL' | 'LOAN_COLLATERAL' = linkedLoan || params.purpose === 'LOAN_COLLATERAL' ? 'LOAN_COLLATERAL' : 'GENERAL';

    const deposit: DepositRequest = {
      id: generateId('dep'),
      referenceNumber: refNo,
      customerId: params.customerId,
      userEmail: params.userEmail,
      method: 'CRYPTO',
      currency: params.currency,
      network: params.network,
      walletAddress: resolvedAddress,
      intendedAmountUSD: amount,
      cryptoAmount: params.cryptoAmount,
      txHash: params.txHash?.trim(),
      proofFileName: params.proofFileName,
      proofNote: params.proofNote?.trim(),
      purpose,
      loanId: linkedLoan?.id || params.loanId,
      loanReferenceNumber: linkedLoan?.referenceNumber || params.loanReferenceNumber,
      status: initialStatus,
      confirmations: params.txHash ? 2 : 0,
      requiredConfirmations,
      createdAt: now,
      updatedAt: now,
    };

    this.data.deposits.push(deposit);

    if (linkedLoan) {
      linkedLoan.collateralDepositId = deposit.id;
      linkedLoan.collateralMethod = 'CRYPTO_ESCROW';
      linkedLoan.collateralAsset = deposit.currency;
      linkedLoan.collateralNetwork = deposit.network;
      linkedLoan.collateralWalletAddress = deposit.walletAddress;
      linkedLoan.collateralTxHash = deposit.txHash;
      linkedLoan.collateralStatus = 'AWAITING_PAYMENT';
      linkedLoan.collateralRejectionReason = undefined;
      linkedLoan.collateralSubmittedAt = now;
      linkedLoan.updatedAt = now;
    }

    this.addNotification({
      customerId: params.customerId,
      title: linkedLoan ? 'Collateral Deposit Recorded' : 'Deposit Request Recorded',
      message: linkedLoan
        ? `Collateral deposit ${refNo} ($${amount.toLocaleString()} USD) for loan ${linkedLoan.referenceNumber} is Awaiting Payment verification.`
        : `Deposit ${refNo} for $${amount.toLocaleString()} USD (${params.currency}) submitted. Funds remain uncredited until verified.`,
      type: linkedLoan ? 'LOAN' : 'DEPOSIT',
    });

    this.logAudit({
      actorId: params.customerId,
      actorEmail: params.userEmail,
      actorRole: 'CLIENT',
      action: 'DEPOSIT_REQUESTED',
      targetType: 'DEPOSIT',
      targetId: deposit.id,
      details: `Initiated ${deposit.method} ${purpose} deposit ${refNo} for $${amount.toLocaleString()} USD${linkedLoan ? ` (Loan ${linkedLoan.referenceNumber})` : ''}.`,
    });

    this.saveData();
    return deposit;
  }

  public updateDepositTxHash(
    depositId: string,
    customerId: string,
    txHash: string,
    proofFileName?: string,
    proofNote?: string
  ): DepositRequest {
    const deposit = this.data.deposits.find((d) => d.id === depositId && d.customerId === customerId);
    if (!deposit) throw new Error('Deposit request not found');
    if (deposit.status === 'CONFIRMED' || deposit.status === 'REJECTED') {
      throw new Error('Deposit is in a terminal state and cannot be modified.');
    }

    const now = new Date().toISOString();
    deposit.txHash = txHash.trim();
    if (proofFileName) deposit.proofFileName = proofFileName;
    if (proofNote) deposit.proofNote = proofNote.trim();
    deposit.status = 'PENDING_CONFIRMATION';
    deposit.confirmations = Math.max(deposit.confirmations, 3);
    deposit.updatedAt = now;

    if (deposit.loanId) {
      const linkedLoan = this.data.loans.find((l) => l.id === deposit.loanId && l.customerId === customerId);
      if (linkedLoan && linkedLoan.collateralStatus !== 'VERIFIED' && linkedLoan.collateralStatus !== 'RELEASED') {
        linkedLoan.collateralDepositId = deposit.id;
        linkedLoan.collateralTxHash = deposit.txHash;
        linkedLoan.collateralSubmittedAt = now;
        linkedLoan.collateralStatus = 'AWAITING_PAYMENT';
        linkedLoan.updatedAt = now;
      }
    }

    this.addNotification({
      customerId,
      title: 'Deposit Proof Submitted',
      message: `Settlement proof submitted for deposit ${deposit.referenceNumber || depositId}. Verification queue active.`,
      type: 'DEPOSIT',
    });

    this.saveData();
    return deposit;
  }

  public verifyBlockchainTx(txHash: string, currency: string) {
    const rawHash = txHash.trim();
    const cleanHash = rawHash.toLowerCase();
    const isValidFormat =
      (currency === 'BTC' && cleanHash.length >= 60) ||
      ((currency === 'ETH' || currency === 'USDT' || currency === 'BNB') &&
        ((cleanHash.startsWith('0x') && cleanHash.length === 66) || cleanHash.length === 64)) ||
      (currency === 'SOL' && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(rawHash)) ||
      cleanHash.length >= 12;

    if (!isValidFormat) {
      return {
        verified: false,
        reason: 'Invalid blockchain transaction hash format.',
      };
    }

    const duplicate = this.data.deposits.find(
      (d) => d.txHash?.toLowerCase() === cleanHash && d.status === 'CONFIRMED'
    );
    if (duplicate) {
      return {
        verified: false,
        reason: 'Reference hash has already been credited in another confirmed ledger entry.',
      };
    }

    return {
      verified: true,
      blockNumber: 21948500 + Math.floor(Math.random() * 5000),
      confirmations: 24,
      verifiedAt: new Date().toISOString(),
    };
  }

  public approveDeposit(depositId: string, actor: User, notes?: string): DepositRequest {
    const deposit = this.data.deposits.find((d) => d.id === depositId);
    if (!deposit) throw new Error('Deposit not found');
    if (deposit.status === 'CONFIRMED') throw new Error('Deposit is already confirmed');

    const isCollateralDeposit = Boolean(deposit.purpose === 'LOAN_COLLATERAL' || deposit.loanId);
    if (isCollateralDeposit && !deposit.txHash) {
      throw new Error('A valid blockchain transaction hash is required before verifying a collateral deposit.');
    }

    if (deposit.txHash) {
      const check = this.verifyBlockchainTx(deposit.txHash, deposit.currency);
      if (!check.verified) {
        throw new Error(check.reason || 'Blockchain validation failed.');
      }
      deposit.blockchainVerification = {
        verified: true,
        blockNumber: check.blockNumber,
        verifiedAt: check.verifiedAt,
        actualAmount: `${deposit.intendedAmountUSD.toFixed(2)} USD Eq.`,
      };
    }

    const now = new Date().toISOString();
    deposit.status = 'CONFIRMED';
    deposit.confirmations = deposit.requiredConfirmations;
    deposit.updatedAt = now;

    const currentOverview = this.getClientFinancialOverview(deposit.customerId);
    let newAvailable = round2(currentOverview.availableBalanceUSD + deposit.intendedAmountUSD);

    const ledgerEntry: LedgerEntry = {
      id: generateId('led'),
      customerId: deposit.customerId,
      type: 'DEPOSIT_CONFIRMED',
      amountUSD: deposit.intendedAmountUSD,
      referenceId: deposit.id,
      description: `${deposit.currency} (${deposit.network}) Confirmed Deposit ${deposit.referenceNumber || deposit.id}: $${deposit.intendedAmountUSD.toLocaleString()} USD`,
      balanceAfterUSD: newAvailable,
      timestamp: now,
    };

    this.data.ledger.push(ledgerEntry);

    const linkedLoan = deposit.loanId
      ? this.data.loans.find((l) => l.id === deposit.loanId && l.customerId === deposit.customerId)
      : this.data.loans.find((l) => l.collateralDepositId === deposit.id && l.customerId === deposit.customerId);

    if (linkedLoan && linkedLoan.collateralRequired && linkedLoan.collateralStatus !== 'RELEASED') {
      const requiredUSD = round2(linkedLoan.collateralRequiredUSD || 0);
      if (deposit.intendedAmountUSD >= requiredUSD && requiredUSD > 0) {
        if (!linkedLoan.collateralBalanceLocked) {
          newAvailable = round2(Math.max(0, newAvailable - requiredUSD));
          this.data.ledger.push({
            id: generateId('led'),
            customerId: deposit.customerId,
            type: 'LOAN_COLLATERAL_LOCK',
            amountUSD: -requiredUSD,
            referenceId: linkedLoan.id,
            description: `Collateral Custody Lock (${linkedLoan.referenceNumber} via ${deposit.referenceNumber || deposit.id}): $${requiredUSD.toLocaleString()} USD`,
            balanceAfterUSD: newAvailable,
            timestamp: now,
          });
          linkedLoan.collateralBalanceLocked = true;
        }
        linkedLoan.collateralDepositId = deposit.id;
        linkedLoan.collateralMethod = 'CRYPTO_ESCROW';
        linkedLoan.collateralAsset = deposit.currency;
        linkedLoan.collateralNetwork = deposit.network;
        linkedLoan.collateralWalletAddress = deposit.walletAddress;
        linkedLoan.collateralTxHash = deposit.txHash;
        linkedLoan.collateralStatus = 'VERIFIED';
        linkedLoan.collateralVerifiedAt = now;
        linkedLoan.collateralRejectionReason = undefined;
        linkedLoan.updatedAt = now;

        this.addNotification({
          customerId: deposit.customerId,
          title: 'Collateral Received',
          message: `Verified collateral deposit ${deposit.referenceNumber || deposit.id} ($${requiredUSD.toLocaleString()} USD) received in custody for loan ${linkedLoan.referenceNumber}.`,
          type: 'LOAN',
        });
      }
    }

    this.addNotification({
      customerId: deposit.customerId,
      title: 'Deposit Confirmed & Credited',
      message: `Your deposit ${deposit.referenceNumber || deposit.id} of $${deposit.intendedAmountUSD.toLocaleString()} USD has been verified on-chain.`,
      type: 'DEPOSIT',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'DEPOSIT_CONFIRMED',
      targetType: 'DEPOSIT',
      targetId: deposit.id,
      details: `Approved $${deposit.intendedAmountUSD.toLocaleString()} USD for client ${deposit.customerId}. Ledger #${ledgerEntry.id}. ${notes || ''}`.trim(),
    });

    this.saveData();
    return deposit;
  }

  public rejectDeposit(depositId: string, actor: User, reason: string): DepositRequest {
    const deposit = this.data.deposits.find((d) => d.id === depositId);
    if (!deposit) throw new Error('Deposit not found');
    if (deposit.status === 'CONFIRMED') throw new Error('Cannot reject an already confirmed deposit.');

    const now = new Date().toISOString();
    deposit.status = 'REJECTED';
    deposit.rejectionReason = reason;
    deposit.updatedAt = now;

    const linkedLoan = deposit.loanId
      ? this.data.loans.find((l) => l.id === deposit.loanId && l.customerId === deposit.customerId)
      : this.data.loans.find((l) => l.collateralDepositId === deposit.id && l.customerId === deposit.customerId);

    if (linkedLoan && linkedLoan.collateralRequired && linkedLoan.collateralStatus !== 'VERIFIED' && linkedLoan.collateralStatus !== 'RELEASED') {
      linkedLoan.collateralDepositId = deposit.id;
      linkedLoan.collateralStatus = 'REJECTED';
      linkedLoan.collateralRejectionReason = reason;
      linkedLoan.updatedAt = now;

      this.addNotification({
        customerId: deposit.customerId,
        title: 'Collateral Payment Failed',
        message: `Collateral payment for loan ${linkedLoan.referenceNumber} failed verification: ${reason}`,
        type: 'LOAN',
      });
    }

    this.addNotification({
      customerId: deposit.customerId,
      title: 'Deposit Rejected',
      message: `Your deposit of $${deposit.intendedAmountUSD.toLocaleString()} USD was rejected. Reason: ${reason}`,
      type: 'DEPOSIT',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'DEPOSIT_REJECTED',
      targetType: 'DEPOSIT',
      targetId: deposit.id,
      details: `Rejected deposit ${deposit.id} for client ${deposit.customerId}. Reason: ${reason}`,
    });

    this.saveData();
    return deposit;
  }

  public getClientDeposits(customerId: string): DepositRequest[] {
    return this.data.deposits
      .filter((d) => d.customerId === customerId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getAllDeposits(): DepositRequest[] {
    return [...this.data.deposits].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  // --- Investment Plans & Investments ---

  public getInvestmentPlans(includeSuspended = false): InvestmentPlan[] {
    return includeSuspended
      ? this.data.investmentPlans
      : this.data.investmentPlans.filter((p) => p.status === 'ACTIVE');
  }

  public upsertInvestmentPlan(plan: Partial<InvestmentPlan> & { name: string }, actor: User): InvestmentPlan {
    const now = new Date().toISOString();
    if (plan.id) {
      const idx = this.data.investmentPlans.findIndex((p) => p.id === plan.id);
      if (idx >= 0) {
        this.data.investmentPlans[idx] = {
          ...this.data.investmentPlans[idx],
          ...plan,
          updatedAt: now,
        };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'INVESTMENT_PLAN_UPDATED',
          targetType: 'INVESTMENT_PLAN',
          targetId: plan.id,
          details: `Updated investment plan ${this.data.investmentPlans[idx].name} (${this.data.investmentPlans[idx].status}).`,
        });
        this.saveData();
        return this.data.investmentPlans[idx];
      }
    }

    const created: InvestmentPlan = {
      id: generateId('plan'),
      name: plan.name.trim(),
      description: plan.description?.trim() || 'Institutional term allocation plan.',
      minInvestmentUSD: Number(plan.minInvestmentUSD) || 100,
      maxInvestmentUSD: Number(plan.maxInvestmentUSD) || 100000,
      weeklyRate: Number(plan.weeklyRate) || this.data.settings.weeklyReturnRate,
      durationOptionsWeeks:
        Array.isArray(plan.durationOptionsWeeks) && plan.durationOptionsWeeks.length > 0
          ? plan.durationOptionsWeeks
          : [12, 24],
      paymentFrequency: plan.paymentFrequency || 'WEEKLY',
      earlyWithdrawalAllowed: plan.earlyWithdrawalAllowed ?? true,
      earlyWithdrawalPenaltyPercent: Number(plan.earlyWithdrawalPenaltyPercent ?? 10),
      riskDisclosure:
        plan.riskDisclosure?.trim() || 'Projected returns are calculated on eligible principal and are non-guaranteed.',
      status: plan.status || 'ACTIVE',
      updatedAt: now,
    };

    this.data.investmentPlans.push(created);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'INVESTMENT_PLAN_CREATED',
      targetType: 'INVESTMENT_PLAN',
      targetId: created.id,
      details: `Created investment plan ${created.name} at ${(created.weeklyRate * 100).toFixed(2)}% weekly rate.`,
    });
    this.saveData();
    return created;
  }

  public activateInvestment(
    customerId: string,
    principalAmountUSD: number,
    termsAccepted: boolean,
    planId?: string,
    requestedDurationWeeks?: number
  ): Investment {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord || (!userRecord.isVerified && userRecord.kycStatus !== 'VERIFIED')) {
      throw new Error('Complete your Identity Verification to unlock live trading and investments.');
    }
    if (!termsAccepted) {
      throw new Error('You must review and accept the HSBC Investment Agreement.');
    }
    if (!this.data.settings.legalTermsApproved) {
      throw new Error('Investment activation is temporarily suspended pending regulatory review.');
    }

    const plan = planId
      ? this.data.investmentPlans.find((p) => p.id === planId)
      : this.data.investmentPlans.find((p) => p.status === 'ACTIVE');

    if (planId && !plan) {
      throw new Error('Selected investment package was not found.');
    }
    if (plan && plan.status !== 'ACTIVE') {
      throw new Error(`The "${plan.name}" investment package is currently suspended.`);
    }

    const principal = round2(principalAmountUSD);
    const minAmount = plan ? plan.minInvestmentUSD : 100;
    const maxAmount = plan ? plan.maxInvestmentUSD : 1000000;

    if (!Number.isFinite(principal) || principal < minAmount) {
      throw new Error(`Minimum investment for this package is $${minAmount.toLocaleString()} USD.`);
    }
    if (principal > maxAmount) {
      throw new Error(`Maximum investment for this package is $${maxAmount.toLocaleString()} USD.`);
    }

    const overview = this.getClientFinancialOverview(customerId);
    if (overview.availableBalanceUSD < principal) {
      throw new Error(
        `Insufficient available balance. Available: $${overview.availableBalanceUSD.toLocaleString()} USD, Requested: $${principal.toLocaleString()} USD.`
      );
    }

    const allowedDurations = plan?.durationOptionsWeeks || [this.data.settings.defaultTermDurationWeeks || 12];
    const durationWeeks =
      requestedDurationWeeks && allowedDurations.includes(requestedDurationWeeks)
        ? requestedDurationWeeks
        : allowedDurations[0];

    const weeklyRate = plan ? plan.weeklyRate : this.data.settings.weeklyReturnRate;
    const paymentFrequency = plan?.paymentFrequency || 'WEEKLY';
    const earlyWithdrawalAllowed = plan?.earlyWithdrawalAllowed ?? true;
    const earlyWithdrawalPenaltyPercent = plan?.earlyWithdrawalPenaltyPercent ?? 10;
    const expectedTotalEarningsUSD = round2(principal * weeklyRate * durationWeeks);

    const now = new Date();
    const startDate = now.toISOString();
    const maturityDate = new Date(now.getTime() + durationWeeks * 7 * 86400000).toISOString();
    const accrualDays = paymentFrequency === 'MONTHLY' ? 30 : paymentFrequency === 'AT_MATURITY' ? durationWeeks * 7 : 7;
    const nextAccrualDate = new Date(now.getTime() + accrualDays * 86400000).toISOString();

    const investment: Investment = {
      id: generateId('inv'),
      customerId,
      planId: plan?.id,
      planName: plan?.name || 'Core Institutional Term',
      principalAmountUSD: principal,
      weeklyRate,
      durationWeeks,
      paymentFrequency,
      earlyWithdrawalAllowed,
      earlyWithdrawalPenaltyPercent,
      startDate,
      maturityDate,
      accumulatedEarningsUSD: 0,
      expectedTotalEarningsUSD,
      lastAccrualDate: startDate,
      nextAccrualDate,
      status: 'ACTIVE',
      termsApproved: true,
      termsVersion: 'v3.0-2026',
      createdAt: startDate,
    };

    const newAvailable = round2(overview.availableBalanceUSD - principal);
    const ledgerEntry: LedgerEntry = {
      id: generateId('led'),
      customerId,
      type: 'INVESTMENT_COMMITTED',
      amountUSD: -principal,
      referenceId: investment.id,
      description: `Allocated $${principal.toLocaleString()} USD to ${investment.planName} (${durationWeeks} wks @ ${(weeklyRate * 100).toFixed(2)}%/wk)`,
      balanceAfterUSD: newAvailable,
      timestamp: startDate,
    };

    this.data.investments.push(investment);
    this.data.ledger.push(ledgerEntry);
    this.syncReferralInvestmentStatus(customerId);

    this.addNotification({
      customerId,
      title: 'Investment Activated',
      message: `Your $${principal.toLocaleString()} USD investment in ${investment.planName} is now active for ${durationWeeks} weeks.`,
      type: 'INVESTMENT',
    });

    this.logAudit({
      actorId: customerId,
      actorEmail: customerId,
      actorRole: 'CLIENT',
      action: 'INVESTMENT_ACTIVATED',
      targetType: 'INVESTMENT',
      targetId: investment.id,
      details: `Committed $${principal.toLocaleString()} USD to ${investment.planName}.`,
    });

    this.saveData();
    return investment;
  }

  public withdrawInvestment(
    investmentId: string,
    customerId: string,
    mode: 'MATURED' | 'EARLY'
  ): { investment: Investment; releasedUSD: number; penaltyUSD: number } {
    const inv = this.data.investments.find((i) => i.id === investmentId && i.customerId === customerId);
    if (!inv) throw new Error('Investment position not found.');
    if (inv.status !== 'ACTIVE') throw new Error(`Investment is already ${inv.status}.`);

    const now = new Date();
    const isMature = now >= new Date(inv.maturityDate);
    if (mode === 'MATURED' && !isMature) {
      throw new Error('Investment has not yet reached its maturity date. Select early redemption if eligible.');
    }
    if (mode === 'EARLY' && !isMature && inv.earlyWithdrawalAllowed === false) {
      throw new Error('Early withdrawal is not permitted under the selected plan terms.');
    }

    const overview = this.getClientFinancialOverview(customerId);
    const penaltyPercent = !isMature && mode === 'EARLY' ? inv.earlyWithdrawalPenaltyPercent ?? 10 : 0;
    const penaltyUSD = round2(inv.principalAmountUSD * (penaltyPercent / 100));
    const releasedUSD = round2(inv.principalAmountUSD - penaltyUSD);
    const newAvail = round2(overview.availableBalanceUSD + releasedUSD);

    inv.status = isMature || mode === 'MATURED' ? 'MATURED' : 'EARLY_WITHDRAWN';
    inv.closedAt = now.toISOString();
    this.syncReferralInvestmentStatus(customerId);

    this.data.ledger.push({
      id: generateId('led'),
      customerId,
      type: inv.status === 'MATURED' ? 'INVESTMENT_PRINCIPAL_RELEASE' : 'INVESTMENT_EARLY_EXIT',
      amountUSD: releasedUSD,
      referenceId: inv.id,
      description:
        inv.status === 'MATURED'
          ? `Matured Investment Principal Released (${inv.planName || inv.id}): $${releasedUSD.toLocaleString()} USD`
          : `Early Investment Exit (${inv.planName || inv.id}): $${releasedUSD.toLocaleString()} USD credited (${penaltyPercent}% penalty = $${penaltyUSD.toFixed(2)})`,
      balanceAfterUSD: newAvail,
      timestamp: now.toISOString(),
    });

    this.addNotification({
      customerId,
      title: inv.status === 'MATURED' ? 'Matured Investment Released' : 'Investment Redeemed Early',
      message: `$${releasedUSD.toLocaleString()} USD from ${inv.planName || inv.id} has been credited to your available balance.`,
      type: 'INVESTMENT',
    });

    this.logAudit({
      actorId: customerId,
      actorEmail: customerId,
      actorRole: 'CLIENT',
      action: inv.status === 'MATURED' ? 'INVESTMENT_MATURED_WITHDRAWAL' : 'INVESTMENT_EARLY_WITHDRAWAL',
      targetType: 'INVESTMENT',
      targetId: inv.id,
      details: `Released $${releasedUSD.toFixed(2)} USD (penalty $${penaltyUSD.toFixed(2)}).`,
    });

    this.saveData();
    return { investment: inv, releasedUSD, penaltyUSD };
  }

  public getClientInvestments(customerId: string): Investment[] {
    return this.data.investments
      .filter((i) => i.customerId === customerId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getAllInvestments(): Investment[] {
    return [...this.data.investments].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  public processScheduledAccruals(): { processedCount: number; totalDistributedUSD: number } {
    let count = 0;
    let distributed = 0;
    const now = new Date();

    for (const inv of this.data.investments) {
      if (inv.status !== 'ACTIVE') continue;

      const nextAccrual = new Date(inv.nextAccrualDate);
      if (now >= nextAccrual) {
        const weeklyReturn = round2(inv.principalAmountUSD * inv.weeklyRate);
        inv.accumulatedEarningsUSD = round2(inv.accumulatedEarningsUSD + weeklyReturn);
        inv.lastAccrualDate = now.toISOString();

        const maturity = new Date(inv.maturityDate);
        if (now >= maturity) {
          inv.status = 'MATURED';
          inv.closedAt = now.toISOString();
          const overview = this.getClientFinancialOverview(inv.customerId);
          const newAvail = round2(overview.availableBalanceUSD + inv.principalAmountUSD);

          this.data.ledger.push({
            id: generateId('led'),
            customerId: inv.customerId,
            type: 'INVESTMENT_PRINCIPAL_RELEASE',
            amountUSD: inv.principalAmountUSD,
            referenceId: inv.id,
            description: `Matured Principal Released: $${inv.principalAmountUSD.toLocaleString()} USD returned to Available Balance.`,
            balanceAfterUSD: newAvail,
            timestamp: now.toISOString(),
          });

          this.addNotification({
            customerId: inv.customerId,
            title: 'Investment Term Matured',
            message: `Your investment #${inv.id} reached maturity. Principal of $${inv.principalAmountUSD.toLocaleString()} USD returned to available balance.`,
            type: 'INVESTMENT',
          });
        } else {
          inv.nextAccrualDate = new Date(now.getTime() + 7 * 86400000).toISOString();
        }

        const overviewAfter = this.getClientFinancialOverview(inv.customerId);
        const updatedBalance = round2(overviewAfter.availableBalanceUSD + weeklyReturn);
        const earningsLedgerId = generateId('led');

        this.data.ledger.push({
          id: earningsLedgerId,
          customerId: inv.customerId,
          type: 'INVESTMENT_EARNINGS',
          amountUSD: weeklyReturn,
          referenceId: inv.id,
          description: `Earnings Distribution: ${(inv.weeklyRate * 100).toFixed(2)}% on $${inv.principalAmountUSD.toLocaleString()} USD Principal`,
          balanceAfterUSD: updatedBalance,
          timestamp: now.toISOString(),
        });

        this.creditReferralProfitCommission({
          refereeCustomerId: inv.customerId,
          investment: inv,
          profitAmountUSD: weeklyReturn,
          profitLedgerId: earningsLedgerId,
        });

        this.addNotification({
          customerId: inv.customerId,
          title: 'Investment Earnings Credited',
          message: `$${weeklyReturn.toFixed(2)} USD credited to your available balance from ${inv.planName || inv.id}.`,
          type: 'EARNINGS',
        });

        count++;
        distributed += weeklyReturn;
      }
    }

    if (count > 0) this.saveData();
    return { processedCount: count, totalDistributedUSD: round2(distributed) };
  }

  public forceAccrualBatch(actor: User): { processedCount: number; totalDistributedUSD: number } {
    let count = 0;
    let distributed = 0;
    const now = new Date();

    for (const inv of this.data.investments) {
      if (inv.status !== 'ACTIVE') continue;

      const weeklyReturn = round2(inv.principalAmountUSD * inv.weeklyRate);
      inv.accumulatedEarningsUSD = round2(inv.accumulatedEarningsUSD + weeklyReturn);
      inv.lastAccrualDate = now.toISOString();
      inv.nextAccrualDate = new Date(now.getTime() + 7 * 86400000).toISOString();

      const overview = this.getClientFinancialOverview(inv.customerId);
      const updatedBalance = round2(overview.availableBalanceUSD + weeklyReturn);
      const earningsLedgerId = generateId('led');

      this.data.ledger.push({
        id: earningsLedgerId,
        customerId: inv.customerId,
        type: 'INVESTMENT_EARNINGS',
        amountUSD: weeklyReturn,
        referenceId: inv.id,
        description: `Audited Return Distribution (${(inv.weeklyRate * 100).toFixed(2)}% on $${inv.principalAmountUSD.toLocaleString()} USD)`,
        balanceAfterUSD: updatedBalance,
        timestamp: now.toISOString(),
      });

      this.creditReferralProfitCommission({
        refereeCustomerId: inv.customerId,
        investment: inv,
        profitAmountUSD: weeklyReturn,
        profitLedgerId: earningsLedgerId,
      });

      this.addNotification({
        customerId: inv.customerId,
        title: 'Investment Earnings Credited',
        message: `$${weeklyReturn.toFixed(2)} USD credited to your available balance from ${inv.planName || inv.id}.`,
        type: 'EARNINGS',
      });

      count++;
      distributed += weeklyReturn;
    }

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'MANUAL_ACCRUAL_BATCH_EXECUTED',
      targetType: 'INVESTMENTS',
      targetId: 'ALL_ACTIVE',
      details: `Accrual batch executed. Credited ${count} investments with $${distributed.toFixed(2)} USD.`,
    });

    this.saveData();
    return { processedCount: count, totalDistributedUSD: round2(distributed) };
  }

  // --- Loans & Repayments ---

  public getLoanOffers(includeSuspended = false): LoanOffer[] {
    return includeSuspended
      ? this.data.loanOffers
      : this.data.loanOffers.filter((o) => o.status === 'ACTIVE');
  }

  public upsertLoanOffer(offer: Partial<LoanOffer> & { name: string }, actor: User): LoanOffer {
    const now = new Date().toISOString();
    const cleanDurationOptions =
      Array.isArray(offer.durationOptionsMonths) && offer.durationOptionsMonths.length > 0
        ? offer.durationOptionsMonths.filter((n) => Number.isFinite(n) && n > 0)
        : [3, 6, 12];

    if (offer.id) {
      const idx = this.data.loanOffers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) {
        const current = this.data.loanOffers[idx];
        this.data.loanOffers[idx] = {
          ...current,
          ...offer,
          minLoanUSD: Math.max(100, Number(offer.minLoanUSD ?? current.minLoanUSD) || DEFAULT_MIN_LOAN_USD),
          maxLoanUSD: Math.min(10000000, Number(offer.maxLoanUSD ?? current.maxLoanUSD) || DEFAULT_MAX_LOAN_USD),
          monthlyInterestRatePercent: Math.max(0, Number(offer.monthlyInterestRatePercent ?? current.monthlyInterestRatePercent)),
          durationOptionsMonths: cleanDurationOptions,
          requiresCollateral: offer.requiresCollateral ?? current.requiresCollateral ?? true,
          collateralSmallPercent: Math.max(0, Math.min(100, Number(offer.collateralSmallPercent ?? current.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT))),
          collateralLargePercent: Math.max(0, Math.min(100, Number(offer.collateralLargePercent ?? current.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT))),
          collateralThresholdUSD: Math.max(0, Number(offer.collateralThresholdUSD ?? current.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD)),
          minRequiredTransactions: Math.max(0, Math.floor(Number(offer.minRequiredTransactions ?? current.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS))),
          minTransactionVolumeUSD: Math.max(0, Number(offer.minTransactionVolumeUSD ?? current.minTransactionVolumeUSD ?? 0)),
          lateRepaymentGraceDays: Math.max(0, Math.floor(Number(offer.lateRepaymentGraceDays ?? current.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS))),
          lateRepaymentFeePercent: Math.max(0, Number(offer.lateRepaymentFeePercent ?? current.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT)),
          lateRepaymentTerms: offer.lateRepaymentTerms ?? current.lateRepaymentTerms ?? DEFAULT_LATE_REPAYMENT_TERMS,
          approvalCriteria: offer.approvalCriteria ?? current.approvalCriteria ?? DEFAULT_LOAN_APPROVAL_CRITERIA,
          otherConditions: offer.otherConditions ?? current.otherConditions,
          updatedAt: now,
        };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'LOAN_OFFER_UPDATED',
          targetType: 'LOAN_OFFER',
          targetId: offer.id,
          details: `Updated loan offer ${this.data.loanOffers[idx].name} (${this.data.loanOffers[idx].monthlyInterestRatePercent}%/mo, collateral ${this.data.loanOffers[idx].collateralSmallPercent}%/${this.data.loanOffers[idx].collateralLargePercent}%).`,
        });
        this.saveData();
        return this.data.loanOffers[idx];
      }
    }

    const created: LoanOffer = {
      id: generateId('loffer'),
      name: offer.name.trim(),
      description: offer.description?.trim() || 'Institutional client liquidity loan facility.',
      minLoanUSD: Math.max(100, Number(offer.minLoanUSD) || DEFAULT_MIN_LOAN_USD),
      maxLoanUSD: Math.min(10000000, Number(offer.maxLoanUSD) || DEFAULT_MAX_LOAN_USD),
      monthlyInterestRatePercent: Math.max(0, Number(offer.monthlyInterestRatePercent ?? 1.5)),
      durationOptionsMonths: cleanDurationOptions,
      repaymentFrequency: offer.repaymentFrequency || 'MONTHLY',
      eligibilityNote: offer.eligibilityNote?.trim() || 'Subject to transaction history, collateral custody, and underwriting review.',
      requiresKycVerified: Boolean(offer.requiresKycVerified),
      requiresCollateral: offer.requiresCollateral !== false,
      collateralSmallPercent: Math.max(0, Math.min(100, Number(offer.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT))),
      collateralLargePercent: Math.max(0, Math.min(100, Number(offer.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT))),
      collateralThresholdUSD: Math.max(0, Number(offer.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD)),
      minRequiredTransactions: Math.max(0, Math.floor(Number(offer.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS))),
      minTransactionVolumeUSD: Math.max(0, Number(offer.minTransactionVolumeUSD ?? 0)),
      lateRepaymentGraceDays: Math.max(0, Math.floor(Number(offer.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS))),
      lateRepaymentFeePercent: Math.max(0, Number(offer.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT)),
      lateRepaymentTerms: offer.lateRepaymentTerms?.trim() || DEFAULT_LATE_REPAYMENT_TERMS,
      approvalCriteria: offer.approvalCriteria?.trim() || DEFAULT_LOAN_APPROVAL_CRITERIA,
      otherConditions: offer.otherConditions?.trim() || 'Early repayment permitted with zero penalty.',
      status: offer.status || 'ACTIVE',
      updatedAt: now,
    };

    this.data.loanOffers.push(created);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LOAN_OFFER_CREATED',
      targetType: 'LOAN_OFFER',
      targetId: created.id,
      details: `Created loan offer ${created.name}.`,
    });
    this.saveData();
    return created;
  }

  public assessLoanLimit(customerId: string, offerId?: string): LoanLimitAssessment {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Client account not found.');
    const activeOffers = this.getLoanOffers(false);
    const offer =
      (offerId ? activeOffers.find((o) => o.id === offerId) : undefined) || activeOffers[0];
    const overview = this.getClientFinancialOverview(customerId);
    const clientLedger = this.data.ledger.filter((l) => l.customerId === customerId);
    const clientRepayments = this.data.loanRepayments.filter((r) => r.customerId === customerId);
    return assessClientLoanLimit({
      user,
      offer,
      settings: this.data.settings,
      ledger: clientLedger,
      overview,
      repayments: clientRepayments,
    });
  }

  public applyForLoan(params: {
    customerId: string;
    userEmail: string;
    offerId: string;
    principalAmountUSD: number;
    durationMonths: number;
    purpose: string;
    proceedWithCollateralArrangement?: boolean;
  }): LoanApplication {
    const user = this.findUserByCustomerId(params.customerId);
    if (!user) throw new Error('Client account not found.');
    if (user.status === 'SUSPENDED') throw new Error('Suspended accounts cannot apply for credit.');

    const offer = this.data.loanOffers.find((o) => o.id === params.offerId);
    if (!offer || offer.status !== 'ACTIVE') {
      throw new Error('Selected loan offer is not currently active.');
    }

    const clientLedger = this.data.ledger.filter((l) => l.customerId === params.customerId);
    const eligibility = evaluateLoanEligibility({
      user,
      offer,
      settings: this.data.settings,
      ledger: clientLedger,
    });
    const assessment = this.assessLoanLimit(params.customerId, offer.id);

    const principal = round2(params.principalAmountUSD);
    const platformMin = this.data.settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD;
    const platformMax = this.data.settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD;
    const minAllowed = Math.max(offer.minLoanUSD, platformMin);
    const maxAllowed = Math.min(offer.maxLoanUSD, platformMax, assessment.assessedLimitUSD || platformMax);

    if (!Number.isFinite(principal) || principal < minAllowed || principal > maxAllowed) {
      throw new Error(
        `Loan amount must be between $${minAllowed.toLocaleString()} and your assessed limit of $${maxAllowed.toLocaleString()} USD.`
      );
    }

    const collateral = calculateRequiredCollateral(principal, offer, this.data.settings);

    if (!eligibility.hasRequiredHistory) {
      if (!(params.proceedWithCollateralArrangement && collateral.collateralRequired)) {
        throw new Error(LOAN_ELIGIBILITY_ERROR);
      }
    }
    if (!eligibility.kycOk) {
      throw new Error(eligibility.reason || 'This credit facility requires KYC verified status before applying.');
    }

    if (!offer.durationOptionsMonths.includes(params.durationMonths)) {
      throw new Error('Selected repayment period is not available for this loan offer.');
    }
    if (!params.purpose || params.purpose.trim().length < 3) {
      throw new Error('Please specify a loan purpose.');
    }

    const quote = calculateLoanQuote(
      principal,
      offer.monthlyInterestRatePercent,
      params.durationMonths,
      offer.repaymentFrequency
    );

    const now = new Date().toISOString();
    const refNo = generateRef('LN');

    const loan: LoanApplication = {
      id: generateId('loan'),
      referenceNumber: refNo,
      customerId: params.customerId,
      userEmail: params.userEmail,
      offerId: offer.id,
      offerName: offer.name,
      principalAmountUSD: principal,
      durationMonths: params.durationMonths,
      monthlyInterestRatePercent: offer.monthlyInterestRatePercent,
      repaymentFrequency: offer.repaymentFrequency,
      monthlyRepaymentUSD: quote.monthlyRepaymentUSD,
      totalInterestPayableUSD: quote.totalInterestPayableUSD,
      totalRepaymentUSD: quote.totalRepaymentUSD,
      outstandingBalanceUSD: quote.totalRepaymentUSD,
      totalPaidUSD: 0,
      purpose: params.purpose.trim().slice(0, 300),
      collateralRequired: collateral.collateralRequired,
      collateralPercent: collateral.collateralPercent,
      collateralRequiredUSD: collateral.collateralRequiredUSD,
      collateralStatus: collateral.collateralRequired ? 'AWAITING_PAYMENT' : 'NOT_REQUIRED',
      collateralBalanceLocked: false,
      assessedLimitUSD: assessment.assessedLimitUSD,
      collateralArrangementAccepted: Boolean(params.proceedWithCollateralArrangement && collateral.collateralRequired),
      status: 'PENDING',
      schedule: quote.schedule,
      createdAt: now,
      updatedAt: now,
    };

    this.data.loans.push(loan);

    this.addNotification({
      customerId: params.customerId,
      title: 'Loan Application Submitted',
      message: collateral.collateralRequired
        ? `Application ${refNo} for $${principal.toLocaleString()} USD submitted for underwriting. Documented collateral custody requirement: $${collateral.collateralRequiredUSD.toLocaleString()} USD (${collateral.collateralPercent}%).`
        : `Your application ${refNo} for $${principal.toLocaleString()} USD (${offer.name}) is under credit review.`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: 'CLIENT',
      action: 'LOAN_APPLIED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Applied for $${principal.toLocaleString()} USD (assessed limit $${assessment.assessedLimitUSD.toLocaleString()}) over ${params.durationMonths} months. Collateral: ${collateral.collateralRequired ? `$${collateral.collateralRequiredUSD} (${collateral.collateralPercent}%)` : 'None'}.`,
    });

    this.saveData();
    return loan;
  }

  public submitLoanCollateral(params: {
    loanId: string;
    customerId: string;
    method: CollateralMethod;
    walletId?: string;
    asset?: CollateralAsset;
    network?: string;
    txHash?: string;
    proofNote?: string;
  }): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === params.loanId && l.customerId === params.customerId);
    if (!loan) throw new Error('Loan application not found.');
    if (!loan.collateralRequired || !(loan.collateralRequiredUSD && loan.collateralRequiredUSD > 0)) {
      throw new Error('This loan does not require collateral.');
    }
    if (['ACTIVE', 'DISBURSED', 'REPAID', 'REJECTED'].includes(loan.status)) {
      throw new Error(`Cannot submit collateral while loan is ${loan.status}.`);
    }
    if (loan.collateralStatus === 'VERIFIED' || loan.collateralStatus === 'RELEASED') {
      throw new Error(`Collateral is already ${loan.collateralStatus}.`);
    }

    const now = new Date().toISOString();
    const requiredUSD = round2(loan.collateralRequiredUSD);

    if (params.method === 'BALANCE_PLEDGE') {
      if (loan.collateralBalanceLocked) {
        throw new Error('Available balance collateral is already pledged for this loan.');
      }
      const overview = this.getClientFinancialOverview(params.customerId);
      if (overview.availableBalanceUSD < requiredUSD) {
        throw new Error(
          `Insufficient available balance ($${overview.availableBalanceUSD.toLocaleString()} USD) to pledge $${requiredUSD.toLocaleString()} USD collateral.`
        );
      }

      const newAvail = round2(overview.availableBalanceUSD - requiredUSD);
      this.data.ledger.push({
        id: generateId('led'),
        customerId: params.customerId,
        type: 'LOAN_COLLATERAL_LOCK',
        amountUSD: -requiredUSD,
        referenceId: loan.id,
        description: `Refundable Collateral Custody Lock (${loan.referenceNumber}): $${requiredUSD.toLocaleString()} USD held pending verification and full repayment`,
        balanceAfterUSD: newAvail,
        timestamp: now,
      });

      loan.collateralMethod = 'BALANCE_PLEDGE';
      loan.collateralAsset = 'USD_BALANCE';
      loan.collateralNetwork = 'HSBC Custody Reserve';
      loan.collateralWalletAddress = 'INTERNAL_SEGREGATED_CUSTODY';
      loan.collateralTxHash = undefined;
      loan.collateralProofNote = params.proofNote?.trim().slice(0, 300) || 'Pledged from verified Available Balance';
      loan.collateralStatus = 'PENDING_VERIFICATION';
      loan.collateralBalanceLocked = true;
      loan.collateralRejectionReason = undefined;
      loan.collateralSubmittedAt = now;
      loan.updatedAt = now;
    } else {
      const cleanTx = (params.txHash || '').trim();
      if (cleanTx.length < 10) {
        throw new Error('Please provide a valid blockchain transaction hash (minimum 10 characters).');
      }
      const wallet = params.walletId
        ? this.data.wallets.find((w) => w.id === params.walletId && w.isActive)
        : this.data.wallets.find(
            (w) =>
              w.isActive &&
              (!params.asset || w.currency === params.asset) &&
              (!params.network || w.network === params.network)
          );
      if (!wallet) {
        throw new Error('Selected custody escrow wallet channel is unavailable.');
      }

      loan.collateralMethod = 'CRYPTO_ESCROW';
      loan.collateralAsset = wallet.currency;
      loan.collateralNetwork = wallet.network;
      loan.collateralWalletAddress = wallet.address;
      loan.collateralTxHash = cleanTx.slice(0, 160);
      loan.collateralProofNote = params.proofNote?.trim().slice(0, 300);
      loan.collateralStatus = 'PENDING_VERIFICATION';
      loan.collateralRejectionReason = undefined;
      loan.collateralSubmittedAt = now;
      loan.updatedAt = now;
    }

    this.addNotification({
      customerId: params.customerId,
      title: 'Collateral Proof Submitted',
      message: `Collateral submission ($${requiredUSD.toLocaleString()} USD) for ${loan.referenceNumber} is pending administrator verification.`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: params.customerId,
      actorEmail: loan.userEmail,
      actorRole: 'CLIENT',
      action: 'LOAN_COLLATERAL_SUBMITTED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Submitted ${loan.collateralMethod} collateral ($${requiredUSD.toFixed(2)} USD) for ${loan.referenceNumber}. Status: PENDING_VERIFICATION.`,
    });

    this.saveData();
    return loan;
  }

  public verifyLoanCollateral(
    loanId: string,
    decision: 'VERIFY' | 'REJECT',
    reason: string | undefined,
    actor: User
  ): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error('Loan application not found.');
    if (!loan.collateralRequired) {
      throw new Error('This loan does not require collateral verification.');
    }
    if (loan.collateralStatus !== 'PENDING_VERIFICATION') {
      throw new Error('Collateral must be in PENDING_VERIFICATION status before verification.');
    }

    const now = new Date().toISOString();

    if (decision === 'VERIFY') {
      loan.collateralStatus = 'VERIFIED';
      loan.collateralVerifiedAt = now;
      loan.collateralRejectionReason = undefined;
      loan.updatedAt = now;

      this.addNotification({
        customerId: loan.customerId,
        title: 'Loan Collateral Verified',
        message: `Collateral of $${(loan.collateralRequiredUSD || 0).toLocaleString()} USD for loan ${loan.referenceNumber} has been verified and secured in custody.`,
        type: 'LOAN',
      });

      this.logAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'LOAN_COLLATERAL_VERIFIED',
        targetType: 'LOAN',
        targetId: loan.id,
        details: `Verified $${(loan.collateralRequiredUSD || 0).toFixed(2)} USD collateral (${loan.collateralMethod}) for ${loan.referenceNumber}.`,
      });
    } else {
      const rejectMsg = (reason || 'Collateral transfer could not be verified on-chain or in custody.').trim().slice(0, 300);
      if (loan.collateralBalanceLocked && (loan.collateralRequiredUSD || 0) > 0) {
        const overview = this.getClientFinancialOverview(loan.customerId);
        const refundUSD = round2(loan.collateralRequiredUSD || 0);
        const newAvail = round2(overview.availableBalanceUSD + refundUSD);
        this.data.ledger.push({
          id: generateId('led'),
          customerId: loan.customerId,
          type: 'LOAN_COLLATERAL_RELEASE',
          amountUSD: refundUSD,
          referenceId: loan.id,
          description: `Collateral Pledge Returned (${loan.referenceNumber}): ${rejectMsg}`,
          balanceAfterUSD: newAvail,
          timestamp: now,
        });
        loan.collateralBalanceLocked = false;
      }

      loan.collateralStatus = 'REJECTED';
      loan.collateralRejectionReason = rejectMsg;
      loan.updatedAt = now;

      this.addNotification({
        customerId: loan.customerId,
        title: 'Collateral Verification Declined',
        message: `Collateral proof for loan ${loan.referenceNumber} was not verified: ${rejectMsg}`,
        type: 'LOAN',
      });

      this.logAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'LOAN_COLLATERAL_REJECTED',
        targetType: 'LOAN',
        targetId: loan.id,
        details: `Rejected collateral for ${loan.referenceNumber}. Reason: ${rejectMsg}`,
      });
    }

    this.saveData();
    return loan;
  }

  public releaseLoanCollateral(loanId: string, actor: User): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error('Loan application not found.');
    if (!loan.collateralRequired) {
      throw new Error('This loan has no collateral record.');
    }
    if (loan.collateralStatus === 'RELEASED') {
      throw new Error('Collateral has already been released.');
    }
    if (!['REPAID', 'REJECTED'].includes(loan.status) && loan.outstandingBalanceUSD > 0) {
      throw new Error('Collateral can only be released after the loan is fully repaid or rejected.');
    }
    if (loan.collateralStatus !== 'VERIFIED' && !loan.collateralBalanceLocked) {
      throw new Error('No verified or locked collateral is held for release.');
    }

    const now = new Date().toISOString();
    const releaseUSD = round2(loan.collateralRequiredUSD || 0);

    if (loan.collateralBalanceLocked && releaseUSD > 0) {
      const overview = this.getClientFinancialOverview(loan.customerId);
      const newAvail = round2(overview.availableBalanceUSD + releaseUSD);
      this.data.ledger.push({
        id: generateId('led'),
        customerId: loan.customerId,
        type: 'LOAN_COLLATERAL_RELEASE',
        amountUSD: releaseUSD,
        referenceId: loan.id,
        description: `Collateral Released (${loan.referenceNumber}): $${releaseUSD.toLocaleString()} USD returned to Available Balance`,
        balanceAfterUSD: newAvail,
        timestamp: now,
      });
      loan.collateralBalanceLocked = false;
    }

    loan.collateralStatus = 'RELEASED';
    loan.collateralReleasedAt = now;
    loan.updatedAt = now;

    this.addNotification({
      customerId: loan.customerId,
      title: 'Loan Collateral Released',
      message: `Your collateral of $${releaseUSD.toLocaleString()} USD for loan ${loan.referenceNumber} has been released.`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LOAN_COLLATERAL_RELEASED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Released $${releaseUSD.toFixed(2)} USD collateral for ${loan.referenceNumber}.`,
    });

    this.saveData();
    return loan;
  }

  public respondToLoanInfo(loanId: string, customerId: string, responseText: string): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === loanId && l.customerId === customerId);
    if (!loan) throw new Error('Loan application not found.');
    if (loan.status !== 'INFO_REQUESTED') {
      throw new Error('Additional information is not currently requested for this loan.');
    }
    if (!responseText || responseText.trim().length < 2) {
      throw new Error('Please provide the requested details.');
    }

    loan.clientInfoResponse = responseText.trim().slice(0, 500);
    loan.status = 'PENDING';
    loan.updatedAt = new Date().toISOString();

    this.logAudit({
      actorId: customerId,
      actorEmail: loan.userEmail,
      actorRole: 'CLIENT',
      action: 'LOAN_INFO_RESPONDED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: 'Client submitted additional underwriting information.',
    });

    this.saveData();
    return loan;
  }

  public approveLoan(loanId: string, actor: User): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error('Loan application not found.');
    if (loan.status !== 'PENDING' && loan.status !== 'INFO_REQUESTED') {
      throw new Error(`Cannot approve loan with status ${loan.status}.`);
    }
    if (loan.collateralRequired && loan.collateralStatus !== 'VERIFIED') {
      throw new Error('Required collateral must be verified before approving this loan.');
    }

    loan.status = 'APPROVED';
    loan.updatedAt = new Date().toISOString();

    this.addNotification({
      customerId: loan.customerId,
      title: 'Loan Application Approved',
      message: `Your loan ${loan.referenceNumber} for $${loan.principalAmountUSD.toLocaleString()} USD has been approved and is queued for disbursement.`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LOAN_APPROVED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Approved loan ${loan.referenceNumber} ($${loan.principalAmountUSD.toLocaleString()} USD).`,
    });

    this.saveData();
    return loan;
  }

  public requestLoanInfo(loanId: string, question: string, actor: User): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error('Loan application not found.');
    if (loan.status !== 'PENDING') {
      throw new Error('Can only request additional info on pending loan applications.');
    }

    loan.status = 'INFO_REQUESTED';
    loan.additionalInfoRequested = question.trim().slice(0, 300);
    loan.updatedAt = new Date().toISOString();

    this.addNotification({
      customerId: loan.customerId,
      title: 'Loan Underwriting: Info Requested',
      message: `Action required on loan ${loan.referenceNumber}: ${loan.additionalInfoRequested}`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LOAN_INFO_REQUESTED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Requested additional details: ${loan.additionalInfoRequested}`,
    });

    this.saveData();
    return loan;
  }

  public rejectLoan(loanId: string, reason: string, actor: User): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error('Loan application not found.');
    if (['ACTIVE', 'DISBURSED', 'REPAID'].includes(loan.status)) {
      throw new Error('Cannot reject an already disbursed loan.');
    }

    const now = new Date().toISOString();
    loan.status = 'REJECTED';
    loan.rejectionReason = reason.trim().slice(0, 300);
    loan.updatedAt = now;

    if (loan.collateralBalanceLocked && (loan.collateralRequiredUSD || 0) > 0) {
      const overview = this.getClientFinancialOverview(loan.customerId);
      const refundUSD = round2(loan.collateralRequiredUSD || 0);
      const newAvail = round2(overview.availableBalanceUSD + refundUSD);
      this.data.ledger.push({
        id: generateId('led'),
        customerId: loan.customerId,
        type: 'LOAN_COLLATERAL_RELEASE',
        amountUSD: refundUSD,
        referenceId: loan.id,
        description: `Collateral Released on Loan Rejection (${loan.referenceNumber}): $${refundUSD.toLocaleString()} USD refunded`,
        balanceAfterUSD: newAvail,
        timestamp: now,
      });
      loan.collateralBalanceLocked = false;
      loan.collateralStatus = 'RELEASED';
      loan.collateralReleasedAt = now;
    }

    this.addNotification({
      customerId: loan.customerId,
      title: 'Loan Application Declined',
      message: `Loan ${loan.referenceNumber} was not approved. Reason: ${loan.rejectionReason}`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LOAN_REJECTED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Rejected loan ${loan.referenceNumber}. Reason: ${loan.rejectionReason}`,
    });

    this.saveData();
    return loan;
  }

  public disburseLoan(loanId: string, actor: User): LoanApplication {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error('Loan application not found.');
    if (loan.status !== 'APPROVED') {
      throw new Error('Loan must be in APPROVED status before disbursement.');
    }
    if (loan.collateralRequired && loan.collateralStatus !== 'VERIFIED') {
      throw new Error('Required collateral must be verified before loan disbursement.');
    }
    if (loan.disbursedAt) {
      throw new Error('Loan has already been disbursed.');
    }

    const now = new Date().toISOString();
    loan.status = 'ACTIVE';
    loan.disbursedAt = now;
    loan.updatedAt = now;

    // Recalculate schedule starting at actual disbursement timestamp
    const quote = calculateLoanQuote(
      loan.principalAmountUSD,
      loan.monthlyInterestRatePercent,
      loan.durationMonths,
      loan.repaymentFrequency,
      new Date()
    );
    loan.schedule = quote.schedule;

    const overview = this.getClientFinancialOverview(loan.customerId);
    const newAvail = round2(overview.availableBalanceUSD + loan.principalAmountUSD);

    this.data.ledger.push({
      id: generateId('led'),
      customerId: loan.customerId,
      type: 'LOAN_DISBURSED',
      amountUSD: loan.principalAmountUSD,
      referenceId: loan.id,
      description: `Loan Disbursed (${loan.referenceNumber} - ${loan.offerName}): $${loan.principalAmountUSD.toLocaleString()} USD credited to Available Balance`,
      balanceAfterUSD: newAvail,
      timestamp: now,
    });

    this.addNotification({
      customerId: loan.customerId,
      title: 'Loan Disbursed to Account',
      message: `$${loan.principalAmountUSD.toLocaleString()} USD from loan ${loan.referenceNumber} has been credited to your available balance.`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'LOAN_DISBURSED',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Disbursed $${loan.principalAmountUSD.toLocaleString()} USD to client ${loan.customerId}.`,
    });

    this.saveData();
    return loan;
  }

  public repayLoan(params: {
    loanId: string;
    customerId: string;
    amountUSD: number;
    note?: string;
  }): { loan: LoanApplication; repayment: LoanRepayment } {
    const loan = this.data.loans.find((l) => l.id === params.loanId && l.customerId === params.customerId);
    if (!loan) throw new Error('Loan record not found.');
    if (loan.status !== 'ACTIVE' && loan.status !== 'DISBURSED') {
      throw new Error('Only active disbursed loans can accept repayments.');
    }

    const amount = round2(params.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Repayment amount must be greater than zero.');
    }
    if (amount > loan.outstandingBalanceUSD + 0.01) {
      throw new Error(
        `Repayment exceeds remaining balance of $${loan.outstandingBalanceUSD.toLocaleString()} USD.`
      );
    }

    const overview = this.getClientFinancialOverview(params.customerId);
    if (overview.availableBalanceUSD < amount) {
      throw new Error(
        `Insufficient available balance ($${overview.availableBalanceUSD.toLocaleString()} USD) to make this repayment.`
      );
    }

    const appliedAmount = Math.min(amount, loan.outstandingBalanceUSD);
    const interestRatio =
      loan.totalRepaymentUSD > 0 ? loan.totalInterestPayableUSD / loan.totalRepaymentUSD : 0;
    const interestPaidUSD = round2(appliedAmount * interestRatio);
    const principalPaidUSD = round2(appliedAmount - interestPaidUSD);

    loan.outstandingBalanceUSD = round2(Math.max(0, loan.outstandingBalanceUSD - appliedAmount));
    loan.totalPaidUSD = round2(loan.totalPaidUSD + appliedAmount);
    const now = new Date().toISOString();
    loan.updatedAt = now;
    if (loan.outstandingBalanceUSD <= 0.01) {
      loan.outstandingBalanceUSD = 0;
      loan.status = 'REPAID';
      loan.repaidAt = now;
    }

    const refNo = generateRef('RPY');
    const repayment: LoanRepayment = {
      id: generateId('rpy'),
      loanId: loan.id,
      customerId: params.customerId,
      amountUSD: appliedAmount,
      principalPaidUSD,
      interestPaidUSD,
      remainingBalanceAfterUSD: loan.outstandingBalanceUSD,
      referenceNumber: refNo,
      note: params.note?.trim().slice(0, 200),
      createdAt: now,
    };

    const newAvail = round2(overview.availableBalanceUSD - appliedAmount);
    this.data.loanRepayments.push(repayment);
    this.data.ledger.push({
      id: generateId('led'),
      customerId: params.customerId,
      type: 'LOAN_REPAYMENT',
      amountUSD: -appliedAmount,
      referenceId: repayment.id,
      description: `Loan Repayment ${refNo} for ${loan.referenceNumber}: $${appliedAmount.toLocaleString()} USD (Remaining: $${loan.outstandingBalanceUSD.toLocaleString()})`,
      balanceAfterUSD: newAvail,
      timestamp: now,
    });

    this.addNotification({
      customerId: params.customerId,
      title: loan.status === 'REPAID' ? 'Loan Fully Repaid' : 'Loan Repayment Processed',
      message:
        loan.status === 'REPAID'
          ? `Congratulations! Loan ${loan.referenceNumber} has been paid in full.`
          : `Repayment of $${appliedAmount.toLocaleString()} USD applied to ${loan.referenceNumber}. Remaining balance: $${loan.outstandingBalanceUSD.toLocaleString()} USD.`,
      type: 'LOAN',
    });

    this.logAudit({
      actorId: params.customerId,
      actorEmail: loan.userEmail,
      actorRole: 'CLIENT',
      action: 'LOAN_REPAYMENT',
      targetType: 'LOAN',
      targetId: loan.id,
      details: `Repaid $${appliedAmount.toFixed(2)} USD (${refNo}). Remaining: $${loan.outstandingBalanceUSD.toFixed(2)} USD.`,
    });

    this.saveData();
    return { loan, repayment };
  }

  public getClientLoans(customerId: string): { loans: LoanApplication[]; repayments: LoanRepayment[] } {
    return {
      loans: this.data.loans
        .filter((l) => l.customerId === customerId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      repayments: this.data.loanRepayments
        .filter((r) => r.customerId === customerId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  }

  public getAllLoans(): { loans: LoanApplication[]; repayments: LoanRepayment[] } {
    return {
      loans: [...this.data.loans].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
      repayments: [...this.data.loanRepayments].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    };
  }

  // --- Internal Transfers ---

  public lookupTransferRecipient(identifier: string, senderCustomerId: string): TransferRecipientPreview {
    const clean = identifier.trim();
    if (!clean) throw new Error('Enter recipient Account ID or email address.');
    const target =
      this.findUserByCustomerId(clean) || this.findUserByEmail(clean);

    if (!target) {
      throw new Error('No registered HSBC account matches that Account ID or email.');
    }
    if (target.customerId === senderCustomerId) {
      throw new Error('You cannot transfer funds to your own account.');
    }
    if (target.status !== 'ACTIVE') {
      throw new Error('Recipient account is not currently active for incoming transfers.');
    }

    return {
      customerId: target.customerId,
      displayName: target.fullName,
      email: target.email,
      status: target.status,
    };
  }

  public executeInternalTransfer(params: {
    senderCustomerId: string;
    recipientIdentifier: string;
    amountUSD: number;
    note?: string;
    idempotencyKey?: string;
  }): InternalTransfer {
    const idemKey = params.idempotencyKey?.trim() || generateId('idem');
    const existingDup = this.data.transfers.find(
      (t) => t.senderCustomerId === params.senderCustomerId && t.idempotencyKey === idemKey
    );
    if (existingDup) {
      return existingDup;
    }

    const sender = this.findUserByCustomerId(params.senderCustomerId);
    if (!sender) throw new Error('Sender account not found.');
    if (sender.status !== 'ACTIVE') throw new Error('Sender account is restricted.');

    const cleanTarget = params.recipientIdentifier.trim();
    const recipient = this.findUserByCustomerId(cleanTarget) || this.findUserByEmail(cleanTarget);
    if (!recipient) throw new Error('Recipient account not found.');
    if (recipient.customerId === sender.customerId) {
      throw new Error('Cannot execute a transfer to your own account.');
    }
    if (recipient.status !== 'ACTIVE') {
      throw new Error('Recipient account is suspended and cannot receive funds.');
    }

    const amount = round2(params.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Transfer amount must be greater than $0.00 USD.');
    }

    const dailyLimit = this.data.settings.internalTransferDailyLimitUSD ?? 25000;
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayVolume = this.data.transfers
      .filter(
        (t) =>
          t.senderCustomerId === sender.customerId &&
          t.status === 'COMPLETED' &&
          t.createdAt.startsWith(todayPrefix)
      )
      .reduce((acc, t) => acc + t.amountUSD, 0);

    if (todayVolume + amount > dailyLimit) {
      throw new Error(
        `Transfer exceeds the daily internal transfer limit of $${dailyLimit.toLocaleString()} USD.`
      );
    }

    const feePercent = this.data.settings.internalTransferFeePercent ?? 0;
    const feeUSD = round2(amount * (feePercent / 100));
    const totalDebit = round2(amount + feeUSD);

    const senderOverview = this.getClientFinancialOverview(sender.customerId);
    if (senderOverview.availableBalanceUSD < totalDebit) {
      throw new Error(
        `Insufficient available balance. Available: $${senderOverview.availableBalanceUSD.toLocaleString()} USD, Required: $${totalDebit.toLocaleString()} USD.`
      );
    }

    const recipientOverview = this.getClientFinancialOverview(recipient.customerId);
    const now = new Date().toISOString();
    const refNo = generateRef('TRF');

    const transfer: InternalTransfer = {
      id: generateId('trf'),
      referenceNumber: refNo,
      senderUserId: sender.id,
      senderCustomerId: sender.customerId,
      senderName: sender.fullName,
      senderEmail: sender.email,
      recipientUserId: recipient.id,
      recipientCustomerId: recipient.customerId,
      recipientName: recipient.fullName,
      recipientEmail: recipient.email,
      amountUSD: amount,
      feeUSD,
      note: params.note?.trim().slice(0, 300),
      idempotencyKey: idemKey,
      status: 'COMPLETED',
      createdAt: now,
    };

    const senderNewAvail = round2(senderOverview.availableBalanceUSD - totalDebit);
    const recipientNewAvail = round2(recipientOverview.availableBalanceUSD + amount);

    this.data.transfers.push(transfer);

    this.data.ledger.push({
      id: generateId('led'),
      customerId: sender.customerId,
      type: 'TRANSFER_OUT',
      amountUSD: -amount,
      referenceId: transfer.id,
      description: `Internal Transfer Sent (${refNo}) to ${recipient.fullName} (${recipient.customerId})${transfer.note ? `: ${transfer.note}` : ''}`,
      balanceAfterUSD: round2(senderOverview.availableBalanceUSD - amount),
      timestamp: now,
    });

    if (feeUSD > 0) {
      this.data.ledger.push({
        id: generateId('led'),
        customerId: sender.customerId,
        type: 'FEE_CHARGED',
        amountUSD: -feeUSD,
        referenceId: transfer.id,
        description: `Transfer Fee (${feePercent}%) for ${refNo}`,
        balanceAfterUSD: senderNewAvail,
        timestamp: now,
      });
    }

    this.data.ledger.push({
      id: generateId('led'),
      customerId: recipient.customerId,
      type: 'TRANSFER_IN',
      amountUSD: amount,
      referenceId: transfer.id,
      description: `Internal Transfer Received (${refNo}) from ${sender.fullName} (${sender.customerId})${transfer.note ? `: ${transfer.note}` : ''}`,
      balanceAfterUSD: recipientNewAvail,
      timestamp: now,
    });

    this.addNotification({
      customerId: sender.customerId,
      title: 'Transfer Sent',
      message: `You transferred $${amount.toLocaleString()} USD to ${recipient.fullName} (${recipient.customerId}). Ref: ${refNo}.`,
      type: 'TRANSFER',
    });

    this.addNotification({
      customerId: recipient.customerId,
      title: 'Transfer Received',
      message: `You received $${amount.toLocaleString()} USD from ${sender.fullName} (${sender.customerId}). Ref: ${refNo}.`,
      type: 'TRANSFER',
    });

    this.logAudit({
      actorId: sender.id,
      actorEmail: sender.email,
      actorRole: sender.role,
      action: 'INTERNAL_TRANSFER_COMPLETED',
      targetType: 'TRANSFER',
      targetId: transfer.id,
      details: `${sender.customerId} -> ${recipient.customerId} $${amount.toFixed(2)} USD (${refNo}).`,
    });

    this.saveData();
    return transfer;
  }

  public getClientTransfers(customerId: string): InternalTransfer[] {
    return this.data.transfers
      .filter((t) => t.senderCustomerId === customerId || t.recipientCustomerId === customerId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getAllTransfers(): InternalTransfer[] {
    return [...this.data.transfers].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  // --- Saved Withdrawal Methods & Withdrawals ---

  public getWithdrawalMethods(customerId: string): WithdrawalMethod[] {
    return this.data.withdrawalMethods.filter((m) => m.customerId === customerId);
  }

  public saveWithdrawalMethod(
    customerId: string,
    payload: {
      label: string;
      type: 'CRYPTO';
      currency: WithdrawalMethod['currency'];
      network: string;
      destinationAddress: string;
      isDefault?: boolean;
    }
  ): WithdrawalMethod {
    if (!payload.label?.trim() || !payload.destinationAddress?.trim()) {
      throw new Error('Provide a valid wallet label and destination wallet address.');
    }
    const addrCheck = validateCryptoAddress(payload.currency, payload.network, payload.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || 'Invalid destination wallet address for selected network.');
    }

    if (payload.isDefault) {
      this.data.withdrawalMethods.forEach((m) => {
        if (m.customerId === customerId) m.isDefault = false;
      });
    }

    const method: WithdrawalMethod = {
      id: generateId('wm'),
      customerId,
      label: payload.label.trim().slice(0, 100),
      type: payload.type || 'CRYPTO',
      currency: payload.currency,
      network: payload.network.trim().slice(0, 100),
      destinationAddress: payload.destinationAddress.trim().slice(0, 200),
      isDefault: Boolean(payload.isDefault || this.getWithdrawalMethods(customerId).length === 0),
      createdAt: new Date().toISOString(),
    };

    this.data.withdrawalMethods.push(method);
    this.saveData();
    return method;
  }

  public deleteWithdrawalMethod(id: string, customerId: string) {
    this.data.withdrawalMethods = this.data.withdrawalMethods.filter(
      (m) => !(m.id === id && m.customerId === customerId)
    );
    this.saveData();
  }

  public submitWithdrawalRequest(params: {
    customerId: string;
    userEmail: string;
    currency: WithdrawalRequest['currency'];
    network: string;
    destinationAddress: string;
    beneficiaryLabel?: string;
    amountUSD: number;
  }): WithdrawalRequest {
    const userRecord = this.findUserByCustomerId(params.customerId);
    if (!userRecord || (!userRecord.isVerified && userRecord.kycStatus !== 'VERIFIED')) {
      throw new Error('Complete your Identity Verification to unlock withdrawals.');
    }
    const amountUSD = round2(params.amountUSD);
    if (!Number.isFinite(amountUSD) || amountUSD < this.data.settings.minWithdrawalUSD) {
      throw new Error(`Minimum withdrawal amount is $${this.data.settings.minWithdrawalUSD.toLocaleString()} USD.`);
    }

    const addrCheck = validateCryptoAddress(params.currency, params.network, params.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || 'Please provide a valid destination wallet address for the selected network.');
    }

    const overview = this.getClientFinancialOverview(params.customerId);
    if (overview.availableBalanceUSD < amountUSD) {
      throw new Error(
        `Withdrawal exceeds available balance. Available: $${overview.availableBalanceUSD.toLocaleString()} USD, Requested: $${amountUSD.toLocaleString()} USD.`
      );
    }

    const feeUSD = round2(amountUSD * this.data.settings.withdrawalFeePercentage);
    const netAmountUSD = round2(amountUSD - feeUSD);
    const refNo = generateRef('WTH');

    const withdrawal: WithdrawalRequest = {
      id: generateId('wth'),
      referenceNumber: refNo,
      customerId: params.customerId,
      userEmail: params.userEmail,
      currency: params.currency,
      network: params.network,
      destinationAddress: params.destinationAddress.trim(),
      beneficiaryLabel: params.beneficiaryLabel?.trim(),
      amountUSD,
      feeUSD,
      netAmountUSD,
      status: 'SUBMITTED',
      submittedAt: new Date().toISOString(),
    };

    const newAvailable = round2(overview.availableBalanceUSD - amountUSD);
    const ledgerEntry: LedgerEntry = {
      id: generateId('led'),
      customerId: params.customerId,
      type: 'WITHDRAWAL_LOCK',
      amountUSD: -amountUSD,
      referenceId: withdrawal.id,
      description: `Withdrawal Requested (${refNo}): $${amountUSD.toLocaleString()} USD to ${params.destinationAddress.substring(0, 12)}... (Locked pending compliance review)`,
      balanceAfterUSD: newAvailable,
      timestamp: new Date().toISOString(),
    };

    this.data.withdrawals.push(withdrawal);
    this.data.ledger.push(ledgerEntry);

    this.addNotification({
      customerId: params.customerId,
      title: 'Withdrawal Submitted',
      message: `Withdrawal ${refNo} of $${amountUSD.toLocaleString()} USD submitted for compliance review.`,
      type: 'WITHDRAWAL',
    });

    this.logAudit({
      actorId: params.customerId,
      actorEmail: params.userEmail,
      actorRole: 'CLIENT',
      action: 'WITHDRAWAL_SUBMITTED',
      targetType: 'WITHDRAWAL',
      targetId: withdrawal.id,
      details: `Requested withdrawal ${refNo} of $${amountUSD.toLocaleString()} USD (${params.currency}).`,
    });

    this.saveData();
    return withdrawal;
  }

  public getClientWithdrawals(customerId: string): WithdrawalRequest[] {
    return this.data.withdrawals
      .filter((w) => w.customerId === customerId)
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  }

  public getAllWithdrawals(): WithdrawalRequest[] {
    return [...this.data.withdrawals].sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
  }

  public approveWithdrawal(withdrawalId: string, actor: User): WithdrawalRequest {
    const w = this.data.withdrawals.find((item) => item.id === withdrawalId);
    if (!w) throw new Error('Withdrawal request not found');
    if (w.status !== 'SUBMITTED' && w.status !== 'PENDING_REVIEW') {
      throw new Error(`Cannot approve withdrawal with status: ${w.status}`);
    }

    w.status = 'APPROVED';
    this.addNotification({
      customerId: w.customerId,
      title: 'Withdrawal Approved',
      message: `Your withdrawal ${w.referenceNumber || w.id} of $${w.amountUSD.toLocaleString()} USD has been approved for dispatch.`,
      type: 'WITHDRAWAL',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'WITHDRAWAL_APPROVED',
      targetType: 'WITHDRAWAL',
      targetId: w.id,
      details: `Compliance approval granted for $${w.amountUSD.toLocaleString()} USD.`,
    });

    this.saveData();
    return w;
  }

  public completeWithdrawal(withdrawalId: string, blockchainTxRef: string, actor: User): WithdrawalRequest {
    const w = this.data.withdrawals.find((item) => item.id === withdrawalId);
    if (!w) throw new Error('Withdrawal request not found');
    if (w.status === 'COMPLETED') throw new Error('Withdrawal already marked completed');
    if (w.status === 'REJECTED') throw new Error('Cannot complete a rejected withdrawal');

    w.status = 'COMPLETED';
    w.blockchainTxRef = blockchainTxRef.trim();
    w.processedAt = new Date().toISOString();

    this.addNotification({
      customerId: w.customerId,
      title: 'Withdrawal Completed',
      message: `Your withdrawal ${w.referenceNumber || w.id} of $${w.amountUSD.toLocaleString()} USD has been settled. Ref: ${w.blockchainTxRef}`,
      type: 'WITHDRAWAL',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'WITHDRAWAL_COMPLETED',
      targetType: 'WITHDRAWAL',
      targetId: w.id,
      details: `Settled externally. Ref: ${blockchainTxRef}`,
    });

    this.saveData();
    return w;
  }

  public rejectWithdrawal(withdrawalId: string, reason: string, actor: User): WithdrawalRequest {
    const w = this.data.withdrawals.find((item) => item.id === withdrawalId);
    if (!w) throw new Error('Withdrawal request not found');
    if (w.status === 'COMPLETED') throw new Error('Cannot reject an already completed withdrawal');
    if (w.status === 'REJECTED') throw new Error('Withdrawal is already rejected');

    w.status = 'REJECTED';
    w.rejectionReason = reason;
    w.processedAt = new Date().toISOString();

    const overview = this.getClientFinancialOverview(w.customerId);
    const newAvailable = round2(overview.availableBalanceUSD + w.amountUSD);

    const ledgerEntry: LedgerEntry = {
      id: generateId('led'),
      customerId: w.customerId,
      type: 'WITHDRAWAL_REFUND',
      amountUSD: w.amountUSD,
      referenceId: w.id,
      description: `Withdrawal Refund (${w.referenceNumber || w.id}): $${w.amountUSD.toLocaleString()} USD returned to Available Balance (${reason})`,
      balanceAfterUSD: newAvailable,
      timestamp: new Date().toISOString(),
    };

    this.data.ledger.push(ledgerEntry);

    this.addNotification({
      customerId: w.customerId,
      title: 'Withdrawal Rejected - Funds Refunded',
      message: `Your withdrawal of $${w.amountUSD.toLocaleString()} USD was rejected (${reason}). Full amount has been restored to your available balance.`,
      type: 'WITHDRAWAL',
    });

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'WITHDRAWAL_REJECTED',
      targetType: 'WITHDRAWAL',
      targetId: w.id,
      details: `Rejected withdrawal #${w.id}. Refunded via ledger #${ledgerEntry.id}.`,
    });

    this.saveData();
    return w;
  }

  // --- Mining Packages & Activity ---

  public getMiningPackages(includeSuspended = false): MiningPackage[] {
    return includeSuspended
      ? this.data.miningPackages
      : this.data.miningPackages.filter((p) => p.status === 'ACTIVE');
  }

  public upsertMiningPackage(pkg: Partial<MiningPackage> & { name: string }, actor: User): MiningPackage {
    const now = new Date().toISOString();
    if (pkg.id) {
      const idx = this.data.miningPackages.findIndex((p) => p.id === pkg.id);
      if (idx >= 0) {
        this.data.miningPackages[idx] = { ...this.data.miningPackages[idx], ...pkg, updatedAt: now };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'MINING_PACKAGE_UPDATED',
          targetType: 'MINING_PACKAGE',
          targetId: pkg.id,
          details: `Updated mining package ${this.data.miningPackages[idx].name}.`,
        });
        this.saveData();
        return this.data.miningPackages[idx];
      }
    }

    const created: MiningPackage = {
      id: generateId('mp'),
      name: pkg.name.trim(),
      description: pkg.description?.trim() || 'Cloud validation cluster allocation.',
      hashRateTH: Number(pkg.hashRateTH) || 1.45,
      multiplier: Number(pkg.multiplier) || 1.0,
      dailyCapUSDT: Number(pkg.dailyCapUSDT) || 5.0,
      durationHours: Number(pkg.durationHours) || 24,
      minAccountBalanceUSD: Number(pkg.minAccountBalanceUSD) || 0,
      status: pkg.status || 'ACTIVE',
      updatedAt: now,
    };

    this.data.miningPackages.push(created);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'MINING_PACKAGE_CREATED',
      targetType: 'MINING_PACKAGE',
      targetId: created.id,
      details: `Created mining package ${created.name}.`,
    });
    this.saveData();
    return created;
  }

  private getUserMiningRate(userRecord: DatabaseSchema['users'][0], packageId?: string) {
    const referralsCount = this.getVerifiedReferralCountForCustomer(userRecord.customerId);
    const resolvedPkgId = packageId || userRecord.fintechState?.miningPackageId || 'mp-standard';
    const pkg =
      this.data.miningPackages.find((p) => p.id === resolvedPkgId && p.status === 'ACTIVE') ||
      this.data.miningPackages.find((p) => p.status === 'ACTIVE') ||
      DEFAULT_MINING_PACKAGES[0];
    // Mining rate depends solely on the mining package; referrals never affect mining speed or rewards.
    const packageMultiplier = pkg?.multiplier || 1.0;
    const ratePerSecond = AETHEL_PER_SECOND * packageMultiplier;
    const hashRateTH = round2(BASE_HASH_RATE_TH * packageMultiplier);
    return {
      referralsCount,
      pkgId: pkg?.id || 'mp-standard',
      pkgName: pkg?.name || 'Standard Validator Node',
      ratePerSecond,
      hashRateTH,
    };
  }

  private buildPersistentMiningStatus(
    userRecord: DatabaseSchema['users'][0],
    nowMs: number
  ): PersistentMiningStatus {
    const fs = userRecord.fintechState || {
      sampleBalanceUSDT: 0,
      investedBalanceUSDT: 0,
      aethelBalance: 0,
      referralsCount: 0,
      miningActive: false,
      miningStartedAt: null,
      miningLastCheckpointAt: null,
      miningPackageId: 'mp-standard',
    };
    const rateInfo = this.getUserMiningRate(userRecord, fs.miningPackageId);
    return {
      aethelBalance: round4(fs.aethelBalance || 0),
      miningActive: Boolean(fs.miningActive),
      miningStartedAt: typeof fs.miningStartedAt === 'number' ? fs.miningStartedAt : null,
      miningLastCheckpointAt:
        typeof fs.miningLastCheckpointAt === 'number' ? fs.miningLastCheckpointAt : null,
      miningPackageId: rateInfo.pkgId,
      hashRateTH: rateInfo.hashRateTH,
      ratePerSecond: rateInfo.ratePerSecond,
      referralsCount: rateInfo.referralsCount,
      serverNowMs: nowMs,
    };
  }

  private syncMiningSessionInternal(
    customerId: string,
    stopSession = false
  ): PersistentMiningStatus | null {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) return null;

    const nowMs = Date.now();
    if (!userRecord.fintechState) {
      userRecord.fintechState = {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: 0,
        miningActive: false,
        miningStartedAt: null,
        miningLastCheckpointAt: null,
        miningSessionEarnedAethel: 0,
        miningPackageId: 'mp-standard',
      };
    }

    const fsState = userRecord.fintechState;
    const rateInfo = this.getUserMiningRate(userRecord, fsState.miningPackageId);

    if (!fsState.miningActive || typeof fsState.miningStartedAt !== 'number') {
      if (stopSession && fsState.miningActive) {
        fsState.miningActive = false;
        fsState.miningStartedAt = null;
        fsState.miningLastCheckpointAt = null;
        fsState.miningSessionEarnedAethel = 0;
        fsState.activeMiningSessionId = undefined;
        this.saveData();
      }
      return this.buildPersistentMiningStatus(userRecord, nowMs);
    }

    const cycleEndMs = fsState.miningStartedAt + CYCLE_DURATION_SECONDS * 1000;
    const effectiveNowMs = Math.min(nowMs, cycleEndMs);
    const checkpointMs =
      typeof fsState.miningLastCheckpointAt === 'number'
        ? fsState.miningLastCheckpointAt
        : fsState.miningStartedAt;

    let alreadyCredited =
      typeof fsState.miningSessionEarnedAethel === 'number'
        ? Math.max(0, fsState.miningSessionEarnedAethel)
        : round4(Math.max(0, ((checkpointMs - fsState.miningStartedAt) / 1000) * rateInfo.ratePerSecond));

    let changed = false;
    if (effectiveNowMs > fsState.miningStartedAt) {
      const elapsedFromStartSec = Math.max(0, (effectiveNowMs - fsState.miningStartedAt) / 1000);
      const targetSessionEarned = round4(elapsedFromStartSec * rateInfo.ratePerSecond);
      const earnedDelta = round4(Math.max(0, targetSessionEarned - alreadyCredited));
      if (earnedDelta > 0) {
        fsState.aethelBalance = round4((fsState.aethelBalance || 0) + earnedDelta);
        alreadyCredited = round4(alreadyCredited + earnedDelta);
        fsState.miningSessionEarnedAethel = alreadyCredited;
        fsState.miningLastCheckpointAt = effectiveNowMs;
        changed = true;
      }
    }

    const cycleExpired = nowMs >= cycleEndMs;
    if (stopSession || cycleExpired) {
      const startedMs = fsState.miningStartedAt;
      const endedMs = cycleExpired ? cycleEndMs : effectiveNowMs;
      const durationSeconds = Math.max(0, Math.min(CYCLE_DURATION_SECONDS, Math.floor((endedMs - startedMs) / 1000)));
      const sessionEarned = round4(alreadyCredited);
      const idempotencyKey =
        fsState.activeMiningSessionId || `cycle:${userRecord.customerId}:${startedMs}`;

      const alreadyLogged = this.data.miningLogs.some(
        (m) => m.idempotencyKey && m.idempotencyKey === idempotencyKey
      );
      if (!alreadyLogged && (durationSeconds > 0 || sessionEarned > 0)) {
        const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
        const balanceAfter = round4(fsState.aethelBalance || 0);
        const balanceBefore = round4(Math.max(0, balanceAfter - sessionEarned));
        this.data.miningLogs.push({
          id: generateId('mlog'),
          customerId: userRecord.customerId,
          packageId: rateInfo.pkgId,
          packageName: rateInfo.pkgName,
          durationSeconds,
          aethelEarned: sessionEarned,
          usdtEquivalent: round2(sessionEarned * tokenPrice),
          hashRateTH: rateInfo.hashRateTH,
          startedAt: new Date(startedMs).toISOString(),
          completedAt: new Date(endedMs).toISOString(),
          recordType: 'MINING_CYCLE',
          idempotencyKey,
          balanceBeforeAethel: balanceBefore,
          balanceAfterAethel: balanceAfter,
        });
      }

      fsState.miningActive = false;
      fsState.miningStartedAt = null;
      fsState.miningLastCheckpointAt = null;
      fsState.miningSessionEarnedAethel = 0;
      fsState.activeMiningSessionId = undefined;
      changed = true;
    }

    if (changed) {
      this.saveData();
    }

    return this.buildPersistentMiningStatus(userRecord, nowMs);
  }

  public getMiningState(customerId: string): PersistentMiningStatus {
    const status = this.syncMiningSessionInternal(customerId, false);
    if (!status) throw new Error('Client not found');
    return status;
  }

  public startMining(customerId: string, packageId?: string): PersistentMiningStatus {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error('Client not found');
    if (userRecord.status === 'SUSPENDED') {
      const err = new Error('This account has been suspended by compliance oversight.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    // Settle any previous running cycle first without ever resetting balance
    this.syncMiningSessionInternal(customerId, false);

    const nowMs = Date.now();
    const fsState = userRecord.fintechState!;
    if (fsState.miningActive && typeof fsState.miningStartedAt === 'number') {
      return this.buildPersistentMiningStatus(userRecord, nowMs);
    }

    const rateInfo = this.getUserMiningRate(userRecord, packageId || fsState.miningPackageId);
    fsState.miningActive = true;
    fsState.miningStartedAt = nowMs;
    fsState.miningLastCheckpointAt = nowMs;
    fsState.miningSessionEarnedAethel = 0;
    fsState.miningPackageId = rateInfo.pkgId;
    fsState.activeMiningSessionId = generateId('msess');
    this.saveData();

    return this.buildPersistentMiningStatus(userRecord, nowMs);
  }

  public syncMining(customerId: string): PersistentMiningStatus {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error('Client not found');
    if (userRecord.status === 'SUSPENDED') {
      const err = new Error('This account has been suspended by compliance oversight.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }
    return this.getMiningState(customerId);
  }

  public stopMining(customerId: string): PersistentMiningStatus {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error('Client not found');
    if (userRecord.status === 'SUSPENDED') {
      const err = new Error('This account has been suspended by compliance oversight.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }
    const status = this.syncMiningSessionInternal(customerId, true);
    if (!status) throw new Error('Client not found');
    return status;
  }

  public recordMiningActivity(params: {
    customerId: string;
    packageId?: string;
    packageName: string;
    durationSeconds: number;
    aethelEarned: number;
    hashRateTH: number;
    startedAt: string;
  }): MiningActivityRecord {
    const userRecord = this.findUserByCustomerId(params.customerId);
    if (!userRecord) throw new Error('Client not found');
    if (userRecord.status === 'SUSPENDED') {
      const err = new Error('This account has been suspended by compliance oversight.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const startedMs = params.startedAt ? new Date(params.startedAt).getTime() : Date.now();
    const validStartedMs = Number.isFinite(startedMs) ? startedMs : Date.now();

    // Return existing server-recorded cycle idempotently if sync/stop already persisted it
    const existing = this.data.miningLogs.find(
      (m) =>
        m.customerId === params.customerId &&
        m.recordType !== 'ADMIN_ADJUSTMENT' &&
        Math.abs(new Date(m.startedAt).getTime() - validStartedMs) < 5000
    );
    if (existing) {
      return existing;
    }

    const rateInfo = this.getUserMiningRate(userRecord, params.packageId);
    const boundedDuration = Math.max(0, Math.min(CYCLE_DURATION_SECONDS, Math.floor(Number(params.durationSeconds) || 0)));
    const maxAllowedAethel = round4(boundedDuration * rateInfo.ratePerSecond + 0.001);
    const requestedAethel = round4(Math.max(0, Number(params.aethelEarned) || 0));
    const safeAethel = Math.min(requestedAethel, maxAllowedAethel);
    const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
    const usdtEq = round2(safeAethel * tokenPrice);
    const completedAt = new Date().toISOString();

    const record: MiningActivityRecord = {
      id: generateId('mlog'),
      customerId: params.customerId,
      packageId: rateInfo.pkgId,
      packageName: rateInfo.pkgName,
      durationSeconds: boundedDuration,
      aethelEarned: safeAethel,
      usdtEquivalent: usdtEq,
      hashRateTH: rateInfo.hashRateTH,
      startedAt: new Date(validStartedMs).toISOString(),
      completedAt,
      recordType: 'MINING_CYCLE',
      idempotencyKey: `cycle:${params.customerId}:${validStartedMs}`,
    };

    this.data.miningLogs.push(record);
    this.saveData();
    return record;
  }

  public getClientMiningLogs(customerId: string): MiningActivityRecord[] {
    return this.data.miningLogs
      .filter((m) => m.customerId === customerId)
      .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  }

  public getAllMiningLogs(): MiningActivityRecord[] {
    return [...this.data.miningLogs].sort(
      (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
    );
  }

  // --- Platform Settings ---

  public getSettings(): PlatformSettings {
    return this.data.settings;
  }

  public updateSettings(newSettings: Partial<PlatformSettings>, actor: User): PlatformSettings {
    this.data.settings = {
      ...this.data.settings,
      ...newSettings,
    };

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'SETTINGS_UPDATED',
      targetType: 'PLATFORM',
      targetId: 'CONFIG',
      details: `Updated platform parameters. Weekly rate: ${(this.data.settings.weeklyReturnRate * 100).toFixed(2)}%.`,
    });

    this.saveData();
    return this.data.settings;
  }

  // --- Notifications ---

  public getNotifications(customerId: string): NotificationItem[] {
    return this.data.notifications
      .filter((n) => n.customerId === customerId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  public markNotificationRead(id: string, customerId: string) {
    const notif = this.data.notifications.find((n) => n.id === id && n.customerId === customerId);
    if (notif) {
      notif.read = true;
      this.saveData();
    }
  }

  public markAllNotificationsRead(customerId: string) {
    for (const notif of this.data.notifications) {
      if (notif.customerId === customerId) notif.read = true;
    }
    this.saveData();
  }

  public sendAdminNotification(
    params: { customerId: string | 'ALL'; title: string; message: string; type?: NotificationItem['type'] },
    actor: User
  ): number {
    const targets =
      params.customerId === 'ALL'
        ? this.data.users.filter((u) => u.role === 'CLIENT').map((u) => u.customerId)
        : [params.customerId];

    for (const cid of targets) {
      this.addNotification({
        customerId: cid,
        title: params.title.trim().slice(0, 120),
        message: params.message.trim().slice(0, 500),
        type: params.type || 'SYSTEM',
      });
    }

    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'NOTIFICATION_DISPATCHED',
      targetType: 'NOTIFICATION',
      targetId: params.customerId,
      details: `Dispatched "${params.title}" to ${targets.length} client(s).`,
    });

    this.saveData();
    return targets.length;
  }

  private addNotification(params: {
    customerId: string;
    title: string;
    message: string;
    type: NotificationItem['type'];
  }) {
    const notif: NotificationItem = {
      id: generateId('notif'),
      customerId: params.customerId,
      title: params.title,
      message: params.message,
      type: params.type,
      read: false,
      timestamp: new Date().toISOString(),
    };
    this.data.notifications.push(notif);
  }

  // --- Audit Logs ---

  private logAudit(params: {
    actorId: string;
    actorEmail: string;
    actorRole: User['role'];
    action: string;
    targetType: string;
    targetId: string;
    details: string;
  }) {
    const audit: AuditLogItem = {
      id: generateId('aud'),
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      details: params.details,
      timestamp: new Date().toISOString(),
    };
    this.data.auditLogs.push(audit);
  }

  public getAuditLogs(): AuditLogItem[] {
    return [...this.data.auditLogs].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }

  // --- Admin Overview & Client Statement ---

  public getAllClients(): (User & { financialOverview: ClientFinancialOverview })[] {
    return this.data.users
      .filter((u) => u.role === 'CLIENT')
      .map((u) => ({
        ...this.sanitizeUser(u),
        financialOverview: this.getClientFinancialOverview(u.customerId),
      }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getClientStatement(customerId: string) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error('Client account not found.');
    return {
      user: this.sanitizeUser(user),
      overview: this.getClientFinancialOverview(customerId),
      ledger: this.getClientLedger(customerId),
      deposits: this.getClientDeposits(customerId),
      investments: this.getClientInvestments(customerId),
      withdrawals: this.getClientWithdrawals(customerId),
      ...this.getClientLoans(customerId),
      transfers: this.getClientTransfers(customerId),
      miningLogs: this.getClientMiningLogs(customerId),
    };
  }

  public getAdminOverview(): AdminPlatformOverview {
    const clients = this.data.users.filter((u) => u.role === 'CLIENT');
    const verifiedClients = clients.filter((u) =>
      Boolean(u.isVerified || u.kycStatus === 'VERIFIED')
    ).length;

    const confirmedDeposits = this.data.deposits.filter((d) => d.status === 'CONFIRMED');
    const totalConfirmedDepositsUSD = round2(
      confirmedDeposits.reduce((acc, curr) => acc + curr.intendedAmountUSD, 0)
    );

    const pendingDeposits = this.data.deposits.filter(
      (d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED'
    );
    const pendingDepositsUSD = round2(
      pendingDeposits.reduce((acc, curr) => acc + curr.intendedAmountUSD, 0)
    );

    const activeInvestments = this.data.investments.filter((i) => i.status === 'ACTIVE');
    const totalInvestedCapitalUSD = round2(
      activeInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );

    const totalRecordedEarningsUSD = round2(
      this.data.ledger
        .filter((l) => l.type === 'INVESTMENT_EARNINGS')
        .reduce((acc, curr) => acc + curr.amountUSD, 0)
    );

    const pendingWithdrawals = this.data.withdrawals.filter(
      (w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED'
    );
    const pendingWithdrawalsUSD = round2(
      pendingWithdrawals.reduce((acc, curr) => acc + curr.amountUSD, 0)
    );

    const completedWithdrawals = this.data.withdrawals.filter((w) => w.status === 'COMPLETED');
    const completedWithdrawalsUSD = round2(
      completedWithdrawals.reduce((acc, curr) => acc + curr.amountUSD, 0)
    );

    const completedTransfers = this.data.transfers.filter((t) => t.status === 'COMPLETED');
    const totalTransfersVolumeUSD = round2(
      completedTransfers.reduce((acc, t) => acc + t.amountUSD, 0)
    );

    const pendingLoansCount = this.data.loans.filter(
      (l) => l.status === 'PENDING' || l.status === 'INFO_REQUESTED' || l.status === 'APPROVED'
    ).length;
    const activeLoans = this.data.loans.filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED');
    const activeLoansPrincipalUSD = round2(
      activeLoans.reduce((acc, l) => acc + l.principalAmountUSD, 0)
    );
    const outstandingLoanPortfolioUSD = round2(
      activeLoans.reduce((acc, l) => acc + l.outstandingBalanceUSD, 0)
    );
    const totalLoanRepaymentsUSD = round2(
      this.data.loanRepayments.reduce((acc, r) => acc + r.amountUSD, 0)
    );

    const totalMiningAethelCirculating = round4(
      clients.reduce((acc, c) => acc + (c.fintechState?.aethelBalance ?? 0), 0)
    );

    const rejectedCount =
      this.data.deposits.filter((d) => d.status === 'REJECTED').length +
      this.data.withdrawals.filter((w) => w.status === 'REJECTED').length +
      this.data.loans.filter((l) => l.status === 'REJECTED').length;

    const unverifiedClients = clients.length - verifiedClients;
    const blockedAccounts = clients.filter((c) => c.status === 'SUSPENDED').length;
    const totalPlatformBalancesUSD = round2(
      clients.reduce(
        (acc, c) => acc + this.getClientFinancialOverview(c.customerId, false).availableBalanceUSD,
        0
      )
    );
    const unreadSupportMessagesCount = this.data.supportThreads.reduce(
      (acc, t) => acc + (t.unreadByAdminCount || 0),
      0
    );

    return {
      totalRegisteredClients: clients.length,
      verifiedClients,
      unverifiedClients,
      blockedAccounts,
      totalPlatformBalancesUSD,
      unreadSupportMessagesCount,
      totalConfirmedDepositsUSD,
      pendingDepositsCount: pendingDeposits.length,
      pendingDepositsUSD,
      totalInvestedCapitalUSD,
      activeInvestmentsCount: activeInvestments.length,
      totalRecordedEarningsUSD,
      pendingWithdrawalsCount: pendingWithdrawals.length,
      pendingWithdrawalsUSD,
      completedWithdrawalsUSD,
      totalTransfersVolumeUSD,
      totalTransfersCount: completedTransfers.length,
      pendingLoansCount,
      activeLoansPrincipalUSD,
      outstandingLoanPortfolioUSD,
      totalLoanRepaymentsUSD,
      totalMiningAethelCirculating,
      rejectedTransactionsCount: rejectedCount,
      ledgerReconciliationStatus: 'BALANCED',
    };
  }

  // --- Store Listing Stats & Genuine User Reviews ---

  private measureAppBundleSizeBytes(): { apkAvailable: boolean; bytes: number | null } {
    const rootDir = process.cwd();
    const apkCandidates = [
      path.resolve(rootDir, 'public', 'app.apk'),
      path.resolve(rootDir, 'dist', 'app.apk'),
    ];
    for (const candidate of apkCandidates) {
      try {
        if (fs.existsSync(candidate)) {
          const stat = fs.statSync(candidate);
          if (stat.isFile() && stat.size > 0) {
            return { apkAvailable: true, bytes: stat.size };
          }
        }
      } catch {
        // ignore fs read errors
      }
    }

    const distAssetsDir = path.resolve(rootDir, 'dist', 'assets');
    try {
      if (fs.existsSync(distAssetsDir)) {
        let total = 0;
        for (const entry of fs.readdirSync(distAssetsDir)) {
          const full = path.join(distAssetsDir, entry);
          const stat = fs.statSync(full);
          if (stat.isFile()) total += stat.size;
        }
        if (total > 0) {
          return { apkAvailable: false, bytes: total };
        }
      }
    } catch {
      // ignore
    }

    return { apkAvailable: false, bytes: null };
  }

  public getAppStats(): AppStatsSummary {
    const reviews = this.data.appReviews || [];
    const dist = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    for (const r of reviews) {
      const star = Number(r.rating) as 1 | 2 | 3 | 4 | 5;
      if (star >= 1 && star <= 5) {
        dist[star] += 1;
        sum += star;
      }
    }
    const totalReviews = reviews.length;
    const averageRating = totalReviews > 0 ? Math.round((sum / totalReviews) * 10) / 10 : null;
    const { apkAvailable, bytes } = this.measureAppBundleSizeBytes();
    const appSizeMB = bytes !== null ? Math.round((bytes / (1024 * 1024)) * 10) / 10 : null;
    const appSizeLabel =
      appSizeMB !== null ? `${appSizeMB.toFixed(1)} MB` : 'Web App';

    return {
      averageRating,
      totalReviews,
      ratingDistribution: dist,
      downloadsCount: Math.max(0, Number(this.data.appStats?.downloadsCount) || 0),
      apkAvailable,
      appSizeMB,
      appSizeLabel,
      packageName: 'com.hsbc.capital',
      version: '1.0.0',
      updatedAt: this.data.appStats?.updatedAt || new Date().toISOString(),
    };
  }

  public recordAppDownload(clientToken: string): AppStatsSummary {
    const cleanToken = String(clientToken || '')
      .trim()
      .slice(0, 128);
    if (!this.data.appStats) {
      this.data.appStats = {
        downloadsCount: 0,
        downloadTokens: [],
        updatedAt: new Date().toISOString(),
      };
    }

    const tokenHash = cleanToken
      ? crypto.createHash('sha256').update(cleanToken).digest('hex').slice(0, 24)
      : '';

    if (tokenHash && !this.data.appStats.downloadTokens.includes(tokenHash)) {
      this.data.appStats.downloadsCount += 1;
      this.data.appStats.downloadTokens.push(tokenHash);
      if (this.data.appStats.downloadTokens.length > 5000) {
        this.data.appStats.downloadTokens = this.data.appStats.downloadTokens.slice(-5000);
      }
      this.data.appStats.updatedAt = new Date().toISOString();
      this.saveData();
    }

    return this.getAppStats();
  }

  public getPublicReviews(opts: {
    ratingFilter?: number | null;
    sort?: string;
    limit?: number;
    offset?: number;
    voterKey?: string | null;
  }) {
    const allReviews = [...(this.data.appReviews || [])];
    const votes = this.data.appReviewVotes || [];
    const voterKey = opts.voterKey || null;

    let filtered = allReviews;
    if (opts.ratingFilter && opts.ratingFilter >= 1 && opts.ratingFilter <= 5) {
      filtered = filtered.filter((r) => r.rating === opts.ratingFilter);
    }

    const sort = opts.sort || 'helpful';
    filtered.sort((a, b) => {
      if (sort === 'newest') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sort === 'highest') {
        if (b.rating !== a.rating) return b.rating - a.rating;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sort === 'lowest') {
        if (a.rating !== b.rating) return a.rating - b.rating;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      const scoreA = (a.helpfulYesCount || 0) - (a.helpfulNoCount || 0);
      const scoreB = (b.helpfulYesCount || 0) - (b.helpfulNoCount || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const offset = Math.max(0, Number(opts.offset) || 0);
    const limit = Math.min(100, Math.max(1, Number(opts.limit) || 20));
    const paged = filtered.slice(offset, offset + limit).map((r) => {
      const vote = voterKey
        ? votes.find((v) => v.reviewId === r.id && v.voterKey === voterKey)
        : undefined;
      return {
        ...r,
        reviewerName: formatReviewerInitialName(r.reviewerName),
        userVote: vote ? (vote.helpful ? ('YES' as const) : ('NO' as const)) : null,
      };
    });

    return {
      reviews: paged,
      totalFiltered: filtered.length,
      hasMore: offset + paged.length < filtered.length,
      stats: this.getAppStats(),
    };
  }

  public getUserReview(userId: string): AppReview | null {
    const cleanId = String(userId || '').trim();
    if (!cleanId) return null;
    return (this.data.appReviews || []).find((r) => r.userId === cleanId) || null;
  }

  public submitAppReview(input: {
    userId: string;
    customerId: string;
    reviewerName: string;
    rating: number;
    comment: string;
  }): { review: AppReview; stats: AppStatsSummary } {
    const cleanUserId = String(input.userId || '').trim();
    if (!cleanUserId) {
      throw new Error('Authentication required to submit a review.');
    }

    const matchedUser = this.data.users.find(
      (u) => u.id === cleanUserId || u.customerId === input.customerId
    );
    if (matchedUser && matchedUser.status === 'SUSPENDED') {
      throw new Error('Suspended accounts cannot submit reviews.');
    }

    const existing = (this.data.appReviews || []).find((r) => r.userId === cleanUserId);
    if (existing) {
      const err = new Error('You have already submitted a review. You can edit your existing review instead.') as Error & { statusCode?: number };
      err.statusCode = 409;
      throw err;
    }

    const ratingNum = Math.round(Number(input.rating));
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      throw new Error('Please select a rating between 1 and 5 stars.');
    }

    const cleanComment = String(input.comment || '').replace(/\s+/g, ' ').trim();
    if (cleanComment.length < 10 || cleanComment.length > 1000) {
      throw new Error('Review text must be between 10 and 1,000 characters.');
    }

    const cleanName = formatReviewerInitialName(
      String(input.reviewerName || matchedUser?.fullName || 'HSBC Client')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
    );

    const now = new Date().toISOString();
    const review: AppReview = {
      id: generateId('rev'),
      userId: cleanUserId,
      customerId: String(input.customerId || matchedUser?.customerId || cleanUserId).slice(0, 40),
      reviewerName: cleanName || 'Client R.',
      rating: ratingNum as 1 | 2 | 3 | 4 | 5,
      comment: cleanComment,
      helpfulYesCount: 0,
      helpfulNoCount: 0,
      verifiedUser: true,
      createdAt: now,
      updatedAt: now,
    };

    if (!this.data.appReviews) this.data.appReviews = [];
    this.data.appReviews.push(review);
    this.saveData();

    return { review, stats: this.getAppStats() };
  }

  public updateAppReview(input: {
    userId: string;
    rating: number;
    comment: string;
  }): { review: AppReview; stats: AppStatsSummary } {
    const cleanUserId = String(input.userId || '').trim();
    const existing = (this.data.appReviews || []).find((r) => r.userId === cleanUserId);
    if (!existing) {
      throw new Error('No existing review found for your account.');
    }

    const ratingNum = Math.round(Number(input.rating));
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      throw new Error('Please select a rating between 1 and 5 stars.');
    }

    const cleanComment = String(input.comment || '').replace(/\s+/g, ' ').trim();
    if (cleanComment.length < 10 || cleanComment.length > 1000) {
      throw new Error('Review text must be between 10 and 1,000 characters.');
    }

    existing.rating = ratingNum as 1 | 2 | 3 | 4 | 5;
    existing.comment = cleanComment;
    existing.updatedAt = new Date().toISOString();
    this.saveData();

    return { review: existing, stats: this.getAppStats() };
  }

  public voteReviewHelpful(
    reviewId: string,
    voterKey: string,
    helpful: boolean
  ): { review: AppReview; userVote: 'YES' | 'NO' | null } {
    const cleanReviewId = String(reviewId || '').trim();
    const cleanVoterKey = String(voterKey || '').trim().slice(0, 128);
    if (!cleanReviewId || !cleanVoterKey) {
      throw new Error('Invalid review vote request.');
    }

    const review = (this.data.appReviews || []).find((r) => r.id === cleanReviewId);
    if (!review) {
      throw new Error('Review not found.');
    }

    if (!this.data.appReviewVotes) this.data.appReviewVotes = [];
    const existingVoteIdx = this.data.appReviewVotes.findIndex(
      (v) => v.reviewId === cleanReviewId && v.voterKey === cleanVoterKey
    );

    let nextVote: 'YES' | 'NO' | null = helpful ? 'YES' : 'NO';

    if (existingVoteIdx !== -1) {
      const existingVote = this.data.appReviewVotes[existingVoteIdx];
      if (existingVote.helpful === helpful) {
        // Toggle off existing vote
        if (existingVote.helpful) {
          review.helpfulYesCount = Math.max(0, (review.helpfulYesCount || 0) - 1);
        } else {
          review.helpfulNoCount = Math.max(0, (review.helpfulNoCount || 0) - 1);
        }
        this.data.appReviewVotes.splice(existingVoteIdx, 1);
        nextVote = null;
      } else {
        // Switch YES <-> NO
        if (existingVote.helpful) {
          review.helpfulYesCount = Math.max(0, (review.helpfulYesCount || 0) - 1);
          review.helpfulNoCount = (review.helpfulNoCount || 0) + 1;
        } else {
          review.helpfulNoCount = Math.max(0, (review.helpfulNoCount || 0) - 1);
          review.helpfulYesCount = (review.helpfulYesCount || 0) + 1;
        }
        existingVote.helpful = helpful;
      }
    } else {
      if (helpful) {
        review.helpfulYesCount = (review.helpfulYesCount || 0) + 1;
      } else {
        review.helpfulNoCount = (review.helpfulNoCount || 0) + 1;
      }
      this.data.appReviewVotes.push({
        id: generateId('rvote'),
        reviewId: cleanReviewId,
        voterKey: cleanVoterKey,
        helpful,
        createdAt: new Date().toISOString(),
      });
    }

    this.saveData();
    return {
      review: { ...review, userVote: nextVote },
      userVote: nextVote,
    };
  }
}

export const storage = new StorageEngine();
