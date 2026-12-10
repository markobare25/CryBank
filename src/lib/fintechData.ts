import type {
  InvitedFriend,
  ReferralTier,
  MiningState,
  InvestmentPlan,
  LoanOffer,
  LoanScheduleItem,
  LoanFrequency,
  LoanLimitAssessment,
  LoanRepayment,
  ClientFinancialOverview,
  MiningPackage,
  PlatformSettings,
  LedgerEntry,
  User,
  CryptoCurrency,
  CryptoWallet,
} from '../types/index.ts';

export interface CryptoChannelConfig {
  id: 'btc' | 'usdt_trc20' | 'eth' | 'sol' | 'bnb';
  currency: CryptoCurrency;
  title: string;
  networkLabel: string;
  subtitleTag: string;
  canonicalNetwork: string;
  networkAliases: string[];
  defaultConfirmations: number;
  warningNetworkName: string;
  addressPlaceholder: string;
}

export const CRYPTO_NETWORK_CHANNELS: CryptoChannelConfig[] = [
  {
    id: 'btc',
    currency: 'BTC',
    title: 'Bitcoin (BTC)',
    networkLabel: 'Bitcoin Network',
    subtitleTag: 'SegWit · Native BTC',
    canonicalNetwork: 'Bitcoin Mainnet (SegWit)',
    networkAliases: ['bitcoin network', 'bitcoin mainnet (segwit)', 'bitcoin', 'btc'],
    defaultConfirmations: 3,
    warningNetworkName: 'Bitcoin via BTC',
    addressPlaceholder: 'bc1q... or 1... / 3...',
  },
  {
    id: 'usdt_trc20',
    currency: 'USDT',
    title: 'USDT (TRC-20)',
    networkLabel: 'TRON Network',
    subtitleTag: 'TRC-20 · Low Fee',
    canonicalNetwork: 'Tron (USDT TRC-20)',
    networkAliases: ['tron network', 'tron (usdt trc-20)', 'trc-20 network', 'trc-20', 'tron'],
    defaultConfirmations: 19,
    warningNetworkName: 'USDT via TRC-20 (TRON)',
    addressPlaceholder: 'T... (34-character TRON address)',
  },
  {
    id: 'eth',
    currency: 'ETH',
    title: 'Ethereum (ERC-20)',
    networkLabel: 'Ethereum Network',
    subtitleTag: 'ERC-20 · Mainnet',
    canonicalNetwork: 'Ethereum (ERC-20)',
    networkAliases: ['ethereum network', 'ethereum (erc-20)', 'erc-20 network', 'erc-20', 'ethereum'],
    defaultConfirmations: 12,
    warningNetworkName: 'Ethereum via ERC-20',
    addressPlaceholder: '0x... (42-character EVM address)',
  },
  {
    id: 'sol',
    currency: 'SOL',
    title: 'Solana (SOL)',
    networkLabel: 'Solana Network',
    subtitleTag: 'SPL · Ultra Fast',
    canonicalNetwork: 'Solana Network',
    networkAliases: ['solana network', 'solana mainnet', 'solana', 'sol'],
    defaultConfirmations: 32,
    warningNetworkName: 'Solana via SOL',
    addressPlaceholder: 'Solana Base58 public address (32–44 chars)',
  },
  {
    id: 'bnb',
    currency: 'BNB',
    title: 'BNB Smart Chain (BEP-20)',
    networkLabel: 'BNB Smart Chain',
    subtitleTag: 'BEP-20 · Low Gas',
    canonicalNetwork: 'BNB Smart Chain (BEP-20)',
    networkAliases: ['bnb smart chain', 'bnb smart chain (bep-20)', 'bep-20', 'bsc'],
    defaultConfirmations: 15,
    warningNetworkName: 'BNB via BEP-20 (BNB Smart Chain)',
    addressPlaceholder: '0x... (42-character BEP-20 address)',
  },
];

export function resolveWalletForChannel(
  channel: CryptoChannelConfig,
  wallets: CryptoWallet[]
): CryptoWallet | undefined {
  const active = wallets.filter((w) => w.isActive);
  if (channel.id === 'btc') {
    return active.find((w) => w.currency === 'BTC');
  }
  if (channel.id === 'usdt_trc20') {
    return active.find(
      (w) =>
        w.currency === 'USDT' &&
        (w.network.toLowerCase().includes('tron') || w.network.toLowerCase().includes('trc'))
    );
  }
  if (channel.id === 'eth') {
    return active.find(
      (w) =>
        w.currency === 'ETH' &&
        (w.network.toLowerCase().includes('eth') || w.network.toLowerCase().includes('erc'))
    ) || active.find((w) => w.currency === 'ETH');
  }
  if (channel.id === 'sol') {
    return active.find((w) => w.currency === 'SOL');
  }
  if (channel.id === 'bnb') {
    return active.find((w) => w.currency === 'BNB');
  }
  return undefined;
}

