import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api, computeAdminPlatformOverview } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { isUserVerified } from '../../lib/countries.ts';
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
  SupportThread,
  SupportMessage,
} from '../../types/index.ts';
import {
  LayoutDashboard,
  Users,
  UserCheck,
  UserX,
  MessageSquare,
  Wallet,
  ArrowLeftRight,
  Settings,
  LogOut,
  ShieldCheck,
  RefreshCw,
  Search,
  Download,
  Plus,
  Play,
  X,
  Send,
  Eye,
  Ban,
  CheckCircle2,
  Trash2,
  DollarSign,
  AlertTriangle,
  Menu,
  ChevronLeft,
  Pickaxe,
  KeyRound,
  EyeOff,
} from 'lucide-react';

interface AdminDashboardProps {
  onNavigate?: (view: string) => void;
}

type AdminSection =
  | 'dashboard'
  | 'clients'
  | 'verified'
  | 'unverified'
  | 'messages'
  | 'balances'
  | 'transactions'
  | 'settings';

type TransactionsSubTab =
  | 'ledger'
  | 'deposits'
  | 'withdrawals'
  | 'transfers'
  | 'investments'
  | 'loans'
  | 'mining';

type SettingsSubTab = 'general' | 'wallets' | 'notifications' | 'reports' | 'audit' | 'security';

type BalanceMode = 'main' | 'mining';

type ClientInspectorTab = 'details' | 'balances' | 'transactions';

type ClientWithOverview = User & { financialOverview: ClientFinancialOverview };
type ClientStatementData = Awaited<ReturnType<typeof api.getClientStatement>>;

