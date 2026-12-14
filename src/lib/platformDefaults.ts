import type { CryptoWallet, PlatformSettings } from '../types/index.ts';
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
    'Aethelgard Capital is a crypto banking, investment, lending, and AETHEL promotional mining platform — not a chartered depository bank.',
  legalTermsApproved: true,
  legalApprovalDate: '2026-09-15',
  complianceReviewNote:
    'Legal and financial framework approved by Investment Oversight Committee. Projected returns are non-guaranteed.',
  companyName: 'Aethelgard Capital Management Ltd.',
  supportEmail: 'compliance@aethelgard-capital.com',
  regulatoryJurisdiction: 'Institutional Digital Asset Registry, Entity #AC-8921-EU',
};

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

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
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