export function getDefaultConfirmationsForChannel(currency: CryptoCurrency, network = ''): number {
  const net = network.toLowerCase();
  if (currency === 'BTC') return 3;
  if (currency === 'USDT' && (net.includes('trc') || net.includes('tron'))) return 19;
  if (currency === 'SOL') return 32;
  if (currency === 'BNB') return 15;
  return 12;
}

export function validateCryptoAddress(
  currency: CryptoCurrency,
  network: string,
  address: string
): { valid: boolean; reason?: string } {
  const clean = (address || '').trim();
  if (!clean) {
    return { valid: false, reason: 'Enter a destination wallet address.' };
  }
  if (/\s/.test(clean)) {
    return { valid: false, reason: 'Wallet address cannot contain spaces.' };
  }

  const net = (network || '').toLowerCase();

  if (currency === 'BTC') {
    const isBech32 = /^(bc1[ac-hj-np-z02-9]{25,87}|BC1[AC-HJ-NP-Z02-9]{25,87})$/.test(clean);
    const isBase58 = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(clean);
    if (!isBech32 && !isBase58) {
      return {
        valid: false,
        reason: 'Invalid Bitcoin address. Expected a Bitcoin Network address starting with bc1, 1, or 3.',
      };
    }
    return { valid: true };
  }

  if (currency === 'USDT') {
    if (net.includes('erc') || net.includes('eth')) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
        return {
          valid: false,
          reason: 'Invalid Ethereum (ERC-20) USDT address. Expected a 42-character 0x hex address.',
        };
      }
      return { valid: true };
    }
    // TRON TRC-20 default
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid USDT (TRC-20) address. Expected a 34-character TRON Network address starting with T.',
      };
    }
    return { valid: true };
  }

  if (currency === 'ETH') {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid Ethereum (ERC-20) address. Expected a 42-character address starting with 0x.',
      };
    }
    return { valid: true };
  }

  if (currency === 'SOL') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean) || clean.startsWith('0x') || clean.toLowerCase().startsWith('bc1')) {
      return {
        valid: false,
        reason: 'Invalid Solana (SOL) address. Expected a 32–44 character Base58 Solana Network address.',
      };
    }
    return { valid: true };
  }

  if (currency === 'BNB') {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid BNB Smart Chain (BEP-20) address. Expected a 42-character 0x address on BNB Smart Chain.',
      };
    }
    return { valid: true };
  }

  return { valid: false, reason: 'Unsupported cryptocurrency or network.' };
}

export const REFERRAL_INVESTMENT_COMMISSION_RATE = 0.015; // 1.5% of referred client's investment
export const BORROW_MONTHLY_INTEREST_RATE = 0.015; // Default 1.5% monthly rate reference

export const REFERRAL_TIERS: ReferralTier[] = [
  {
    level: 0,
    name: 'Starter Tier',
    minReferrals: 0,
    maxReferrals: 0,
    miningRateMultiplier: 1.0,
    miningRatePercent: 100,
    commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
    dailyMiningCapUSDT: 5.0,
    perks: [
      'Standard 100% computational mining rate (0.045 HSBC/sec)',
      'Bronze unlocks at 10 referrals',
      '1.5% commission on referred client investments',
    ],
  },
  {
    level: 1,
    name: 'Bronze Tier',
    minReferrals: 10,
    maxReferrals: 99,
    miningRateMultiplier: 1.5,
    miningRatePercent: 150,
    commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
    dailyMiningCapUSDT: 25.0,
    perks: [
      '150% mining rate (+50% boost) at 10 referrals',
      '25 USDT/day mining cap',
      '1.5% commission on referred client investments',
    ],
  },
  {
    level: 2,
    name: 'Silver Tier',
    minReferrals: 100,
    maxReferrals: 249,
    miningRateMultiplier: 2.25,
    miningRatePercent: 225,
    commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
    dailyMiningCapUSDT: 100.0,
    perks: [
      '225% mining rate (+125% boost) at 100 referrals',
      '100 USDT/day mining cap',
      '1.5% commission on referred client investments',
    ],
  },
  {
    level: 3,
    name: 'Gold Tier',
    minReferrals: 250,
    maxReferrals: 499,
    miningRateMultiplier: 3.5,
    miningRatePercent: 350,
    commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
    dailyMiningCapUSDT: 250.0,
    perks: [
      '350% mining rate (+250% boost) at 250 referrals',
      '250 USDT/day mining cap',
      '1.5% commission on referred client investments',
    ],
  },
  {
    level: 4,
    name: 'Platinum Tier',
    minReferrals: 500,
    maxReferrals: null,
    miningRateMultiplier: 5.0,
    miningRatePercent: 500,
    commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
    dailyMiningCapUSDT: 500.0,
    perks: [
      '500% mining rate (+400% boost) at 500 referrals',
      '500 USDT/day mining cap',
      '1.5% commission on referred client investments',
    ],
  },
];

