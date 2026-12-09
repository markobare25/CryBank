import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../lib/api.ts';
import {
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
} from '../../lib/fintechData.ts';
import type {
  AdminPlatformOverview,
  PlatformSettings,
  User,
  DepositRequest,
  InvestmentPlan,
  Investment,
  WithdrawalRequest,
  LoanOffer,
  LoanApplication,
  LoanRepayment,
  InternalTransfer,
  MiningPackage,
  MiningActivityRecord,
  LedgerEntry,
  CryptoWallet,
  AuditLogItem,
  ClientFinancialOverview,
  NotificationItem,
} from '../../types/index.ts';
import {
  ShieldCheck,
  RefreshCw,
  Search,
  Download,
  Plus,
  Play,
  X,
  FileText,
  Send,
} from 'lucide-react';

interface AdminDashboardProps {
  onNavigate: (view: string) => void;
}

type AdminTab =
  | 'overview'
  | 'clients'
  | 'deposits'
  | 'withdrawals'
  | 'transfers'
  | 'investments'
  | 'loans'
  | 'mining'
  | 'ledger'
  | 'notifications'
  | 'wallets'
  | 'settings'
  | 'reports'
  | 'audit';

type ClientStatementData = Awaited<ReturnType<typeof api.getClientStatement>>;

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onNavigate }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminPlatformOverview | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [clients, setClients] = useState<(User & { financialOverview: ClientFinancialOverview })[]>([]);
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [investmentPlans, setInvestmentPlans] = useState<InvestmentPlan[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [loanOffers, setLoanOffers] = useState<LoanOffer[]>([]);
  const [loans, setLoans] = useState<LoanApplication[]>([]);
  const [repayments, setRepayments] = useState<LoanRepayment[]>([]);
  const [transfers, setTransfers] = useState<InternalTransfer[]>([]);
  const [miningPackages, setMiningPackages] = useState<MiningPackage[]>([]);
  const [miningLogs, setMiningLogs] = useState<MiningActivityRecord[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [wallets, setWallets] = useState<CryptoWallet[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Search & filters
  const [clientSearch, setClientSearch] = useState('');
  const [depositFilter, setDepositFilter] = useState<string>('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('ALL');

  // Feedback & processing state
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Inline modal states (never use browser prompt/confirm/alert)
  const [statementData, setStatementData] = useState<ClientStatementData | null>(null);
  const [loadingStatement, setLoadingStatement] = useState(false);

  const [rejectModal, setRejectModal] = useState<{
    kind: 'deposit' | 'withdrawal' | 'loan' | 'collateral';
    id: string;
    label: string;
    defaultReason: string;
  } | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');

  const [loanInfoModal, setLoanInfoModal] = useState<{ id: string; refNo: string } | null>(null);
  const [loanInfoQuestion, setLoanInfoQuestion] = useState('');

  const [completeWithdrawalId, setCompleteWithdrawalId] = useState<string | null>(null);
  const [actionTxHash, setActionTxHash] = useState('');

  const [confirmAccrualOpen, setConfirmAccrualOpen] = useState(false);

  // CRUD forms
  const [editingWallet, setEditingWallet] = useState<Partial<CryptoWallet> | null>(null);
  const [editingPlan, setEditingPlan] = useState<{
    id?: string;
    name: string;
    description: string;
    minInvestmentUSD: string;
    maxInvestmentUSD: string;
    weeklyRatePercent: string;
    durationOptionsCsv: string;
    paymentFrequency: InvestmentPlan['paymentFrequency'];
    earlyWithdrawalAllowed: boolean;
    earlyWithdrawalPenaltyPercent: string;
    riskDisclosure: string;
    status: InvestmentPlan['status'];
  } | null>(null);

  const [editingLoanOffer, setEditingLoanOffer] = useState<{
    id?: string;
    name: string;
    description: string;
    minLoanUSD: string;
    maxLoanUSD: string;
    monthlyInterestRatePercent: string;
    durationOptionsCsv: string;
    repaymentFrequency: LoanOffer['repaymentFrequency'];
    eligibilityNote: string;
    requiresKycVerified: boolean;
    requiresCollateral: boolean;
    collateralSmallPercent: string;
    collateralLargePercent: string;
    collateralThresholdUSD: string;
    minRequiredTransactions: string;
    minTransactionVolumeUSD: string;
    lateRepaymentGraceDays: string;
    lateRepaymentFeePercent: string;
    lateRepaymentTerms: string;
    approvalCriteria: string;
    otherConditions: string;
    status: LoanOffer['status'];
  } | null>(null);

  const [editingMiningPkg, setEditingMiningPkg] = useState<Partial<MiningPackage> | null>(null);

  // Notification broadcast state
  const [notifTarget, setNotifTarget] = useState<string>('ALL');
  const [notifType, setNotifType] = useState<NotificationItem['type']>('SYSTEM');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');

  // Platform settings form
  const [settingsForm, setSettingsForm] = useState({
    weeklyReturnRate: '0.02',
    isReturnGuaranteed: false,
    minDepositUSD: '100',
    minWithdrawalUSD: '50',
    withdrawalFeePercentage: '0.01',
    defaultLoanMonthlyRatePercent: '1.5',
    minLoanAmountUSD: String(DEFAULT_MIN_LOAN_USD),
    maxLoanAmountUSD: String(DEFAULT_MAX_LOAN_USD),
    defaultCollateralSmallPercent: String(DEFAULT_COLLATERAL_SMALL_PERCENT),
    defaultCollateralLargePercent: String(DEFAULT_COLLATERAL_LARGE_PERCENT),
    collateralThresholdUSD: String(DEFAULT_COLLATERAL_THRESHOLD_USD),
    minLoanTransactionsRequired: String(DEFAULT_MIN_LOAN_TRANSACTIONS),
    minLoanTransactionVolumeUSD: '0',
    loanRequiresKycVerified: false,
    lateRepaymentGraceDays: String(DEFAULT_LATE_REPAYMENT_GRACE_DAYS),
    lateRepaymentFeePercent: String(DEFAULT_LATE_REPAYMENT_FEE_PERCENT),
    lateRepaymentTerms: DEFAULT_LATE_REPAYMENT_TERMS,
    loanApprovalCriteria: DEFAULT_LOAN_APPROVAL_CRITERIA,
    internalTransferFeePercent: '0',
    internalTransferDailyLimitUSD: '25000',
    miningTokenPriceUSDT: '0.056',
    bankingNotice: '',
    legalTermsApproved: true,
  });

  const notify = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  const loadAdminData = useCallback(async () => {
    try {
      const [
        ovRes,
        clRes,
        depRes,
        planRes,
        invRes,
        withRes,
        loRes,
        loanRes,
        trfRes,
        mpRes,
        mlRes,
        ledRes,
        walRes,
        audRes,
      ] = await Promise.all([
        api.getAdminOverview(),
        api.getClients(),
        api.getAllDeposits(),
        api.getAdminInvestmentPlans(),
        api.getAllInvestments(),
        api.getAllWithdrawals(),
        api.getAdminLoanOffers(),
        api.getAllLoans(),
        api.getAllTransfers(),
        api.getAdminMiningPackages(),
        api.getAllMiningLogs(),
        api.getAllLedger(),
        api.getAllWallets(),
        api.getAuditLogs(),
      ]);

      setOverview(ovRes.overview);
      setSettings(ovRes.settings);
      setSettingsForm({
        weeklyReturnRate: String(ovRes.settings.weeklyReturnRate ?? 0.02),
        isReturnGuaranteed: Boolean(ovRes.settings.isReturnGuaranteed),
        minDepositUSD: String(ovRes.settings.minDepositUSD ?? 100),
        minWithdrawalUSD: String(ovRes.settings.minWithdrawalUSD ?? 50),
        withdrawalFeePercentage: String(ovRes.settings.withdrawalFeePercentage ?? 0.01),
        defaultLoanMonthlyRatePercent: String(ovRes.settings.defaultLoanMonthlyRatePercent ?? 1.5),
        minLoanAmountUSD: String(ovRes.settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD),
        maxLoanAmountUSD: String(ovRes.settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD),
        defaultCollateralSmallPercent: String(ovRes.settings.defaultCollateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT),
        defaultCollateralLargePercent: String(ovRes.settings.defaultCollateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT),
        collateralThresholdUSD: String(ovRes.settings.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD),
        minLoanTransactionsRequired: String(ovRes.settings.minLoanTransactionsRequired ?? DEFAULT_MIN_LOAN_TRANSACTIONS),
        minLoanTransactionVolumeUSD: String(ovRes.settings.minLoanTransactionVolumeUSD ?? 0),
        loanRequiresKycVerified: Boolean(ovRes.settings.loanRequiresKycVerified),
        lateRepaymentGraceDays: String(ovRes.settings.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS),
        lateRepaymentFeePercent: String(ovRes.settings.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT),
        lateRepaymentTerms: ovRes.settings.lateRepaymentTerms || DEFAULT_LATE_REPAYMENT_TERMS,
        loanApprovalCriteria: ovRes.settings.loanApprovalCriteria || DEFAULT_LOAN_APPROVAL_CRITERIA,
        internalTransferFeePercent: String(ovRes.settings.internalTransferFeePercent ?? 0),
        internalTransferDailyLimitUSD: String(ovRes.settings.internalTransferDailyLimitUSD ?? 25000),
        miningTokenPriceUSDT: String(ovRes.settings.miningTokenPriceUSDT ?? 0.056),
        bankingNotice: ovRes.settings.bankingNotice || '',
        legalTermsApproved: Boolean(ovRes.settings.legalTermsApproved),
      });

      setClients(clRes.clients);
      setDeposits(depRes.deposits);
      setInvestmentPlans(planRes.plans);
      setInvestments(invRes.investments);
      setWithdrawals(withRes.withdrawals);
      setLoanOffers(loRes.offers);
      setLoans(loanRes.loans);
      setRepayments(loanRes.repayments);
      setTransfers(trfRes.transfers);
      setMiningPackages(mpRes.packages);
      setMiningLogs(mlRes.logs);
      setLedger(ledRes.ledger);
      setWallets(walRes.wallets);
      setAuditLogs(audRes.auditLogs);
    } catch (err: any) {
      notify(err?.message || 'Failed fetching admin data.', 'error');
    }
  }, []);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const fmtUSD = (val: number) =>
    `$${(Number(val) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const handleOpenStatement = async (customerId: string) => {
    setLoadingStatement(true);
    try {
      const data = await api.getClientStatement(customerId);
      setStatementData(data);
    } catch (err: any) {
      notify(err?.message || 'Unable to load client statement.', 'error');
    } finally {
      setLoadingStatement(false);
    }
  };

  const handleApproveDeposit = async (depositId: string) => {
    setIsProcessing(true);
    try {
      const res = await api.approveDeposit(depositId);
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Deposit approval failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleVerifyTxFormat = async (d: DepositRequest) => {
    if (!d.txHash) {
      notify('No blockchain transaction hash submitted yet.', 'error');
      return;
    }
    const res = await api.verifyBlockchainTx(d.txHash, d.currency);
    if (res.verified) {
      notify(`Hash verified (Block #${res.blockNumber}) for ${d.referenceNumber || d.id}. Ready for final approval.`);
    } else {
      notify(res.reason || 'Hash format check failed.', 'error');
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModal) return;
    const reason = rejectReasonInput.trim() || rejectModal.defaultReason;
    setIsProcessing(true);
    try {
      if (rejectModal.kind === 'deposit') {
        const res = await api.rejectDeposit(rejectModal.id, reason);
        notify(res.message);
      } else if (rejectModal.kind === 'withdrawal') {
        const res = await api.rejectWithdrawal(rejectModal.id, reason);
        notify(res.message);
      } else if (rejectModal.kind === 'loan') {
        const res = await api.rejectLoan(rejectModal.id, reason);
        notify(res.message);
      } else if (rejectModal.kind === 'collateral') {
        const res = await api.verifyLoanCollateral(rejectModal.id, 'REJECT', reason);
        notify(res.message);
      }
      setRejectModal(null);
      setRejectReasonInput('');
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Action failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExecuteAccrualBatch = async () => {
    setConfirmAccrualOpen(false);
    setIsProcessing(true);
    try {
      const res = await api.triggerAccrualBatch();
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Batch execution failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleApproveWithdrawal = async (wId: string) => {
    setIsProcessing(true);
    try {
      const res = await api.approveWithdrawal(wId);
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Approval failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCompleteWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeWithdrawalId || !actionTxHash.trim()) return;
    setIsProcessing(true);
    try {
      const res = await api.completeWithdrawal(completeWithdrawalId, actionTxHash.trim());
      notify(res.message);
      setCompleteWithdrawalId(null);
      setActionTxHash('');
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed completing withdrawal.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveInvestmentPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setIsProcessing(true);
    try {
      const durations = editingPlan.durationOptionsCsv
        .split(',')
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
      const res = await api.saveInvestmentPlan({
        id: editingPlan.id,
        name: editingPlan.name,
        description: editingPlan.description,
        minInvestmentUSD: parseFloat(editingPlan.minInvestmentUSD) || 100,
        maxInvestmentUSD: parseFloat(editingPlan.maxInvestmentUSD) || 100000,
        weeklyRate: (parseFloat(editingPlan.weeklyRatePercent) || 2) / 100,
        durationOptionsWeeks: durations.length ? durations : [12, 24],
        paymentFrequency: editingPlan.paymentFrequency,
        earlyWithdrawalAllowed: editingPlan.earlyWithdrawalAllowed,
        earlyWithdrawalPenaltyPercent: parseFloat(editingPlan.earlyWithdrawalPenaltyPercent) || 0,
        riskDisclosure: editingPlan.riskDisclosure,
        status: editingPlan.status,
      });
      notify(res.message);
      setEditingPlan(null);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Unable to save investment plan.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleTogglePlanStatus = async (plan: InvestmentPlan) => {
    setIsProcessing(true);
    try {
      const res = await api.saveInvestmentPlan({
        ...plan,
        status: plan.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
      });
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed updating plan.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveLoanOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoanOffer) return;
    setIsProcessing(true);
    try {
      const durations = editingLoanOffer.durationOptionsCsv
        .split(',')
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
      const res = await api.saveLoanOffer({
        id: editingLoanOffer.id,
        name: editingLoanOffer.name,
        description: editingLoanOffer.description,
        minLoanUSD: parseFloat(editingLoanOffer.minLoanUSD) || DEFAULT_MIN_LOAN_USD,
        maxLoanUSD: parseFloat(editingLoanOffer.maxLoanUSD) || DEFAULT_MAX_LOAN_USD,
        monthlyInterestRatePercent: parseFloat(editingLoanOffer.monthlyInterestRatePercent) || 1.5,
        durationOptionsMonths: durations.length ? durations : [3, 6, 12],
        repaymentFrequency: editingLoanOffer.repaymentFrequency,
        eligibilityNote: editingLoanOffer.eligibilityNote,
        requiresKycVerified: editingLoanOffer.requiresKycVerified,
        requiresCollateral: editingLoanOffer.requiresCollateral,
        collateralSmallPercent: Number.isFinite(parseFloat(editingLoanOffer.collateralSmallPercent))
          ? parseFloat(editingLoanOffer.collateralSmallPercent)
          : DEFAULT_COLLATERAL_SMALL_PERCENT,
        collateralLargePercent: Number.isFinite(parseFloat(editingLoanOffer.collateralLargePercent))
          ? parseFloat(editingLoanOffer.collateralLargePercent)
          : DEFAULT_COLLATERAL_LARGE_PERCENT,
        collateralThresholdUSD:
          parseFloat(editingLoanOffer.collateralThresholdUSD) || DEFAULT_COLLATERAL_THRESHOLD_USD,
        minRequiredTransactions:
          parseInt(editingLoanOffer.minRequiredTransactions, 10) || 0,
        minTransactionVolumeUSD:
          parseFloat(editingLoanOffer.minTransactionVolumeUSD) || 0,
        lateRepaymentGraceDays:
          parseInt(editingLoanOffer.lateRepaymentGraceDays, 10) || DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
        lateRepaymentFeePercent: Number.isFinite(parseFloat(editingLoanOffer.lateRepaymentFeePercent))
          ? parseFloat(editingLoanOffer.lateRepaymentFeePercent)
          : DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
        lateRepaymentTerms: editingLoanOffer.lateRepaymentTerms.trim() || DEFAULT_LATE_REPAYMENT_TERMS,
        approvalCriteria: editingLoanOffer.approvalCriteria.trim() || DEFAULT_LOAN_APPROVAL_CRITERIA,
        otherConditions: editingLoanOffer.otherConditions.trim() || undefined,
        status: editingLoanOffer.status,
      });
      notify(res.message);
      setEditingLoanOffer(null);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Unable to save loan offer.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleLoanAction = async (id: string, action: 'approve' | 'disburse') => {
    setIsProcessing(true);
    try {
      const res = action === 'approve' ? await api.approveLoan(id) : await api.disburseLoan(id);
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Loan action failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCollateralAction = async (id: string, action: 'verify' | 'release') => {
    setIsProcessing(true);
    try {
      const res =
        action === 'verify'
          ? await api.verifyLoanCollateral(id, 'VERIFY')
          : await api.releaseLoanCollateral(id);
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Collateral action failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSubmitLoanInfoRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loanInfoModal || !loanInfoQuestion.trim()) return;
    setIsProcessing(true);
    try {
      const res = await api.requestLoanInfo(loanInfoModal.id, loanInfoQuestion.trim());
      notify(res.message);
      setLoanInfoModal(null);
      setLoanInfoQuestion('');
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Request failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveMiningPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMiningPkg) return;
    setIsProcessing(true);
    try {
      const res = await api.saveMiningPackage(editingMiningPkg);
      notify(res.message);
      setEditingMiningPkg(null);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed saving mining package.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifBody.trim()) return;
    setIsProcessing(true);
    try {
      const res = await api.sendAdminNotification({
        customerId: notifTarget as any,
        title: notifTitle.trim(),
        message: notifBody.trim(),
        type: notifType,
      });
      notify(res.message);
      setNotifTitle('');
      setNotifBody('');
    } catch (err: any) {
      notify(err?.message || 'Notification dispatch failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWallet || !editingWallet.currency || !editingWallet.address || !editingWallet.network) return;
    setIsProcessing(true);
    try {
      const res = await api.saveWallet(editingWallet);
      notify(res.message);
      setEditingWallet(null);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed saving wallet.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);
    try {
      const res = await api.updateSettings({
        weeklyReturnRate: parseFloat(settingsForm.weeklyReturnRate) || 0.02,
        isReturnGuaranteed: settingsForm.isReturnGuaranteed,
        minDepositUSD: parseFloat(settingsForm.minDepositUSD) || 100,
        minWithdrawalUSD: parseFloat(settingsForm.minWithdrawalUSD) || 50,
        withdrawalFeePercentage: parseFloat(settingsForm.withdrawalFeePercentage) || 0.01,
        defaultLoanMonthlyRatePercent: parseFloat(settingsForm.defaultLoanMonthlyRatePercent) || 1.5,
        minLoanAmountUSD: parseFloat(settingsForm.minLoanAmountUSD) || DEFAULT_MIN_LOAN_USD,
        maxLoanAmountUSD: parseFloat(settingsForm.maxLoanAmountUSD) || DEFAULT_MAX_LOAN_USD,
        defaultCollateralSmallPercent: Number.isFinite(parseFloat(settingsForm.defaultCollateralSmallPercent))
          ? parseFloat(settingsForm.defaultCollateralSmallPercent)
          : DEFAULT_COLLATERAL_SMALL_PERCENT,
        defaultCollateralLargePercent: Number.isFinite(parseFloat(settingsForm.defaultCollateralLargePercent))
          ? parseFloat(settingsForm.defaultCollateralLargePercent)
          : DEFAULT_COLLATERAL_LARGE_PERCENT,
        collateralThresholdUSD:
          parseFloat(settingsForm.collateralThresholdUSD) || DEFAULT_COLLATERAL_THRESHOLD_USD,
        minLoanTransactionsRequired:
          parseInt(settingsForm.minLoanTransactionsRequired, 10) || 0,
        minLoanTransactionVolumeUSD:
          parseFloat(settingsForm.minLoanTransactionVolumeUSD) || 0,
        loanRequiresKycVerified: settingsForm.loanRequiresKycVerified,
        lateRepaymentGraceDays:
          parseInt(settingsForm.lateRepaymentGraceDays, 10) || DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
        lateRepaymentFeePercent: Number.isFinite(parseFloat(settingsForm.lateRepaymentFeePercent))
          ? parseFloat(settingsForm.lateRepaymentFeePercent)
          : DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
        lateRepaymentTerms: settingsForm.lateRepaymentTerms.trim() || DEFAULT_LATE_REPAYMENT_TERMS,
        loanApprovalCriteria: settingsForm.loanApprovalCriteria.trim() || DEFAULT_LOAN_APPROVAL_CRITERIA,
        internalTransferFeePercent: parseFloat(settingsForm.internalTransferFeePercent) || 0,
        internalTransferDailyLimitUSD: parseFloat(settingsForm.internalTransferDailyLimitUSD) || 25000,
        miningTokenPriceUSDT: parseFloat(settingsForm.miningTokenPriceUSDT) || 0.056,
        bankingNotice: settingsForm.bankingNotice,
        legalTermsApproved: settingsForm.legalTermsApproved,
      });
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Unable to update settings.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleToggleClientStatus = async (customerId: string, current: string) => {
    const newStatus = current === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await api.updateClientStatus(customerId, newStatus);
      notify(`Account ${customerId} marked ${newStatus}.`);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed updating status.', 'error');
    }
  };

  const handleUpdateKyc = async (customerId: string, newKyc: string) => {
    try {
      await api.updateClientKyc(customerId, newKyc);
      notify(`KYC status for ${customerId} updated to ${newKyc}.`);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed updating KYC.', 'error');
    }
  };

  const exportReportCsv = (type: 'deposits' | 'withdrawals' | 'investments' | 'loans' | 'transfers' | 'ledger') => {
    let rows: (string | number)[][] = [];
    const filename = `Aethelgard_${type}_${new Date().toISOString().slice(0, 10)}.csv`;

    if (type === 'deposits') {
      rows = [
        ['ID', 'Ref', 'Customer ID', 'Method', 'Currency', 'Network', 'Amount USD', 'Status', 'Tx Hash', 'Date'],
        ...deposits.map((d) => [d.id, d.referenceNumber || '', d.customerId, d.method || 'CRYPTO', d.currency, d.network, d.intendedAmountUSD, d.status, d.txHash || '', d.createdAt]),
      ];
    } else if (type === 'withdrawals') {
      rows = [
        ['ID', 'Ref', 'Customer ID', 'Currency', 'Amount USD', 'Fee', 'Net', 'Status', 'Destination', 'Date'],
        ...withdrawals.map((w) => [w.id, w.referenceNumber || '', w.customerId, w.currency, w.amountUSD, w.feeUSD, w.netAmountUSD, w.status, w.destinationAddress, w.submittedAt]),
      ];
    } else if (type === 'investments') {
      rows = [
        ['ID', 'Customer ID', 'Plan', 'Principal USD', 'Weekly Rate', 'Earned USD', 'Status', 'Start Date', 'Maturity Date'],
        ...investments.map((i) => [i.id, i.customerId, i.planName || '', i.principalAmountUSD, i.weeklyRate, i.accumulatedEarningsUSD, i.status, i.startDate, i.maturityDate]),
      ];
    } else if (type === 'loans') {
      rows = [
        ['ID', 'Ref', 'Customer ID', 'Offer', 'Principal USD', 'Rate %/mo', 'Months', 'Total Repay', 'Paid', 'Outstanding', 'Collateral USD', 'Collateral Status', 'Status'],
        ...loans.map((l) => [l.id, l.referenceNumber, l.customerId, l.offerName, l.principalAmountUSD, l.monthlyInterestRatePercent, l.durationMonths, l.totalRepaymentUSD, l.totalPaidUSD, l.outstandingBalanceUSD, l.collateralRequiredUSD || 0, l.collateralStatus || 'NOT_REQUIRED', l.status]),
      ];
    } else if (type === 'transfers') {
      rows = [
        ['ID', 'Ref', 'Sender', 'Recipient', 'Amount USD', 'Fee USD', 'Status', 'Date'],
        ...transfers.map((t) => [t.id, t.referenceNumber, t.senderCustomerId, t.recipientCustomerId, t.amountUSD, t.feeUSD, t.status, t.createdAt]),
      ];
    } else {
      rows = [
        ['ID', 'Customer ID', 'Type', 'Amount USD', 'Balance After USD', 'Reference', 'Description', 'Timestamp'],
        ...ledger.map((l) => [l.id, l.customerId, l.type, l.amountUSD, l.balanceAfterUSD, l.referenceId, l.description, l.timestamp]),
      ];
    }

    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const pendingDepositsCount = deposits.filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED').length;
  const pendingWithdrawalsCount = withdrawals.filter((w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED').length;
  const pendingLoansCount = loans.filter((l) => ['PENDING', 'INFO_REQUESTED', 'APPROVED'].includes(l.status)).length;

  const navItems: { id: AdminTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'clients', label: 'Clients & KYC', count: clients.length },
    { id: 'deposits', label: 'Deposits', count: pendingDepositsCount },
    { id: 'withdrawals', label: 'Withdrawals', count: pendingWithdrawalsCount },
    { id: 'transfers', label: 'Transfers', count: transfers.length },
    { id: 'investments', label: 'Investments & Plans', count: investments.length },
    { id: 'loans', label: 'Loans & Credit', count: pendingLoansCount },
    { id: 'mining', label: 'Mining', count: miningPackages.length },
    { id: 'ledger', label: 'Ledger' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'wallets', label: 'Custody Wallets' },
    { id: 'settings', label: 'Settings & Rates' },
    { id: 'reports', label: 'Reports' },
    { id: 'audit', label: 'Audit Trail' },
  ];

  const filteredLedger = ledger.filter((l) => {
    const matchesType = ledgerTypeFilter === 'ALL' || l.type === ledgerTypeFilter;
    const q = ledgerSearch.toLowerCase();
    const matchesQuery =
      !q ||
      l.customerId.toLowerCase().includes(q) ||
      l.description.toLowerCase().includes(q) ||
      l.referenceId.toLowerCase().includes(q);
    return matchesType && matchesQuery;
  });

  const inputClass =
    'px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] border border-slate-200 text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#FA6800] focus:bg-white transition-colors';

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F3F2F8] text-[#1A1D26]">
      {/* Admin Top Header */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 space-y-4">
        <div className="aeth-gradient rounded-3xl p-5 sm:p-7 text-white shadow-[0_14px_34px_rgba(216,27,96,0.22)] relative overflow-hidden">
          <svg
            className="pointer-events-none absolute -top-10 -right-8 w-56 h-56 opacity-15"
            viewBox="0 0 200 200"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="120" cy="70" r="64" stroke="white" strokeWidth="18" />
          </svg>
          <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 shrink-0 rounded-full bg-white text-[#D81B60] flex items-center justify-center shadow-xs">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    Administrator Console
                  </h1>
                  <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-full bg-white/20 text-white font-bold">
                    ADMIN
                  </span>
                </div>
                <p className="text-xs text-white/85 mt-0.5">
                  Accounts, Deposits, Withdrawals, Transfers, Investments, Loans, Mining &amp; Ledger
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('client-dashboard')}
                className="min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-white/20 hover:bg-white/30 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                Client View
              </button>
              <button
                type="button"
                onClick={() => setConfirmAccrualOpen(true)}
                disabled={isProcessing}
                className="flex-1 sm:flex-initial min-h-[42px] flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-[#D81B60] bg-white hover:bg-white/95 rounded-xl transition-colors whitespace-nowrap shadow-xs cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Accrual Batch</span>
              </button>
              <button
                type="button"
                onClick={loadAdminData}
                className="min-w-[42px] min-h-[42px] flex items-center justify-center p-2 text-white hover:bg-white/25 rounded-full bg-white/15 transition-colors cursor-pointer"
                title="Refresh admin data"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Admin Navigation Bar */}
        <div className="aeth-card p-2 flex items-center gap-1.5 overflow-x-auto text-xs font-semibold">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === item.id
                  ? 'bg-[#FA6800] text-white font-bold shadow-xs'
                  : 'text-[#6B7280] hover:bg-[#F3F2F8] hover:text-[#1A1D26]'
              }`}
            >
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded-full ${
                    activeTab === item.id
                      ? 'bg-white/25 text-white'
                      : 'bg-[#FFF0E5] text-[#D95800]'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {statusMessage && (
          <div
            className={`p-4 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
              statusMessage.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            <span>{statusMessage.text}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="p-1 text-slate-500 hover:text-[#1A1D26] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 font-mono tabular-nums">
              <div className="aeth-card p-4 space-y-1">
                <span className="text-[11px] font-sans text-[#6B7280]">Clients &amp; KYC</span>
                <div className="text-2xl font-bold text-[#1A1D26]">{overview?.totalRegisteredClients || 0}</div>
                <div className="text-[10px] text-emerald-700">{overview?.verifiedClients || 0} KYC Verified</div>
              </div>
              <div className="aeth-card p-4 space-y-1">
                <span className="text-[11px] font-sans text-[#6B7280]">Confirmed Deposits</span>
                <div className="text-2xl font-bold text-emerald-700">{fmtUSD(overview?.totalConfirmedDepositsUSD || 0)}</div>
                <div className="text-[10px] text-[#FA6800]">{overview?.pendingDepositsCount || 0} awaiting verification</div>
              </div>
              <div className="aeth-card p-4 space-y-1">
                <span className="text-[11px] font-sans text-[#6B7280]">Active Investments</span>
                <div className="text-2xl font-bold text-[#1A1D26]">{fmtUSD(overview?.totalInvestedCapitalUSD || 0)}</div>
                <div className="text-[10px] text-[#6B7280]">{overview?.activeInvestmentsCount || 0} active · {fmtUSD(overview?.totalRecordedEarningsUSD || 0)} earned</div>
              </div>
              <div className="rounded-2xl bg-[#FFF0E5] p-4 space-y-1 shadow-xs">
                <span className="text-[11px] font-sans text-[#6B7280]">Loan Portfolio</span>
                <div className="text-2xl font-bold text-[#D95800]">{fmtUSD(overview?.outstandingLoanPortfolioUSD || 0)}</div>
                <div className="text-[10px] text-[#6B7280]">{overview?.pendingLoansCount || 0} pending · {fmtUSD(overview?.totalLoanRepaymentsUSD || 0)} repaid</div>
              </div>
              <div className="aeth-card p-4 space-y-1">
                <span className="text-[11px] font-sans text-[#6B7280]">Transfers &amp; Mining</span>
                <div className="text-2xl font-bold text-[#1A1D26]">{fmtUSD(overview?.totalTransfersVolumeUSD || 0)}</div>
                <div className="text-[10px] text-[#6B7280]">
                  {overview?.totalTransfersCount || 0} transfers · {(overview?.totalMiningAethelCirculating || 0).toLocaleString()} AETHEL
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Pending Deposits Queue */}
              <div className="aeth-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#1A1D26]">Pending Deposits Queue</h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('deposits')}
                    className="px-3 py-1 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-xs text-[#D95800] font-bold cursor-pointer"
                  >
                    View
                  </button>
                </div>
                {pendingDepositsCount === 0 ? (
                  <p className="text-xs text-[#6B7280]">All submitted deposits have been processed.</p>
                ) : (
                  <div className="space-y-2.5">
                    {deposits
                      .filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED')
                      .slice(0, 4)
                      .map((d) => (
                        <div key={d.id} className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold text-[#1A1D26] font-mono">
                              {d.customerId} · {fmtUSD(d.intendedAmountUSD)}
                            </div>
                            <div className="text-[11px] text-[#6B7280]">
                              {d.method || 'CRYPTO'} ({d.currency}) · {d.status}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApproveDeposit(d.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] hover:bg-emerald-700 cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectModal({
                                  kind: 'deposit',
                                  id: d.id,
                                  label: `Deposit ${d.referenceNumber || d.id}`,
                                  defaultReason: 'Settlement proof or transaction hash unverified',
                                });
                                setRejectReasonInput('Settlement proof or transaction hash unverified');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Pending Loans Queue */}
              <div className="aeth-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#1A1D26]">Credit &amp; Loan Applications</h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('loans')}
                    className="px-3 py-1 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-xs text-[#D95800] font-bold cursor-pointer"
                  >
                    View
                  </button>
                </div>
                {pendingLoansCount === 0 ? (
                  <p className="text-xs text-[#6B7280]">No loan applications awaiting underwriting action.</p>
                ) : (
                  <div className="space-y-2.5">
                    {loans
                      .filter((l) => ['PENDING', 'INFO_REQUESTED', 'APPROVED'].includes(l.status))
                      .slice(0, 4)
                      .map((l) => (
                        <div key={l.id} className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold text-[#1A1D26] font-mono">
                              {l.referenceNumber} · {l.customerId} · {fmtUSD(l.principalAmountUSD)}
                            </div>
                            <div className="text-[11px] text-[#6B7280]">
                              {l.offerName} ({l.durationMonths}m @ {l.monthlyInterestRatePercent}%/mo) · {l.status}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {l.status !== 'APPROVED' ? (
                              <button
                                type="button"
                                onClick={() => handleLoanAction(l.id, 'approve')}
                                className="px-2.5 py-1 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-[11px] cursor-pointer"
                              >
                                Approve
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleLoanAction(l.id, 'disburse')}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                              >
                                Disburse
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. CLIENTS & KYC TAB */}
        {activeTab === 'clients' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-[#1A1D26]">Client Accounts, KYC &amp; Statements</h2>
                <p className="text-xs text-slate-600">
                  Inspect balances, update KYC status, suspend/reactivate accounts, or open full account statements.
                </p>
              </div>
              <div className="relative sm:max-w-xs w-full">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search name, email, or CLT ID..."
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#FA6800]"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Client ID</th>
                      <th className="p-3">Client</th>
                      <th className="p-3">Total Bal</th>
                      <th className="p-3">Available</th>
                      <th className="p-3">Invested</th>
                      <th className="p-3">Loan Bal</th>
                      <th className="p-3">KYC</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {clients
                      .filter(
                        (c) =>
                          c.fullName.toLowerCase().includes(clientSearch.toLowerCase()) ||
                          c.email.toLowerCase().includes(clientSearch.toLowerCase()) ||
                          c.customerId.toLowerCase().includes(clientSearch.toLowerCase())
                      )
                      .map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="p-3 font-bold text-[#1A1D26]">{c.customerId}</td>
                          <td className="p-3 font-sans">
                            <div className="text-[#1A1D26] font-semibold">{c.fullName}</div>
                            <div className="text-[11px] text-slate-500">{c.email}</div>
                          </td>
                          <td className="p-3 text-[#1A1D26] font-bold">{fmtUSD(c.financialOverview.totalBalanceUSD)}</td>
                          <td className="p-3 text-emerald-700 font-bold">{fmtUSD(c.financialOverview.availableBalanceUSD)}</td>
                          <td className="p-3 text-[#FA6800]">{fmtUSD(c.financialOverview.activeInvestmentsUSD)}</td>
                          <td className="p-3 text-rose-600">{fmtUSD(c.financialOverview.outstandingLoanBalanceUSD)}</td>
                          <td className="p-3">
                            <select
                              value={c.kycStatus}
                              onChange={(e) => handleUpdateKyc(c.customerId, e.target.value)}
                              className="bg-slate-50 border border-slate-200 rounded px-2 py-1 text-[11px] text-[#1A1D26]"
                            >
                              <option value="UNVERIFIED">UNVERIFIED</option>
                              <option value="SUBMITTED">SUBMITTED</option>
                              <option value="VERIFIED">VERIFIED</option>
                              <option value="REJECTED">REJECTED</option>
                            </select>
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                c.status === 'ACTIVE'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {c.status}
                            </span>
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenStatement(c.customerId)}
                                className="px-2.5 py-1 rounded bg-[#FFF0E5] text-[#FA6800] border border-[#FADBC5] text-[11px] font-sans font-bold hover:bg-amber-50 cursor-pointer"
                              >
                                Statement
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleClientStatus(c.customerId, c.status)}
                                className="px-2.5 py-1 rounded bg-white border border-slate-300 text-[#1A1D26] text-[11px] font-sans font-semibold hover:bg-slate-50 cursor-pointer"
                              >
                                {c.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 3. DEPOSITS TAB */}
        {activeTab === 'deposits' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-[#1A1D26]">Crypto Deposit Queue</h2>
                <p className="text-xs text-slate-600">
                  Verify blockchain transaction hashes before approving balance credit.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(['ALL', 'PENDING', 'CONFIRMED', 'REJECTED'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setDepositFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                      depositFilter === f
                        ? 'bg-[#FA6800] text-white font-bold'
                        : 'bg-white text-[#1A1D26] border border-slate-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Reference</th>
                      <th className="p-3">Client</th>
                      <th className="p-3">Asset &amp; Network</th>
                      <th className="p-3">Amount USD</th>
                      <th className="p-3">TX Hash / Proof</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {deposits
                      .filter((d) => {
                        if (depositFilter === 'ALL') return true;
                        if (depositFilter === 'CONFIRMED') return d.status === 'CONFIRMED';
                        if (depositFilter === 'REJECTED') return d.status === 'REJECTED';
                        return d.status !== 'CONFIRMED' && d.status !== 'REJECTED';
                      })
                      .map((d) => (
                        <tr key={d.id} className="hover:bg-slate-50">
                          <td className="p-3 text-[#1A1D26] font-bold">
                            <div>{d.referenceNumber || d.id}</div>
                            {(d.purpose === 'LOAN_COLLATERAL' || d.loanReferenceNumber) && (
                              <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#FFF0E5] border border-[#FADBC5] text-[#D95800] text-[10px] font-bold">
                                Collateral · {d.loanReferenceNumber || d.loanId}
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-slate-700">
                            <div>{d.customerId}</div>
                            <div className="text-[10px] text-slate-500">{d.userEmail}</div>
                          </td>
                          <td className="p-3 text-slate-700">
                            <div>{d.currency}</div>
                            <div className="text-[10px] text-slate-500">{d.network}</div>
                          </td>
                          <td className="p-3 text-[#1A1D26] font-bold">{fmtUSD(d.intendedAmountUSD)}</td>
                          <td className="p-3 text-[#FA6800] max-w-[190px] truncate">
                            <div>{d.txHash || 'Awaiting proof'}</div>
                            {d.proofNote && <div className="text-[10px] text-slate-500 truncate">{d.proofNote}</div>}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                d.status === 'CONFIRMED'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : d.status === 'REJECTED'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {d.status}
                            </span>
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            {d.status !== 'CONFIRMED' && d.status !== 'REJECTED' ? (
                              <div className="inline-flex items-center gap-1.5">
                                {d.txHash && (
                                  <button
                                    type="button"
                                    onClick={() => handleVerifyTxFormat(d)}
                                    className="px-2 py-1 rounded bg-white border border-slate-300 text-[#1A1D26] text-[11px] hover:bg-slate-50 cursor-pointer"
                                  >
                                    Verify Hash
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleApproveDeposit(d.id)}
                                  className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold text-[11px] hover:bg-emerald-700 cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectModal({
                                      kind: 'deposit',
                                      id: d.id,
                                      label: `Deposit ${d.referenceNumber || d.id}`,
                                      defaultReason: 'Invalid transaction hash or unverified payment',
                                    });
                                    setRejectReasonInput('Invalid transaction hash or unverified payment');
                                  }}
                                  className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">Processed</span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 4. WITHDRAWALS TAB */}
        {activeTab === 'withdrawals' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-[#1A1D26]">Withdrawal Authorization Queue</h2>
              <p className="text-xs text-slate-600">
                Approve withdrawals, enter final settlement TX hash upon broadcast, or reject &amp; refund to client balance.
              </p>
            </div>

            {completeWithdrawalId && (
              <form
                onSubmit={handleCompleteWithdrawal}
                className="p-5 rounded-2xl border border-[#FADBC5] bg-white space-y-3 max-w-lg shadow-xs"
              >
                <h3 className="text-sm font-bold text-[#1A1D26]">Complete Withdrawal &amp; Record TX Reference</h3>
                <input
                  type="text"
                  required
                  value={actionTxHash}
                  onChange={(e) => setActionTxHash(e.target.value)}
                  placeholder="Enter blockchain TX hash..."
                  className={`w-full min-h-[44px] text-xs font-mono ${inputClass}`}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
                  >
                    Mark Completed
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompleteWithdrawalId(null)}
                    className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Reference</th>
                      <th className="p-3">Client</th>
                      <th className="p-3">Rail &amp; Destination</th>
                      <th className="p-3">Gross</th>
                      <th className="p-3">Net</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {withdrawals.map((w) => (
                      <tr key={w.id} className="hover:bg-slate-50">
                        <td className="p-3 text-[#1A1D26] font-bold">{w.referenceNumber || w.id}</td>
                        <td className="p-3 text-slate-700">{w.customerId}</td>
                        <td className="p-3 text-slate-700 max-w-[200px] truncate">
                          <div>{w.currency} · {w.network}</div>
                          <div className="text-[10px] text-slate-500 truncate">{w.destinationAddress}</div>
                        </td>
                        <td className="p-3 text-[#1A1D26]">{fmtUSD(w.amountUSD)}</td>
                        <td className="p-3 text-emerald-700 font-bold">{fmtUSD(w.netAmountUSD)}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#FFF0E5] border border-[#FADBC5] text-[#FA6800]">
                            {w.status}
                          </span>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {w.status === 'SUBMITTED' && (
                              <button
                                type="button"
                                onClick={() => handleApproveWithdrawal(w.id)}
                                className="px-2.5 py-1 rounded bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-[11px] cursor-pointer"
                              >
                                Approve
                              </button>
                            )}
                            {w.status === 'APPROVED' && (
                              <button
                                type="button"
                                onClick={() => setCompleteWithdrawalId(w.id)}
                                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                              >
                                Complete TX
                              </button>
                            )}
                            {w.status !== 'COMPLETED' && w.status !== 'REJECTED' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectModal({
                                    kind: 'withdrawal',
                                    id: w.id,
                                    label: `Withdrawal ${w.referenceNumber || w.id}`,
                                    defaultReason: 'Destination verification or compliance review incomplete',
                                  });
                                  setRejectReasonInput('Destination verification or compliance review incomplete');
                                }}
                                className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                              >
                                Reject &amp; Refund
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 5. TRANSFERS TAB */}
        {activeTab === 'transfers' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-[#1A1D26]">Internal Client-to-Client Transfers</h2>
              <p className="text-xs text-slate-600">Audit all atomic peer transfers across platform accounts.</p>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Reference</th>
                      <th className="p-3">Sender</th>
                      <th className="p-3">Recipient</th>
                      <th className="p-3">Amount USD</th>
                      <th className="p-3">Note</th>
                      <th className="p-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transfers.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="p-3 text-[#1A1D26] font-bold">{t.referenceNumber}</td>
                        <td className="p-3 text-slate-700">{t.senderCustomerId} ({t.senderName})</td>
                        <td className="p-3 text-[#FA6800]">{t.recipientCustomerId} ({t.recipientName})</td>
                        <td className="p-3 text-emerald-700 font-bold">{fmtUSD(t.amountUSD)}</td>
                        <td className="p-3 font-sans text-slate-600">{t.note || '—'}</td>
                        <td className="p-3 text-slate-500">{new Date(t.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 6. INVESTMENTS & PLANS TAB */}
        {activeTab === 'investments' && (
          <div className="space-y-8">
            {/* Investment Plans CRUD */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#1A1D26]">Configurable Investment Plans</h2>
                  <p className="text-xs text-slate-600">Create, edit, or suspend investment packages visible to clients.</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingPlan({
                      name: '',
                      description: '',
                      minInvestmentUSD: '500',
                      maxInvestmentUSD: '50000',
                      weeklyRatePercent: '2.0',
                      durationOptionsCsv: '12, 24, 36',
                      paymentFrequency: 'WEEKLY',
                      earlyWithdrawalAllowed: true,
                      earlyWithdrawalPenaltyPercent: '10',
                      riskDisclosure: 'Projected returns are non-guaranteed and subject to market liquidity.',
                      status: 'ACTIVE',
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>New Investment Plan</span>
                </button>
              </div>

              {editingPlan && (
                <form onSubmit={handleSaveInvestmentPlan} className="p-6 rounded-2xl border border-[#FADBC5] bg-white space-y-4 shadow-xs">
                  <h3 className="text-sm font-bold text-[#1A1D26]">{editingPlan.id ? 'Edit Investment Plan' : 'Create Investment Plan'}</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <input
                      type="text"
                      required
                      placeholder="Plan Name"
                      value={editingPlan.name}
                      onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                      className={inputClass}
                    />
                    <input
                      type="number"
                      step="0.05"
                      required
                      placeholder="Weekly Rate % (e.g. 2.0)"
                      value={editingPlan.weeklyRatePercent}
                      onChange={(e) => setEditingPlan({ ...editingPlan, weeklyRatePercent: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <input
                      type="text"
                      required
                      placeholder="Durations in weeks (e.g. 12, 24)"
                      value={editingPlan.durationOptionsCsv}
                      onChange={(e) => setEditingPlan({ ...editingPlan, durationOptionsCsv: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <input
                      type="number"
                      required
                      placeholder="Min USD"
                      value={editingPlan.minInvestmentUSD}
                      onChange={(e) => setEditingPlan({ ...editingPlan, minInvestmentUSD: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <input
                      type="number"
                      required
                      placeholder="Max USD"
                      value={editingPlan.maxInvestmentUSD}
                      onChange={(e) => setEditingPlan({ ...editingPlan, maxInvestmentUSD: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <select
                      value={editingPlan.paymentFrequency}
                      onChange={(e) => setEditingPlan({ ...editingPlan, paymentFrequency: e.target.value as any })}
                      className={inputClass}
                    >
                      <option value="WEEKLY">WEEKLY</option>
                      <option value="MONTHLY">MONTHLY</option>
                      <option value="AT_MATURITY">AT_MATURITY</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <input
                      type="text"
                      placeholder="Description"
                      value={editingPlan.description}
                      onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                      className={inputClass}
                    />
                    <input
                      type="text"
                      placeholder="Risk Disclosure"
                      value={editingPlan.riskDisclosure}
                      onChange={(e) => setEditingPlan({ ...editingPlan, riskDisclosure: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-[#1A1D26]">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingPlan.earlyWithdrawalAllowed}
                        onChange={(e) => setEditingPlan({ ...editingPlan, earlyWithdrawalAllowed: e.target.checked })}
                      />
                      <span>Allow Early Withdrawal</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <span>Penalty %:</span>
                      <input
                        type="number"
                        value={editingPlan.earlyWithdrawalPenaltyPercent}
                        onChange={(e) => setEditingPlan({ ...editingPlan, earlyWithdrawalPenaltyPercent: e.target.value })}
                        className="w-20 px-2 py-1 rounded bg-slate-50 border border-slate-200 text-[#1A1D26] font-mono"
                      />
                    </div>
                    <select
                      value={editingPlan.status}
                      onChange={(e) => setEditingPlan({ ...editingPlan, status: e.target.value as any })}
                      className="px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-[#1A1D26]"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button type="submit" disabled={isProcessing} className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs cursor-pointer">
                      Save Plan
                    </button>
                    <button type="button" onClick={() => setEditingPlan(null)} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] text-xs cursor-pointer">
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {investmentPlans.map((plan) => (
                  <div key={plan.id} className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-bold text-[#1A1D26] text-sm">{plan.name}</h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          plan.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {plan.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{plan.description}</p>
                    <div className="font-mono text-xs text-slate-700 space-y-1">
                      <div>Rate: {(plan.weeklyRate * 100).toFixed(2)}% / wk · {plan.paymentFrequency}</div>
                      <div>Range: {fmtUSD(plan.minInvestmentUSD)} – {fmtUSD(plan.maxInvestmentUSD)}</div>
                      <div>Terms: {plan.durationOptionsWeeks.join(', ')} wks</div>
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPlan({
                            id: plan.id,
                            name: plan.name,
                            description: plan.description,
                            minInvestmentUSD: String(plan.minInvestmentUSD),
                            maxInvestmentUSD: String(plan.maxInvestmentUSD),
                            weeklyRatePercent: String(Number((plan.weeklyRate * 100).toFixed(2))),
                            durationOptionsCsv: plan.durationOptionsWeeks.join(', '),
                            paymentFrequency: plan.paymentFrequency,
                            earlyWithdrawalAllowed: plan.earlyWithdrawalAllowed,
                            earlyWithdrawalPenaltyPercent: String(plan.earlyWithdrawalPenaltyPercent),
                            riskDisclosure: plan.riskDisclosure,
                            status: plan.status,
                          })
                        }
                        className="text-[#FA6800] hover:underline font-semibold cursor-pointer"
                      >
                        Edit Plan
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTogglePlanStatus(plan)}
                        className="text-slate-600 hover:text-[#1A1D26] font-medium cursor-pointer"
                      >
                        {plan.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Client Investments Table */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#1A1D26]">Client Investment Positions ({investments.length})</h3>
                <button
                  type="button"
                  onClick={() => setConfirmAccrualOpen(true)}
                  className="px-3.5 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Execute Accrual Batch</span>
                </button>
              </div>
              <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                        <th className="p-3">ID</th>
                        <th className="p-3">Client</th>
                        <th className="p-3">Plan</th>
                        <th className="p-3">Principal</th>
                        <th className="p-3">Rate</th>
                        <th className="p-3">Actual Earned</th>
                        <th className="p-3">Maturity</th>
                        <th className="p-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {investments.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="p-3 text-[#1A1D26] font-bold">{inv.id}</td>
                          <td className="p-3 text-slate-700">{inv.customerId}</td>
                          <td className="p-3 font-sans text-[#1A1D26]">{inv.planName || 'Core Term'}</td>
                          <td className="p-3 text-[#1A1D26] font-bold">{fmtUSD(inv.principalAmountUSD)}</td>
                          <td className="p-3 text-[#FA6800]">{(inv.weeklyRate * 100).toFixed(2)}%</td>
                          <td className="p-3 text-emerald-700 font-bold">+{fmtUSD(inv.accumulatedEarningsUSD)}</td>
                          <td className="p-3 text-slate-500">{new Date(inv.maturityDate).toLocaleDateString()}</td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 border border-emerald-200 text-emerald-700">
                              {inv.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 7. LOANS & CREDIT DESK TAB */}
        {activeTab === 'loans' && (
          <div className="space-y-8">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#1A1D26]">Loan Offers &amp; Credit Underwriting</h2>
                  <p className="text-xs text-slate-600">
                    Configure loan products and approve, request info, reject, or disburse client applications.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingLoanOffer({
                      name: '',
                      description: '',
                      minLoanUSD: String(DEFAULT_MIN_LOAN_USD),
                      maxLoanUSD: String(DEFAULT_MAX_LOAN_USD),
                      monthlyInterestRatePercent: '1.5',
                      durationOptionsCsv: '3, 6, 12, 24',
                      repaymentFrequency: 'MONTHLY',
                      eligibilityNote: 'Requires completed account transaction history and verified collateral.',
                      requiresKycVerified: false,
                      requiresCollateral: true,
                      collateralSmallPercent: String(DEFAULT_COLLATERAL_SMALL_PERCENT),
                      collateralLargePercent: String(DEFAULT_COLLATERAL_LARGE_PERCENT),
                      collateralThresholdUSD: String(DEFAULT_COLLATERAL_THRESHOLD_USD),
                      minRequiredTransactions: String(DEFAULT_MIN_LOAN_TRANSACTIONS),
                      minTransactionVolumeUSD: '0',
                      lateRepaymentGraceDays: String(DEFAULT_LATE_REPAYMENT_GRACE_DAYS),
                      lateRepaymentFeePercent: String(DEFAULT_LATE_REPAYMENT_FEE_PERCENT),
                      lateRepaymentTerms: DEFAULT_LATE_REPAYMENT_TERMS,
                      approvalCriteria: DEFAULT_LOAN_APPROVAL_CRITERIA,
                      otherConditions: 'Early repayment permitted with zero prepayment penalty.',
                      status: 'ACTIVE',
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>New Loan Offer</span>
                </button>
              </div>

              {editingLoanOffer && (
                <form onSubmit={handleSaveLoanOffer} className="p-6 rounded-2xl border border-[#FADBC5] bg-white space-y-4 text-xs shadow-xs">
                  <h3 className="text-sm font-bold text-[#1A1D26]">{editingLoanOffer.id ? 'Edit Loan Offer' : 'Create Loan Offer'}</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <input
                      type="text"
                      required
                      placeholder="Offer Name"
                      value={editingLoanOffer.name}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, name: e.target.value })}
                      className={inputClass}
                    />
                    <input
                      type="number"
                      step="0.05"
                      required
                      placeholder="Monthly Rate % (e.g. 1.5)"
                      value={editingLoanOffer.monthlyInterestRatePercent}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, monthlyInterestRatePercent: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <input
                      type="text"
                      required
                      placeholder="Months options (e.g. 3, 6, 12)"
                      value={editingLoanOffer.durationOptionsCsv}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, durationOptionsCsv: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <input
                      type="number"
                      required
                      placeholder="Min Loan USD (e.g. 5000)"
                      value={editingLoanOffer.minLoanUSD}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, minLoanUSD: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <input
                      type="number"
                      required
                      placeholder="Max Loan USD (e.g. 800000)"
                      value={editingLoanOffer.maxLoanUSD}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, maxLoanUSD: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                    <select
                      value={editingLoanOffer.repaymentFrequency}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, repaymentFrequency: e.target.value as any })}
                      className={inputClass}
                    >
                      <option value="MONTHLY">MONTHLY</option>
                      <option value="BIWEEKLY">BIWEEKLY</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Small Collateral % (&le;Threshold)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="100"
                        value={editingLoanOffer.collateralSmallPercent}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, collateralSmallPercent: e.target.value })}
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Large Collateral % (&gt;Threshold)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="100"
                        value={editingLoanOffer.collateralLargePercent}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, collateralLargePercent: e.target.value })}
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Collateral Threshold USD</label>
                      <input
                        type="number"
                        step="100"
                        min="0"
                        value={editingLoanOffer.collateralThresholdUSD}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, collateralThresholdUSD: e.target.value })}
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Min Completed Txs</label>
                      <input
                        type="number"
                        min="0"
                        value={editingLoanOffer.minRequiredTransactions}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, minRequiredTransactions: e.target.value })}
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Min Tx Volume USD</label>
                      <input
                        type="number"
                        min="0"
                        step="50"
                        value={editingLoanOffer.minTransactionVolumeUSD}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, minTransactionVolumeUSD: e.target.value })}
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <input
                      type="text"
                      placeholder="Description"
                      value={editingLoanOffer.description}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, description: e.target.value })}
                      className={inputClass}
                    />
                    <input
                      type="text"
                      placeholder="Eligibility Note"
                      value={editingLoanOffer.eligibilityNote}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, eligibilityNote: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Late Grace Period (Days)</label>
                      <input
                        type="number"
                        min="0"
                        value={editingLoanOffer.lateRepaymentGraceDays}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, lateRepaymentGraceDays: e.target.value })}
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Late Fee (% / mo)</label>
                      <input
                        type="number"
                        step="0.25"
                        min="0"
                        value={editingLoanOffer.lateRepaymentFeePercent}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, lateRepaymentFeePercent: e.target.value })}
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Late Repayment Terms</label>
                      <input
                        type="text"
                        placeholder="Late repayment policy summary"
                        value={editingLoanOffer.lateRepaymentTerms}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, lateRepaymentTerms: e.target.value })}
                        className={`w-full ${inputClass}`}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Loan Approval Criteria</label>
                      <input
                        type="text"
                        placeholder="Approval criteria shown to clients"
                        value={editingLoanOffer.approvalCriteria}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, approvalCriteria: e.target.value })}
                        className={`w-full ${inputClass}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Other Loan Conditions</label>
                      <input
                        type="text"
                        placeholder="Prepayment & disbursement terms"
                        value={editingLoanOffer.otherConditions}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, otherConditions: e.target.value })}
                        className={`w-full ${inputClass}`}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[#1A1D26]">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingLoanOffer.requiresKycVerified}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, requiresKycVerified: e.target.checked })}
                      />
                      <span>Require KYC Verified</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingLoanOffer.requiresCollateral}
                        onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, requiresCollateral: e.target.checked })}
                      />
                      <span>Require Secured Collateral</span>
                    </label>
                    <select
                      value={editingLoanOffer.status}
                      onChange={(e) => setEditingLoanOffer({ ...editingLoanOffer, status: e.target.value as any })}
                      className="px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-[#1A1D26]"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button type="submit" disabled={isProcessing} className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold cursor-pointer">
                      Save Loan Offer
                    </button>
                    <button type="button" onClick={() => setEditingLoanOffer(null)} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] cursor-pointer">
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {loanOffers.map((o) => (
                  <div key={o.id} className="p-5 rounded-2xl border border-slate-200 bg-white space-y-2 shadow-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-[#1A1D26] text-sm">{o.name}</h3>
                      <span className="text-[11px] font-mono text-[#FA6800] font-bold">{o.monthlyInterestRatePercent}% / mo</span>
                    </div>
                    <p className="text-xs text-slate-600">{o.description}</p>
                    <div className="text-xs font-mono text-slate-700">
                      {fmtUSD(o.minLoanUSD)} – {fmtUSD(o.maxLoanUSD)} · {o.durationOptionsMonths.join('/')}m · {o.status}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Collateral:{' '}
                      {o.requiresCollateral !== false
                        ? `${o.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT}% (≤${fmtUSD(o.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD)}) / ${o.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT}%`
                        : 'Unsecured'}{' '}
                      · Min Txs: {o.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingLoanOffer({
                          id: o.id,
                          name: o.name,
                          description: o.description,
                          minLoanUSD: String(o.minLoanUSD),
                          maxLoanUSD: String(o.maxLoanUSD),
                          monthlyInterestRatePercent: String(o.monthlyInterestRatePercent),
                          durationOptionsCsv: o.durationOptionsMonths.join(', '),
                          repaymentFrequency: o.repaymentFrequency,
                          eligibilityNote: o.eligibilityNote,
                          requiresKycVerified: o.requiresKycVerified,
                          requiresCollateral: o.requiresCollateral ?? true,
                          collateralSmallPercent: String(o.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT),
                          collateralLargePercent: String(o.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT),
                          collateralThresholdUSD: String(o.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD),
                          minRequiredTransactions: String(o.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS),
                          minTransactionVolumeUSD: String(o.minTransactionVolumeUSD ?? 0),
                          lateRepaymentGraceDays: String(o.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS),
                          lateRepaymentFeePercent: String(o.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT),
                          lateRepaymentTerms: o.lateRepaymentTerms || DEFAULT_LATE_REPAYMENT_TERMS,
                          approvalCriteria: o.approvalCriteria || DEFAULT_LOAN_APPROVAL_CRITERIA,
                          otherConditions: o.otherConditions || '',
                          status: o.status,
                        })
                      }
                      className="text-xs text-[#FA6800] hover:underline font-semibold cursor-pointer"
                    >
                      Edit Offer
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Applications Table */}
            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1A1D26]">Loan Applications ({loans.length})</h3>
                <span className="text-xs font-mono text-slate-500">{repayments.length} repayments logged</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Ref</th>
                      <th className="p-3">Client</th>
                      <th className="p-3">Offer &amp; Term</th>
                      <th className="p-3">Principal</th>
                      <th className="p-3">Collateral</th>
                      <th className="p-3">Outstanding</th>
                      <th className="p-3">Notes / Info</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loans.map((l) => {
                      const needsCollateralVerify = l.collateralRequired && l.collateralStatus !== 'VERIFIED';
                      const canReleaseCollateral =
                        Boolean(l.collateralRequired) &&
                        (l.status === 'REPAID' || l.status === 'REJECTED') &&
                        l.collateralStatus !== 'RELEASED' &&
                        l.collateralStatus !== 'NOT_REQUIRED';

                      return (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="p-3 text-[#1A1D26] font-bold">{l.referenceNumber}</td>
                          <td className="p-3 text-slate-700">{l.customerId}</td>
                          <td className="p-3 font-sans text-[#1A1D26]">
                            <div>{l.offerName}</div>
                            <div className="text-[11px] text-slate-500">{l.durationMonths}m @ {l.monthlyInterestRatePercent}%/mo</div>
                          </td>
                          <td className="p-3 text-[#1A1D26] font-bold">{fmtUSD(l.principalAmountUSD)}</td>
                          <td className="p-3 text-[#1A1D26]">
                            {l.collateralRequired ? (
                              <div className="space-y-0.5">
                                <div className="font-bold">
                                  {fmtUSD(l.collateralRequiredUSD || 0)} ({l.collateralPercent || 0}%)
                                </div>
                                <div
                                  className={`text-[10px] font-bold ${
                                    l.collateralStatus === 'VERIFIED'
                                      ? 'text-emerald-700'
                                      : l.collateralStatus === 'REJECTED'
                                      ? 'text-rose-700'
                                      : 'text-[#FA6800]'
                                  }`}
                                >
                                  {l.collateralStatus === 'VERIFIED'
                                    ? 'Collateral Received'
                                    : l.collateralStatus === 'REJECTED'
                                    ? 'Payment Failed'
                                    : l.collateralStatus === 'RELEASED'
                                    ? 'Collateral Released'
                                    : 'Awaiting Payment'}
                                </div>
                                {l.collateralMethod && (
                                  <div className="text-[10px] text-slate-500">
                                    {l.collateralMethod === 'BALANCE_PLEDGE' ? 'Balance Pledge' : `${l.collateralAsset || 'Crypto'} Escrow`}
                                  </div>
                                )}
                                {l.collateralTxHash && (
                                  <div className="text-[10px] text-slate-500 truncate max-w-[140px]" title={l.collateralTxHash}>
                                    TX: {l.collateralTxHash}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">None</span>
                            )}
                          </td>
                          <td className="p-3 text-[#FA6800] font-bold">{fmtUSD(l.outstandingBalanceUSD)}</td>
                          <td className="p-3 font-sans text-slate-700 max-w-[180px]">
                            <div className="truncate">{l.purpose}</div>
                            {l.clientInfoResponse && (
                              <div className="text-[11px] text-emerald-700 truncate">Reply: {l.clientInfoResponse}</div>
                            )}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#FFF0E5] border border-[#FADBC5] text-[#FA6800]">
                              {l.status}
                            </span>
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                              {l.collateralRequired && l.collateralStatus === 'PENDING_VERIFICATION' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => handleCollateralAction(l.id, 'verify')}
                                    className="px-2.5 py-1 rounded bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-[11px] cursor-pointer"
                                  >
                                    Verify Collateral
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => {
                                      setRejectModal({
                                        kind: 'collateral',
                                        id: l.id,
                                        label: `Collateral · ${l.referenceNumber}`,
                                        defaultReason: 'Submitted collateral proof could not be verified on-chain',
                                      });
                                      setRejectReasonInput('Submitted collateral proof could not be verified on-chain');
                                    }}
                                    className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                                  >
                                    Reject Proof
                                  </button>
                                </>
                              )}
                              {(l.status === 'PENDING' || l.status === 'INFO_REQUESTED') && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isProcessing || needsCollateralVerify}
                                    title={needsCollateralVerify ? 'Verify required collateral before approving' : 'Approve Loan'}
                                    onClick={() => handleLoanAction(l.id, 'approve')}
                                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLoanInfoModal({ id: l.id, refNo: l.referenceNumber });
                                      setLoanInfoQuestion('Please provide additional income or collateral details.');
                                    }}
                                    className="px-2.5 py-1 rounded bg-white border border-slate-300 text-[#1A1D26] text-[11px] cursor-pointer"
                                  >
                                    Req Info
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectModal({
                                        kind: 'loan',
                                        id: l.id,
                                        label: `Loan ${l.referenceNumber}`,
                                        defaultReason: 'Credit eligibility criteria not satisfied at this time',
                                      });
                                      setRejectReasonInput('Credit eligibility criteria not satisfied at this time');
                                    }}
                                    className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {l.status === 'APPROVED' && (
                                <button
                                  type="button"
                                  disabled={isProcessing || needsCollateralVerify}
                                  onClick={() => handleLoanAction(l.id, 'disburse')}
                                  className="px-2.5 py-1 rounded bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                                >
                                  Disburse Funds
                                </button>
                              )}
                              {canReleaseCollateral && (
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() => handleCollateralAction(l.id, 'release')}
                                  className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px] cursor-pointer"
                                >
                                  Release Collateral
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 8. MINING TAB */}
        {activeTab === 'mining' && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-[#1A1D26]">Mining Validator Packages &amp; Logs</h2>
                <p className="text-xs text-slate-600">Configure validator packages and monitor 24-hour mining logs.</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingMiningPkg({
                    name: '',
                    description: '',
                    hashRateTH: 1.45,
                    multiplier: 1.0,
                    dailyCapUSDT: 5.0,
                    durationHours: 24,
                    minAccountBalanceUSD: 0,
                    status: 'ACTIVE',
                  })
                }
                className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Mining Package</span>
              </button>
            </div>

            {editingMiningPkg && (
              <form onSubmit={handleSaveMiningPackage} className="p-6 rounded-2xl border border-[#FADBC5] bg-white space-y-4 text-xs shadow-xs">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Package Name"
                    value={editingMiningPkg.name || ''}
                    onChange={(e) => setEditingMiningPkg({ ...editingMiningPkg, name: e.target.value })}
                    className={inputClass}
                  />
                  <input
                    type="number"
                    step="0.05"
                    required
                    placeholder="Hashrate TH/s"
                    value={editingMiningPkg.hashRateTH ?? 1.45}
                    onChange={(e) => setEditingMiningPkg({ ...editingMiningPkg, hashRateTH: parseFloat(e.target.value) })}
                    className={`${inputClass} font-mono`}
                  />
                  <input
                    type="number"
                    step="0.1"
                    required
                    placeholder="Multiplier (e.g. 1.5)"
                    value={editingMiningPkg.multiplier ?? 1}
                    onChange={(e) => setEditingMiningPkg({ ...editingMiningPkg, multiplier: parseFloat(e.target.value) })}
                    className={`${inputClass} font-mono`}
                  />
                  <input
                    type="number"
                    step="1"
                    required
                    placeholder="Daily Cap USDT"
                    value={editingMiningPkg.dailyCapUSDT ?? 5}
                    onChange={(e) => setEditingMiningPkg({ ...editingMiningPkg, dailyCapUSDT: parseFloat(e.target.value) })}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <input
                  type="text"
                  placeholder="Description"
                  value={editingMiningPkg.description || ''}
                  onChange={(e) => setEditingMiningPkg({ ...editingMiningPkg, description: e.target.value })}
                  className={`w-full ${inputClass}`}
                />
                <div className="flex gap-2">
                  <button type="submit" disabled={isProcessing} className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold cursor-pointer">
                    Save Package
                  </button>
                  <button type="button" onClick={() => setEditingMiningPkg(null)} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] cursor-pointer">
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {miningPackages.map((p) => (
                <div key={p.id} className="p-5 rounded-2xl border border-slate-200 bg-white space-y-2 shadow-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-[#1A1D26] text-sm">{p.name}</h3>
                    <span className="text-xs font-mono font-bold text-[#FA6800]">{p.multiplier}x</span>
                  </div>
                  <p className="text-xs text-slate-600">{p.description}</p>
                  <div className="text-xs font-mono text-slate-700">
                    {p.hashRateTH} TH/s · Cap ${p.dailyCapUSDT} USDT · {p.status}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingMiningPkg(p)}
                    className="text-xs text-[#FA6800] hover:underline font-semibold cursor-pointer"
                  >
                    Edit Package
                  </button>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="p-4 border-b border-slate-200 text-sm font-bold text-[#1A1D26]">
                Client Mining Activity Logs ({miningLogs.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Time</th>
                      <th className="p-3">Client</th>
                      <th className="p-3">Package</th>
                      <th className="p-3">Hashrate</th>
                      <th className="p-3">AETHEL</th>
                      <th className="p-3 text-right">USDT Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {miningLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-3 text-slate-500">{new Date(log.completedAt).toLocaleString()}</td>
                        <td className="p-3 text-[#1A1D26] font-bold">{log.customerId}</td>
                        <td className="p-3 font-sans text-[#1A1D26]">{log.packageName}</td>
                        <td className="p-3 text-slate-700">{log.hashRateTH} TH/s</td>
                        <td className="p-3 text-[#FA6800] font-bold">+{log.aethelEarned.toFixed(4)}</td>
                        <td className="p-3 text-right text-emerald-700 font-bold">+${log.usdtEquivalent.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 9. LEDGER TAB */}
        {activeTab === 'ledger' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-[#1A1D26]">Platform Double-Entry Ledger ({filteredLedger.length})</h2>
                <p className="text-xs text-slate-600">Real-time record of all account credits and debits.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Search client or ref..."
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-[#1A1D26]"
                />
                <select
                  value={ledgerTypeFilter}
                  onChange={(e) => setLedgerTypeFilter(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-[#1A1D26]"
                >
                  <option value="ALL">All Types</option>
                  <option value="DEPOSIT_CONFIRMED">DEPOSIT_CONFIRMED</option>
                  <option value="INVESTMENT_COMMITTED">INVESTMENT_COMMITTED</option>
                  <option value="INVESTMENT_EARNINGS">INVESTMENT_EARNINGS</option>
                  <option value="LOAN_DISBURSED">LOAN_DISBURSED</option>
                  <option value="LOAN_REPAYMENT">LOAN_REPAYMENT</option>
                  <option value="LOAN_COLLATERAL_LOCK">LOAN_COLLATERAL_LOCK</option>
                  <option value="LOAN_COLLATERAL_RELEASE">LOAN_COLLATERAL_RELEASE</option>
                  <option value="TRANSFER_OUT">TRANSFER_OUT</option>
                  <option value="TRANSFER_IN">TRANSFER_IN</option>
                  <option value="WITHDRAWAL_LOCK">WITHDRAWAL_LOCK</option>
                </select>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Date</th>
                      <th className="p-3">Client</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Description</th>
                      <th className="p-3">Amount</th>
                      <th className="p-3 text-right">Bal After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLedger.slice(0, 120).map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50">
                        <td className="p-3 text-slate-500">{new Date(entry.timestamp).toLocaleString()}</td>
                        <td className="p-3 text-[#1A1D26] font-bold">{entry.customerId}</td>
                        <td className="p-3 text-[#FA6800]">{entry.type}</td>
                        <td className="p-3 font-sans text-slate-700">{entry.description}</td>
                        <td className={`p-3 font-bold ${entry.amountUSD >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {entry.amountUSD >= 0 ? '+' : '-'}{fmtUSD(Math.abs(entry.amountUSD))}
                        </td>
                        <td className="p-3 text-right text-[#1A1D26]">{fmtUSD(entry.balanceAfterUSD)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 10. NOTIFICATIONS TAB */}
        {activeTab === 'notifications' && (
          <form onSubmit={handleSendNotification} className="max-w-2xl p-6 rounded-2xl border border-slate-200 bg-white space-y-4 text-xs shadow-xs">
            <h2 className="text-xl font-bold text-[#1A1D26]">Client Notifications &amp; Broadcasts</h2>
            <p className="text-slate-600">Send security, loan, treasury, or system alerts to a specific client or all accounts.</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Recipient</label>
                <select
                  value={notifTarget}
                  onChange={(e) => setNotifTarget(e.target.value)}
                  className={`w-full ${inputClass}`}
                >
                  <option value="ALL">All Registered Clients</option>
                  {clients.map((c) => (
                    <option key={c.customerId} value={c.customerId}>
                      {c.customerId} — {c.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Alert Category</label>
                <select
                  value={notifType}
                  onChange={(e) => setNotifType(e.target.value as any)}
                  className={`w-full ${inputClass}`}
                >
                  <option value="SYSTEM">SYSTEM</option>
                  <option value="SECURITY">SECURITY</option>
                  <option value="INVESTMENT">INVESTMENT</option>
                  <option value="LOAN">LOAN</option>
                  <option value="DEPOSIT">DEPOSIT</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Title</label>
              <input
                type="text"
                required
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="e.g. Scheduled Treasury Settlement Notice"
                className={`w-full ${inputClass}`}
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Message Body</label>
              <textarea
                rows={4}
                required
                value={notifBody}
                onChange={(e) => setNotifBody(e.target.value)}
                placeholder="Write clear client notification details..."
                className={`w-full ${inputClass}`}
              />
            </div>

            <button
              type="submit"
              disabled={isProcessing}
              className="px-5 py-2.5 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold flex items-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Dispatch Notification</span>
            </button>
          </form>
        )}

        {/* 11. CUSTODY WALLETS TAB */}
        {activeTab === 'wallets' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-[#1A1D26]">Custody Wallet Addresses</h2>
                <p className="text-xs text-slate-600">
                  Manage verified platform deposit addresses for BTC, USDT (TRC-20), ETH, SOL, and BNB Smart Chain.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingWallet({
                    currency: 'USDT',
                    network: 'Tron (USDT TRC-20)',
                    address: '',
                    qrCodeNote: 'Official custody channel.',
                    isActive: true,
                    minDepositUSD: 100,
                    requiredConfirmations: 19,
                  })
                }
                className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Wallet</span>
              </button>
            </div>

            {editingWallet && (
              <form onSubmit={handleSaveWallet} className="p-6 rounded-2xl border border-[#FADBC5] bg-white space-y-4 max-w-xl text-xs shadow-xs">
                <h3 className="text-sm font-bold text-[#1A1D26]">{editingWallet.id ? 'Edit Wallet' : 'New Custody Wallet'}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={editingWallet.currency}
                    onChange={(e) => {
                      const nextCur = e.target.value as any;
                      const defaultNet =
                        nextCur === 'BTC'
                          ? 'Bitcoin Mainnet (SegWit)'
                          : nextCur === 'USDT'
                          ? 'Tron (USDT TRC-20)'
                          : nextCur === 'ETH'
                          ? 'Ethereum (ERC-20)'
                          : nextCur === 'SOL'
                          ? 'Solana Network'
                          : 'BNB Smart Chain (BEP-20)';
                      const defaultConfs =
                        nextCur === 'BTC'
                          ? 3
                          : nextCur === 'USDT'
                          ? 19
                          : nextCur === 'SOL'
                          ? 32
                          : nextCur === 'BNB'
                          ? 15
                          : 12;
                      setEditingWallet({
                        ...editingWallet,
                        currency: nextCur,
                        network: editingWallet.id ? editingWallet.network : defaultNet,
                        requiredConfirmations: editingWallet.id ? editingWallet.requiredConfirmations : defaultConfs,
                      });
                    }}
                    className={inputClass}
                  >
                    <option value="BTC">Bitcoin (BTC)</option>
                    <option value="USDT">USDT (TRC-20)</option>
                    <option value="ETH">Ethereum (ERC-20)</option>
                    <option value="SOL">Solana (SOL)</option>
                    <option value="BNB">BNB Smart Chain (BEP-20)</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={editingWallet.network || ''}
                    onChange={(e) => setEditingWallet({ ...editingWallet, network: e.target.value })}
                    placeholder="Network"
                    className={inputClass}
                  />
                </div>
                <input
                  type="text"
                  required
                  value={editingWallet.address || ''}
                  onChange={(e) => setEditingWallet({ ...editingWallet, address: e.target.value })}
                  placeholder="Verified Platform Custody Address"
                  className={`w-full ${inputClass} font-mono`}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Min Deposit (USD)</label>
                    <input
                      type="number"
                      min={1}
                      value={editingWallet.minDepositUSD ?? 100}
                      onChange={(e) =>
                        setEditingWallet({ ...editingWallet, minDepositUSD: parseFloat(e.target.value) || 100 })
                      }
                      className={`w-full ${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Required Confirmations</label>
                    <input
                      type="number"
                      min={1}
                      value={editingWallet.requiredConfirmations ?? 12}
                      onChange={(e) =>
                        setEditingWallet({
                          ...editingWallet,
                          requiredConfirmations: parseInt(e.target.value, 10) || 12,
                        })
                      }
                      className={`w-full ${inputClass} font-mono`}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingWallet.isActive !== false}
                    onChange={(e) => setEditingWallet({ ...editingWallet, isActive: e.target.checked })}
                    className="w-4 h-4 accent-[#FA6800]"
                  />
                  <span>Active for Client Deposits</span>
                </label>
                <div className="flex gap-2">
                  <button type="submit" disabled={isProcessing} className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold cursor-pointer">
                    Save Wallet
                  </button>
                  <button type="button" onClick={() => setEditingWallet(null)} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] cursor-pointer">
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {wallets.map((w) => (
                <div key={w.id} className="p-6 rounded-2xl border border-slate-200 bg-white space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1A1D26]">{w.currency} · {w.network}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        w.isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {w.isActive ? 'ACTIVE' : 'DISABLED'}
                    </span>
                  </div>
                  <div className="p-3 bg-[#FFF0E5] rounded-lg border border-[#FADBC5] font-mono text-xs text-[#1A1D26] break-all">
                    {w.address}
                  </div>
                  <div className="flex justify-between items-center text-xs text-slate-600 font-mono">
                    <span>Min ${w.minDepositUSD} · {w.requiredConfirmations} confs</span>
                    <button type="button" onClick={() => setEditingWallet(w)} className="text-[#FA6800] hover:underline font-sans font-semibold cursor-pointer">
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 12. SETTINGS & RATES TAB */}
        {activeTab === 'settings' && (
          <form onSubmit={handleSaveSettings} className="max-w-3xl p-6 sm:p-8 rounded-2xl border border-slate-200 bg-white space-y-5 text-xs shadow-xs">
            <h2 className="text-xl font-bold text-[#1A1D26]">Platform Rates, Limits &amp; Disclosures</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default Weekly Rate (decimal, e.g. 0.02)</label>
                <input
                  type="number"
                  step="0.0025"
                  value={settingsForm.weeklyReturnRate}
                  onChange={(e) => setSettingsForm({ ...settingsForm, weeklyReturnRate: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default Loan Monthly Rate (%)</label>
                <input
                  type="number"
                  step="0.05"
                  value={settingsForm.defaultLoanMonthlyRatePercent}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultLoanMonthlyRatePercent: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Minimum Deposit (USD)</label>
                <input
                  type="number"
                  value={settingsForm.minDepositUSD}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minDepositUSD: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Minimum Withdrawal (USD)</label>
                <input
                  type="number"
                  value={settingsForm.minWithdrawalUSD}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minWithdrawalUSD: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Withdrawal Fee Rate (decimal, e.g. 0.01)</label>
                <input
                  type="number"
                  step="0.005"
                  value={settingsForm.withdrawalFeePercentage}
                  onChange={(e) => setSettingsForm({ ...settingsForm, withdrawalFeePercentage: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Internal Transfer Daily Limit (USD)</label>
                <input
                  type="number"
                  value={settingsForm.internalTransferDailyLimitUSD}
                  onChange={(e) => setSettingsForm({ ...settingsForm, internalTransferDailyLimitUSD: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Minimum Loan Amount (USD)</label>
                <input
                  type="number"
                  min="500"
                  value={settingsForm.minLoanAmountUSD}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minLoanAmountUSD: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Maximum Loan Amount (USD, e.g. 800,000)</label>
                <input
                  type="number"
                  min="5000"
                  value={settingsForm.maxLoanAmountUSD}
                  onChange={(e) => setSettingsForm({ ...settingsForm, maxLoanAmountUSD: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default Loan Monthly Rate (%)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={settingsForm.defaultLoanMonthlyRatePercent}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultLoanMonthlyRatePercent: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Collateral % (Up to Threshold)</label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  value={settingsForm.defaultCollateralSmallPercent}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultCollateralSmallPercent: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Collateral % (&gt;Threshold)</label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  value={settingsForm.defaultCollateralLargePercent}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultCollateralLargePercent: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Collateral Tier Threshold (USD)</label>
                <input
                  type="number"
                  step="100"
                  min="0"
                  value={settingsForm.collateralThresholdUSD}
                  onChange={(e) => setSettingsForm({ ...settingsForm, collateralThresholdUSD: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Required Completed Account Transactions</label>
                <input
                  type="number"
                  min="0"
                  value={settingsForm.minLoanTransactionsRequired}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minLoanTransactionsRequired: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Required Min Transaction Volume (USD)</label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={settingsForm.minLoanTransactionVolumeUSD}
                  onChange={(e) => setSettingsForm({ ...settingsForm, minLoanTransactionVolumeUSD: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Late Repayment Grace Period (Days)</label>
                <input
                  type="number"
                  min="0"
                  value={settingsForm.lateRepaymentGraceDays}
                  onChange={(e) => setSettingsForm({ ...settingsForm, lateRepaymentGraceDays: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Late Repayment Monthly Fee (%)</label>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  value={settingsForm.lateRepaymentFeePercent}
                  onChange={(e) => setSettingsForm({ ...settingsForm, lateRepaymentFeePercent: e.target.value })}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Late Repayment Policy Terms</label>
                <textarea
                  rows={2}
                  value={settingsForm.lateRepaymentTerms}
                  onChange={(e) => setSettingsForm({ ...settingsForm, lateRepaymentTerms: e.target.value })}
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Loan Approval Criteria</label>
                <textarea
                  rows={2}
                  value={settingsForm.loanApprovalCriteria}
                  onChange={(e) => setSettingsForm({ ...settingsForm, loanApprovalCriteria: e.target.value })}
                  className={`w-full ${inputClass}`}
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Regulatory Banking Disclosure Notice</label>
              <textarea
                rows={3}
                value={settingsForm.bankingNotice}
                onChange={(e) => setSettingsForm({ ...settingsForm, bankingNotice: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>

            <div className="flex flex-wrap gap-6 text-[#1A1D26]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.loanRequiresKycVerified}
                  onChange={(e) => setSettingsForm({ ...settingsForm, loanRequiresKycVerified: e.target.checked })}
                />
                <span>Require Verified KYC Across All Loan Facilities</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.legalTermsApproved}
                  onChange={(e) => setSettingsForm({ ...settingsForm, legalTermsApproved: e.target.checked })}
                />
                <span>Investment Activation Enabled (Legal Clearance)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.isReturnGuaranteed}
                  onChange={(e) => setSettingsForm({ ...settingsForm, isReturnGuaranteed: e.target.checked })}
                />
                <span>Guaranteed Returns (keep unchecked unless legally backed)</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isProcessing}
              className="px-6 py-2.5 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold cursor-pointer"
            >
              Save Platform Configuration
            </button>
          </form>
        )}

        {/* 13. REPORTS TAB */}
        {activeTab === 'reports' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-[#1A1D26]">Compliance Reports &amp; CSV Exports</h2>
              <p className="text-xs text-slate-600">Export reconcilable ledger datasets for accounting and audit.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(
                [
                  { key: 'deposits', title: 'Deposits Ledger', count: deposits.length },
                  { key: 'withdrawals', title: 'Withdrawals & Fees', count: withdrawals.length },
                  { key: 'investments', title: 'Investments & Yields', count: investments.length },
                  { key: 'loans', title: 'Loan Applications', count: loans.length },
                  { key: 'transfers', title: 'Internal Transfers', count: transfers.length },
                  { key: 'ledger', title: 'Full Double-Entry Ledger', count: ledger.length },
                ] as const
              ).map((r) => (
                <div key={r.key} className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-[#1A1D26] text-sm">{r.title}</h3>
                    <span className="font-mono text-xs text-[#FA6800] font-semibold">{r.count} rows</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => exportReportCsv(r.key)}
                    className="w-full min-h-[40px] py-2 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-[#1A1D26] text-xs font-mono font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export CSV</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 14. AUDIT TRAIL TAB */}
        {activeTab === 'audit' && (
          <div className="space-y-4">
            <h2 className="text-xl font-bold text-[#1A1D26]">Platform Audit Trail</h2>
            <div className="rounded-2xl border border-slate-100 bg-white overflow-hidden shadow-[0_2px_14px_rgba(26,29,38,0.045)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FFF0E5] text-slate-600">
                      <th className="p-3">Timestamp</th>
                      <th className="p-3">Actor</th>
                      <th className="p-3">Action</th>
                      <th className="p-3">Target</th>
                      <th className="p-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-3 text-slate-500">{new Date(log.timestamp).toLocaleString()}</td>
                        <td className="p-3 text-[#1A1D26]">{log.actorEmail}</td>
                        <td className="p-3 text-emerald-700 font-bold">{log.action}</td>
                        <td className="p-3 text-slate-700">{log.targetType}: {log.targetId}</td>
                        <td className="p-3 font-sans text-slate-700">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* INLINE MODAL: Reject Deposit / Withdrawal / Loan */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 bg-slate-500/30 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1A1D26]">Reject {rejectModal.label}</h3>
              <button type="button" onClick={() => setRejectModal(null)} className="text-slate-500 hover:text-[#1A1D26] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason for client notification</label>
              <textarea
                rows={3}
                required
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
                className={`w-full text-xs ${inputClass}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectModal(null)} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] text-xs cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={isProcessing} className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer">
                Confirm Reject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INLINE MODAL: Request Additional Info on Loan */}
      {loanInfoModal && (
        <div className="fixed inset-0 z-50 bg-slate-500/30 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitLoanInfoRequest}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1A1D26]">Request Info · {loanInfoModal.refNo}</h3>
              <button type="button" onClick={() => setLoanInfoModal(null)} className="text-slate-500 hover:text-[#1A1D26] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Underwriting Question / Document Request</label>
              <textarea
                rows={3}
                required
                value={loanInfoQuestion}
                onChange={(e) => setLoanInfoQuestion(e.target.value)}
                className={`w-full text-xs ${inputClass}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLoanInfoModal(null)} className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] text-xs cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={isProcessing} className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs cursor-pointer">
                Send Request
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INLINE MODAL: Confirm Earnings Accrual Batch */}
      {confirmAccrualOpen && (
        <div className="fixed inset-0 z-50 bg-slate-500/30 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[#1A1D26]">Execute Earnings Accrual Batch?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will calculate and credit scheduled earnings across all active client investment positions using each plan&apos;s configured rate ({((settings?.weeklyReturnRate || 0.02) * 100).toFixed(2)}% default).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAccrualOpen(false)}
                className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-[#1A1D26] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteAccrualBatch}
                className="px-4 py-2 rounded-lg bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs cursor-pointer"
              >
                Run Accrual Batch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLIENT STATEMENT MODAL */}
      {(statementData || loadingStatement) && (
        <div className="fixed inset-0 z-50 bg-slate-500/30 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-lg font-bold text-[#1A1D26] flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#FA6800]" />
                  <span>
                    {loadingStatement
                      ? 'Loading Client Statement...'
                      : `Client Statement — ${statementData?.user.fullName} (${statementData?.user.customerId})`}
                  </span>
                </h3>
                {statementData && (
                  <p className="text-xs text-slate-600 font-mono">
                    {statementData.user.email} · KYC: {statementData.user.kycStatus} · Status: {statementData.user.status}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setStatementData(null)}
                className="p-2 rounded-lg bg-slate-100 text-[#1A1D26] hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {statementData && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-600 font-sans">Available Balance</div>
                    <div className="text-lg font-bold text-emerald-700">{fmtUSD(statementData.overview.availableBalanceUSD)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-600 font-sans">Active Investments</div>
                    <div className="text-lg font-bold text-[#FA6800]">{fmtUSD(statementData.overview.activeInvestmentsUSD)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-600 font-sans">Outstanding Loans</div>
                    <div className="text-lg font-bold text-rose-600">{fmtUSD(statementData.overview.outstandingLoanBalanceUSD)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#FFF0E5] border border-[#FADBC5]">
                    <div className="text-slate-600 font-sans">Mining Balance</div>
                    <div className="text-lg font-bold text-[#1A1D26]">{statementData.overview.miningBalanceAethel.toFixed(2)} AETHEL</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center font-mono text-[11px] text-[#1A1D26]">
                  <div className="p-2 rounded bg-[#FFF0E5] border border-[#FADBC5]">Deposits: {statementData.deposits.length}</div>
                  <div className="p-2 rounded bg-[#FFF0E5] border border-[#FADBC5]">Investments: {statementData.investments.length}</div>
                  <div className="p-2 rounded bg-[#FFF0E5] border border-[#FADBC5]">Loans: {statementData.loans.length}</div>
                  <div className="p-2 rounded bg-[#FFF0E5] border border-[#FADBC5]">Transfers: {statementData.transfers.length}</div>
                  <div className="p-2 rounded bg-[#FFF0E5] border border-[#FADBC5]">Withdrawals: {statementData.withdrawals.length}</div>
                  <div className="p-2 rounded bg-[#FFF0E5] border border-[#FADBC5]">Mining Logs: {statementData.miningLogs.length}</div>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                    Recent Ledger Entries ({statementData.ledger.length})
                  </h4>
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-slate-50 text-xs font-mono tabular-nums">
                    {statementData.ledger.slice(0, 25).map((entry) => (
                      <div key={entry.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-sans text-[#1A1D26] truncate">{entry.description}</div>
                          <div className="text-[10px] text-slate-500">
                            {new Date(entry.timestamp).toLocaleString()} · {entry.type}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={entry.amountUSD >= 0 ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
                            {entry.amountUSD >= 0 ? '+' : '-'}{fmtUSD(Math.abs(entry.amountUSD))}
                          </div>
                          <div className="text-[10px] text-slate-500">Bal {fmtUSD(entry.balanceAfterUSD)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
