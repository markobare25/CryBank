export type Role = 'CLIENT' | 'ADMIN';
export type KycStatus = 'UNVERIFIED' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED';
export type KycDocumentType = 'NATIONAL_ID' | 'DRIVING_LICENCE' | 'PASSPORT';

export interface KycVerificationData {
  fullLegalName: string;
  dateOfBirth: string;
  documentNumber: string;
  countryOfResidence: string;
  stateOrCity: string;
  zipCode: string;
  documentType: KycDocumentType;
  frontDocumentName: string;
  backDocumentName: string;
  verifiedAt?: string;
}

export interface User {
  id: string;
  customerId: string; // e.g. CLT-8921
  fullName: string;
  email: string;
  phone: string;
  phoneE164?: string;
  phoneHash?: string;
  country: string;
  role: Role;
  kycStatus: KycStatus;
  isVerified?: boolean;
  kycDetails?: KycVerificationData;
  status: AccountStatus;
  twoFactorEnabled: boolean;
  referralCode?: string;
  ownReferralCode?: string;
  referredBy?: string;
  referredByUserId?: string;
  referredByCustomerId?: string;
  referredByCode?: string;
  referralEarningsUSD?: number;
  balance?: number;
  transactions?: LedgerEntry[];
  investments?: Investment[];
  deposits?: DepositRequest[];
  withdrawals?: WithdrawalRequest[];
  transfers?: InternalTransfer[];
  loans?: LoanApplication[];
  loanRepayments?: LoanRepayment[];
  miningLogs?: MiningActivityRecord[];
  withdrawalMethods?: WithdrawalMethod[];
  notifications?: NotificationItem[];
  fintechState?: {
    sampleBalanceUSDT?: number;
    investedBalanceUSDT?: number;
    aethelBalance?: number;
    referralsCount?: number;
    miningActive?: boolean;
    miningStartedAt?: number | null;
    miningLastCheckpointAt?: number | null;
    miningSessionEarnedAethel?: number;
    miningPackageId?: string;
  };
  createdAt: string;
  updatedAt?: string;
}

export type CryptoCurrency = 'BTC' | 'ETH' | 'USDT' | 'SOL' | 'BNB';

export interface CryptoWallet {
  id: string;
  currency: CryptoCurrency;
  network: string;
  address: string;
  qrCodeNote?: string;
  isActive: boolean;
  minDepositUSD: number;
  requiredConfirmations: number;
  updatedAt: string;
}

export type DepositStatus =
  | 'AWAITING_PAYMENT'
  | 'PENDING_CONFIRMATION'
  | 'UNDER_REVIEW'
  | 'CONFIRMED'
  | 'REJECTED';