export function getReferralTierForCount(referralsCount: number): ReferralTier {
  const count = Math.max(0, Math.floor(referralsCount) || 0);
  if (count >= 500) return REFERRAL_TIERS[4];
  if (count >= 250) return REFERRAL_TIERS[3];
  if (count >= 100) return REFERRAL_TIERS[2];
  if (count >= 10) return REFERRAL_TIERS[1];
  return REFERRAL_TIERS[0];
}

export function getNextReferralTier(referralsCount: number): ReferralTier | null {
  const current = getReferralTierForCount(referralsCount);
  const nextIndex = REFERRAL_TIERS.findIndex((t) => t.level === current.level) + 1;
  return nextIndex < REFERRAL_TIERS.length ? REFERRAL_TIERS[nextIndex] : null;
}

export const INITIAL_INVITED_FRIENDS: InvitedFriend[] = [
  {
    id: 'ref-01',
    name: 'Elena Rostova',
    maskedEmail: 'e.ro***@zurich.ch',
    joinedDate: '2026-10-14',
    investedAmountUSDT: 5000.0,
    miningActive: true,
    commissionEarnedUSDT: 75.0,
    tier: 'Gold',
  },
  {
    id: 'ref-02',
    name: 'Liam Chen',
    maskedEmail: 'l.ch***@singapore.sg',
    joinedDate: '2026-10-18',
    investedAmountUSDT: 3200.0,
    miningActive: true,
    commissionEarnedUSDT: 48.0,
    tier: 'Silver',
  },
  {
    id: 'ref-03',
    name: 'Tariq Al-Mansoor',
    maskedEmail: 't.al***@dubai.ae',
    joinedDate: '2026-10-22',
    investedAmountUSDT: 8000.0,
    miningActive: true,
    commissionEarnedUSDT: 120.0,
    tier: 'Gold',
  },
  {
    id: 'ref-04',
    name: 'Chloe Dubois',
    maskedEmail: 'c.du***@paris.fr',
    joinedDate: '2026-10-27',
    investedAmountUSDT: 2000.0,
    miningActive: false,
    commissionEarnedUSDT: 30.0,
    tier: 'Bronze',
  },
  {
    id: 'ref-05',
    name: 'Kevin Patel',
    maskedEmail: 'k.pa***@london.uk',
    joinedDate: '2026-11-01',
    investedAmountUSDT: 1500.0,
    miningActive: true,
    commissionEarnedUSDT: 22.5,
    tier: 'Bronze',
  },
];

export const DEFAULT_INVESTMENT_PLANS: InvestmentPlan[] = [
  {
    id: 'plan-treasury-flex',
    name: 'Treasury Liquidity Reserve',
    description: 'Short-horizon capital allocation backed by institutional stablecoin market-neutral liquidity.',
    minInvestmentUSD: 100,
    maxInvestmentUSD: 25000,
    weeklyRate: 0.0125,
    durationOptionsWeeks: [4, 8, 12],
    paymentFrequency: 'WEEKLY',
    earlyWithdrawalAllowed: true,
    earlyWithdrawalPenaltyPercent: 5,
    riskDisclosure: 'Variable target rate subject to platform liquidity and market conditions. Projected figures are non-guaranteed.',
    status: 'ACTIVE',
    updatedAt: '2026-09-15T00:00:00.000Z',
  },
  {
    id: 'plan-institutional-yield',
    name: 'HSBC Core Yield Term',
    description: 'Flagship quantitative fixed-term allocation with audited weekly distributions credited to available balance.',
    minInvestmentUSD: 500,
    maxInvestmentUSD: 100000,
    weeklyRate: 0.02,
    durationOptionsWeeks: [12, 24, 36],
    paymentFrequency: 'WEEKLY',
    earlyWithdrawalAllowed: true,
    earlyWithdrawalPenaltyPercent: 10,
    riskDisclosure: 'Returns are calculated on eligible principal at the administrator-configured rate. Early redemption incurs the stated penalty on principal.',
    status: 'ACTIVE',
    updatedAt: '2026-09-15T00:00:00.000Z',
  },
  {
    id: 'plan-private-credit',
    name: 'Private Credit & Infrastructure Note',
    description: 'Longer-duration institutional credit tranche with compounded monthly settlement or maturity release.',
    minInvestmentUSD: 2500,
    maxInvestmentUSD: 250000,
    weeklyRate: 0.025,
    durationOptionsWeeks: [24, 36, 52],
    paymentFrequency: 'MONTHLY',
    earlyWithdrawalAllowed: false,
    earlyWithdrawalPenaltyPercent: 15,
    riskDisclosure: 'Capital is committed through maturity. Principal and accrued distributions are released according to term schedule.',
    status: 'ACTIVE',
    updatedAt: '2026-09-15T00:00:00.000Z',
  },
];