const fmtUSD = (val: number) =>
  `$${(Number(val) || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const AdminDashboard: React.FC<AdminDashboardProps> = () => {
  const { adminUser, adminLogout: logout } = useAuth();
  const [activeSection, setActiveSection] = useState<AdminSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Core data states
  const [overview, setOverview] = useState<AdminPlatformOverview | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [clients, setClients] = useState<ClientWithOverview[]>([]);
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
  const [hasLoadedClients, setHasLoadedClients] = useState(false);

  // Feedback & busy flags
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [isProcessing, setIsProcessing] = useState(false);

  // Client Management Filters & Inspector
  const [clientSearch, setClientSearch] = useState('');
  const [clientVerificationFilter, setClientVerificationFilter] = useState<'ALL' | 'VERIFIED' | 'UNVERIFIED'>('ALL');
  const [inspectedClient, setInspectedClient] = useState<ClientWithOverview | null>(null);
  const [inspectorTab, setInspectorTab] = useState<ClientInspectorTab>('details');
  const [statementData, setStatementData] = useState<ClientStatementData | null>(null);
  const [loadingStatement, setLoadingStatement] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ClientWithOverview | null>(null);
  const [blockTarget, setBlockTarget] = useState<ClientWithOverview | null>(null);
  const [issuingRecoveryCode, setIssuingRecoveryCode] = useState(false);
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<{
    customerId: string;
    code: string;
    expiresAt: string;
  } | null>(null);

  // Live Support Chat State
  const [supportThreads, setSupportThreads] = useState<SupportThread[]>([]);
  const [hasLoadedSupportThreads, setHasLoadedSupportThreads] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [supportSearch, setSupportSearch] = useState('');
  const [supportReply, setSupportReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [supportReplyError, setSupportReplyError] = useState<string | null>(null);
  const supportEndRef = useRef<HTMLDivElement | null>(null);

  // Balance Management State
  const [balanceMode, setBalanceMode] = useState<BalanceMode>('main');
  const [balanceSearch, setBalanceSearch] = useState('');
  const [selectedBalanceClientId, setSelectedBalanceClientId] = useState<string>('');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustDescription, setAdjustDescription] = useState('');
  const [confirmAdjustModal, setConfirmAdjustModal] = useState<{
    client: ClientWithOverview;
    amountUSD: number;
    description: string;
    previousBalanceUSD: number;
    newBalanceUSD: number;
  } | null>(null);
  const [lastAdjustmentReceipt, setLastAdjustmentReceipt] = useState<{
    referenceNumber: string;
    customerId: string;
    clientName: string;
    amountUSD: number;
    newBalanceUSD: number;
    description: string;
    adminEmail: string;
  } | null>(null);

  // Mining Coin Balance Management State
  const [miningAdjustAmount, setMiningAdjustAmount] = useState('');
  const [miningAdjustDescription, setMiningAdjustDescription] = useState('');
  const [confirmMiningAdjustModal, setConfirmMiningAdjustModal] = useState<{
    client: ClientWithOverview;
    amountAethel: number;
    description: string;
    previousBalanceAethel: number;
    newBalanceAethel: number;
    idempotencyKey: string;
  } | null>(null);
  const [lastMiningAdjustmentReceipt, setLastMiningAdjustmentReceipt] = useState<{
    referenceNumber: string;
    customerId: string;
    clientName: string;
    amountAethel: number;
    newBalanceAethel: number;
    description: string;
    adminEmail: string;
  } | null>(null);
  const [inspectorTxMode, setInspectorTxMode] = useState<'ledger' | 'mining'>('ledger');

  // Admin Security (Password Rotation) State
  const [currentAdminPassword, setCurrentAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmNewAdminPassword, setConfirmNewAdminPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSecurityPasswords, setShowSecurityPasswords] = useState(false);

  // Transactions & Settings Sub-Tabs
  const [txSubTab, setTxSubTab] = useState<TransactionsSubTab>('ledger');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('general');
  const [depositFilter, setDepositFilter] = useState<string>('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('ALL');

  // Action Modals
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

  // CRUD Forms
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

  // Notifications broadcast state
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

  const notify = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 5000);
  }, []);

  const loadAdminData = useCallback(
    async (silentOrEvent?: boolean | React.SyntheticEvent) => {
      const silent = silentOrEvent === true;
      const results = await Promise.allSettled([
        api.getSettings(),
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
        api.getAdminSupportThreads(),
      ]);

      const [
        setRes,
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
        supRes,
      ] = results;

      const resolvedSettings = setRes.status === 'fulfilled' ? setRes.value.settings : null;
      const resolvedDeposits = depRes.status === 'fulfilled' ? depRes.value.deposits : [];
      const resolvedInvestments = invRes.status === 'fulfilled' ? invRes.value.investments : [];
      const resolvedWithdrawals = withRes.status === 'fulfilled' ? withRes.value.withdrawals : [];
      const resolvedLoans = loanRes.status === 'fulfilled' ? loanRes.value.loans : [];
      const resolvedRepayments = loanRes.status === 'fulfilled' ? loanRes.value.repayments : [];
      const resolvedTransfers = trfRes.status === 'fulfilled' ? trfRes.value.transfers : [];
      const resolvedLedger = ledRes.status === 'fulfilled' ? ledRes.value.ledger : [];
      const resolvedThreads = supRes.status === 'fulfilled' ? supRes.value.threads : [];

      if (resolvedSettings) {
        setSettings(resolvedSettings);
        if (!silent) {
          setSettingsForm({
            weeklyReturnRate: String(resolvedSettings.weeklyReturnRate ?? 0.02),
            isReturnGuaranteed: Boolean(resolvedSettings.isReturnGuaranteed),
            minDepositUSD: String(resolvedSettings.minDepositUSD ?? 100),
            minWithdrawalUSD: String(resolvedSettings.minWithdrawalUSD ?? 50),
            withdrawalFeePercentage: String(resolvedSettings.withdrawalFeePercentage ?? 0.01),
            defaultLoanMonthlyRatePercent: String(resolvedSettings.defaultLoanMonthlyRatePercent ?? 1.5),
            minLoanAmountUSD: String(resolvedSettings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD),
            maxLoanAmountUSD: String(resolvedSettings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD),
            defaultCollateralSmallPercent: String(
              resolvedSettings.defaultCollateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT
            ),
            defaultCollateralLargePercent: String(
              resolvedSettings.defaultCollateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT
            ),
            collateralThresholdUSD: String(
              resolvedSettings.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD
            ),
            minLoanTransactionsRequired: String(
              resolvedSettings.minLoanTransactionsRequired ?? DEFAULT_MIN_LOAN_TRANSACTIONS
            ),
            minLoanTransactionVolumeUSD: String(resolvedSettings.minLoanTransactionVolumeUSD ?? 0),
            loanRequiresKycVerified: Boolean(resolvedSettings.loanRequiresKycVerified),
            lateRepaymentGraceDays: String(
              resolvedSettings.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS
            ),
            lateRepaymentFeePercent: String(
              resolvedSettings.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT
            ),
            lateRepaymentTerms: resolvedSettings.lateRepaymentTerms || DEFAULT_LATE_REPAYMENT_TERMS,
            loanApprovalCriteria: resolvedSettings.loanApprovalCriteria || DEFAULT_LOAN_APPROVAL_CRITERIA,
            internalTransferFeePercent: String(resolvedSettings.internalTransferFeePercent ?? 0),
            internalTransferDailyLimitUSD: String(resolvedSettings.internalTransferDailyLimitUSD ?? 25000),
            miningTokenPriceUSDT: String(resolvedSettings.miningTokenPriceUSDT ?? 0.056),
            bankingNotice: resolvedSettings.bankingNotice || '',
            legalTermsApproved: Boolean(resolvedSettings.legalTermsApproved),
          });
        }
      }

      if (depRes.status === 'fulfilled') setDeposits(resolvedDeposits);
      if (planRes.status === 'fulfilled') setInvestmentPlans(planRes.value.plans);
      if (invRes.status === 'fulfilled') setInvestments(resolvedInvestments);
      if (withRes.status === 'fulfilled') setWithdrawals(resolvedWithdrawals);
      if (loRes.status === 'fulfilled') setLoanOffers(loRes.value.offers);
      if (loanRes.status === 'fulfilled') {
        setLoans(resolvedLoans);
        setRepayments(resolvedRepayments);
      }
      if (trfRes.status === 'fulfilled') setTransfers(resolvedTransfers);
      if (mpRes.status === 'fulfilled') setMiningPackages(mpRes.value.packages);
      if (mlRes.status === 'fulfilled') setMiningLogs(mlRes.value.logs);
      if (ledRes.status === 'fulfilled') setLedger(resolvedLedger);
      if (walRes.status === 'fulfilled') setWallets(walRes.value.wallets);
      if (audRes.status === 'fulfilled') setAuditLogs(audRes.value.auditLogs);
      if (supRes.status === 'fulfilled') {
        setSupportThreads(resolvedThreads);
        setHasLoadedSupportThreads(true);
        setSupportError(null);
      } else {
        setSupportError(
          (supRes.reason as { message?: string })?.message || 'Unable to load support threads.'
        );
      }

      let clientsFailure: unknown = null;
      let loadedClientsList: ClientWithOverview[] | null = null;
      try {
        const clientsRes = await api.getClients({
          deposits: resolvedDeposits,
          investments: resolvedInvestments,
          withdrawals: resolvedWithdrawals,
          loans: resolvedLoans,
          transfers: resolvedTransfers,
          ledger: resolvedLedger,
          settings: resolvedSettings || undefined,
        });
        loadedClientsList = clientsRes.clients;
        setClients(clientsRes.clients);
        setHasLoadedClients(true);
      } catch (err) {
        clientsFailure = err;
      }

      if (loadedClientsList) {
        setOverview(
          computeAdminPlatformOverview({
            clients: loadedClientsList,
            deposits: resolvedDeposits,
            investments: resolvedInvestments,
            withdrawals: resolvedWithdrawals,
            loans: resolvedLoans,
            repayments: resolvedRepayments,
            transfers: resolvedTransfers,
            threads: resolvedThreads,
          })
        );
      } else if (!silent) {
        try {
          const ovData = await api.getAdminOverview();
          setOverview(ovData.overview);
        } catch (err) {
          if (!clientsFailure) clientsFailure = err;
        }
      }

      if (!silent && clientsFailure) {
        notify(
          (clientsFailure as { message?: string })?.message || 'Unable to refresh all admin records.',
          'error'
        );
      }
    },
    [notify]
  );

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData, adminUser?.id]);

  // Keep admin metrics, client verification states, and messages synchronized across tabs & reloads
  useEffect(() => {
    const syncSilently = () => {
      void loadAdminData(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncSilently();
      }
    };

    window.addEventListener('focus', syncSilently);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncSilently();
      }
    }, 30000);

    return () => {
      window.removeEventListener('focus', syncSilently);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, [loadAdminData]);

  // Real-time client registration synchronization (updates client roster immediately on new signup)
  useEffect(() => {
    if (!adminUser?.id) return;
    let debounceTimer: number | undefined;
    const unsub = api.subscribeAdminClients(
      () => {
        if (debounceTimer) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(() => {
          void loadAdminData(true);
        }, 300);
      },
      (err) => {
        notify(err?.message || 'Unable to listen for new client registrations.', 'error');
      }
    );
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      unsub();
    };
  }, [adminUser?.id, loadAdminData, notify]);

  // Real-time customer support subscription (attached once authenticated adminUser is active)
  useEffect(() => {
    if (!adminUser?.id) return;
    const targetThreadId = activeSection === 'messages' ? selectedThreadId : null;
    if (!targetThreadId) {
      setSupportMessages([]);
    }
    let markingRead = false;
    const unsub = api.subscribeAdminSupport(
      targetThreadId,
      (threads) => {
        setSupportError(null);
        setSupportThreads(threads);
        setHasLoadedSupportThreads(true);
        if (activeSection === 'messages' && targetThreadId && !markingRead) {
          const active = threads.find(
            (t) =>
              t.id === targetThreadId ||
              t.userId === targetThreadId ||
              t.customerId === targetThreadId
          );
          if (active && active.unreadByAdminCount > 0) {
            markingRead = true;
            api
              .markSupportThreadReadByAdmin(active.userId || active.id)
              .catch(() => {})
              .finally(() => {
                markingRead = false;
              });
          }
        }
      },
      (messages) => {
        setSupportError(null);
        setSupportMessages(messages);
      },
      (err) => {
        setSupportError(err?.message || 'Unable to sync support messages.');
      }
    );
    return unsub;
  }, [adminUser?.id, activeSection, selectedThreadId]);

  useEffect(() => {
    if (activeSection === 'messages' && selectedThreadId) {
      supportEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [supportMessages.length, activeSection, selectedThreadId]);

  // Derived Dashboard Counts (always consistent with live persisted clients + threads)
  const verifiedClientsList = useMemo(
    () => clients.filter((c) => isUserVerified(c)),
    [clients]
  );
  const unverifiedClientsList = useMemo(
    () => clients.filter((c) => !isUserVerified(c)),
    [clients]
  );
  const blockedClientsList = useMemo(
    () => clients.filter((c) => c.status === 'SUSPENDED'),
    [clients]
  );
  const totalClientsCount = useMemo(
    () => (hasLoadedClients ? clients.length : overview?.totalRegisteredClients ?? 0),
    [hasLoadedClients, clients.length, overview?.totalRegisteredClients]
  );
  const verifiedClientsCount = useMemo(
    () => (hasLoadedClients ? verifiedClientsList.length : overview?.verifiedClients ?? 0),
    [hasLoadedClients, verifiedClientsList.length, overview?.verifiedClients]
  );
  const unverifiedClientsCount = useMemo(
    () => (hasLoadedClients ? unverifiedClientsList.length : overview?.unverifiedClients ?? 0),
    [hasLoadedClients, unverifiedClientsList.length, overview?.unverifiedClients]
  );
  const blockedClientsCount = useMemo(
    () => (hasLoadedClients ? blockedClientsList.length : overview?.blockedAccounts ?? 0),
    [hasLoadedClients, blockedClientsList.length, overview?.blockedAccounts]
  );
  const totalPlatformBalancesUSD = useMemo(
    () =>
      hasLoadedClients
        ? Math.round(
            clients.reduce((acc, c) => acc + (c.financialOverview?.availableBalanceUSD || 0), 0) *
              100
          ) / 100
        : overview?.totalPlatformBalancesUSD ?? 0,
    [hasLoadedClients, clients, overview?.totalPlatformBalancesUSD]
  );
  const totalUnreadMessages = useMemo(
    () =>
      hasLoadedSupportThreads
        ? supportThreads.reduce((acc, t) => acc + (t.unreadByAdminCount || 0), 0)
        : overview?.unreadSupportMessagesCount ?? 0,
    [hasLoadedSupportThreads, supportThreads, overview?.unreadSupportMessagesCount]
  );

  const pendingDepositsCount = deposits.filter(
    (d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED'
  ).length;
  const pendingWithdrawalsCount = withdrawals.filter(
    (w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED'
  ).length;
  const pendingLoansCount = loans.filter((l) =>
    ['PENDING', 'INFO_REQUESTED', 'APPROVED'].includes(l.status)
  ).length;
  const totalPendingTxQueue = pendingDepositsCount + pendingWithdrawalsCount + pendingLoansCount;

  // Filtered client lists
  const filterClientsList = useCallback(
    (mode: 'all' | 'verified' | 'unverified') => {
      const q = clientSearch.trim().toLowerCase();
      return clients.filter((c) => {
        const verified = isUserVerified(c);
        if (mode === 'verified' && !verified) return false;
        if (mode === 'unverified' && verified) return false;
        if (mode === 'all') {
          if (clientVerificationFilter === 'VERIFIED' && !verified) return false;
          if (clientVerificationFilter === 'UNVERIFIED' && verified) return false;
        }
        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.customerId.toLowerCase().includes(q)
        );
      });
    },
    [clients, clientSearch, clientVerificationFilter]
  );

  const selectedBalanceClient = useMemo(
    () =>
      clients.find(
        (c) => c.customerId === selectedBalanceClientId || c.id === selectedBalanceClientId
      ) || null,
    [clients, selectedBalanceClientId]
  );

  const filteredBalanceClients = useMemo(() => {
    const q = balanceSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.customerId.toLowerCase().includes(q)
    );
  }, [clients, balanceSearch]);

  const adminAdjustmentsHistory = useMemo(
    () => ledger.filter((l) => l.type === 'ADMIN_BALANCE_ADJUSTMENT'),
    [ledger]
  );

  const adminMiningAdjustmentsHistory = useMemo(
    () =>
      miningLogs.filter(
        (m) => m.recordType === 'ADMIN_ADJUSTMENT' || m.packageId === 'admin-mining-credit'
      ),
    [miningLogs]
  );

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledger.filter((l) => {
      const matchesType = ledgerTypeFilter === 'ALL' || l.type === ledgerTypeFilter;
      const matchesQuery =
        !q ||
        l.customerId.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q) ||
        l.referenceId.toLowerCase().includes(q);
      return matchesType && matchesQuery;
    });
  }, [ledger, ledgerSearch, ledgerTypeFilter]);

  // Handlers
  const openClientInspector = async (
    client: ClientWithOverview,
    initialTab: ClientInspectorTab = 'details'
  ) => {
    setInspectedClient(client);
    setInspectorTab(initialTab);
    setIssuedRecoveryCode(null);
    setLoadingStatement(true);
    try {
      const data = await api.getClientStatement(client.customerId);
      setStatementData(data);
    } catch (err: any) {
      notify(err?.message || 'Unable to load client transaction history.', 'error');
    } finally {
      setLoadingStatement(false);
    }
  };

  const handleIssueRecoveryCode = async (customerId: string) => {
    if (issuingRecoveryCode) return;
    setIssuingRecoveryCode(true);
    try {
      const res = await api.issueAdminRecoveryCode(customerId);
      setIssuedRecoveryCode({
        customerId,
        code: res.code,
        expiresAt: res.expiresAt,
      });
      notify(`Recovery code issued for ${customerId} (expires in 30 minutes).`);
    } catch (err: any) {
      notify(err?.message || 'Failed issuing recovery code.', 'error');
    } finally {
      setIssuingRecoveryCode(false);
    }
  };

  const handleToggleClientStatus = async (client: ClientWithOverview) => {
    const newStatus = client.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setIsProcessing(true);
    try {
      await api.updateClientStatus(client.customerId, newStatus);
      notify(
        newStatus === 'SUSPENDED'
          ? `Account ${client.customerId} blocked. Access revoked immediately.`
          : `Account ${client.customerId} unblocked and restored.`
      );
      setBlockTarget(null);
      await loadAdminData();
      if (inspectedClient?.customerId === client.customerId) {
        setInspectedClient((prev) => (prev ? { ...prev, status: newStatus } : null));
      }
    } catch (err: any) {
      notify(err?.message || 'Failed updating account status.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeleteClient = async () => {
    if (!deleteTarget) return;
    setIsProcessing(true);
    try {
      const res = await api.deleteClient(deleteTarget.customerId);
      notify(res.message);
      if (inspectedClient?.customerId === deleteTarget.customerId) {
        setInspectedClient(null);
        setStatementData(null);
      }
      if (selectedBalanceClientId === deleteTarget.customerId) {
        setSelectedBalanceClientId('');
      }
      setDeleteTarget(null);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed deleting client account.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUpdateKyc = async (customerId: string, newKyc: string) => {
    try {
      await api.updateClientKyc(customerId, newKyc);
      notify(`Verification status for ${customerId} updated to ${newKyc}.`);
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Failed updating verification status.', 'error');
    }
  };

  const handlePrepareBalanceAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBalanceClient) {
      notify('Select a client account first.', 'error');
      return;
    }
    const amt = Math.round((parseFloat(adjustAmount) || 0) * 100) / 100;
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Enter a valid positive amount in USD.', 'error');
      return;
    }
    const desc = adjustDescription.trim();
    if (desc.length < 3) {
      notify('Enter a clear transaction description (minimum 3 characters).', 'error');
      return;
    }
    const prevBal = selectedBalanceClient.financialOverview.availableBalanceUSD || 0;
    setConfirmAdjustModal({
      client: selectedBalanceClient,
      amountUSD: amt,
      description: desc,
      previousBalanceUSD: prevBal,
      newBalanceUSD: Math.round((prevBal + amt) * 100) / 100,
    });
  };

  const handleConfirmBalanceAdjustment = async () => {
    if (!confirmAdjustModal || isProcessing) return;
    setIsProcessing(true);
    try {
      const res = await api.adjustClientBalance({
        customerId: confirmAdjustModal.client.customerId,
        amountUSD: confirmAdjustModal.amountUSD,
        description: confirmAdjustModal.description,
      });
      setLastAdjustmentReceipt({
        referenceNumber: res.referenceNumber,
        customerId: confirmAdjustModal.client.customerId,
        clientName: confirmAdjustModal.client.fullName,
        amountUSD: confirmAdjustModal.amountUSD,
        newBalanceUSD: res.newBalanceUSD,
        description: confirmAdjustModal.description,
        adminEmail: adminUser?.email || 'Administrator',
      });
      notify(`Credited ${fmtUSD(confirmAdjustModal.amountUSD)} to ${confirmAdjustModal.client.customerId} (${res.referenceNumber}).`);
      setConfirmAdjustModal(null);
      setAdjustAmount('');
      setAdjustDescription('');
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Balance credit failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePrepareMiningAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBalanceClient) {
      notify('Select a client account first.', 'error');
      return;
    }
    const amt = Math.round((parseFloat(miningAdjustAmount) || 0) * 10000) / 10000;
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Enter a valid positive amount in AETHEL.', 'error');
      return;
    }
    const desc = miningAdjustDescription.trim();
    if (desc.length < 3) {
      notify('Enter an adjustment description (minimum 3 characters).', 'error');
      return;
    }
    const prevBal = selectedBalanceClient.financialOverview.miningBalanceAethel || 0;
    const idemKey = `mna-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setConfirmMiningAdjustModal({
      client: selectedBalanceClient,
      amountAethel: amt,
      description: desc,
      previousBalanceAethel: prevBal,
      newBalanceAethel: Math.round((prevBal + amt) * 10000) / 10000,
      idempotencyKey: idemKey,
    });
  };

  const handleConfirmMiningAdjustment = async () => {
    if (!confirmMiningAdjustModal || isProcessing) return;
    setIsProcessing(true);
    try {
      const res = await api.adjustClientMiningBalance({
        customerId: confirmMiningAdjustModal.client.customerId,
        amountAethel: confirmMiningAdjustModal.amountAethel,
        description: confirmMiningAdjustModal.description,
        idempotencyKey: confirmMiningAdjustModal.idempotencyKey,
      });
      setLastMiningAdjustmentReceipt({
        referenceNumber: res.referenceNumber,
        customerId: confirmMiningAdjustModal.client.customerId,
        clientName: confirmMiningAdjustModal.client.fullName,
        amountAethel: confirmMiningAdjustModal.amountAethel,
        newBalanceAethel: res.newBalanceAethel,
        description: confirmMiningAdjustModal.description,
        adminEmail: adminUser?.email || 'Administrator',
      });
      notify(
        `Credited +${confirmMiningAdjustModal.amountAethel.toFixed(4)} AETHEL to ${confirmMiningAdjustModal.client.customerId} (${res.referenceNumber}).`
      );
      setConfirmMiningAdjustModal(null);
      setMiningAdjustAmount('');
      setMiningAdjustDescription('');
      await loadAdminData();
    } catch (err: any) {
      notify(err?.message || 'Mining coin adjustment failed.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);
    if (!currentAdminPassword || !newAdminPassword) {
      setPasswordFeedback({ type: 'error', text: 'Complete all password fields.' });
      return;
    }
    if (newAdminPassword !== confirmNewAdminPassword) {
      setPasswordFeedback({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    setChangingPassword(true);
    try {
      const res = await api.changeAdminPassword({
        currentPassword: currentAdminPassword,
        newPassword: newAdminPassword,
      });
      setCurrentAdminPassword('');
      setNewAdminPassword('');
      setConfirmNewAdminPassword('');
      setPasswordFeedback({ type: 'success', text: res.message });
      notify(res.message);
      await loadAdminData();
    } catch (err: any) {
      const msg = err?.message || 'Unable to change administrator password.';
      setPasswordFeedback({ type: 'error', text: msg });
      notify(msg, 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleOpenSupportConversation = async (identifier: string) => {
    setSelectedThreadId(identifier);
    setSupportError(null);
    setSupportReplyError(null);
    try {
      const res = await api.getAdminSupportMessages(identifier, true);
      const canonicalId = res.thread?.userId || res.client?.id || identifier;
      if (canonicalId && canonicalId !== identifier) {
        setSelectedThreadId(canonicalId);
      }
      setSupportMessages(res.messages);
      if (res.thread) {
        setSupportThreads((prev) => {
          const exists = prev.some(
            (t) =>
              t.id === res.thread!.id ||
              t.userId === res.thread!.userId ||
              t.customerId === res.thread!.customerId
          );
          if (!exists) return [res.thread!, ...prev];
          return prev.map((t) =>
            t.id === res.thread!.id ||
            t.userId === res.thread!.userId ||
            t.customerId === res.thread!.customerId
              ? res.thread!
              : t
          );
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to load conversation.';
      setSupportError(msg);
      notify(msg, 'error');
    }
  };

  const handleSendAdminReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThreadId || !supportReply.trim() || sendingReply) return;
    setSendingReply(true);
    setSupportReplyError(null);
    try {
      const res = await api.sendAdminSupportReply(selectedThreadId, supportReply.trim());
      setSupportMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setSupportThreads((prev) => {
        const filtered = prev.filter(
          (t) =>
            t.id !== res.thread.id &&
            t.userId !== res.thread.userId &&
            t.customerId !== res.thread.customerId
        );
        return [res.thread, ...filtered];
      });
      setSupportReply('');
    } catch (err: any) {
      const msg = err?.message || 'Failed sending reply. Please retry.';
      setSupportReplyError(msg);
      notify(msg, 'error');
    } finally {
      setSendingReply(false);
    }
  };

  // Transaction & Settings Handlers (preserved)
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
      notify(`Hash verified (Block #${res.blockNumber}) for ${d.referenceNumber || d.id}.`);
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
        minRequiredTransactions: parseInt(editingLoanOffer.minRequiredTransactions, 10) || 0,
        minTransactionVolumeUSD: parseFloat(editingLoanOffer.minTransactionVolumeUSD) || 0,
        lateRepaymentGraceDays:
          parseInt(editingLoanOffer.lateRepaymentGraceDays, 10) || DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
        lateRepaymentFeePercent: Number.isFinite(parseFloat(editingLoanOffer.lateRepaymentFeePercent))
          ? parseFloat(editingLoanOffer.lateRepaymentFeePercent)
          : DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
        lateRepaymentTerms:
          editingLoanOffer.lateRepaymentTerms.trim() || DEFAULT_LATE_REPAYMENT_TERMS,
        approvalCriteria:
          editingLoanOffer.approvalCriteria.trim() || DEFAULT_LOAN_APPROVAL_CRITERIA,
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
    if (!editingWallet || !editingWallet.currency || !editingWallet.address || !editingWallet.network)
      return;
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
        defaultCollateralSmallPercent: Number.isFinite(
          parseFloat(settingsForm.defaultCollateralSmallPercent)
        )
          ? parseFloat(settingsForm.defaultCollateralSmallPercent)
          : DEFAULT_COLLATERAL_SMALL_PERCENT,
        defaultCollateralLargePercent: Number.isFinite(
          parseFloat(settingsForm.defaultCollateralLargePercent)
        )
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
        lateRepaymentTerms:
          settingsForm.lateRepaymentTerms.trim() || DEFAULT_LATE_REPAYMENT_TERMS,
        loanApprovalCriteria:
          settingsForm.loanApprovalCriteria.trim() || DEFAULT_LOAN_APPROVAL_CRITERIA,
        internalTransferFeePercent: parseFloat(settingsForm.internalTransferFeePercent) || 0,
        internalTransferDailyLimitUSD:
          parseFloat(settingsForm.internalTransferDailyLimitUSD) || 25000,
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

  const exportReportCsv = (
    type: 'deposits' | 'withdrawals' | 'investments' | 'loans' | 'transfers' | 'ledger'
  ) => {
    let rows: (string | number)[][] = [];
    const filename = `Aethelgard_${type}_${new Date().toISOString().slice(0, 10)}.csv`;

    if (type === 'deposits') {
      rows = [
        ['ID', 'Ref', 'Customer ID', 'Method', 'Currency', 'Network', 'Amount USD', 'Status', 'Tx Hash', 'Date'],
        ...deposits.map((d) => [
          d.id,
          d.referenceNumber || '',
          d.customerId,
          d.method || 'CRYPTO',
          d.currency,
          d.network,
          d.intendedAmountUSD,
          d.status,
          d.txHash || '',
          d.createdAt,
        ]),
      ];
    } else if (type === 'withdrawals') {
      rows = [
        ['ID', 'Ref', 'Customer ID', 'Currency', 'Amount USD', 'Fee', 'Net', 'Status', 'Destination', 'Date'],
        ...withdrawals.map((w) => [
          w.id,
          w.referenceNumber || '',
          w.customerId,
          w.currency,
          w.amountUSD,
          w.feeUSD,
          w.netAmountUSD,
          w.status,
          w.destinationAddress,
          w.submittedAt,
        ]),
      ];
    } else if (type === 'investments') {
      rows = [
        ['ID', 'Customer ID', 'Plan', 'Principal USD', 'Weekly Rate', 'Earned USD', 'Status', 'Start Date', 'Maturity Date'],
        ...investments.map((i) => [
          i.id,
          i.customerId,
          i.planName || '',
          i.principalAmountUSD,
          i.weeklyRate,
          i.accumulatedEarningsUSD,
          i.status,
          i.startDate,
          i.maturityDate,
        ]),
      ];
    } else if (type === 'loans') {
      rows = [
        ['ID', 'Ref', 'Customer ID', 'Offer', 'Principal USD', 'Rate %/mo', 'Months', 'Total Repay', 'Paid', 'Outstanding', 'Collateral USD', 'Collateral Status', 'Status'],
        ...loans.map((l) => [
          l.id,
          l.referenceNumber,
          l.customerId,
          l.offerName,
          l.principalAmountUSD,
          l.monthlyInterestRatePercent,
          l.durationMonths,
          l.totalRepaymentUSD,
          l.totalPaidUSD,
          l.outstandingBalanceUSD,
          l.collateralRequiredUSD || 0,
          l.collateralStatus || 'NOT_REQUIRED',
          l.status,
        ]),
      ];
    } else if (type === 'transfers') {
      rows = [
        ['ID', 'Ref', 'Sender', 'Recipient', 'Amount USD', 'Fee USD', 'Status', 'Date'],
        ...transfers.map((t) => [
          t.id,
          t.referenceNumber,
          t.senderCustomerId,
          t.recipientCustomerId,
          t.amountUSD,
          t.feeUSD,
          t.status,
          t.createdAt,
        ]),
      ];
    } else {
      rows = [
        ['ID', 'Customer ID', 'Type', 'Amount USD', 'Balance After USD', 'Reference', 'Description', 'Timestamp'],
        ...ledger.map((l) => [
          l.id,
          l.customerId,
          l.type,
          l.amountUSD,
          l.balanceAfterUSD,
          l.referenceId,
          l.description,
          l.timestamp,
        ]),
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

  // Exact 9-item navigation required
  const navItems: {
    id: AdminSection | 'logout';
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'clients', label: 'Clients', icon: Users, badge: totalClientsCount },
    { id: 'verified', label: 'Verified Users', icon: UserCheck, badge: verifiedClientsCount },
    { id: 'unverified', label: 'Unverified Users', icon: UserX, badge: unverifiedClientsCount },
    { id: 'messages', label: 'Messages', icon: MessageSquare, badge: totalUnreadMessages || undefined },
    { id: 'balances', label: 'Balance Management', icon: Wallet },
    {
      id: 'transactions',
      label: 'Transactions',
      icon: ArrowLeftRight,
      badge: totalPendingTxQueue || undefined,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'logout', label: 'Logout', icon: LogOut },
  ];

  const activeNavLabel =
    navItems.find((n) => n.id === activeSection)?.label || 'Dashboard';

  const inputClass =
    'px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] border border-slate-200 text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#D81B60] focus:bg-white transition-colors';

  const renderClientTable = (list: ClientWithOverview[], showFilterPills: boolean) => (
    <div className="space-y-4">
      <div className="aeth-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
          <input
            type="text"
            value={clientSearch}
            onChange={(e) => setClientSearch(e.target.value)}
            placeholder="Search full name, email, or Account ID..."
            className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] placeholder-[#6B7280] focus:outline-none focus:ring-2 focus:ring-[#D81B60]/25"
          />
        </div>
        {showFilterPills && (
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { key: 'ALL', label: `All (${clients.length})` },
                { key: 'VERIFIED', label: `Verified (${verifiedClientsList.length})` },
                { key: 'UNVERIFIED', label: `Unverified (${unverifiedClientsList.length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setClientVerificationFilter(f.key)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  clientVerificationFilter === f.key
                    ? 'aeth-gradient text-white shadow-xs'
                    : 'bg-[#F3F2F8] text-[#6B7280] hover:text-[#1A1D26]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="aeth-card overflow-hidden">
        {list.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">
            No client accounts match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280] font-semibold">
                  <th className="py-3.5 px-4">Client</th>
                  <th className="py-3.5 px-3">Account ID</th>
                  <th className="py-3.5 px-3">Registered</th>
                  <th className="py-3.5 px-3 text-right">Main Balance</th>
                  <th className="py-3.5 px-3">Verification</th>
                  <th className="py-3.5 px-3">Account Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((c) => {
                  const verified = isUserVerified(c);
                  const blocked = c.status === 'SUSPENDED';
                  return (
                    <tr key={c.id} className="hover:bg-[#F3F2F8]/50 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#1A1D26]">{c.fullName}</div>
                        <div className="text-[11px] text-[#6B7280]">{c.email}</div>
                      </td>
                      <td className="py-3.5 px-3 font-mono font-bold text-[#1A1D26] whitespace-nowrap">
                        {c.customerId}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">
                        {c.createdAt ? new Date(c.createdAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold text-[#1A1D26] tabular-nums whitespace-nowrap">
                        {fmtUSD(c.financialOverview.availableBalanceUSD)}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            verified
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {verified ? 'Verified' : 'Unverified'}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            blocked
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {blocked ? 'Blocked' : 'Active'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openClientInspector(c, 'details')}
                            className="px-2.5 py-1.5 rounded-lg bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title="View Details"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Details</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openClientInspector(c, 'balances')}
                            className="px-2.5 py-1.5 rounded-lg bg-[#FFF0E5] hover:bg-[#FFE3CF] text-[#D95800] text-[11px] font-semibold cursor-pointer"
                          >
                            Balances
                          </button>
                          <button
                            type="button"
                            onClick={() => openClientInspector(c, 'transactions')}
                            className="px-2.5 py-1.5 rounded-lg bg-[#FCE4EC] hover:bg-pink-200/70 text-[#D81B60] text-[11px] font-semibold cursor-pointer"
                          >
                            History
                          </button>
                          <button
                            type="button"
                            onClick={() => setBlockTarget(c)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              blocked
                                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                                : 'bg-amber-50 hover:bg-amber-100 text-amber-800'
                            }`}
                          >
                            {blocked ? 'Unblock' : 'Block'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                            title="Delete user"
                            aria-label={`Delete ${c.fullName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );

  // Selected support client info
  const activeSupportThread = useMemo(
    () =>
      supportThreads.find(
        (t) => t.id === selectedThreadId || t.customerId === selectedThreadId || t.userId === selectedThreadId
      ) || null,
    [supportThreads, selectedThreadId]
  );
  const activeSupportClient = useMemo(
    () =>
      clients.find(
        (c) =>
          c.id === selectedThreadId ||
          c.customerId === selectedThreadId ||
          (activeSupportThread &&
            (c.id === activeSupportThread.userId || c.customerId === activeSupportThread.customerId))
      ) || null,
    [clients, selectedThreadId, activeSupportThread]
  );

  const filteredThreads = useMemo(() => {
    const q = supportSearch.trim().toLowerCase();
    if (!q) return supportThreads;
    return supportThreads.filter(
      (t) =>
        t.clientName.toLowerCase().includes(q) ||
        t.customerId.toLowerCase().includes(q) ||
        t.clientEmail.toLowerCase().includes(q)
    );
  }, [supportThreads, supportSearch]);

  const clientsWithoutThread = useMemo(() => {
    const existingIds = new Set<string>();
    supportThreads.forEach((t) => {
      if (t.userId) existingIds.add(t.userId);
      if (t.id) existingIds.add(t.id);
      if (t.customerId) existingIds.add(t.customerId);
    });
    const q = supportSearch.trim().toLowerCase();
    return clients.filter((c) => {
      if (existingIds.has(c.id) || existingIds.has(c.customerId)) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.customerId.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    });
  }, [clients, supportThreads, supportSearch]);

  return (
    <div className="min-h-screen w-full bg-[#F3F2F8] text-[#1A1D26] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-white border-r border-slate-100 sticky top-0 h-screen">
        <div className="p-5">
          <div className="aeth-gradient rounded-2xl p-4 text-white shadow-sm space-y-2">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                alt="Aethelgard Capital"
                className="w-10 h-10 rounded-xl object-contain bg-white p-0.5 shrink-0 shadow-xs"
              />
              <div className="min-w-0">
                <div className="text-xs font-extrabold tracking-tight truncate">
                  Aethelgard Capital
                </div>
                <div className="text-[10px] font-mono text-white/90 truncate">ADMIN PANEL</div>
              </div>
            </div>
            {adminUser?.email && (
              <div className="text-[11px] font-mono text-white/90 truncate pt-1 border-t border-white/20">
                {adminUser.email}
              </div>
            )}
          </div>
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto" aria-label="Admin navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isLogout = item.id === 'logout';
            const isActive = !isLogout && activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={async () => {
                  if (item.id === 'logout') {
                    await logout();
                    return;
                  }
                  setActiveSection(item.id);
                }}
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                  isLogout
                    ? 'mt-2 text-rose-600 hover:bg-rose-50'
                    : isActive
                    ? 'aeth-gradient text-white shadow-xs font-bold'
                    : 'text-[#1A1D26] hover:bg-[#F3F2F8]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                      isActive ? 'bg-white text-[#D81B60]' : 'bg-[#FFF0E5] text-[#D95800]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-500/30 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white h-full flex flex-col p-4 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <img
                  src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                  alt="Aethelgard Capital"
                  className="w-8 h-8 rounded-xl object-contain shrink-0"
                />
                <span className="text-sm font-extrabold text-[#1A1D26]">Admin Panel</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-[#6B7280] hover:bg-[#F3F2F8] cursor-pointer"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 py-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isLogout = item.id === 'logout';
                const isActive = !isLogout && activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={async () => {
                      setMobileMenuOpen(false);
                      if (item.id === 'logout') {
                        await logout();
                        return;
                      }
                      setActiveSection(item.id);
                    }}
                    className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between cursor-pointer ${
                      isLogout
                        ? 'text-rose-600 hover:bg-rose-50'
                        : isActive
                        ? 'aeth-gradient text-white font-bold'
                        : 'text-[#1A1D26] hover:bg-[#F3F2F8]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                          isActive ? 'bg-white text-[#D81B60]' : 'bg-[#FFF0E5] text-[#D95800]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-100 sticky top-0 z-30">
          <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] cursor-pointer"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-extrabold text-[#1A1D26] truncate">
                  {activeNavLabel}
                </h1>
                <p className="text-[11px] text-[#6B7280] hidden sm:block">
                  Aethelgard Capital Administration
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={loadAdminData}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-xs font-semibold text-[#1A1D26] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => logout()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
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

          {/* 1. DASHBOARD OVERVIEW */}
          {activeSection === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => setActiveSection('clients')}
                  className="aeth-card p-5 text-left hover:shadow-md transition-shadow space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B7280]">
                      Total Registered Clients
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center">
                      <Users className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-[#1A1D26]">
                    {totalClientsCount}
                  </div>
                  <div className="text-[11px] text-[#6B7280]">Manage all client accounts</div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSection('verified')}
                  className="aeth-card p-5 text-left hover:shadow-md transition-shadow space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B7280]">Verified Clients</span>
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <UserCheck className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-emerald-700">
                    {verifiedClientsCount}
                  </div>
                  <div className="text-[11px] text-[#6B7280]">KYC identity verified</div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSection('unverified')}
                  className="aeth-card p-5 text-left hover:shadow-md transition-shadow space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B7280]">Unverified Clients</span>
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                      <UserX className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-amber-700">
                    {unverifiedClientsCount}
                  </div>
                  <div className="text-[11px] text-[#6B7280]">Awaiting identity verification</div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSection('clients')}
                  className="aeth-card p-5 text-left hover:shadow-md transition-shadow space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B7280]">Blocked Accounts</span>
                    <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                      <Ban className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-rose-600">
                    {blockedClientsCount}
                  </div>
                  <div className="text-[11px] text-[#6B7280]">Restricted client access</div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSection('balances')}
                  className="aeth-gradient rounded-2xl p-5 text-left text-white shadow-sm hover:opacity-95 transition-opacity space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white/90">
                      Total Platform Balances
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-white/20 text-white flex items-center justify-center">
                      <DollarSign className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums">
                    {fmtUSD(totalPlatformBalancesUSD)}
                  </div>
                  <div className="text-[11px] text-white/85">Manage &amp; credit balances</div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSection('messages')}
                  className="aeth-card p-5 text-left hover:shadow-md transition-shadow space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B7280]">Unread Messages</span>
                    <div className="w-9 h-9 rounded-xl bg-[#FCE4EC] text-[#D81B60] flex items-center justify-center">
                      <MessageSquare className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-[#D81B60]">
                    {totalUnreadMessages}
                  </div>
                  <div className="text-[11px] text-[#6B7280]">
                    {supportThreads.length} support conversation{supportThreads.length === 1 ? '' : 's'}
                  </div>
                </button>
              </div>

              {/* Queues Overview */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="aeth-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#1A1D26]">Recent Clients</h2>
                    <button
                      type="button"
                      onClick={() => setActiveSection('clients')}
                      className="text-xs font-bold text-[#D81B60] hover:underline cursor-pointer"
                    >
                      View All
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {clients.slice(0, 5).map((c) => (
                      <div
                        key={c.id}
                        className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#1A1D26] truncate">{c.fullName}</div>
                          <div className="text-[11px] text-[#6B7280] font-mono truncate">
                            {c.customerId} · {c.email}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-[#1A1D26]">
                            {fmtUSD(c.financialOverview.availableBalanceUSD)}
                          </div>
                          <div className="text-[10px] font-bold text-[#6B7280]">
                            {isUserVerified(c) ? 'Verified' : 'Unverified'} ·{' '}
                            {c.status === 'SUSPENDED' ? 'Blocked' : 'Active'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="aeth-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#1A1D26]">Pending Approval Queues</h2>
                    <button
                      type="button"
                      onClick={() => setActiveSection('transactions')}
                      className="text-xs font-bold text-[#FA6800] hover:underline cursor-pointer"
                    >
                      Open Transactions
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('transactions');
                        setTxSubTab('deposits');
                      }}
                      className="p-4 rounded-2xl bg-[#FFF0E5] hover:bg-[#FFE3CF] transition-colors space-y-1 cursor-pointer"
                    >
                      <div className="text-xl font-extrabold font-mono text-[#D95800]">
                        {pendingDepositsCount}
                      </div>
                      <div className="text-[11px] font-semibold text-[#1A1D26]">Deposits</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('transactions');
                        setTxSubTab('withdrawals');
                      }}
                      className="p-4 rounded-2xl bg-[#FCE4EC] hover:bg-pink-200/70 transition-colors space-y-1 cursor-pointer"
                    >
                      <div className="text-xl font-extrabold font-mono text-[#D81B60]">
                        {pendingWithdrawalsCount}
                      </div>
                      <div className="text-[11px] font-semibold text-[#1A1D26]">Withdrawals</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('transactions');
                        setTxSubTab('loans');
                      }}
                      className="p-4 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 transition-colors space-y-1 cursor-pointer"
                    >
                      <div className="text-xl font-extrabold font-mono text-[#1A1D26]">
                        {pendingLoansCount}
                      </div>
                      <div className="text-[11px] font-semibold text-[#1A1D26]">Loans</div>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. CLIENTS SECTION */}
          {activeSection === 'clients' && renderClientTable(filterClientsList('all'), true)}

          {/* 3. VERIFIED USERS SECTION */}
          {activeSection === 'verified' && renderClientTable(filterClientsList('verified'), false)}

          {/* 4. UNVERIFIED USERS SECTION */}
          {activeSection === 'unverified' && renderClientTable(filterClientsList('unverified'), false)}

          {/* 5. MESSAGES (LIVE CUSTOMER SUPPORT CHAT) */}
          {activeSection === 'messages' && (
            <div className="aeth-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[600px] max-h-[760px]">
              {/* Conversations List */}
              <div
                className={`lg:col-span-4 border-r border-slate-100 flex flex-col bg-white ${
                  selectedThreadId ? 'hidden lg:flex' : 'flex'
                }`}
              >
                <div className="p-4 border-b border-slate-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#1A1D26]">Client Conversations</h2>
                    {totalUnreadMessages > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FCE4EC] text-[#D81B60] text-[10px] font-bold font-mono">
                        {totalUnreadMessages} unread
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                    <input
                      type="text"
                      value={supportSearch}
                      onChange={(e) => setSupportSearch(e.target.value)}
                      placeholder="Search client or Account ID..."
                      className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#D81B60]/25"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                  {filteredThreads.map((t) => {
                    const canonicalThreadId = t.userId || t.id;
                    const isSelected =
                      selectedThreadId === t.id ||
                      selectedThreadId === t.userId ||
                      selectedThreadId === t.customerId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleOpenSupportConversation(canonicalThreadId)}
                        className={`w-full text-left p-4 transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#FFF0E5]/70' : 'hover:bg-[#F3F2F8]/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-[#1A1D26] truncate">
                              {t.clientName}
                            </div>
                            <div className="text-[11px] font-mono text-[#D81B60]">
                              {t.customerId}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="text-[10px] font-mono text-[#6B7280]">
                              {new Date(t.lastMessageAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {t.unreadByAdminCount > 0 ? (
                              <span className="px-2 py-0.5 rounded-full aeth-gradient text-white text-[10px] font-bold font-mono">
                                {t.unreadByAdminCount}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#6B7280]">Read</span>
                            )}
                          </div>
                        </div>
                        <p className="text-[11px] text-[#6B7280] truncate mt-1.5">
                          {t.lastMessageSenderRole === 'ADMIN' ? 'You: ' : ''}
                          {t.lastMessagePreview}
                        </p>
                      </button>
                    );
                  })}

                  {clientsWithoutThread.length > 0 && (
                    <div className="p-3 bg-[#F3F2F8]/50">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] px-1 mb-2">
                        Message Client Directly ({clientsWithoutThread.length})
                      </div>
                      <div className="space-y-1">
                        {clientsWithoutThread.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleOpenSupportConversation(c.id)}
                            className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between cursor-pointer ${
                              selectedThreadId === c.id || selectedThreadId === c.customerId
                                ? 'bg-[#FFF0E5] text-[#D95800] font-bold'
                                : 'hover:bg-white text-[#1A1D26]'
                            }`}
                          >
                            <span className="truncate">{c.fullName}</span>
                            <span className="font-mono text-[10px] text-[#6B7280] shrink-0">
                              {c.customerId}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Active Chat Window */}
              <div
                className={`lg:col-span-8 flex flex-col bg-[#F3F2F8]/50 ${
                  selectedThreadId ? 'flex' : 'hidden lg:flex'
                }`}
              >
                {selectedThreadId ? (
                  <>
                    <div className="px-5 py-4 bg-white border-b border-slate-100 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedThreadId(null)}
                          className="lg:hidden p-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] cursor-pointer"
                          aria-label="Back to conversations"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-[#1A1D26] truncate">
                            {activeSupportClient?.fullName || activeSupportThread?.clientName || 'Client'}
                          </div>
                          <div className="text-[11px] font-mono text-[#6B7280] truncate">
                            {activeSupportClient?.customerId || activeSupportThread?.customerId || selectedThreadId}{' '}
                            · {activeSupportClient?.email || activeSupportThread?.clientEmail || ''}
                          </div>
                        </div>
                      </div>
                      {activeSupportClient && (
                        <button
                          type="button"
                          onClick={() => openClientInspector(activeSupportClient, 'details')}
                          className="px-3 py-1.5 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-xs font-semibold text-[#1A1D26] shrink-0 cursor-pointer"
                        >
                          View Profile
                        </button>
                      )}
                    </div>

                    <div className="flex-1 overflow-y-auto p-5 space-y-3">
                      {supportError && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
                          <span className="font-medium">{supportError}</span>
                          <button
                            type="button"
                            onClick={() => selectedThreadId && handleOpenSupportConversation(selectedThreadId)}
                            className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold hover:bg-rose-100 shrink-0 cursor-pointer"
                          >
                            Retry
                          </button>
                        </div>
                      )}
                      {supportMessages.length === 0 ? (
                        <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-xs text-[#6B7280]">
                          <p className="font-semibold text-[#1A1D26]">No messages yet</p>
                          <p>Send a message below to start chatting with this client.</p>
                        </div>
                      ) : (
                        supportMessages.map((msg) => {
                          const isAdminMsg = msg.senderRole === 'ADMIN';
                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}
                            >
                              <div className="flex items-center gap-2 mb-1 px-1 text-[10px] text-[#6B7280]">
                                <span className="font-bold text-[#1A1D26]">
                                  {isAdminMsg ? msg.senderName || 'Support Desk' : msg.senderName}
                                </span>
                                <span className="font-mono">
                                  {new Date(msg.createdAt).toLocaleString()}
                                </span>
                              </div>
                              <div
                                className={`max-w-[82%] rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-xs ${
                                  isAdminMsg
                                    ? 'aeth-gradient text-white rounded-br-xs'
                                    : 'bg-white text-[#1A1D26] border border-slate-100 rounded-bl-xs'
                                }`}
                              >
                                {msg.subject && (
                                  <div
                                    className={`text-[11px] font-bold mb-1 ${
                                      isAdminMsg ? 'text-white/90' : 'text-[#D81B60]'
                                    }`}
                                  >
                                    Subject: {msg.subject}
                                  </div>
                                )}
                                <div className="whitespace-pre-wrap break-words">{msg.body}</div>
                              </div>
                              <span className="mt-1 px-1 text-[10px] font-mono text-[#6B7280]">
                                {isAdminMsg
                                  ? msg.readByClient
                                    ? 'Read by client'
                                    : 'Unread by client'
                                  : msg.readByAdmin
                                  ? 'Read'
                                  : 'Unread'}
                              </span>
                            </div>
                          );
                        })
                      )}
                      <div ref={supportEndRef} />
                    </div>

                    <form
                      onSubmit={handleSendAdminReply}
                      className="p-4 bg-white border-t border-slate-100 space-y-2.5"
                    >
                      {supportReplyError && (
                        <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
                          <span>{supportReplyError}</span>
                          <button
                            type="submit"
                            disabled={sendingReply || !supportReply.trim()}
                            className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold hover:bg-rose-100 shrink-0 cursor-pointer"
                          >
                            Retry Reply
                          </button>
                        </div>
                      )}
                      <div className="flex items-end gap-2">
                        <textarea
                          rows={2}
                          required
                          value={supportReply}
                          onChange={(e) => {
                            setSupportReply(e.target.value);
                            if (supportReplyError) setSupportReplyError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              e.currentTarget.form?.requestSubmit();
                            }
                          }}
                          placeholder="Write reply to client..."
                          className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#D81B60]/25 resize-none"
                        />
                        <button
                          type="submit"
                          disabled={sendingReply || !supportReply.trim()}
                          className="min-h-[44px] px-5 py-2.5 rounded-xl aeth-gradient hover:opacity-95 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{sendingReply ? 'Sending...' : 'Reply'}</span>
                        </button>
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-white text-[#D81B60] flex items-center justify-center shadow-xs">
                      <MessageSquare className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm font-bold text-[#1A1D26]">Select a conversation</h3>
                    <p className="text-xs text-[#6B7280] max-w-xs">
                      Choose a client message from the left list to read messages and send live replies.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 6. BALANCE MANAGEMENT SECTION */}
          {activeSection === 'balances' && (
            <div className="space-y-6">
              {/* Mode Switcher: Main Balance (USD) vs Mining Points (AETHEL) */}
              <div className="aeth-card p-2 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBalanceMode('main')}
                    data-testid="balance-mode-main"
                    className={`min-h-[40px] px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition-all cursor-pointer ${
                      balanceMode === 'main'
                        ? 'aeth-gradient text-white shadow-xs'
                        : 'text-[#6B7280] hover:bg-[#F3F2F8] hover:text-[#1A1D26]'
                    }`}
                  >
                    <DollarSign className="w-4 h-4" />
                    <span>Main Balance (USD)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBalanceMode('mining')}
                    data-testid="balance-mode-mining"
                    className={`min-h-[40px] px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition-all cursor-pointer ${
                      balanceMode === 'mining'
                        ? 'aeth-gradient text-white shadow-xs'
                        : 'text-[#6B7280] hover:bg-[#F3F2F8] hover:text-[#1A1D26]'
                    }`}
                  >
                    <Pickaxe className="w-4 h-4" />
                    <span>Mining Points (AETHEL)</span>
                  </button>
                </div>
                <span className="text-[11px] text-[#6B7280] px-2">
                  Main USD &amp; Mining AETHEL adjustments operate independently.
                </span>
              </div>

              {balanceMode === 'main' && lastAdjustmentReceipt && (
                <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        Credit Confirmed · Reference {lastAdjustmentReceipt.referenceNumber}
                      </span>
                    </div>
                    <p className="text-emerald-700">
                      Added <strong>{fmtUSD(lastAdjustmentReceipt.amountUSD)}</strong> to{' '}
                      <strong>
                        {lastAdjustmentReceipt.clientName} ({lastAdjustmentReceipt.customerId})
                      </strong>
                      . Updated Main Balance: <strong>{fmtUSD(lastAdjustmentReceipt.newBalanceUSD)}</strong>{' '}
                      · Admin: <span className="font-mono">{lastAdjustmentReceipt.adminEmail}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastAdjustmentReceipt(null)}
                    className="px-3 py-1.5 rounded-xl bg-white text-emerald-700 font-semibold border border-emerald-200 shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {balanceMode === 'mining' && lastMiningAdjustmentReceipt && (
                <div
                  data-testid="mining-adjustment-receipt"
                  className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        Mining Points Credited · Reference {lastMiningAdjustmentReceipt.referenceNumber}
                      </span>
                    </div>
                    <p className="text-emerald-700">
                      Added{' '}
                      <strong>+{lastMiningAdjustmentReceipt.amountAethel.toFixed(4)} AETHEL</strong>{' '}
                      to{' '}
                      <strong>
                        {lastMiningAdjustmentReceipt.clientName} ({lastMiningAdjustmentReceipt.customerId})
                      </strong>
                      . Updated Mining Balance:{' '}
                      <strong>{lastMiningAdjustmentReceipt.newBalanceAethel.toFixed(4)} AETHEL</strong>{' '}
                      · Admin: <span className="font-mono">{lastMiningAdjustmentReceipt.adminEmail}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastMiningAdjustmentReceipt(null)}
                    className="px-3 py-1.5 rounded-xl bg-white text-emerald-700 font-semibold border border-emerald-200 shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Search Client */}
                <div className="lg:col-span-5 aeth-card p-5 space-y-4">
                  <h2 className="text-sm font-bold text-[#1A1D26]">Search Client Account</h2>
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                    <input
                      type="text"
                      value={balanceSearch}
                      onChange={(e) => setBalanceSearch(e.target.value)}
                      placeholder="Name, email, or Account ID..."
                      className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#D81B60]/25"
                    />
                  </div>
                  <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1">
                    {filteredBalanceClients.map((c) => {
                      const active = selectedBalanceClient?.customerId === c.customerId;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedBalanceClientId(c.customerId)}
                          className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                            active
                              ? 'border-[#FA6800] bg-[#FFF0E5]/70 shadow-xs'
                              : 'border-slate-100 bg-[#F3F2F8]/60 hover:bg-white'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-[#1A1D26] truncate">
                              {c.fullName}
                            </div>
                            <div className="text-[11px] font-mono text-[#6B7280] truncate">
                              {c.customerId} · {c.email}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono text-xs font-bold text-[#1A1D26]">
                              {balanceMode === 'mining'
                                ? `${(c.financialOverview.miningBalanceAethel || 0).toFixed(4)} AETHEL`
                                : fmtUSD(c.financialOverview.availableBalanceUSD)}
                            </div>
                            <div className="text-[10px] font-mono text-[#6B7280]">
                              {balanceMode === 'mining'
                                ? `Main: ${fmtUSD(c.financialOverview.availableBalanceUSD)}`
                                : `Mined: ${(c.financialOverview.miningBalanceAethel || 0).toFixed(2)} AETHEL`}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Client Balance Credit Form */}
                <div className="lg:col-span-7 space-y-5">
                  {selectedBalanceClient ? (
                    balanceMode === 'main' ? (
                      <div className="aeth-card p-5 sm:p-6 space-y-5">
                        <div className="aeth-gradient rounded-2xl p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="text-[11px] font-mono text-white/85">
                              {selectedBalanceClient.customerId} · {selectedBalanceClient.email}
                            </div>
                            <h3 className="text-lg font-extrabold">
                              {selectedBalanceClient.fullName}
                            </h3>
                            <div className="text-xs text-white/90">
                              {isUserVerified(selectedBalanceClient) ? 'Verified' : 'Unverified'} ·{' '}
                              {selectedBalanceClient.status === 'SUSPENDED' ? 'Blocked' : 'Active'}
                            </div>
                          </div>
                          <div className="sm:text-right">
                            <div className="text-[11px] text-white/85">Current Main Balance</div>
                            <div className="text-2xl font-extrabold font-mono tabular-nums">
                              {fmtUSD(selectedBalanceClient.financialOverview.availableBalanceUSD)}
                            </div>
                            <div className="text-[11px] text-white/85 font-mono">
                              Invested: {fmtUSD(selectedBalanceClient.financialOverview.activeInvestmentsUSD)}
                            </div>
                          </div>
                        </div>

                        <form onSubmit={handlePrepareBalanceAdjustment} className="space-y-4">
                          <h4 className="text-sm font-bold text-[#1A1D26]">
                            Add Funds to Main Balance
                          </h4>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                                Amount (USD)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                required
                                placeholder="e.g. 500.00"
                                value={adjustAmount}
                                onChange={(e) => setAdjustAmount(e.target.value)}
                                className={`w-full min-h-[44px] text-sm font-mono ${inputClass}`}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                                Responsible Administrator
                              </label>
                              <div className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-xs font-mono text-[#6B7280] flex items-center truncate">
                                {adminUser?.email || 'Administrator'}
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                              Transaction Description
                            </label>
                            <input
                              type="text"
                              required
                              minLength={3}
                              maxLength={240}
                              placeholder="e.g. Wire settlement credit, Treasury adjustment, Bonus credit"
                              value={adjustDescription}
                              onChange={(e) => setAdjustDescription(e.target.value)}
                              className={`w-full min-h-[44px] text-xs ${inputClass}`}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <span className="text-[11px] text-[#6B7280]">
                              Creates permanent ledger entry &amp; audit record upon confirmation.
                            </span>
                            <button
                              type="submit"
                              disabled={isProcessing}
                              className="min-h-[44px] px-6 py-2.5 rounded-xl aeth-gradient hover:opacity-95 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                            >
                              Review &amp; Confirm Adjustment
                            </button>
                          </div>
                        </form>
                      </div>
                    ) : (
                      <div className="aeth-card p-5 sm:p-6 space-y-5">
                        <div className="aeth-gradient rounded-2xl p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="text-[11px] font-mono text-white/85">
                              {selectedBalanceClient.customerId} · {selectedBalanceClient.email}
                            </div>
                            <h3 className="text-lg font-extrabold">
                              {selectedBalanceClient.fullName}
                            </h3>
                            <div className="text-xs text-white/90">
                              {isUserVerified(selectedBalanceClient) ? 'Verified' : 'Unverified'} ·{' '}
                              Main USD: {fmtUSD(selectedBalanceClient.financialOverview.availableBalanceUSD)}
                            </div>
                          </div>
                          <div className="sm:text-right">
                            <div className="text-[11px] text-white/85">Current Mined Coin Balance</div>
                            <div
                              data-testid="selected-client-mining-balance"
                              className="text-2xl font-extrabold font-mono tabular-nums"
                            >
                              {(selectedBalanceClient.financialOverview.miningBalanceAethel || 0).toFixed(4)} AETHEL
                            </div>
                            <div className="text-[11px] text-white/85 font-mono">
                              Est. Value: {fmtUSD(selectedBalanceClient.financialOverview.miningBalanceUSD)}
                            </div>
                          </div>
                        </div>

                        <form onSubmit={handlePrepareMiningAdjustment} className="space-y-4">
                          <h4 className="text-sm font-bold text-[#1A1D26]">
                            Add Mining Points (AETHEL)
                          </h4>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                                Points Amount (AETHEL)
                              </label>
                              <input
                                type="number"
                                step="0.0001"
                                min="0.0001"
                                required
                                placeholder="e.g. 250.0000"
                                value={miningAdjustAmount}
                                onChange={(e) => setMiningAdjustAmount(e.target.value)}
                                className={`w-full min-h-[44px] text-sm font-mono ${inputClass}`}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                                Responsible Administrator
                              </label>
                              <div className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-xs font-mono text-[#6B7280] flex items-center truncate">
                                {adminUser?.email || 'Administrator'}
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                              Adjustment Description
                            </label>
                            <input
                              type="text"
                              required
                              minLength={3}
                              maxLength={240}
                              placeholder="e.g. Validator bonus reward, Hashrate promotion credit, Compensation"
                              value={miningAdjustDescription}
                              onChange={(e) => setMiningAdjustDescription(e.target.value)}
                              className={`w-full min-h-[44px] text-xs ${inputClass}`}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <span className="text-[11px] text-[#6B7280]">
                              Updates client Mining Balance independently &amp; records mining history.
                            </span>
                            <button
                              type="submit"
                              disabled={isProcessing}
                              className="min-h-[44px] px-6 py-2.5 rounded-xl aeth-gradient hover:opacity-95 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                            >
                              Review &amp; Confirm Coin Adjustment
                            </button>
                          </div>
                        </form>
                      </div>
                    )
                  ) : (
                    <div className="aeth-card p-10 text-center space-y-2">
                      {balanceMode === 'mining' ? (
                        <Pickaxe className="w-8 h-8 mx-auto text-[#FA6800]" />
                      ) : (
                        <Wallet className="w-8 h-8 mx-auto text-[#D81B60]" />
                      )}
                      <h3 className="text-sm font-bold text-[#1A1D26]">Select a client account</h3>
                      <p className="text-xs text-[#6B7280]">
                        {balanceMode === 'mining'
                          ? 'Search and click any client on the left to inspect their mined AETHEL balance and credit points.'
                          : 'Search and click any client on the left to inspect their balance and apply a verified credit.'}
                      </p>
                    </div>
                  )}

                  {/* Balance / Mining Adjustment Trail */}
                  {balanceMode === 'main' ? (
                    <div className="aeth-card overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-sm font-bold text-[#1A1D26]">
                          Recent Balance Adjustments ({adminAdjustmentsHistory.length})
                        </h3>
                      </div>
                      {adminAdjustmentsHistory.length === 0 ? (
                        <div className="py-8 text-center text-xs text-[#6B7280]">
                          No administrative balance adjustments recorded yet.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
                                <th className="py-3 px-4">Date</th>
                                <th className="py-3 px-3">Account ID</th>
                                <th className="py-3 px-3">Reference</th>
                                <th className="py-3 px-3">Description</th>
                                <th className="py-3 px-4 text-right">Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {adminAdjustmentsHistory.slice(0, 15).map((entry) => (
                                <tr key={entry.id} className="hover:bg-[#F3F2F8]/50">
                                  <td className="py-3 px-4 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">
                                    {new Date(entry.timestamp).toLocaleString()}
                                  </td>
                                  <td className="py-3 px-3 font-mono font-bold text-[#1A1D26]">
                                    {entry.customerId}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-[#D81B60] font-semibold">
                                    {entry.referenceId}
                                  </td>
                                  <td className="py-3 px-3 text-[#1A1D26] max-w-xs truncate">
                                    {entry.description}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                    +{fmtUSD(entry.amountUSD)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="aeth-card overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-sm font-bold text-[#1A1D26]">
                          Recent Mining Coin Adjustments ({adminMiningAdjustmentsHistory.length})
                        </h3>
                      </div>
                      {adminMiningAdjustmentsHistory.length === 0 ? (
                        <div className="py-8 text-center text-xs text-[#6B7280]">
                          No administrative mining coin adjustments recorded yet.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
                                <th className="py-3 px-4">Date</th>
                                <th className="py-3 px-3">Account ID</th>
                                <th className="py-3 px-3">Reference</th>
                                <th className="py-3 px-3">Description</th>
                                <th className="py-3 px-3">Admin</th>
                                <th className="py-3 px-4 text-right">Coins Added</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {adminMiningAdjustmentsHistory.slice(0, 15).map((entry) => (
                                <tr key={entry.id} className="hover:bg-[#F3F2F8]/50">
                                  <td className="py-3 px-4 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">
                                    {new Date(entry.completedAt).toLocaleString()}
                                  </td>
                                  <td className="py-3 px-3 font-mono font-bold text-[#1A1D26]">
                                    {entry.customerId}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-[#D81B60] font-semibold">
                                    {entry.referenceNumber || entry.id}
                                  </td>
                                  <td className="py-3 px-3 text-[#1A1D26] max-w-xs truncate">
                                    {entry.description || entry.packageName}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-[11px] text-[#6B7280]">
                                    {entry.adjustedByEmail || 'Admin'}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono font-bold text-[#FA6800] whitespace-nowrap">
                                    +{Number(entry.aethelEarned || 0).toFixed(4)} AETHEL
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 7. TRANSACTIONS SECTION */}
          {activeSection === 'transactions' && (
            <div className="space-y-5">
              <div className="aeth-card p-2 flex items-center gap-1.5 overflow-x-auto text-xs font-semibold">
                {(
                  [
                    { id: 'ledger', label: 'All Ledger', count: ledger.length },
                    { id: 'deposits', label: 'Deposits', count: pendingDepositsCount },
                    { id: 'withdrawals', label: 'Withdrawals', count: pendingWithdrawalsCount },
                    { id: 'transfers', label: 'Transfers', count: transfers.length },
                    { id: 'investments', label: 'Investments & Plans', count: investments.length },
                    { id: 'loans', label: 'Loans & Credit', count: pendingLoansCount },
                    { id: 'mining', label: 'Mining', count: miningPackages.length },
                  ] as { id: TransactionsSubTab; label: string; count?: number }[]
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setTxSubTab(sub.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                      txSubTab === sub.id
                        ? 'bg-[#FA6800] text-white font-bold shadow-xs'
                        : 'text-[#6B7280] hover:bg-[#F3F2F8] hover:text-[#1A1D26]'
                    }`}
                  >
                    <span>{sub.label}</span>
                    {typeof sub.count === 'number' && sub.count > 0 && (
                      <span
                        className={`font-mono text-[10px] px-1.5 py-0.5 rounded-full ${
                          txSubTab === sub.id
                            ? 'bg-white/25 text-white'
                            : 'bg-[#FFF0E5] text-[#D95800]'
                        }`}
                      >
                        {sub.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Ledger Sub-Tab */}
              {txSubTab === 'ledger' && (
                <div className="space-y-4">
                  <div className="aeth-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-[#1A1D26]">
                        Platform Double-Entry Ledger ({filteredLedger.length})
                      </h2>
                      <p className="text-[11px] text-[#6B7280]">
                        Immutable record of deposits, adjustments, investments, loans, and transfers.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Search client or ref..."
                        value={ledgerSearch}
                        onChange={(e) => setLedgerSearch(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none"
                      />
                      <select
                        value={ledgerTypeFilter}
                        onChange={(e) => setLedgerTypeFilter(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none"
                      >
                        <option value="ALL">All Types</option>
                        <option value="ADMIN_BALANCE_ADJUSTMENT">ADMIN_BALANCE_ADJUSTMENT</option>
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
                  <div className="aeth-card overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
                            <th className="p-3">Date</th>
                            <th className="p-3">Account ID</th>
                            <th className="p-3">Reference</th>
                            <th className="p-3">Type</th>
                            <th className="p-3">Description</th>
                            <th className="p-3">Amount</th>
                            <th className="p-3 text-right">Bal After</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredLedger.slice(0, 150).map((entry) => (
                            <tr key={entry.id} className="hover:bg-[#F3F2F8]/50">
                              <td className="p-3 text-[#6B7280] whitespace-nowrap">
                                {new Date(entry.timestamp).toLocaleString()}
                              </td>
                              <td className="p-3 text-[#1A1D26] font-bold">{entry.customerId}</td>
                              <td className="p-3 text-[#D81B60]">{entry.referenceId}</td>
                              <td className="p-3 text-[#FA6800]">{entry.type}</td>
                              <td className="p-3 font-sans text-[#1A1D26] max-w-xs truncate">
                                {entry.description}
                              </td>
                              <td
                                className={`p-3 font-bold whitespace-nowrap ${
                                  entry.amountUSD >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                }`}
                              >
                                {entry.amountUSD >= 0 ? '+' : '-'}
                                {fmtUSD(Math.abs(entry.amountUSD))}
                              </td>
                              <td className="p-3 text-right text-[#1A1D26] whitespace-nowrap">
                                {fmtUSD(entry.balanceAfterUSD)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Deposits Sub-Tab */}
              {txSubTab === 'deposits' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-bold text-[#1A1D26]">Crypto Deposit Queue</h2>
                    <div className="flex flex-wrap items-center gap-2">
                      {(['ALL', 'PENDING', 'CONFIRMED', 'REJECTED'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setDepositFilter(f)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-mono cursor-pointer ${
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

                  <div className="aeth-card overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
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
                              <tr key={d.id} className="hover:bg-[#F3F2F8]/50">
                                <td className="p-3 text-[#1A1D26] font-bold">
                                  <div>{d.referenceNumber || d.id}</div>
                                  {(d.purpose === 'LOAN_COLLATERAL' || d.loanReferenceNumber) && (
                                    <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#FFF0E5] text-[#D95800] text-[10px] font-bold">
                                      Collateral · {d.loanReferenceNumber || d.loanId}
                                    </span>
                                  )}
                                </td>
                                <td className="p-3">
                                  <div className="font-bold">{d.customerId}</div>
                                  <div className="text-[10px] text-[#6B7280]">{d.userEmail}</div>
                                </td>
                                <td className="p-3">
                                  <div>{d.currency}</div>
                                  <div className="text-[10px] text-[#6B7280]">{d.network}</div>
                                </td>
                                <td className="p-3 font-bold">{fmtUSD(d.intendedAmountUSD)}</td>
                                <td className="p-3 text-[#FA6800] max-w-[180px] truncate">
                                  <div>{d.txHash || 'Awaiting proof'}</div>
                                  {d.proofNote && (
                                    <div className="text-[10px] text-[#6B7280] truncate">{d.proofNote}</div>
                                  )}
                                </td>
                                <td className="p-3">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                      d.status === 'CONFIRMED'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : d.status === 'REJECTED'
                                        ? 'bg-rose-50 text-rose-700'
                                        : 'bg-amber-50 text-amber-800'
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
                                          className="px-2 py-1 rounded bg-white border border-slate-200 text-[#1A1D26] text-[11px] cursor-pointer"
                                        >
                                          Verify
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
                                          setRejectReasonInput(
                                            'Invalid transaction hash or unverified payment'
                                          );
                                        }}
                                        className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-[#6B7280]">Processed</span>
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

              {/* Withdrawals Sub-Tab */}
              {txSubTab === 'withdrawals' && (
                <div className="space-y-4">
                  <h2 className="text-sm font-bold text-[#1A1D26]">Withdrawal Authorization Queue</h2>
                  {completeWithdrawalId && (
                    <form
                      onSubmit={handleCompleteWithdrawal}
                      className="aeth-card p-5 space-y-3 max-w-lg border border-[#FADBC5]"
                    >
                      <h3 className="text-sm font-bold text-[#1A1D26]">
                        Complete Withdrawal &amp; Record TX Reference
                      </h3>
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
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
                        >
                          Mark Completed
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompleteWithdrawalId(null)}
                          className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                  <div className="aeth-card overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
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
                            <tr key={w.id} className="hover:bg-[#F3F2F8]/50">
                              <td className="p-3 font-bold">{w.referenceNumber || w.id}</td>
                              <td className="p-3">{w.customerId}</td>
                              <td className="p-3 max-w-[200px] truncate">
                                <div>
                                  {w.currency} · {w.network}
                                </div>
                                <div className="text-[10px] text-[#6B7280] truncate">
                                  {w.destinationAddress}
                                </div>
                              </td>
                              <td className="p-3">{fmtUSD(w.amountUSD)}</td>
                              <td className="p-3 text-emerald-700 font-bold">{fmtUSD(w.netAmountUSD)}</td>
                              <td className="p-3">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF0E5] text-[#FA6800]">
                                  {w.status}
                                </span>
                              </td>
                              <td className="p-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {w.status === 'SUBMITTED' && (
                                    <button
                                      type="button"
                                      onClick={() => handleApproveWithdrawal(w.id)}
                                      className="px-2.5 py-1 rounded bg-[#FA6800] text-white font-bold text-[11px] cursor-pointer"
                                    >
                                      Approve
                                    </button>
                                  )}
                                  {w.status === 'APPROVED' && (
                                    <button
                                      type="button"
                                      onClick={() => setCompleteWithdrawalId(w.id)}
                                      className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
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
                                          defaultReason:
                                            'Destination verification or compliance review incomplete',
                                        });
                                        setRejectReasonInput(
                                          'Destination verification or compliance review incomplete'
                                        );
                                      }}
                                      className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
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

              {/* Transfers Sub-Tab */}
              {txSubTab === 'transfers' && (
                <div className="aeth-card overflow-hidden">
                  <div className="p-4 border-b border-slate-100">
                    <h2 className="text-sm font-bold text-[#1A1D26]">
                      Internal Client-to-Client Transfers ({transfers.length})
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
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
                          <tr key={t.id} className="hover:bg-[#F3F2F8]/50">
                            <td className="p-3 font-bold">{t.referenceNumber}</td>
                            <td className="p-3">
                              {t.senderCustomerId} ({t.senderName})
                            </td>
                            <td className="p-3 text-[#FA6800]">
                              {t.recipientCustomerId} ({t.recipientName})
                            </td>
                            <td className="p-3 text-emerald-700 font-bold">{fmtUSD(t.amountUSD)}</td>
                            <td className="p-3 font-sans text-[#6B7280]">{t.note || '—'}</td>
                            <td className="p-3 text-[#6B7280]">
                              {new Date(t.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Investments Sub-Tab */}
              {txSubTab === 'investments' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-[#1A1D26]">
                        Investment Plans &amp; Client Positions
                      </h2>
                      <p className="text-[11px] text-[#6B7280]">
                        Configure plans or trigger scheduled earnings accrual batch.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmAccrualOpen(true)}
                        className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-[#D81B60] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Run Accrual Batch</span>
                      </button>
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
                            riskDisclosure:
                              'Projected returns are non-guaranteed and subject to market liquidity.',
                            status: 'ACTIVE',
                          })
                        }
                        className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>New Plan</span>
                      </button>
                    </div>
                  </div>

                  {editingPlan && (
                    <form
                      onSubmit={handleSaveInvestmentPlan}
                      className="aeth-card p-6 space-y-4 text-xs"
                    >
                      <h3 className="text-sm font-bold text-[#1A1D26]">
                        {editingPlan.id ? 'Edit Investment Plan' : 'Create Investment Plan'}
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                          placeholder="Weekly Rate %"
                          value={editingPlan.weeklyRatePercent}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, weeklyRatePercent: e.target.value })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="text"
                          required
                          placeholder="Durations in weeks (e.g. 12, 24)"
                          value={editingPlan.durationOptionsCsv}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, durationOptionsCsv: e.target.value })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="number"
                          required
                          placeholder="Min USD"
                          value={editingPlan.minInvestmentUSD}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, minInvestmentUSD: e.target.value })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="number"
                          required
                          placeholder="Max USD"
                          value={editingPlan.maxInvestmentUSD}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, maxInvestmentUSD: e.target.value })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <select
                          value={editingPlan.paymentFrequency}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, paymentFrequency: e.target.value as any })
                          }
                          className={inputClass}
                        >
                          <option value="WEEKLY">WEEKLY</option>
                          <option value="MONTHLY">MONTHLY</option>
                          <option value="AT_MATURITY">AT_MATURITY</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <input
                          type="text"
                          placeholder="Description"
                          value={editingPlan.description}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, description: e.target.value })
                          }
                          className={inputClass}
                        />
                        <input
                          type="text"
                          placeholder="Risk Disclosure"
                          value={editingPlan.riskDisclosure}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, riskDisclosure: e.target.value })
                          }
                          className={inputClass}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingPlan.earlyWithdrawalAllowed}
                            onChange={(e) =>
                              setEditingPlan({
                                ...editingPlan,
                                earlyWithdrawalAllowed: e.target.checked,
                              })
                            }
                          />
                          <span>Allow Early Withdrawal</span>
                        </label>
                        <input
                          type="number"
                          value={editingPlan.earlyWithdrawalPenaltyPercent}
                          onChange={(e) =>
                            setEditingPlan({
                              ...editingPlan,
                              earlyWithdrawalPenaltyPercent: e.target.value,
                            })
                          }
                          className="w-24 px-2 py-1 rounded bg-[#F3F2F8] font-mono"
                          placeholder="Penalty %"
                        />
                        <select
                          value={editingPlan.status}
                          onChange={(e) =>
                            setEditingPlan({ ...editingPlan, status: e.target.value as any })
                          }
                          className="px-3 py-1.5 rounded bg-[#F3F2F8]"
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={isProcessing}
                          className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold cursor-pointer"
                        >
                          Save Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPlan(null)}
                          className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {investmentPlans.map((plan) => (
                      <div key={plan.id} className="aeth-card p-5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-bold text-[#1A1D26] text-sm">{plan.name}</h3>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              plan.status === 'ACTIVE'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {plan.status}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B7280]">{plan.description}</p>
                        <div className="font-mono text-xs text-[#1A1D26] space-y-1">
                          <div>
                            Rate: {(plan.weeklyRate * 100).toFixed(2)}% / wk · {plan.paymentFrequency}
                          </div>
                          <div>
                            Range: {fmtUSD(plan.minInvestmentUSD)} – {fmtUSD(plan.maxInvestmentUSD)}
                          </div>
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
                            className="text-[#6B7280] hover:text-[#1A1D26] font-medium cursor-pointer"
                          >
                            {plan.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="aeth-card overflow-hidden">
                    <div className="p-4 border-b border-slate-100 text-sm font-bold text-[#1A1D26]">
                      Client Positions ({investments.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
                            <th className="p-3">ID</th>
                            <th className="p-3">Client</th>
                            <th className="p-3">Plan</th>
                            <th className="p-3">Principal</th>
                            <th className="p-3">Rate</th>
                            <th className="p-3">Earned</th>
                            <th className="p-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {investments.map((inv) => (
                            <tr key={inv.id} className="hover:bg-[#F3F2F8]/50">
                              <td className="p-3 font-bold">{inv.id}</td>
                              <td className="p-3">{inv.customerId}</td>
                              <td className="p-3 font-sans">{inv.planName || 'Core Term'}</td>
                              <td className="p-3 font-bold">{fmtUSD(inv.principalAmountUSD)}</td>
                              <td className="p-3 text-[#FA6800]">{(inv.weeklyRate * 100).toFixed(2)}%</td>
                              <td className="p-3 text-emerald-700 font-bold">
                                +{fmtUSD(inv.accumulatedEarningsUSD)}
                              </td>
                              <td className="p-3">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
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
              )}

              {/* Loans Sub-Tab */}
              {txSubTab === 'loans' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-[#1A1D26]">
                        Loan Offers &amp; Credit Underwriting
                      </h2>
                      <p className="text-[11px] text-[#6B7280]">
                        Approve, verify collateral, disburse, or reject loan applications.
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
                          eligibilityNote:
                            'Requires completed account transaction history and verified collateral.',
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
                      className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Loan Offer</span>
                    </button>
                  </div>

                  {editingLoanOffer && (
                    <form onSubmit={handleSaveLoanOffer} className="aeth-card p-6 space-y-4 text-xs">
                      <h3 className="text-sm font-bold text-[#1A1D26]">
                        {editingLoanOffer.id ? 'Edit Loan Offer' : 'Create Loan Offer'}
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <input
                          type="text"
                          required
                          placeholder="Offer Name"
                          value={editingLoanOffer.name}
                          onChange={(e) =>
                            setEditingLoanOffer({ ...editingLoanOffer, name: e.target.value })
                          }
                          className={inputClass}
                        />
                        <input
                          type="number"
                          step="0.05"
                          required
                          placeholder="Monthly Rate %"
                          value={editingLoanOffer.monthlyInterestRatePercent}
                          onChange={(e) =>
                            setEditingLoanOffer({
                              ...editingLoanOffer,
                              monthlyInterestRatePercent: e.target.value,
                            })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="text"
                          required
                          placeholder="Months (e.g. 3, 6, 12)"
                          value={editingLoanOffer.durationOptionsCsv}
                          onChange={(e) =>
                            setEditingLoanOffer({
                              ...editingLoanOffer,
                              durationOptionsCsv: e.target.value,
                            })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="number"
                          required
                          placeholder="Min Loan USD"
                          value={editingLoanOffer.minLoanUSD}
                          onChange={(e) =>
                            setEditingLoanOffer({ ...editingLoanOffer, minLoanUSD: e.target.value })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="number"
                          required
                          placeholder="Max Loan USD"
                          value={editingLoanOffer.maxLoanUSD}
                          onChange={(e) =>
                            setEditingLoanOffer({ ...editingLoanOffer, maxLoanUSD: e.target.value })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <select
                          value={editingLoanOffer.repaymentFrequency}
                          onChange={(e) =>
                            setEditingLoanOffer({
                              ...editingLoanOffer,
                              repaymentFrequency: e.target.value as any,
                            })
                          }
                          className={inputClass}
                        >
                          <option value="MONTHLY">MONTHLY</option>
                          <option value="BIWEEKLY">BIWEEKLY</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <input
                          type="text"
                          placeholder="Description"
                          value={editingLoanOffer.description}
                          onChange={(e) =>
                            setEditingLoanOffer({
                              ...editingLoanOffer,
                              description: e.target.value,
                            })
                          }
                          className={inputClass}
                        />
                        <input
                          type="text"
                          placeholder="Eligibility Note"
                          value={editingLoanOffer.eligibilityNote}
                          onChange={(e) =>
                            setEditingLoanOffer({
                              ...editingLoanOffer,
                              eligibilityNote: e.target.value,
                            })
                          }
                          className={inputClass}
                        />
                      </div>
                      <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingLoanOffer.requiresKycVerified}
                            onChange={(e) =>
                              setEditingLoanOffer({
                                ...editingLoanOffer,
                                requiresKycVerified: e.target.checked,
                              })
                            }
                          />
                          <span>Require KYC Verified</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingLoanOffer.requiresCollateral}
                            onChange={(e) =>
                              setEditingLoanOffer({
                                ...editingLoanOffer,
                                requiresCollateral: e.target.checked,
                              })
                            }
                          />
                          <span>Require Collateral</span>
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={isProcessing}
                          className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold cursor-pointer"
                        >
                          Save Loan Offer
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLoanOffer(null)}
                          className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {loanOffers.map((o) => (
                      <div key={o.id} className="aeth-card p-5 space-y-2">
                        <div className="flex items-center justify-between">
                          <h3 className="font-bold text-[#1A1D26] text-sm">{o.name}</h3>
                          <span className="text-xs font-mono text-[#FA6800] font-bold">
                            {o.monthlyInterestRatePercent}% / mo
                          </span>
                        </div>
                        <p className="text-xs text-[#6B7280]">{o.description}</p>
                        <div className="text-xs font-mono text-[#1A1D26]">
                          {fmtUSD(o.minLoanUSD)} – {fmtUSD(o.maxLoanUSD)} ·{' '}
                          {o.durationOptionsMonths.join('/')}m · {o.status}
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
                              collateralSmallPercent: String(
                                o.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT
                              ),
                              collateralLargePercent: String(
                                o.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT
                              ),
                              collateralThresholdUSD: String(
                                o.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD
                              ),
                              minRequiredTransactions: String(
                                o.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS
                              ),
                              minTransactionVolumeUSD: String(o.minTransactionVolumeUSD ?? 0),
                              lateRepaymentGraceDays: String(
                                o.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS
                              ),
                              lateRepaymentFeePercent: String(
                                o.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT
                              ),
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

                  <div className="aeth-card overflow-hidden">
                    <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[#1A1D26]">
                        Loan Applications ({loans.length})
                      </h3>
                      <span className="text-xs font-mono text-[#6B7280]">
                        {repayments.length} repayments logged
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
                            <th className="p-3">Ref</th>
                            <th className="p-3">Client</th>
                            <th className="p-3">Offer &amp; Term</th>
                            <th className="p-3">Principal</th>
                            <th className="p-3">Collateral</th>
                            <th className="p-3">Outstanding</th>
                            <th className="p-3">Status</th>
                            <th className="p-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {loans.map((l) => {
                            const needsCollateralVerify =
                              l.collateralRequired && l.collateralStatus !== 'VERIFIED';
                            const canReleaseCollateral =
                              Boolean(l.collateralRequired) &&
                              (l.status === 'REPAID' || l.status === 'REJECTED') &&
                              l.collateralStatus !== 'RELEASED' &&
                              l.collateralStatus !== 'NOT_REQUIRED';

                            return (
                              <tr key={l.id} className="hover:bg-[#F3F2F8]/50">
                                <td className="p-3 font-bold">{l.referenceNumber}</td>
                                <td className="p-3">{l.customerId}</td>
                                <td className="p-3 font-sans">
                                  <div>{l.offerName}</div>
                                  <div className="text-[11px] text-[#6B7280]">
                                    {l.durationMonths}m @ {l.monthlyInterestRatePercent}%/mo
                                  </div>
                                </td>
                                <td className="p-3 font-bold">{fmtUSD(l.principalAmountUSD)}</td>
                                <td className="p-3">
                                  {l.collateralRequired ? (
                                    <div>
                                      <div className="font-bold">
                                        {fmtUSD(l.collateralRequiredUSD || 0)}
                                      </div>
                                      <div className="text-[10px] text-[#FA6800]">
                                        {l.collateralStatus}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-[#6B7280]">None</span>
                                  )}
                                </td>
                                <td className="p-3 text-[#FA6800] font-bold">
                                  {fmtUSD(l.outstandingBalanceUSD)}
                                </td>
                                <td className="p-3">
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF0E5] text-[#FA6800]">
                                    {l.status}
                                  </span>
                                </td>
                                <td className="p-3 text-right whitespace-nowrap">
                                  <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                                    {l.collateralRequired &&
                                      l.collateralStatus === 'PENDING_VERIFICATION' && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={isProcessing}
                                            onClick={() => handleCollateralAction(l.id, 'verify')}
                                            className="px-2.5 py-1 rounded bg-[#FA6800] text-white font-bold text-[11px] cursor-pointer"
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
                                                defaultReason:
                                                  'Submitted collateral proof could not be verified on-chain',
                                              });
                                              setRejectReasonInput(
                                                'Submitted collateral proof could not be verified on-chain'
                                              );
                                            }}
                                            className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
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
                                          onClick={() => handleLoanAction(l.id, 'approve')}
                                          className="px-2.5 py-1 rounded bg-emerald-600 disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                                        >
                                          Approve
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setLoanInfoModal({ id: l.id, refNo: l.referenceNumber });
                                            setLoanInfoQuestion(
                                              'Please provide additional income or collateral details.'
                                            );
                                          }}
                                          className="px-2.5 py-1 rounded bg-[#F3F2F8] text-[#1A1D26] text-[11px] cursor-pointer"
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
                                              defaultReason:
                                                'Credit eligibility criteria not satisfied at this time',
                                            });
                                            setRejectReasonInput(
                                              'Credit eligibility criteria not satisfied at this time'
                                            );
                                          }}
                                          className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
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
                                        className="px-2.5 py-1 rounded bg-[#FA6800] disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                                      >
                                        Disburse Funds
                                      </button>
                                    )}
                                    {canReleaseCollateral && (
                                      <button
                                        type="button"
                                        disabled={isProcessing}
                                        onClick={() => handleCollateralAction(l.id, 'release')}
                                        className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 font-bold text-[11px] cursor-pointer"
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

              {/* Mining Sub-Tab */}
              {txSubTab === 'mining' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-bold text-[#1A1D26]">
                      Mining Validator Packages &amp; Logs
                    </h2>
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
                      className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Mining Package</span>
                    </button>
                  </div>

                  {editingMiningPkg && (
                    <form
                      onSubmit={handleSaveMiningPackage}
                      className="aeth-card p-6 space-y-4 text-xs"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                        <input
                          type="text"
                          required
                          placeholder="Package Name"
                          value={editingMiningPkg.name || ''}
                          onChange={(e) =>
                            setEditingMiningPkg({ ...editingMiningPkg, name: e.target.value })
                          }
                          className={inputClass}
                        />
                        <input
                          type="number"
                          step="0.05"
                          required
                          placeholder="Hashrate TH/s"
                          value={editingMiningPkg.hashRateTH ?? 1.45}
                          onChange={(e) =>
                            setEditingMiningPkg({
                              ...editingMiningPkg,
                              hashRateTH: parseFloat(e.target.value),
                            })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="number"
                          step="0.1"
                          required
                          placeholder="Multiplier"
                          value={editingMiningPkg.multiplier ?? 1}
                          onChange={(e) =>
                            setEditingMiningPkg({
                              ...editingMiningPkg,
                              multiplier: parseFloat(e.target.value),
                            })
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <input
                          type="number"
                          step="1"
                          required
                          placeholder="Daily Cap USDT"
                          value={editingMiningPkg.dailyCapUSDT ?? 5}
                          onChange={(e) =>
                            setEditingMiningPkg({
                              ...editingMiningPkg,
                              dailyCapUSDT: parseFloat(e.target.value),
                            })
                          }
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                      <input
                        type="text"
                        placeholder="Description"
                        value={editingMiningPkg.description || ''}
                        onChange={(e) =>
                          setEditingMiningPkg({ ...editingMiningPkg, description: e.target.value })
                        }
                        className={`w-full ${inputClass}`}
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={isProcessing}
                          className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold cursor-pointer"
                        >
                          Save Package
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMiningPkg(null)}
                          className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {miningPackages.map((p) => (
                      <div key={p.id} className="aeth-card p-5 space-y-2">
                        <div className="flex items-center justify-between">
                          <h3 className="font-bold text-[#1A1D26] text-sm">{p.name}</h3>
                          <span className="text-xs font-mono font-bold text-[#FA6800]">
                            {p.multiplier}x
                          </span>
                        </div>
                        <p className="text-xs text-[#6B7280]">{p.description}</p>
                        <div className="text-xs font-mono text-[#1A1D26]">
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

                  <div className="aeth-card overflow-hidden">
                    <div className="p-4 border-b border-slate-100 text-sm font-bold text-[#1A1D26]">
                      Client Mining Logs ({miningLogs.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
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
                            <tr key={log.id} className="hover:bg-[#F3F2F8]/50">
                              <td className="p-3 text-[#6B7280]">
                                {new Date(log.completedAt).toLocaleString()}
                              </td>
                              <td className="p-3 font-bold">{log.customerId}</td>
                              <td className="p-3 font-sans">{log.packageName}</td>
                              <td className="p-3">{log.hashRateTH} TH/s</td>
                              <td className="p-3 text-[#FA6800] font-bold">
                                +{log.aethelEarned.toFixed(4)}
                              </td>
                              <td className="p-3 text-right text-emerald-700 font-bold">
                                +${log.usdtEquivalent.toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 8. SETTINGS SECTION */}
          {activeSection === 'settings' && (
            <div className="space-y-5">
              <div className="aeth-card p-2 flex items-center gap-1.5 overflow-x-auto text-xs font-semibold">
                {(
                  [
                    { id: 'general', label: 'Platform Rates & Rules' },
                    { id: 'wallets', label: 'Custody Wallets' },
                    { id: 'notifications', label: 'Notifications' },
                    { id: 'reports', label: 'Reports (CSV)' },
                    { id: 'audit', label: 'Audit Trail' },
                    { id: 'security', label: 'Admin Security' },
                  ] as { id: SettingsSubTab; label: string }[]
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setSettingsSubTab(sub.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      settingsSubTab === sub.id
                        ? 'aeth-gradient text-white font-bold shadow-xs'
                        : 'text-[#6B7280] hover:bg-[#F3F2F8] hover:text-[#1A1D26]'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {settingsSubTab === 'general' && (
                <form
                  onSubmit={handleSaveSettings}
                  className="aeth-card max-w-4xl p-6 sm:p-8 space-y-5 text-xs"
                >
                  <h2 className="text-base font-bold text-[#1A1D26]">
                    Platform Rates, Limits &amp; Disclosures
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Default Weekly Rate (decimal)
                      </label>
                      <input
                        type="number"
                        step="0.0025"
                        value={settingsForm.weeklyReturnRate}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, weeklyReturnRate: e.target.value })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Default Loan Monthly Rate (%)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        value={settingsForm.defaultLoanMonthlyRatePercent}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            defaultLoanMonthlyRatePercent: e.target.value,
                          })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Minimum Deposit (USD)
                      </label>
                      <input
                        type="number"
                        value={settingsForm.minDepositUSD}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, minDepositUSD: e.target.value })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Minimum Withdrawal (USD)
                      </label>
                      <input
                        type="number"
                        value={settingsForm.minWithdrawalUSD}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, minWithdrawalUSD: e.target.value })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Withdrawal Fee Rate (decimal)
                      </label>
                      <input
                        type="number"
                        step="0.005"
                        value={settingsForm.withdrawalFeePercentage}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            withdrawalFeePercentage: e.target.value,
                          })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Internal Transfer Daily Limit (USD)
                      </label>
                      <input
                        type="number"
                        value={settingsForm.internalTransferDailyLimitUSD}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            internalTransferDailyLimitUSD: e.target.value,
                          })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Minimum Loan Amount (USD)
                      </label>
                      <input
                        type="number"
                        min="500"
                        value={settingsForm.minLoanAmountUSD}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, minLoanAmountUSD: e.target.value })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Maximum Loan Amount (USD)
                      </label>
                      <input
                        type="number"
                        min="5000"
                        value={settingsForm.maxLoanAmountUSD}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, maxLoanAmountUSD: e.target.value })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">
                        Mining Token Price (USDT)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={settingsForm.miningTokenPriceUSDT}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, miningTokenPriceUSDT: e.target.value })
                        }
                        className={`w-full ${inputClass} font-mono`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#6B7280] mb-1">
                      Regulatory Banking Disclosure Notice
                    </label>
                    <textarea
                      rows={3}
                      value={settingsForm.bankingNotice}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, bankingNotice: e.target.value })
                      }
                      className={`w-full ${inputClass}`}
                    />
                  </div>

                  <div className="flex flex-wrap gap-6 text-[#1A1D26]">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsForm.loanRequiresKycVerified}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            loanRequiresKycVerified: e.target.checked,
                          })
                        }
                      />
                      <span>Require Verified KYC Across Loans</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsForm.legalTermsApproved}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            legalTermsApproved: e.target.checked,
                          })
                        }
                      />
                      <span>Investment Activation Enabled</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="min-h-[44px] px-6 py-2.5 rounded-xl aeth-gradient text-white font-bold cursor-pointer"
                  >
                    Save Platform Configuration
                  </button>
                </form>
              )}

              {settingsSubTab === 'wallets' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#1A1D26]">Custody Wallet Addresses</h2>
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
                      className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Wallet</span>
                    </button>
                  </div>

                  {editingWallet && (
                    <form
                      onSubmit={handleSaveWallet}
                      className="aeth-card p-6 space-y-4 max-w-xl text-xs"
                    >
                      <h3 className="text-sm font-bold text-[#1A1D26]">
                        {editingWallet.id ? 'Edit Wallet' : 'New Custody Wallet'}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          value={editingWallet.currency}
                          onChange={(e) =>
                            setEditingWallet({
                              ...editingWallet,
                              currency: e.target.value as any,
                            })
                          }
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
                          onChange={(e) =>
                            setEditingWallet({ ...editingWallet, network: e.target.value })
                          }
                          placeholder="Network"
                          className={inputClass}
                        />
                      </div>
                      <input
                        type="text"
                        required
                        value={editingWallet.address || ''}
                        onChange={(e) =>
                          setEditingWallet({ ...editingWallet, address: e.target.value })
                        }
                        placeholder="Verified Custody Address"
                        className={`w-full ${inputClass} font-mono`}
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={isProcessing}
                          className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold cursor-pointer"
                        >
                          Save Wallet
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingWallet(null)}
                          className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {wallets.map((w) => (
                      <div key={w.id} className="aeth-card p-5 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#1A1D26] text-xs">
                            {w.currency} · {w.network}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              w.isActive
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {w.isActive ? 'ACTIVE' : 'DISABLED'}
                          </span>
                        </div>
                        <div className="p-3 bg-[#FFF0E5] rounded-xl font-mono text-xs text-[#1A1D26] break-all">
                          {w.address}
                        </div>
                        <div className="flex justify-between items-center text-xs text-[#6B7280] font-mono">
                          <span>
                            Min ${w.minDepositUSD} · {w.requiredConfirmations} confs
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingWallet(w)}
                            className="text-[#FA6800] hover:underline font-sans font-semibold cursor-pointer"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {settingsSubTab === 'notifications' && (
                <form
                  onSubmit={handleSendNotification}
                  className="aeth-card max-w-2xl p-6 space-y-4 text-xs"
                >
                  <h2 className="text-base font-bold text-[#1A1D26]">
                    Client Notifications &amp; Broadcasts
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1">Recipient</label>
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
                      <label className="block font-semibold text-[#6B7280] mb-1">Category</label>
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
                    <label className="block font-semibold text-[#6B7280] mb-1">Title</label>
                    <input
                      type="text"
                      required
                      value={notifTitle}
                      onChange={(e) => setNotifTitle(e.target.value)}
                      placeholder="Scheduled Treasury Notice"
                      className={`w-full ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#6B7280] mb-1">Message</label>
                    <textarea
                      rows={4}
                      required
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      placeholder="Write client alert..."
                      className={`w-full ${inputClass}`}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#FA6800] text-white font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Send Alert</span>
                  </button>
                </form>
              )}

              {settingsSubTab === 'reports' && (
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
                    <div key={r.key} className="aeth-card p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-[#1A1D26] text-sm">{r.title}</h3>
                        <span className="font-mono text-xs text-[#FA6800] font-semibold">
                          {r.count} rows
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => exportReportCsv(r.key)}
                        className="w-full min-h-[40px] py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] text-xs font-mono font-semibold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>Export CSV</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {settingsSubTab === 'audit' && (
                <div className="aeth-card overflow-hidden">
                  <div className="p-4 border-b border-slate-100">
                    <h2 className="text-sm font-bold text-[#1A1D26]">
                      Administrative Audit Trail ({auditLogs.length})
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-100 bg-[#FFF0E5]/70 text-[#6B7280]">
                          <th className="p-3">Timestamp</th>
                          <th className="p-3">Administrator</th>
                          <th className="p-3">Action</th>
                          <th className="p-3">Target</th>
                          <th className="p-3">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-[#F3F2F8]/50">
                            <td className="p-3 text-[#6B7280] whitespace-nowrap">
                              {new Date(log.timestamp).toLocaleString()}
                            </td>
                            <td className="p-3 font-semibold">{log.actorEmail}</td>
                            <td className="p-3 text-emerald-700 font-bold">{log.action}</td>
                            <td className="p-3">
                              {log.targetType}: {log.targetId}
                            </td>
                            <td className="p-3 font-sans text-[#1A1D26]">{log.details}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {settingsSubTab === 'security' && (
                <div className="aeth-card max-w-xl p-6 sm:p-8 space-y-5 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl aeth-gradient text-white flex items-center justify-center shrink-0">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#1A1D26]">
                        Super Administrator Security
                      </h2>
                      <p className="text-[11px] text-[#6B7280]">
                        Authorized Account:{' '}
                        <span className="font-mono font-bold text-[#D81B60]">
                          {adminUser?.email}
                        </span>
                      </p>
                    </div>
                  </div>

                  {passwordFeedback && (
                    <div
                      className={`p-3.5 rounded-2xl border text-xs ${
                        passwordFeedback.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-rose-50 border-rose-200 text-rose-700'
                      }`}
                    >
                      {passwordFeedback.text}
                    </div>
                  )}

                  <form onSubmit={handleChangeAdminPassword} className="space-y-4">
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1.5">
                        Current Password
                      </label>
                      <input
                        type={showSecurityPasswords ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={currentAdminPassword}
                        onChange={(e) => setCurrentAdminPassword(e.target.value)}
                        className={`w-full min-h-[42px] ${inputClass}`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1.5">
                        New Password
                      </label>
                      <input
                        type={showSecurityPasswords ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={newAdminPassword}
                        onChange={(e) => setNewAdminPassword(e.target.value)}
                        className={`w-full min-h-[42px] ${inputClass}`}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#6B7280] mb-1.5">
                        Confirm New Password
                      </label>
                      <input
                        type={showSecurityPasswords ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={confirmNewAdminPassword}
                        onChange={(e) => setConfirmNewAdminPassword(e.target.value)}
                        className={`w-full min-h-[42px] ${inputClass}`}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setShowSecurityPasswords((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
                      >
                        {showSecurityPasswords ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>{showSecurityPasswords ? 'Hide passwords' : 'Show passwords'}</span>
                      </button>
                      <span className="text-[11px] text-[#6B7280]">
                        Min 8 chars · uppercase, lowercase, number &amp; symbol
                      </span>
                    </div>

                    <button
                      type="submit"
                      disabled={changingPassword}
                      className="min-h-[44px] px-6 py-2.5 rounded-xl aeth-gradient text-white font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {changingPassword ? 'Updating Password...' : 'Update Super Admin Password'}
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* CLIENT INSPECTOR MODAL (Details, Balances, Transaction History) */}
      {inspectedClient && (
        <div className="fixed inset-0 z-50 bg-slate-500/30 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-extrabold text-[#1A1D26]">
                    {inspectedClient.fullName}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#FFF0E5] text-[#D95800] font-mono text-[11px] font-bold">
                    {inspectedClient.customerId}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      isUserVerified(inspectedClient)
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {isUserVerified(inspectedClient) ? 'Verified' : 'Unverified'}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      inspectedClient.status === 'SUSPENDED'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {inspectedClient.status === 'SUSPENDED' ? 'Blocked' : 'Active'}
                  </span>
                </div>
                <p className="text-xs text-[#6B7280] mt-1 font-mono">{inspectedClient.email}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInspectedClient(null);
                  setStatementData(null);
                }}
                className="p-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'details', label: 'User Details' },
                  { id: 'balances', label: 'Account Balances' },
                  { id: 'transactions', label: 'Transaction History' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    inspectorTab === tab.id
                      ? 'aeth-gradient text-white'
                      : 'bg-[#F3F2F8] text-[#6B7280] hover:text-[#1A1D26]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {inspectorTab === 'details' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-2xl bg-[#F3F2F8]">
                    <div className="text-[#6B7280] text-[11px]">Full Name</div>
                    <div className="font-bold text-[#1A1D26] mt-0.5">{inspectedClient.fullName}</div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[#F3F2F8]">
                    <div className="text-[#6B7280] text-[11px]">Email Address</div>
                    <div className="font-mono font-bold text-[#1A1D26] mt-0.5">
                      {inspectedClient.email}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[#F3F2F8]">
                    <div className="text-[#6B7280] text-[11px]">Phone &amp; Country</div>
                    <div className="font-semibold text-[#1A1D26] mt-0.5">
                      {inspectedClient.phone || '—'} · {inspectedClient.country || 'Global'}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[#F3F2F8]">
                    <div className="text-[#6B7280] text-[11px]">Registration Date</div>
                    <div className="font-mono font-semibold text-[#1A1D26] mt-0.5">
                      {new Date(inspectedClient.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-2xl border border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#6B7280]">Verification Status:</span>
                    <select
                      value={inspectedClient.kycStatus}
                      onChange={async (e) => {
                        const next = e.target.value as User['kycStatus'];
                        await handleUpdateKyc(inspectedClient.customerId, next);
                        setInspectedClient((prev) =>
                          prev
                            ? { ...prev, kycStatus: next, isVerified: next === 'VERIFIED' }
                            : null
                        );
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#F3F2F8] font-bold text-[#1A1D26]"
                    >
                      <option value="UNVERIFIED">UNVERIFIED</option>
                      <option value="SUBMITTED">SUBMITTED</option>
                      <option value="VERIFIED">VERIFIED</option>
                      <option value="REJECTED">REJECTED</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const id = inspectedClient.customerId;
                        setInspectedClient(null);
                        setSelectedBalanceClientId(id);
                        setActiveSection('balances');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#FFF0E5] text-[#D95800] font-bold cursor-pointer"
                    >
                      Credit Balance
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const id = inspectedClient.id || inspectedClient.customerId;
                        setInspectedClient(null);
                        setActiveSection('messages');
                        handleOpenSupportConversation(id);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#FCE4EC] text-[#D81B60] font-bold cursor-pointer"
                    >
                      Message Client
                    </button>
                    <button
                      type="button"
                      disabled={issuingRecoveryCode}
                      onClick={() => handleIssueRecoveryCode(inspectedClient.customerId)}
                      className="px-3.5 py-2 rounded-xl bg-slate-100 text-[#1A1D26] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#D81B60]" />
                      <span>{issuingRecoveryCode ? 'Issuing...' : 'Issue Recovery Code'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBlockTarget(inspectedClient)}
                      className={`px-3.5 py-2 rounded-xl font-bold cursor-pointer ${
                        inspectedClient.status === 'SUSPENDED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {inspectedClient.status === 'SUSPENDED' ? 'Unblock User' : 'Block User'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(inspectedClient)}
                      className="px-3.5 py-2 rounded-xl bg-rose-50 text-rose-700 font-bold cursor-pointer"
                    >
                      Delete User
                    </button>
                  </div>
                </div>

                {issuedRecoveryCode &&
                  issuedRecoveryCode.customerId === inspectedClient.customerId && (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-emerald-800">
                          Single-Use Password Recovery Code Issued
                        </div>
                        <div className="text-emerald-700 mt-0.5">
                          Share this code securely with {inspectedClient.email}. Expires at{' '}
                          {new Date(issuedRecoveryCode.expiresAt).toLocaleString()}.
                        </div>
                      </div>
                      <div className="px-3.5 py-2 rounded-xl bg-white border border-emerald-200 font-mono text-sm font-extrabold tracking-widest text-[#1A1D26] shrink-0 select-all">
                        {issuedRecoveryCode.code}
                      </div>
                    </div>
                  )}
              </div>
            )}

            {inspectorTab === 'balances' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums text-xs">
                  <div className="p-4 rounded-2xl aeth-gradient text-white">
                    <div className="font-sans text-white/85 text-[11px]">Main Available Balance</div>
                    <div className="text-xl font-extrabold mt-1">
                      {fmtUSD(
                        statementData?.overview.availableBalanceUSD ??
                          inspectedClient.financialOverview.availableBalanceUSD
                      )}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#F3F2F8]">
                    <div className="font-sans text-[#6B7280] text-[11px]">Active Investments</div>
                    <div className="text-xl font-bold text-[#FA6800] mt-1">
                      {fmtUSD(
                        statementData?.overview.activeInvestmentsUSD ??
                          inspectedClient.financialOverview.activeInvestmentsUSD
                      )}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#F3F2F8]">
                    <div className="font-sans text-[#6B7280] text-[11px]">Outstanding Loans</div>
                    <div className="text-xl font-bold text-rose-600 mt-1">
                      {fmtUSD(
                        statementData?.overview.outstandingLoanBalanceUSD ??
                          inspectedClient.financialOverview.outstandingLoanBalanceUSD
                      )}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#FFF0E5]">
                    <div className="font-sans text-[#6B7280] text-[11px]">Mining Balance</div>
                    <div className="text-xl font-bold text-[#1A1D26] mt-1">
                      {(
                        statementData?.overview.miningBalanceAethel ??
                        inspectedClient.financialOverview.miningBalanceAethel
                      ).toFixed(4)}{' '}
                      AETHEL
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const id = inspectedClient.customerId;
                      setInspectedClient(null);
                      setBalanceMode('main');
                      setSelectedBalanceClientId(id);
                      setActiveSection('balances');
                    }}
                    className="px-4 py-2 rounded-xl bg-[#FFF0E5] text-[#D95800] text-xs font-bold cursor-pointer"
                  >
                    Adjust Main Balance (USD)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = inspectedClient.customerId;
                      setInspectedClient(null);
                      setBalanceMode('mining');
                      setSelectedBalanceClientId(id);
                      setActiveSection('balances');
                    }}
                    className="px-4 py-2 rounded-xl aeth-gradient text-white text-xs font-bold cursor-pointer"
                  >
                    Add Mining Points (AETHEL)
                  </button>
                </div>
              </div>
            )}

            {inspectorTab === 'transactions' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setInspectorTxMode('ledger')}
                    className={`px-3.5 py-1.5 rounded-xl font-bold cursor-pointer ${
                      inspectorTxMode === 'ledger'
                        ? 'bg-[#1A1D26] text-white'
                        : 'bg-[#F3F2F8] text-[#6B7280]'
                    }`}
                  >
                    Main USD Ledger ({statementData?.ledger.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTxMode('mining')}
                    className={`px-3.5 py-1.5 rounded-xl font-bold cursor-pointer ${
                      inspectorTxMode === 'mining'
                        ? 'bg-[#FA6800] text-white'
                        : 'bg-[#F3F2F8] text-[#6B7280]'
                    }`}
                  >
                    Mining History ({statementData?.miningLogs.length || 0})
                  </button>
                </div>

                {loadingStatement ? (
                  <div className="py-10 text-center text-xs text-[#6B7280]">
                    Loading transaction history...
                  </div>
                ) : inspectorTxMode === 'ledger' ? (
                  !statementData || statementData.ledger.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[#6B7280]">
                      No ledger transactions recorded for this account yet.
                    </div>
                  ) : (
                    <div className="max-h-96 overflow-y-auto rounded-2xl border border-slate-100 divide-y divide-slate-100 text-xs font-mono tabular-nums">
                      {statementData.ledger.map((entry) => (
                        <div key={entry.id} className="p-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-sans font-semibold text-[#1A1D26] truncate">
                              {entry.description}
                            </div>
                            <div className="text-[10px] text-[#6B7280]">
                              {new Date(entry.timestamp).toLocaleString()} · {entry.type} · Ref:{' '}
                              {entry.referenceId}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`font-bold ${
                                entry.amountUSD >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {entry.amountUSD >= 0 ? '+' : '-'}
                              {fmtUSD(Math.abs(entry.amountUSD))}
                            </div>
                            <div className="text-[10px] text-[#6B7280]">
                              Bal {fmtUSD(entry.balanceAfterUSD)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : !statementData || statementData.miningLogs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#6B7280]">
                    No mining cycles or coin adjustments recorded for this account yet.
                  </div>
                ) : (
                  <div className="max-h-96 overflow-y-auto rounded-2xl border border-slate-100 divide-y divide-slate-100 text-xs font-mono tabular-nums">
                    {statementData.miningLogs.map((log) => (
                      <div key={log.id} className="p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-sans font-semibold text-[#1A1D26] truncate">
                            {log.description || log.packageName}
                          </div>
                          <div className="text-[10px] text-[#6B7280]">
                            {new Date(log.completedAt).toLocaleString()} ·{' '}
                            {log.recordType === 'ADMIN_ADJUSTMENT'
                              ? `Admin Credit (${log.adjustedByEmail || 'Admin'})`
                              : log.packageName}
                            {log.referenceNumber ? ` · Ref: ${log.referenceNumber}` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-[#FA6800]">
                            +{Number(log.aethelEarned || 0).toFixed(4)} AETHEL
                          </div>
                          <div className="text-[10px] text-[#6B7280]">
                            +${Number(log.usdtEquivalent || 0).toFixed(2)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONFIRM BALANCE ADJUSTMENT MODAL */}
      {confirmAdjustModal && (
        <div className="fixed inset-0 z-50 bg-slate-500/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl aeth-gradient text-white flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#1A1D26]">
                    Confirm Balance Credit
                  </h3>
                  <p className="text-[11px] text-[#6B7280]">Requires administrator authorization</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAdjustModal(null)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F2F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs bg-[#F3F2F8] rounded-2xl p-4 font-mono">
              <div className="flex justify-between gap-2">
                <span className="font-sans text-[#6B7280]">Client</span>
                <span className="font-bold text-[#1A1D26] font-sans text-right">
                  {confirmAdjustModal.client.fullName} ({confirmAdjustModal.client.customerId})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-sans text-[#6B7280]">Previous Main Balance</span>
                <span>{fmtUSD(confirmAdjustModal.previousBalanceUSD)}</span>
              </div>
              <div className="flex justify-between gap-2 text-emerald-700 font-bold">
                <span className="font-sans">Amount to Add</span>
                <span>+{fmtUSD(confirmAdjustModal.amountUSD)}</span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 font-bold text-sm text-[#1A1D26]">
                <span className="font-sans">New Main Balance</span>
                <span>{fmtUSD(confirmAdjustModal.newBalanceUSD)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 font-sans">
                <div className="text-[#6B7280] text-[11px]">Description</div>
                <div className="font-semibold text-[#1A1D26] mt-0.5">
                  {confirmAdjustModal.description}
                </div>
              </div>
              <div className="flex justify-between gap-2 pt-1">
                <span className="font-sans text-[#6B7280]">Responsible Admin</span>
                <span className="text-[#D81B60] truncate">{adminUser?.email}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAdjustModal(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleConfirmBalanceAdjustment}
                className="min-h-[42px] px-5 py-2 rounded-xl aeth-gradient hover:opacity-95 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {isProcessing ? 'Applying Credit...' : 'Confirm & Apply Credit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM MINING COIN ADJUSTMENT MODAL */}
      {confirmMiningAdjustModal && (
        <div className="fixed inset-0 z-50 bg-slate-500/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl aeth-gradient text-white flex items-center justify-center">
                  <Pickaxe className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#1A1D26]">
                    Confirm Mining Coin Credit
                  </h3>
                  <p className="text-[11px] text-[#6B7280]">Requires Super Admin confirmation</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmMiningAdjustModal(null)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F2F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs bg-[#F3F2F8] rounded-2xl p-4 font-mono">
              <div className="flex justify-between gap-2">
                <span className="font-sans text-[#6B7280]">Client</span>
                <span className="font-bold text-[#1A1D26] font-sans text-right">
                  {confirmMiningAdjustModal.client.fullName} (
                  {confirmMiningAdjustModal.client.customerId})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-sans text-[#6B7280]">Previous Mining Balance</span>
                <span>{confirmMiningAdjustModal.previousBalanceAethel.toFixed(4)} AETHEL</span>
              </div>
              <div className="flex justify-between gap-2 text-[#FA6800] font-bold">
                <span className="font-sans">Points to Add</span>
                <span>+{confirmMiningAdjustModal.amountAethel.toFixed(4)} AETHEL</span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 font-bold text-sm text-[#1A1D26]">
                <span className="font-sans">New Mining Balance</span>
                <span>{confirmMiningAdjustModal.newBalanceAethel.toFixed(4)} AETHEL</span>
              </div>
              <div className="pt-2 border-t border-slate-200 font-sans">
                <div className="text-[#6B7280] text-[11px]">Adjustment Description</div>
                <div className="font-semibold text-[#1A1D26] mt-0.5">
                  {confirmMiningAdjustModal.description}
                </div>
              </div>
              <div className="flex justify-between gap-2 pt-1">
                <span className="font-sans text-[#6B7280]">Responsible Admin</span>
                <span className="text-[#D81B60] truncate">{adminUser?.email}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmMiningAdjustModal(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleConfirmMiningAdjustment}
                className="min-h-[42px] px-5 py-2 rounded-xl aeth-gradient hover:opacity-95 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {isProcessing ? 'Crediting Points...' : 'Confirm & Credit AETHEL'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM BLOCK / UNBLOCK MODAL */}
      {blockTarget && (
        <div className="fixed inset-0 z-50 bg-slate-500/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-extrabold text-[#1A1D26]">
              {blockTarget.status === 'ACTIVE' ? 'Block Client Account?' : 'Unblock Client Account?'}
            </h3>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              {blockTarget.status === 'ACTIVE'
                ? `${blockTarget.fullName} (${blockTarget.customerId}) will immediately lose access to their account and be signed out.`
                : `${blockTarget.fullName} (${blockTarget.customerId}) will regain full access to their account.`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBlockTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => handleToggleClientStatus(blockTarget)}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  blockTarget.status === 'ACTIVE'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {blockTarget.status === 'ACTIVE' ? 'Block User' : 'Unblock User'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE CLIENT MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-500/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-600">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-base font-extrabold text-[#1A1D26]">Delete Client Account?</h3>
            </div>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              This will permanently remove <strong>{deleteTarget.fullName}</strong> (
              <span className="font-mono">{deleteTarget.customerId}</span>) and revoke their access.
              This action is logged in the audit trail and cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleDeleteClient}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {isProcessing ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REJECT MODAL */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 bg-slate-500/35 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1A1D26]">Reject {rejectModal.label}</h3>
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                Reason for client notification
              </label>
              <textarea
                rows={3}
                required
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
                className={`w-full text-xs ${inputClass}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProcessing}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
              >
                Confirm Reject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* LOAN INFO REQUEST MODAL */}
      {loanInfoModal && (
        <div className="fixed inset-0 z-50 bg-slate-500/35 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitLoanInfoRequest}
            className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1A1D26]">
                Request Info · {loanInfoModal.refNo}
              </h3>
              <button
                type="button"
                onClick={() => setLoanInfoModal(null)}
                className="text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              required
              value={loanInfoQuestion}
              onChange={(e) => setLoanInfoQuestion(e.target.value)}
              className={`w-full text-xs ${inputClass}`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLoanInfoModal(null)}
                className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProcessing}
                className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold text-xs cursor-pointer"
              >
                Send Request
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CONFIRM ACCRUAL BATCH MODAL */}
      {confirmAccrualOpen && (
        <div className="fixed inset-0 z-50 bg-slate-500/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-[#1A1D26]">Execute Earnings Accrual Batch?</h3>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              This will calculate and credit scheduled earnings across active client investments
              using configured plan rates ({((settings?.weeklyReturnRate || 0.02) * 100).toFixed(2)}%
              default).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAccrualOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#F3F2F8] text-[#1A1D26] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteAccrualBatch}
                className="px-4 py-2 rounded-xl bg-[#FA6800] text-white font-bold text-xs cursor-pointer"
              >
                Run Accrual Batch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