export interface DepositRequest {
  id: string;
  referenceNumber?: string;
  customerId: string;
  userEmail: string;
  method?: 'CRYPTO';
  currency: CryptoCurrency;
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
  status: DepositStatus;
  confirmations: number;
  requiredConfirmations: number;
  rejectionReason?: string;
  blockchainVerification?: {
    verified: boolean;
    blockNumber?: number;
    senderAddress?: string;
    actualAmount?: string;
    verifiedAt?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export type InvestmentFrequency = 'WEEKLY' | 'MONTHLY' | 'AT_MATURITY';
export type PlanStatus = 'ACTIVE' | 'SUSPENDED';

export interface InvestmentPlan {
  id: string;
  name: string;
  description: string;
  minInvestmentUSD: number;
  maxInvestmentUSD: number;
  weeklyRate: number; // decimal e.g. 0.02 = 2.0% weekly
  durationOptionsWeeks: number[];
  paymentFrequency: InvestmentFrequency;
  earlyWithdrawalAllowed: boolean;
  earlyWithdrawalPenaltyPercent: number; // e.g. 10 = 10%
  riskDisclosure: string;
  status: PlanStatus;
  updatedAt: string;
}

export type InvestmentStatus = 'ACTIVE' | 'MATURED' | 'EARLY_WITHDRAWN' | 'CANCELLED';

export interface Investment {
  id: string;
  customerId: string;
  planId?: string;
  planName?: string;
  principalAmountUSD: number;
  weeklyRate: number;
  durationWeeks: number;
  paymentFrequency?: InvestmentFrequency;
  earlyWithdrawalAllowed?: boolean;
  earlyWithdrawalPenaltyPercent?: number;
  startDate: string;
  maturityDate: string;
  accumulatedEarningsUSD: number;
  expectedTotalEarningsUSD?: number;
  lastAccrualDate: string;
  nextAccrualDate: string;
  status: InvestmentStatus;
  termsApproved: boolean;
  termsVersion: string;
  closedAt?: string;
  createdAt: string;
}

export type WithdrawalStatus =
  | 'SUBMITTED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'REJECTED';

export interface WithdrawalMethod {
  id: string;
  customerId: string;
  label: string;
  type: 'CRYPTO';
  currency: CryptoCurrency;
  network: string;
  destinationAddress: string;
  isDefault: boolean;
  createdAt: string;
}

export interface WithdrawalRequest {
  id: string;
  referenceNumber?: string;
  customerId: string;
  userEmail: string;
  currency: CryptoCurrency;
  network: string;
  destinationAddress: string;
  beneficiaryLabel?: string;
  amountUSD: number;
  feeUSD: number;
  netAmountUSD: number;
  status: WithdrawalStatus;
  blockchainTxRef?: string;
  rejectionReason?: string;
  submittedAt: string;
  processedAt?: string;
}

export type LoanFrequency = 'MONTHLY' | 'BIWEEKLY';

export type CollateralStatus =
  | 'NOT_REQUIRED'
  | 'AWAITING_PAYMENT'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'RELEASED'
  | 'REJECTED';

export type CollateralMethod = 'BALANCE_PLEDGE' | 'CRYPTO_ESCROW';
export type CollateralAsset = 'USD_BALANCE' | CryptoCurrency;

export interface LoanOffer {
  id: string;
  name: string;
  description: string;
  minLoanUSD: number;
  maxLoanUSD: number;
  monthlyInterestRatePercent: number; // e.g. 1.5 for 1.5% / month
  durationOptionsMonths: number[];
  repaymentFrequency: LoanFrequency;
  eligibilityNote: string;
  requiresKycVerified: boolean;
  requiresCollateral?: boolean;
  collateralSmallPercent?: number; // e.g. 50% for $500-$5,000
  collateralLargePercent?: number; // e.g. 25% for >$5,000
  collateralThresholdUSD?: number; // default 5000
  minRequiredTransactions?: number; // minimum completed account transactions
  minTransactionVolumeUSD?: number; // optional minimum historical volume
  lateRepaymentGraceDays?: number; // e.g. 5 days
  lateRepaymentFeePercent?: number; // e.g. 2% monthly overdue fee
  lateRepaymentTerms?: string;
  approvalCriteria?: string;
  otherConditions?: string;
  status: PlanStatus;
  updatedAt: string;
}

export type LoanStatus =
  | 'PENDING'
  | 'INFO_REQUESTED'
  | 'APPROVED'
  | 'DISBURSED'
  | 'ACTIVE'
  | 'REJECTED'
  | 'REPAID';

export interface LoanScheduleItem {
  installmentNumber: number;
  dueDate: string;
  principalComponentUSD: number;
  interestComponentUSD: number;
  totalPaymentUSD: number;
  remainingBalanceUSD: number;
}

export interface LoanApplication {
  id: string;
  referenceNumber: string;
  customerId: string;
  userEmail: string;
  offerId: string;
  offerName: string;
  principalAmountUSD: number;
  durationMonths: number;
  monthlyInterestRatePercent: number;
  repaymentFrequency: LoanFrequency;
  monthlyRepaymentUSD: number;
  totalInterestPayableUSD: number;
  totalRepaymentUSD: number;
  outstandingBalanceUSD: number;
  totalPaidUSD: number;
  purpose: string;
  additionalInfoRequested?: string;
  clientInfoResponse?: string;
  rejectionReason?: string;
  collateralRequired?: boolean;
  collateralPercent?: number;
  collateralRequiredUSD?: number;
  collateralMethod?: CollateralMethod;
  collateralAsset?: CollateralAsset;
  collateralNetwork?: string;
  collateralWalletAddress?: string;
  collateralTxHash?: string;
  collateralProofNote?: string;
  collateralStatus?: CollateralStatus;
  collateralBalanceLocked?: boolean;
  collateralRejectionReason?: string;
  collateralSubmittedAt?: string;
  collateralVerifiedAt?: string;
  collateralReleasedAt?: string;
  assessedLimitUSD?: number;
  collateralArrangementAccepted?: boolean;
  collateralDepositId?: string;
  status: LoanStatus;
  schedule: LoanScheduleItem[];
  createdAt: string;
  updatedAt: string;
  disbursedAt?: string;
  repaidAt?: string;
}

export interface CollateralDepositPrefill {
  loanId: string;
  loanReferenceNumber: string;
  amountUSD: number;
  currency: CryptoCurrency;
  network?: string;
}

export interface LoanLimitAssessment {
  assessedLimitUSD: number;
  minLoanUSD: number;
  maxLoanUSD: number;
  eligibleForDirectBorrow: boolean;
  hasRequiredHistory: boolean;
  kycOk: boolean;
  completedTransactions: number;
  requiredTransactions: number;
  completedVolumeUSD: number;
  requiredVolumeUSD: number;
  accountAgeDays: number;
  availableBalanceUSD: number;
  activeInvestmentsUSD: number;
  totalDepositsUSD: number;
  totalRepaidUSD: number;
  outstandingLoanBalanceUSD: number;
  breakdown: {
    baseLimitUSD: number;
    activityBonusUSD: number;
    capitalStandingBonusUSD: number;
    repaymentBonusUSD: number;
    kycBonusUSD: number;
    existingDebtDeductionUSD: number;
  };
  factors: string[];
  assessedAt: string;
}

export interface LoanRepayment {
  id: string;
  loanId: string;
  customerId: string;
  amountUSD: number;
  principalPaidUSD: number;
  interestPaidUSD: number;
  remainingBalanceAfterUSD: number;
  referenceNumber: string;
  note?: string;
  createdAt: string;
}

export type TransferStatus = 'COMPLETED' | 'REVERSED' | 'FAILED';

export interface TransferRecipientPreview {
  customerId: string;
  displayName: string;
  email: string;
  status: AccountStatus;
}

export interface InternalTransfer {
  id: string;
  referenceNumber: string;
  senderUserId?: string;
  senderCustomerId: string;
  senderName: string;
  senderEmail: string;
  recipientUserId?: string;
  recipientCustomerId: string;
  recipientName: string;
  recipientEmail: string;
  amountUSD: number;
  feeUSD: number;
  note?: string;
  idempotencyKey: string;
  status: TransferStatus;
  createdAt: string;
}

export interface MiningPackage {
  id: string;
  name: string;
  description: string;
  hashRateTH: number;
  multiplier: number;
  dailyCapUSDT: number;
  durationHours: number;
  minAccountBalanceUSD: number;
  status: PlanStatus;
  updatedAt: string;
}

export interface MiningActivityRecord {
  id: string;
  customerId: string;
  packageId?: string;
  packageName: string;
  durationSeconds: number;
  aethelEarned: number;
  usdtEquivalent: number;
  hashRateTH: number;
  startedAt: string;
  completedAt: string;
  recordType?: 'MINING_CYCLE' | 'ADMIN_ADJUSTMENT';
  referenceNumber?: string;
  description?: string;
  adjustedByEmail?: string;
  idempotencyKey?: string;
  balanceBeforeAethel?: number;
  balanceAfterAethel?: number;
}

export type LedgerTransactionType =
  | 'DEPOSIT_CONFIRMED'
  | 'INVESTMENT_COMMITTED'
  | 'INVESTMENT_EARNINGS'
  | 'INVESTMENT_PRINCIPAL_RELEASE'
  | 'INVESTMENT_EARLY_EXIT'
  | 'WITHDRAWAL_LOCK'
  | 'WITHDRAWAL_PROCESSED'
  | 'WITHDRAWAL_REFUND'
  | 'LOAN_DISBURSED'
  | 'LOAN_REPAYMENT'
  | 'LOAN_COLLATERAL_LOCK'
  | 'LOAN_COLLATERAL_RELEASE'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'MINING_CLAIM'
  | 'REFERRAL_COMMISSION'
  | 'FEE_CHARGED'
  | 'ADMIN_BALANCE_ADJUSTMENT';

export interface LedgerEntry {
  id: string;
  customerId: string;
  type: LedgerTransactionType;
  amountUSD: number; // positive = credit to available balance, negative = debit
  referenceId: string;
  description: string;
  balanceAfterUSD: number;
  timestamp: string;
}

export interface MonthlyActivityPoint {
  month: string;
  depositsUSD: number;
  withdrawalsUSD: number;
  earningsUSD: number;
  transfersNetUSD: number;
}

export interface BalanceHistoryPoint {
  date: string;
  totalBalanceUSD: number;
  availableBalanceUSD: number;
}

export interface InvestmentPerformancePoint {
  date: string;
  investedUSD: number;
  cumulativeEarningsUSD: number;
}

export interface ClientFinancialOverview {
  totalBalanceUSD: number;
  availableBalanceUSD: number;
  totalInvestedUSD: number;
  activeInvestmentsUSD: number;
  completedInvestmentsUSD: number;
  totalEarningsUSD: number;
  miningBalanceAethel: number;
  miningBalanceUSD: number;
  outstandingLoanBalanceUSD: number;
  totalDepositsUSD: number;
  totalWithdrawalsUSD: number;
  totalTransfersInUSD: number;
  totalTransfersOutUSD: number;
  pendingDepositsUSD: number;
  pendingWithdrawalsUSD: number;
  weeklyProjectedEarningsUSD: number;
  monthlyActivity: MonthlyActivityPoint[];
  balanceHistory: BalanceHistoryPoint[];
  investmentPerformance: InvestmentPerformancePoint[];
}

export interface PlatformSettings {
  weeklyReturnRate: number;
  isReturnGuaranteed: boolean;
  minDepositUSD: number;
  minWithdrawalUSD: number;
  withdrawalFeePercentage: number;
  defaultTermDurationWeeks: number;
  defaultLoanMonthlyRatePercent?: number;
  minLoanAmountUSD?: number;
  maxLoanAmountUSD?: number;
  defaultCollateralSmallPercent?: number;
  defaultCollateralLargePercent?: number;
  collateralThresholdUSD?: number;
  minLoanTransactionsRequired?: number;
  minLoanTransactionVolumeUSD?: number;
  loanRequiresKycVerified?: boolean;
  lateRepaymentGraceDays?: number;
  lateRepaymentFeePercent?: number;
  lateRepaymentTerms?: string;
  loanApprovalCriteria?: string;
  internalTransferFeePercent?: number;
  internalTransferDailyLimitUSD?: number;
  miningTokenPriceUSDT?: number;
  bankingNotice?: string;
  legalTermsApproved: boolean;
  legalApprovalDate: string;
  complianceReviewNote: string;
  companyName: string;
  supportEmail: string;
  regulatoryJurisdiction: string;
}

export interface NotificationItem {
  id: string;
  customerId: string;
  title: string;
  message: string;
  type: 'DEPOSIT' | 'INVESTMENT' | 'EARNINGS' | 'WITHDRAWAL' | 'TRANSFER' | 'LOAN' | 'MINING' | 'REFERRAL' | 'SECURITY' | 'SYSTEM';
  read: boolean;
  timestamp: string;
}

export interface AuditLogItem {
  id: string;
  actorId: string;
  actorEmail: string;
  actorRole: Role;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  timestamp: string;
}

export interface AdminPlatformOverview {
  totalRegisteredClients: number;
  verifiedClients: number;
  unverifiedClients?: number;
  blockedAccounts?: number;
  totalPlatformBalancesUSD?: number;
  unreadSupportMessagesCount?: number;
  totalConfirmedDepositsUSD: number;
  pendingDepositsCount: number;
  pendingDepositsUSD: number;
  totalInvestedCapitalUSD: number;
  activeInvestmentsCount: number;
  totalRecordedEarningsUSD: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsUSD: number;
  completedWithdrawalsUSD: number;
  totalTransfersVolumeUSD: number;
  totalTransfersCount: number;
  pendingLoansCount: number;
  activeLoansPrincipalUSD: number;
  outstandingLoanPortfolioUSD: number;
  totalLoanRepaymentsUSD: number;
  totalMiningAethelCirculating: number;
  rejectedTransactionsCount: number;
  ledgerReconciliationStatus: 'BALANCED' | 'DISCREPANCY';
}

export interface SupportThread {
  id: string;
  userId: string;
  customerId: string;
  clientName: string;
  clientEmail: string;
  lastMessagePreview: string;
  lastMessageSenderRole: Role;
  lastMessageAt: string;
  unreadByAdminCount: number;
  unreadByClientCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupportMessage {
  id: string;
  threadId: string;
  userId: string;
  customerId: string;
  senderId: string;
  senderName: string;
  senderRole: Role;
  subject?: string;
  body: string;
  readByAdmin: boolean;
  readByClient: boolean;
  createdAt: string;
}

export interface MiningState {
  isMining: boolean;
  sessionStartedAt: number | null;
  sessionElapsedSeconds: number;
  sessionClosed?: boolean;
  sessionBaseAethel?: number;
  totalMinedAethel: number;
  sessionMinedAethel: number;
  hashRate: number;
  tokenPriceUSDT: number;
  dailyCapUSDT: number;
  activePackageId?: string;
}

export interface PersistentMiningStatus {
  aethelBalance: number;
  miningActive: boolean;
  miningStartedAt: number | null;
  miningLastCheckpointAt: number | null;
  miningPackageId: string;
  hashRateTH: number;
  ratePerSecond: number;
  referralsCount: number;
  serverNowMs: number;
}

export interface AdminAuthStatus {
  passwordConfigured: boolean;
  envConfigured: boolean;
}

export type ReferralVerificationStatus = 'PENDING' | 'VERIFIED';
export type ReferralInvestmentStatus = 'NONE' | 'ACTIVE' | 'MATURED';

export interface ReferralRecord {
  id: string;
  referrerUserId: string;
  referrerCustomerId: string;
  referrerCode: string;
  refereeUserId: string;
  refereeCustomerId: string;
  refereeName: string;
  refereeIdentifier: string;
  registeredAt: string;
  verificationStatus: ReferralVerificationStatus;
  verifiedAt?: string;
  investmentStatus: ReferralInvestmentStatus;
  totalInvestedUSD: number;
  totalProfitGeneratedUSD: number;
  commissionEarnedUSD: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralCommissionRecord {
  id: string;
  idempotencyKey: string;
  referralId: string;
  referrerUserId: string;
  referrerCustomerId: string;
  refereeUserId: string;
  refereeCustomerId: string;
  investmentId: string;
  profitLedgerId: string;
  profitAmountUSD: number;
  commissionRate: number;
  commissionUSD: number;
  createdAt: string;
}

export interface ReferralSummary {
  referralCode: string;
  verifiedReferralsCount: number;
  totalReferralEarningsUSD: number;
  commissionRate: number;
  referrals: ReferralRecord[];
}

export interface InvitedFriend {
  id: string;
  name: string;
  maskedEmail: string;
  joinedDate: string;
  investedAmountUSDT: number;
  miningActive: boolean;
  commissionEarnedUSDT: number;
  tier: string;
}

export interface ReferralTier {
  level: number;
  name: string;
  minReferrals: number;
  maxReferrals: number | null;
  miningRateMultiplier: number;
  miningRatePercent: number;
  commissionRate: number;
  dailyMiningCapUSDT: number;
  perks: string[];
}

export interface AppReview {
  id: string;
  userId: string;
  customerId: string;
  reviewerName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
  helpfulYesCount: number;
  helpfulNoCount: number;
  verifiedUser: boolean;
  createdAt: string;
  updatedAt: string;
  userVote?: 'YES' | 'NO' | null;
}

export interface AppReviewVote {
  id: string;
  reviewId: string;
  voterKey: string;
  helpful: boolean;
  createdAt: string;
}

export interface AppStatsSummary {
  averageRating: number | null;
  totalReviews: number;
  ratingDistribution: {
    5: number;
    4: number;
    3: number;
    2: number;
    1: number;
  };
  downloadsCount: number;
  apkAvailable: boolean;
  appSizeMB: number | null;
  appSizeLabel: string;
  packageName: string;
  version: string;
  updatedAt: string;
}