export const LOAN_ELIGIBILITY_ERROR =
  'Your account has not yet met the required transaction activity for loan disbursement. You may continue using the platform or review the collateral requirements applicable to your loan.';

export const DEFAULT_MIN_LOAN_USD = 5000;
export const DEFAULT_MAX_LOAN_USD = 800000;
export const DEFAULT_COLLATERAL_THRESHOLD_USD = 5000;
export const DEFAULT_COLLATERAL_SMALL_PERCENT = 50; // <= $5,000
export const DEFAULT_COLLATERAL_LARGE_PERCENT = 25; // > $5,000
export const DEFAULT_MIN_LOAN_TRANSACTIONS = 2;
export const DEFAULT_LATE_REPAYMENT_GRACE_DAYS = 5;
export const DEFAULT_LATE_REPAYMENT_FEE_PERCENT = 2.0;
export const DEFAULT_LATE_REPAYMENT_TERMS =
  '5-day grace period after each due date. Overdue installment balances accrue a 2.0% monthly late fee and may suspend new credit access until settled.';
export const DEFAULT_LOAN_APPROVAL_CRITERIA =
  'Active account standing, required completed transaction history, KYC verification when applicable, and administrator-verified custody collateral.';

export const DEFAULT_LOAN_OFFERS: LoanOffer[] = [
  {
    id: 'loan-flex-credit',
    name: 'Secured Flex Credit',
    description: 'Secured liquidity facility disbursed directly into your available HSBC account balance.',
    minLoanUSD: 5000,
    maxLoanUSD: 250000,
    monthlyInterestRatePercent: 1.5,
    durationOptionsMonths: [3, 6, 12, 18],
    repaymentFrequency: 'MONTHLY',
    eligibilityNote:
      'Requires at least 2 completed account transactions and verifiable refundable collateral held in custody until full repayment.',
    requiresKycVerified: false,
    requiresCollateral: true,
    collateralSmallPercent: 50,
    collateralLargePercent: 25,
    collateralThresholdUSD: 5000,
    minRequiredTransactions: 2,
    minTransactionVolumeUSD: 0,
    lateRepaymentGraceDays: 5,
    lateRepaymentFeePercent: 2.0,
    lateRepaymentTerms:
      '5-day grace period after scheduled due date; 2.0% monthly late fee applies on overdue principal and interest.',
    approvalCriteria:
      'Completed transaction history (min 2 transactions), active account standing, and documented collateral verification.',
    otherConditions:
      'Early repayment permitted at any time with zero prepayment penalty. Funds disburse to available balance upon approval.',
    status: 'ACTIVE',
    updatedAt: '2026-09-15T00:00:00.000Z',
  },
  {
    id: 'loan-portfolio-bridge',
    name: 'Institutional Liquidity Credit',
    description: 'High-limit collateralized credit facility ranging from $5,000 to $800,000 for qualified accounts.',
    minLoanUSD: 5000,
    maxLoanUSD: 800000,
    monthlyInterestRatePercent: 1.15,
    durationOptionsMonths: [6, 12, 18, 24, 36],
    repaymentFrequency: 'MONTHLY',
    eligibilityNote:
      'Requires verified KYC status, completed account transaction history, and verified collateral custody before approval.',
    requiresKycVerified: true,
    requiresCollateral: true,
    collateralSmallPercent: 50,
    collateralLargePercent: 25,
    collateralThresholdUSD: 5000,
    minRequiredTransactions: 2,
    minTransactionVolumeUSD: 0,
    lateRepaymentGraceDays: 5,
    lateRepaymentFeePercent: 1.5,
    lateRepaymentTerms:
      '5-day grace period after due date; 1.5% monthly late fee applies on overdue balances.',
    approvalCriteria:
      'Verified KYC status, completed account transaction history, and administrator-verified custody collateral.',
    otherConditions:
      'Flexible early settlement with zero penalty. Collateral is released in full upon repayment or if declined.',
    status: 'ACTIVE',
    updatedAt: '2026-09-15T00:00:00.000Z',
  },
];

export interface CollateralCalculationResult {
  collateralRequired: boolean;
  collateralPercent: number;
  collateralRequiredUSD: number;
  collateralThresholdUSD: number;
}

export function calculateRequiredCollateral(
  principalUSD: number,
  offer?: Partial<LoanOffer> | null,
  settings?: Partial<PlatformSettings> | null
): CollateralCalculationResult {
  const threshold = Number(offer?.collateralThresholdUSD ?? settings?.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD) || 5000;
  if (offer?.requiresCollateral === false) {
    return {
      collateralRequired: false,
      collateralPercent: 0,
      collateralRequiredUSD: 0,
      collateralThresholdUSD: threshold,
    };
  }
  const smallPct = Number(offer?.collateralSmallPercent ?? settings?.defaultCollateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT);
  const largePct = Number(offer?.collateralLargePercent ?? settings?.defaultCollateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT);
  const cleanPrincipal = Math.max(0, Number(principalUSD) || 0);
  const pct = cleanPrincipal <= threshold ? smallPct : largePct;
  const requiredUSD = Math.round(cleanPrincipal * (pct / 100) * 100) / 100;
  return {
    collateralRequired: pct > 0,
    collateralPercent: pct,
    collateralRequiredUSD: requiredUSD,
    collateralThresholdUSD: threshold,
  };
}

const QUALIFYING_HISTORY_LEDGER_TYPES = new Set([
  'DEPOSIT_CONFIRMED',
  'INVESTMENT_COMMITTED',
  'INVESTMENT_EARNINGS',
  'INVESTMENT_PRINCIPAL_RELEASE',
  'INVESTMENT_EARLY_EXIT',
  'WITHDRAWAL_PROCESSED',
  'LOAN_REPAYMENT',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'MINING_CLAIM',
]);

export interface LoanEligibilityResult {
  eligible: boolean;
  hasRequiredHistory: boolean;
  kycOk: boolean;
  completedTransactions: number;
  requiredTransactions: number;
  completedVolumeUSD: number;
  requiredVolumeUSD: number;
  reason: string | null;
}

export function evaluateLoanEligibility(params: {
  user?: Pick<User, 'kycStatus' | 'status'> | null;
  offer?: Partial<LoanOffer> | null;
  settings?: Partial<PlatformSettings> | null;
  ledger?: Pick<LedgerEntry, 'type' | 'amountUSD'>[];
  extraCompletedCount?: number;
}): LoanEligibilityResult {
  const qualifyingEntries = (params.ledger || []).filter((l) => QUALIFYING_HISTORY_LEDGER_TYPES.has(l.type));
  const completedTransactions = qualifyingEntries.length + Math.max(0, params.extraCompletedCount || 0);
  const completedVolumeUSD = Math.round(
    qualifyingEntries.reduce((sum, e) => sum + Math.abs(Number(e.amountUSD) || 0), 0) * 100
  ) / 100;

  const requiredTransactions = Math.max(
    0,
    Number(params.offer?.minRequiredTransactions ?? params.settings?.minLoanTransactionsRequired ?? DEFAULT_MIN_LOAN_TRANSACTIONS)
  );
  const requiredVolumeUSD = Math.max(
    0,
    Number(params.offer?.minTransactionVolumeUSD ?? params.settings?.minLoanTransactionVolumeUSD ?? 0)
  );

  const hasRequiredHistory =
    completedTransactions >= requiredTransactions && completedVolumeUSD >= requiredVolumeUSD;
  const requiresKyc = Boolean(params.offer?.requiresKycVerified || params.settings?.loanRequiresKycVerified);
  const kycOk = !requiresKyc || params.user?.kycStatus === 'VERIFIED';

  let reason: string | null = null;
  if (!hasRequiredHistory) {
    reason = LOAN_ELIGIBILITY_ERROR;
  } else if (!kycOk) {
    reason = 'This credit facility requires verified KYC status before applying.';
  }

  return {
    eligible: hasRequiredHistory && kycOk,
    hasRequiredHistory,
    kycOk,
    completedTransactions,
    requiredTransactions,
    completedVolumeUSD,
    requiredVolumeUSD,
    reason,
  };
}

export function assessClientLoanLimit(params: {
  user?: Pick<User, 'kycStatus' | 'status' | 'createdAt'> | null;
  offer?: Partial<LoanOffer> | null;
  settings?: Partial<PlatformSettings> | null;
  ledger?: Pick<LedgerEntry, 'type' | 'amountUSD'>[];
  overview?: Partial<
    Pick<
      ClientFinancialOverview,
      | 'availableBalanceUSD'
      | 'activeInvestmentsUSD'
      | 'totalDepositsUSD'
      | 'outstandingLoanBalanceUSD'
      | 'miningBalanceUSD'
    >
  > | null;
  repayments?: Pick<LoanRepayment, 'amountUSD'>[];
}): LoanLimitAssessment {
  const minLoanUSD = Math.max(
    100,
    Number(params.offer?.minLoanUSD ?? params.settings?.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD)
  );
  const effectiveMin = Math.max(minLoanUSD, Number(params.settings?.minLoanAmountUSD ?? minLoanUSD));
  const rawOfferMax = Number(params.offer?.maxLoanUSD ?? params.settings?.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD);
  const rawSettingsMax = Number(params.settings?.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD);
  const maxLoanUSD = Math.max(effectiveMin, Math.min(rawOfferMax, rawSettingsMax));

  const eligibility = evaluateLoanEligibility({
    user: params.user,
    offer: params.offer,
    settings: params.settings,
    ledger: params.ledger,
  });

  const createdMs = params.user?.createdAt ? new Date(params.user.createdAt).getTime() : Date.now();
  const accountAgeDays = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((Date.now() - createdMs) / (24 * 60 * 60 * 1000)))
    : 0;

  const availableBalanceUSD = Math.max(0, Number(params.overview?.availableBalanceUSD ?? 0));
  const activeInvestmentsUSD = Math.max(0, Number(params.overview?.activeInvestmentsUSD ?? 0));
  const totalDepositsUSD = Math.max(0, Number(params.overview?.totalDepositsUSD ?? 0));
  const miningBalanceUSD = Math.max(0, Number(params.overview?.miningBalanceUSD ?? 0));
  const outstandingLoanBalanceUSD = Math.max(0, Number(params.overview?.outstandingLoanBalanceUSD ?? 0));
  const totalRepaidUSD = Math.round(
    (params.repayments || []).reduce((sum, r) => sum + Math.max(0, Number(r.amountUSD) || 0), 0) * 100
  ) / 100;

  if (params.user?.status === 'SUSPENDED') {
    return {
      assessedLimitUSD: 0,
      minLoanUSD: effectiveMin,
      maxLoanUSD,
      eligibleForDirectBorrow: false,
      hasRequiredHistory: eligibility.hasRequiredHistory,
      kycOk: eligibility.kycOk,
      completedTransactions: eligibility.completedTransactions,
      requiredTransactions: eligibility.requiredTransactions,
      completedVolumeUSD: eligibility.completedVolumeUSD,
      requiredVolumeUSD: eligibility.requiredVolumeUSD,
      accountAgeDays,
      availableBalanceUSD,
      activeInvestmentsUSD,
      totalDepositsUSD,
      totalRepaidUSD,
      outstandingLoanBalanceUSD,
      breakdown: {
        baseLimitUSD: 0,
        activityBonusUSD: 0,
        capitalStandingBonusUSD: 0,
        repaymentBonusUSD: 0,
        kycBonusUSD: 0,
        existingDebtDeductionUSD: outstandingLoanBalanceUSD,
      },
      factors: ['Account is currently suspended and ineligible for credit.'],
      assessedAt: new Date().toISOString(),
    };
  }

  const baseLimitUSD = effectiveMin;
  const txScore = Math.min(eligibility.completedTransactions, 25) * 3500;
  const volumeScore = Math.min(250000, Math.round(eligibility.completedVolumeUSD * 0.45));
  const tenureScore = Math.min(365, accountAgeDays) * 100;
  const activityBonusUSD = Math.round(txScore + volumeScore + tenureScore);

  const capitalStandingBonusUSD = Math.min(
    350000,
    Math.round(
      availableBalanceUSD * 2.0 +
        activeInvestmentsUSD * 3.0 +
        totalDepositsUSD * 1.5 +
        miningBalanceUSD * 1.0
    )
  );

  const repaymentBonusUSD = Math.min(100000, Math.round(totalRepaidUSD * 1.5));
  const kycBonusUSD =
    params.user?.kycStatus === 'VERIFIED'
      ? Math.round((maxLoanUSD - effectiveMin) * 0.05)
      : 0;
  const existingDebtDeductionUSD = Math.round(outstandingLoanBalanceUSD);

  const rawLimit =
    baseLimitUSD +
    activityBonusUSD +
    capitalStandingBonusUSD +
    repaymentBonusUSD +
    kycBonusUSD -
    existingDebtDeductionUSD;

  const step = rawLimit >= 20000 ? 1000 : 500;
  const roundedLimit = Math.round(rawLimit / step) * step;
  const assessedLimitUSD = Math.max(effectiveMin, Math.min(maxLoanUSD, roundedLimit));

  const factors: string[] = [
    `Baseline tier limit: $${baseLimitUSD.toLocaleString()}`,
    `Transaction history (${eligibility.completedTransactions} qualifying txs, $${eligibility.completedVolumeUSD.toLocaleString()} volume, ${accountAgeDays}d tenure): +$${activityBonusUSD.toLocaleString()}`,
    `Account capital standing (balance, deposits & active investments): +$${capitalStandingBonusUSD.toLocaleString()}`,
  ];
  if (repaymentBonusUSD > 0) {
    factors.push(`Verified repayment track record: +$${repaymentBonusUSD.toLocaleString()}`);
  }
  if (kycBonusUSD > 0) {
    factors.push(`KYC identity verification standing: +$${kycBonusUSD.toLocaleString()}`);
  }
  if (existingDebtDeductionUSD > 0) {
    factors.push(`Active outstanding loan deduction: -$${existingDebtDeductionUSD.toLocaleString()}`);
  }

  return {
    assessedLimitUSD,
    minLoanUSD: effectiveMin,
    maxLoanUSD,
    eligibleForDirectBorrow: eligibility.eligible,
    hasRequiredHistory: eligibility.hasRequiredHistory,
    kycOk: eligibility.kycOk,
    completedTransactions: eligibility.completedTransactions,
    requiredTransactions: eligibility.requiredTransactions,
    completedVolumeUSD: eligibility.completedVolumeUSD,
    requiredVolumeUSD: eligibility.requiredVolumeUSD,
    accountAgeDays,
    availableBalanceUSD,
    activeInvestmentsUSD,
    totalDepositsUSD,
    totalRepaidUSD,
    outstandingLoanBalanceUSD,
    breakdown: {
      baseLimitUSD,
      activityBonusUSD,
      capitalStandingBonusUSD,
      repaymentBonusUSD,
      kycBonusUSD,
      existingDebtDeductionUSD,
    },
    factors,
    assessedAt: new Date().toISOString(),
  };
}

export const DEFAULT_MINING_PACKAGES: MiningPackage[] = [
  {
    id: 'mp-standard',
    name: 'Standard Validator Node',
    description: 'Baseline cloud computational allocation synced with your referral tier multiplier.',
    hashRateTH: 1.45,
    multiplier: 1.0,
    dailyCapUSDT: 5.0,
    durationHours: 24,
    minAccountBalanceUSD: 0,
    status: 'ACTIVE',
    updatedAt: '2026-09-15T00:00:00.000Z',
  },
  {
    id: 'mp-institutional',
    name: 'Institutional Cluster Node',
    description: 'High-throughput 24h validation cluster for funded client accounts.',
    hashRateTH: 2.9,
    multiplier: 1.5,
    dailyCapUSDT: 25.0,
    durationHours: 24,
    minAccountBalanceUSD: 500,
    status: 'ACTIVE',
    updatedAt: '2026-09-15T00:00:00.000Z',
  },
];

export interface LoanQuoteResult {
  principalUSD: number;
  durationMonths: number;
  monthlyInterestRatePercent: number;
  frequency: LoanFrequency;
  periodicRepaymentUSD: number;
  monthlyRepaymentUSD: number;
  totalInterestPayableUSD: number;
  totalRepaymentUSD: number;
  schedule: LoanScheduleItem[];
}

export function calculateLoanQuote(
  principalUSD: number,
  monthlyInterestRatePercent: number,
  durationMonths: number,
  frequency: LoanFrequency = 'MONTHLY',
  startDate: Date = new Date()
): LoanQuoteResult {
  const principal = Math.max(0, Math.round(principalUSD * 100) / 100);
  const months = Math.max(1, Math.floor(durationMonths));
  const periods = frequency === 'BIWEEKLY' ? months * 2 : months;
  const monthlyRate = Math.max(0, monthlyInterestRatePercent) / 100;
  const periodRate = frequency === 'BIWEEKLY' ? monthlyRate / 2 : monthlyRate;
  const stepDays = frequency === 'BIWEEKLY' ? 14 : 30;

  let periodicPayment = 0;
  if (periodRate === 0) {
    periodicPayment = principal / periods;
  } else {
    const factor = Math.pow(1 + periodRate, periods);
    periodicPayment = (principal * periodRate * factor) / (factor - 1);
  }
  periodicPayment = Math.round(periodicPayment * 100) / 100;

  const schedule: LoanScheduleItem[] = [];
  let remaining = principal;
  let totalInterest = 0;
  let totalPaid = 0;

  for (let i = 1; i <= periods; i++) {
    const interest = Math.round(remaining * periodRate * 100) / 100;
    let principalPart = Math.round((periodicPayment - interest) * 100) / 100;
    let installmentTotal = periodicPayment;

    if (i === periods || principalPart > remaining) {
      principalPart = Math.round(remaining * 100) / 100;
      installmentTotal = Math.round((principalPart + interest) * 100) / 100;
    }

    remaining = Math.max(0, Math.round((remaining - principalPart) * 100) / 100);
    totalInterest = Math.round((totalInterest + interest) * 100) / 100;
    totalPaid = Math.round((totalPaid + installmentTotal) * 100) / 100;

    const due = new Date(startDate.getTime() + i * stepDays * 24 * 60 * 60 * 1000);

    schedule.push({
      installmentNumber: i,
      dueDate: due.toISOString(),
      principalComponentUSD: principalPart,
      interestComponentUSD: interest,
      totalPaymentUSD: installmentTotal,
      remainingBalanceUSD: remaining,
    });
  }

  const monthlyRepaymentUSD =
    frequency === 'BIWEEKLY'
      ? Math.round(periodicPayment * 2 * 100) / 100
      : periodicPayment;

  return {
    principalUSD: principal,
    durationMonths: months,
    monthlyInterestRatePercent,
    frequency,
    periodicRepaymentUSD: periodicPayment,
    monthlyRepaymentUSD,
    totalInterestPayableUSD: totalInterest,
    totalRepaymentUSD: totalPaid,
    schedule,
  };
}

export function calculateInvestmentProjection(
  principalUSD: number,
  weeklyRate: number,
  durationWeeks: number
) {
  const principal = Math.max(0, Number(principalUSD) || 0);
  const rate = Math.max(0, Number(weeklyRate) || 0);
  const weeks = Math.max(1, Math.floor(durationWeeks) || 1);
  const weeklyEarningsUSD = Math.round(principal * rate * 100) / 100;
  const totalProjectedEarningsUSD = Math.round(weeklyEarningsUSD * weeks * 100) / 100;
  const totalProjectedValueUSD = Math.round((principal + totalProjectedEarningsUSD) * 100) / 100;
  return {
    weeklyEarningsUSD,
    totalProjectedEarningsUSD,
    totalProjectedValueUSD,
  };
}

export const TOKEN_PRICE_USDT = 0.056; // 0.056 USDT per HSBC
export const MAX_MINING_SECONDS = 86399; // 23:59:59
export const CYCLE_DURATION_SECONDS = 86400; // 24 Hours -> closes after 23:59:59
export const AETHEL_PER_SECOND = 0.045;
export const BASE_HASH_RATE_TH = 1.45;
export const INVESTMENT_24H_RATE = 0.02;
export const CYCLE_24H_MS = 24 * 60 * 60 * 1000;

export interface InvestmentAccrualRecord {
  id: string;
  cycleNumber: number;
  timestamp: number;
  principalBaseUSDT: number;
  increaseAmountUSDT: number;
  totalInvestedAfterUSDT: number;
}

export function formatMiningTimer(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(MAX_MINING_SECONDS, Math.floor(totalSeconds)));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCountdownTimer(remainingMs: number): string {
  const clampedSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const hrs = Math.floor(clampedSeconds / 3600);
  const mins = Math.floor((clampedSeconds % 3600) / 60);
  const secs = clampedSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface UserFintechState {
  sampleBalanceUSDT: number;
  investedBalanceUSDT: number;
  investmentStartedAt?: number | null;
  investmentLastAccrualAt?: number | null;
  investmentAccruedUSDT?: number;
  investmentCycleCount?: number;
  investmentHistory?: InvestmentAccrualRecord[];
  aethelBalance: number;
  referralsCount: number;
  mining: MiningState;
}

const STORAGE_KEY = 'hsbc_fintech_state_v2';

export const getDefaultFintechState = (): UserFintechState => ({
  sampleBalanceUSDT: 0,
  investedBalanceUSDT: 0,
  investmentStartedAt: null,
  investmentLastAccrualAt: null,
  investmentAccruedUSDT: 0,
  investmentCycleCount: 0,
  investmentHistory: [],
  aethelBalance: 0,
  referralsCount: 0,
  mining: {
    isMining: false,
    sessionStartedAt: null,
    sessionElapsedSeconds: 0,
    sessionClosed: false,
    sessionBaseAethel: 0,
    totalMinedAethel: 0,
    sessionMinedAethel: 0,
    hashRate: BASE_HASH_RATE_TH,
    tokenPriceUSDT: TOKEN_PRICE_USDT,
    dailyCapUSDT: 5.0,
    activePackageId: 'mp-standard',
  },
});

export const getStoredFintechState = (): UserFintechState => {
  if (typeof window === 'undefined') {
    return getDefaultFintechState();
  }
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem('aethelgard_fintech_state_v2') ||
      localStorage.getItem('aethelgard_fintech_state_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      const defaults = getDefaultFintechState();
      return {
        ...defaults,
        sampleBalanceUSDT: typeof parsed.sampleBalanceUSDT === 'number' ? parsed.sampleBalanceUSDT : defaults.sampleBalanceUSDT,
        investedBalanceUSDT: typeof parsed.investedBalanceUSDT === 'number' ? parsed.investedBalanceUSDT : defaults.investedBalanceUSDT,
        investmentStartedAt: parsed.investmentStartedAt ?? null,
        investmentLastAccrualAt: parsed.investmentLastAccrualAt ?? null,
        investmentAccruedUSDT: typeof parsed.investmentAccruedUSDT === 'number' ? parsed.investmentAccruedUSDT : 0,
        investmentCycleCount: typeof parsed.investmentCycleCount === 'number' ? parsed.investmentCycleCount : 0,
        investmentHistory: Array.isArray(parsed.investmentHistory) ? parsed.investmentHistory : [],
        aethelBalance: typeof parsed.aethelBalance === 'number' ? parsed.aethelBalance : defaults.aethelBalance,
        referralsCount: typeof parsed.referralsCount === 'number' ? parsed.referralsCount : defaults.referralsCount,
        mining: {
          ...defaults.mining,
          ...(parsed.mining || {}),
        },
      };
    }
  } catch (e) {
    console.error('Failed reading fintech state from storage:', e);
  }
  return getDefaultFintechState();
};

export const saveFintechState = (state: UserFintechState) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Failed writing fintech state to storage:', e);
  }
};
