import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { api, DEFAULT_PLATFORM_SETTINGS } from '../../lib/api.ts';
import {
  DEFAULT_INVESTMENT_PLANS,
  DEFAULT_LOAN_OFFERS,
  type UserFintechState,
} from '../../lib/fintechData.ts';
import type {
  ClientFinancialOverview,
  PlatformSettings,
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
  LedgerEntry,
  NotificationItem,
} from '../../types/index.ts';
import {
  LayoutDashboard,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Send,
  TrendingUp,
  Landmark,
  Zap,
  History,
  Bell,
  Settings,
  LifeBuoy,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  Users,
  ChevronRight,
  CheckCheck,
  BellRing,
} from 'lucide-react';
import { FinancialOverviewCharts } from '../banking/BankingCharts.tsx';
import { DepositsPanel } from '../banking/DepositsPanel.tsx';
import { WithdrawalsPanel } from '../banking/WithdrawalsPanel.tsx';
import { TransferPanel } from '../banking/TransferPanel.tsx';
import { InvestmentsPanel } from '../banking/InvestmentsPanel.tsx';
import { LoansPanel } from '../banking/LoansPanel.tsx';
import { TransactionsPanel } from '../banking/TransactionsPanel.tsx';
import { MiningPage } from '../pages/MiningPage.tsx';

interface ClientDashboardProps {
  onNavigate?: (view: string) => void;
  initialTab?: string;
  fintechState: UserFintechState;
  onUpdateFintechState: React.Dispatch<React.SetStateAction<UserFintechState>>;
  cloudLoaded: boolean;
  onUnreadCountChange?: (count: number) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const SIDEBAR_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'deposit', label: 'Deposit', icon: ArrowDownLeft },
  { id: 'withdraw', label: 'Withdraw', icon: ArrowUpRight },
  { id: 'transfer', label: 'Transfer', icon: Send },
  { id: 'investments', label: 'Investments', icon: TrendingUp },
  { id: 'loans', label: 'Borrow / Loans', icon: Landmark },
  { id: 'mining', label: 'Mining', icon: Zap },
  { id: 'transactions', label: 'Transactions', icon: History },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Profile & Settings', icon: Settings },
  { id: 'support', label: 'Help & Support', icon: LifeBuoy },
];

const EMPTY_OVERVIEW: ClientFinancialOverview = {
  totalBalanceUSD: 0,
  availableBalanceUSD: 0,
  totalInvestedUSD: 0,
  activeInvestmentsUSD: 0,
  completedInvestmentsUSD: 0,
  totalEarningsUSD: 0,
  miningBalanceAethel: 0,
  miningBalanceUSD: 0,
  outstandingLoanBalanceUSD: 0,
  totalDepositsUSD: 0,
  totalWithdrawalsUSD: 0,
  totalTransfersInUSD: 0,
  totalTransfersOutUSD: 0,
  pendingDepositsUSD: 0,
  pendingWithdrawalsUSD: 0,
  weeklyProjectedEarningsUSD: 0,
  monthlyActivity: [],
  balanceHistory: [],
  investmentPerformance: [],
};

export const ClientDashboard: React.FC<ClientDashboardProps> = ({
  onNavigate,
  initialTab = 'dashboard',
  fintechState,
  onUpdateFintechState,
  onUnreadCountChange,
}) => {
  const { user, refreshUser } = useAuth();

  const normalizeTab = (t: string) => {
    if (t === 'client-dashboard') return 'dashboard';
    if (t === 'wallet' || t === 'invest') return 'investments';
    if (t === 'history') return 'transactions';
    return SIDEBAR_ITEMS.some((i) => i.id === t) ? t : 'dashboard';
  };

  const [activeTab, setActiveTab] = useState<string>(() => normalizeTab(initialTab));
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [overview, setOverview] = useState<ClientFinancialOverview>(EMPTY_OVERVIEW);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [wallets, setWallets] = useState<CryptoWallet[]>([]);
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [plans, setPlans] = useState<InvestmentPlan[]>(DEFAULT_INVESTMENT_PLANS);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [withdrawalMethods, setWithdrawalMethods] = useState<WithdrawalMethod[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [loanOffers, setLoanOffers] = useState<LoanOffer[]>(DEFAULT_LOAN_OFFERS);
  const [loans, setLoans] = useState<LoanApplication[]>([]);
  const [repayments, setRepayments] = useState<LoanRepayment[]>([]);
  const [transfers, setTransfers] = useState<InternalTransfer[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Settings form state
  const [profileName, setProfileName] = useState<string>(user?.fullName || '');
  const [profilePhone, setProfilePhone] = useState<string>(user?.phone || '');
  const [profileCountry, setProfileCountry] = useState<string>(user?.country || 'Global');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState<boolean>(Boolean(user?.twoFactorEnabled));
  const [savingProfile, setSavingProfile] = useState(false);

  // Support ticket state
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSubmitted, setSupportSubmitted] = useState(false);

  const prevNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setActiveTab(normalizeTab(initialTab));
  }, [initialTab]);

  useEffect(() => {
    if (user) {
      setProfileName(user.fullName);
      setProfilePhone(user.phone || '');
      setProfileCountry(user.country || 'Global');
      setTwoFactorEnabled(Boolean(user.twoFactorEnabled));
    }
  }, [user]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  }, []);

  const fetchAllData = useCallback(async () => {
    if (!user) return;
    setLoadError(null);
    try {
      const [
        ovRes,
        walRes,
        depRes,
        planRes,
        invRes,
        wmRes,
        wthRes,
        loRes,
        loanRes,
        trfRes,
        ledRes,
        notifRes,
      ] = await Promise.all([
        api.getOverview(),
        api.getWallets(),
        api.getDeposits(),
        api.getInvestmentPlans(),
        api.getInvestments(),
        api.getWithdrawalMethods(),
        api.getWithdrawals(),
        api.getLoanOffers(),
        api.getLoans(),
        api.getTransfers(),
        api.getLedger(),
        api.getNotifications(),
      ]);

      setOverview(ovRes.overview);
      setSettings(ovRes.settings);
      setWallets(walRes.wallets);
      setDeposits(depRes.deposits);
      setPlans(planRes.plans);
      setInvestments(invRes.investments);
      setWithdrawalMethods(wmRes.methods);
      setWithdrawals(wthRes.withdrawals);
      setLoanOffers(loRes.offers);
      setLoans(loanRes.loans);
      setRepayments(loanRes.repayments);
      setTransfers(trfRes.transfers);
      setLedger(ledRes.ledger);
      setNotifications(notifRes.notifications);

      const unread = notifRes.notifications.filter((n) => !n.read);
      onUnreadCountChange?.(unread.length);

      // Optional browser Notification API alert for brand-new unread notifications
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        for (const n of unread) {
          if (!prevNotifIdsRef.current.has(n.id) && prevNotifIdsRef.current.size > 0) {
            try {
              new Notification(`Aethelgard: ${n.title}`, { body: n.message });
            } catch {
              // ignore browser notification failures
            }
          }
        }
      }
      prevNotifIdsRef.current = new Set(notifRes.notifications.map((n) => n.id));
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to synchronize account records.');
    } finally {
      setLoading(false);
    }
  }, [user, onUnreadCountChange]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const switchTab = (tabId: string) => {
    setActiveTab(tabId);
    if (onNavigate) {
      onNavigate(tabId === 'dashboard' ? 'client-dashboard' : tabId);
    }
  };

  if (!user) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeInvestmentCount = investments.filter((i) => i.status === 'ACTIVE').length;
  const liveMiningAethel = Math.max(overview.miningBalanceAethel, fintechState.aethelBalance);
  const liveMiningUSD = Math.round(liveMiningAethel * (settings.miningTokenPriceUSDT || 0.056) * 100) / 100;
  const displayedTotalBalanceUSD = Math.round(
    (overview.availableBalanceUSD + overview.activeInvestmentsUSD + liveMiningUSD) * 100
  ) / 100;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({
        fullName: profileName,
        phone: profilePhone,
        country: profileCountry,
        twoFactorEnabled,
      });
      await refreshUser();
      showToast(res.message);
    } catch (err: any) {
      showToast(err.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubmitKyc = async () => {
    try {
      const res = await api.submitKyc();
      await refreshUser();
      await fetchAllData();
      showToast(res.message);
    } catch (err: any) {
      showToast(err.message || 'KYC submission failed.');
    }
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser desktop alerts are not supported in this browser.');
      return;
    }
    const perm = await Notification.requestPermission();
    showToast(
      perm === 'granted'
        ? 'Real-time desktop alerts enabled for account events.'
        : 'Browser notifications remain disabled.'
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="max-w-7xl mx-auto flex flex-col lg:flex-row">
        {/* Persistent Desktop Bank Sidebar (Exact 12 Items) */}
        <aside className="hidden lg:flex lg:w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] min-h-[calc(100vh-4rem)] p-4 space-y-6">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-[11px] font-mono text-slate-400">Account Holder</div>
            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{user.fullName}</div>
            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400">
                {user.customerId}
              </span>
              <span className="font-mono text-[10px] text-slate-500">KYC: {user.kycStatus}</span>
            </div>
          </div>

          <nav className="space-y-1 flex-1">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchTab(item.id)}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-sm bg-amber-500 text-slate-950 font-mono text-[10px] font-bold">
                      {unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <button
              type="button"
              onClick={() => onNavigate?.('referrals')}
              className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-500" />
                <span>Referral Network</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-60" />
            </button>
            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => onNavigate?.('admin-dashboard')}
                className="w-full px-3 py-2 rounded-xl text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Admin Portal</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </aside>

        {/* Main Client Banking Viewport */}
        <div className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6">
          {/* Mobile Horizontal Tab Strip */}
          <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-2">
            {SIDEBAR_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchTab(item.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {item.label}
                  {item.id === 'notifications' && unreadCount > 0 ? ` (${unreadCount})` : ''}
                </button>
              );
            })}
          </div>

          {toast && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{toast}</span>
            </div>
          )}

          {loadError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{loadError}</span>
            </div>
          )}

          {/* Header Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'Dashboard'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aethelgard Capital · Institutional Digital Asset &amp; Treasury Portal
              </p>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Ledger Status: {loading ? 'Syncing...' : 'Reconciled'}
            </div>
          </div>

          {/* 1. DASHBOARD */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              {/* Primary Hero Balance + Regulatory Clarity */}
              <div className="p-6 rounded-2xl bg-[#0B132B] text-white border border-slate-800 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="space-y-1.5">
                  <div className="text-xs font-mono uppercase tracking-wider text-amber-400">
                    Total Portfolio Balance (Cash + Active Investments + Mining)
                  </div>
                  <div className="text-3xl sm:text-4xl font-extrabold font-mono tabular-nums">
                    {fmtUSD(displayedTotalBalanceUSD)}
                  </div>
                  <p className="text-xs text-slate-300 max-w-xl">
                    Account {user.customerId} · Digital custody &amp; investment ledger (not a chartered depository bank).
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-slate-400 block text-[11px]">Available Cash</span>
                    <span className="font-mono font-bold text-sm text-emerald-400">
                      {fmtUSD(overview.availableBalanceUSD)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-slate-400 block text-[11px]">Investment Bal.</span>
                    <span className="font-mono font-bold text-sm text-white">
                      {fmtUSD(overview.activeInvestmentsUSD)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-slate-400 block text-[11px]">Mining Balance</span>
                    <span className="font-mono font-bold text-sm text-amber-400">
                      {fmtUSD(liveMiningUSD)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-slate-400 block text-[11px]">Loan Balance</span>
                    <span className="font-mono font-bold text-sm text-rose-300">
                      {fmtUSD(overview.outstandingLoanBalanceUSD)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Actions (7 Functional Shortcuts) */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Quick Banking Actions
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {[
                    { id: 'deposit', label: 'Deposit', icon: ArrowDownLeft },
                    { id: 'withdraw', label: 'Withdraw', icon: ArrowUpRight },
                    { id: 'transfer', label: 'Transfer', icon: Send },
                    { id: 'investments', label: 'Invest', icon: TrendingUp },
                    { id: 'loans', label: 'Borrow', icon: Landmark },
                    { id: 'mining', label: 'Mining', icon: Zap },
                    { id: 'transactions', label: 'History', icon: History },
                  ].map((qa) => {
                    const Icon = qa.icon;
                    return (
                      <button
                        key={qa.id}
                        type="button"
                        onClick={() => switchTab(qa.id)}
                        className="min-h-[56px] p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-amber-500 transition-all flex flex-col items-center justify-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <Icon className="w-4 h-4 text-amber-500" />
                        <span>{qa.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Full 9-Metric Account Overview Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Account Balance</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                    {fmtUSD(displayedTotalBalanceUSD)}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Available Balance</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                    {fmtUSD(overview.availableBalanceUSD)}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Investment Balance / Active Amount</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                    {fmtUSD(overview.activeInvestmentsUSD)}{' '}
                    <span className="text-xs font-normal text-slate-400">({activeInvestmentCount} active)</span>
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Mining Balance</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                    {liveMiningAethel.toLocaleString(undefined, { maximumFractionDigits: 2 })} AETHEL{' '}
                    <span className="text-xs font-normal text-slate-400">({fmtUSD(liveMiningUSD)})</span>
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Interest Earned</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                    +{fmtUSD(overview.totalEarningsUSD)}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Outstanding Loan Balance</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                    {fmtUSD(overview.outstandingLoanBalanceUSD)}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Deposits Confirmed</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                    {fmtUSD(overview.totalDepositsUSD)}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Withdrawals Completed</div>
                  <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                    {fmtUSD(overview.totalWithdrawalsUSD)}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Pending Inflows / Outflows</div>
                  <div className="text-sm font-bold font-mono tabular-nums mt-2 text-slate-700 dark:text-slate-300">
                    In: {fmtUSD(overview.pendingDepositsUSD)} · Out: {fmtUSD(overview.pendingWithdrawalsUSD)}
                  </div>
                </div>
              </div>

              {/* Charts */}
              <FinancialOverviewCharts
                balanceHistory={overview.balanceHistory}
                monthlyActivity={overview.monthlyActivity}
                investmentPerformance={overview.investmentPerformance}
                ledger={ledger}
                investments={investments}
                currentAvailableUSD={overview.availableBalanceUSD}
                currentTotalUSD={displayedTotalBalanceUSD}
              />

              {/* Recent Transactions */}
              <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Recent Transactions</h3>
                  <button
                    type="button"
                    onClick={() => switchTab('transactions')}
                    className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    View Full Ledger →
                  </button>
                </div>
                {ledger.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4">No ledger entries recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ledger.slice(0, 6).map((item) => (
                      <div key={item.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {item.description}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {new Date(item.timestamp).toLocaleString()} · {item.type}
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div
                            className={`font-bold ${
                              item.amountUSD >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {item.amountUSD >= 0 ? '+' : '-'}
                            {fmtUSD(Math.abs(item.amountUSD))}
                          </div>
                          <div className="text-[11px] text-slate-400">Bal {fmtUSD(item.balanceAfterUSD)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2. ACCOUNTS */}
          {activeTab === 'accounts' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase text-slate-400">Primary Cash Account</span>
                    <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                      {user.customerId}
                    </span>
                  </div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums">
                    {fmtUSD(overview.availableBalanceUSD)}
                  </div>
                  <p className="text-xs text-slate-500">
                    Available for withdrawals, internal ledger transfers, investment allocation, and loan repayments.
                  </p>
                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => switchTab('deposit')}
                      className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Deposit
                    </button>
                    <button
                      type="button"
                      onClick={() => switchTab('transfer')}
                      className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                    >
                      Transfer
                    </button>
                  </div>
                </div>

                <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase text-slate-400">Compliance &amp; KYC Tier</span>
                    <span className="font-mono text-xs font-bold">{user.kycStatus}</span>
                  </div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white">{user.fullName}</div>
                  <div className="text-xs font-mono text-slate-500">
                    {user.email} · {user.country}
                  </div>
                  {user.kycStatus !== 'VERIFIED' && (
                    <button
                      type="button"
                      onClick={handleSubmitKyc}
                      className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      {user.kycStatus === 'SUBMITTED' ? 'KYC Under Review' : 'Submit KYC Verification'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1">
                  <div className="text-xs text-slate-500">Treasury Investments Sub-Account</div>
                  <div className="text-xl font-extrabold font-mono">{fmtUSD(overview.activeInvestmentsUSD)}</div>
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    +{fmtUSD(overview.totalEarningsUSD)} earned
                  </div>
                </div>
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1">
                  <div className="text-xs text-slate-500">Credit &amp; Loan Obligation</div>
                  <div className="text-xl font-extrabold font-mono text-rose-600 dark:text-rose-400">
                    {fmtUSD(overview.outstandingLoanBalanceUSD)}
                  </div>
                  <div className="text-[11px] text-slate-400">{loans.length} credit record(s)</div>
                </div>
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1">
                  <div className="text-xs text-slate-500">AETHEL Computational Vault</div>
                  <div className="text-xl font-extrabold font-mono text-amber-600 dark:text-amber-400">
                    {liveMiningAethel.toFixed(2)} AETHEL
                  </div>
                  <div className="text-[11px] text-slate-400">Valued at {fmtUSD(liveMiningUSD)}</div>
                </div>
              </div>
            </div>
          )}

          {/* 3. DEPOSIT */}
          {activeTab === 'deposit' && (
            <DepositsPanel
              wallets={wallets}
              deposits={deposits}
              settings={settings}
              onRefresh={fetchAllData}
              onNotify={showToast}
            />
          )}

          {/* 4. WITHDRAW */}
          {activeTab === 'withdraw' && (
            <WithdrawalsPanel
              overview={overview}
              settings={settings}
              methods={withdrawalMethods}
              withdrawals={withdrawals}
              onRefresh={fetchAllData}
              onNotify={showToast}
            />
          )}

          {/* 5. TRANSFER */}
          {activeTab === 'transfer' && (
            <TransferPanel
              user={user}
              overview={overview}
              transfers={transfers}
              onRefresh={fetchAllData}
              onNotify={showToast}
            />
          )}

          {/* 6. INVESTMENTS */}
          {activeTab === 'investments' && (
            <InvestmentsPanel
              plans={plans}
              investments={investments}
              overview={overview}
              settings={settings}
              onRefresh={fetchAllData}
              onNotify={showToast}
            />
          )}

          {/* 7. LOANS */}
          {activeTab === 'loans' && (
            <LoansPanel
              user={user}
              offers={loanOffers}
              loans={loans}
              repayments={repayments}
              overview={overview}
              onRefresh={fetchAllData}
              onNotify={showToast}
            />
          )}

          {/* 8. MINING */}
          {activeTab === 'mining' && (
            <MiningPage
              fintechState={fintechState}
              onUpdateFintechState={onUpdateFintechState}
              onNavigate={(v) => (onNavigate ? onNavigate(v) : switchTab(v))}
              embedded
            />
          )}

          {/* 9. TRANSACTIONS */}
          {activeTab === 'transactions' && (
            <TransactionsPanel
              ledger={ledger}
              customerName={user.fullName}
              customerId={user.customerId}
            />
          )}

          {/* 10. NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Notifications &amp; Account Alerts ({unreadCount} unread)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Real-time alerts for deposits, withdrawals, transfers, loans, and interest settlements
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleEnableBrowserAlerts}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <BellRing className="w-3.5 h-3.5 text-amber-500" />
                    <span>Desktop Alerts</span>
                  </button>
                  <button
                    type="button"
                    disabled={unreadCount === 0}
                    onClick={async () => {
                      await api.markAllNotificationsRead();
                      await fetchAllData();
                      showToast('All notifications marked as read.');
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark All Read</span>
                  </button>
                </div>
              </div>

              {notifications.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">No notifications recorded.</div>
              ) : (
                <div className="space-y-2.5">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                        n.read
                          ? 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 opacity-80'
                          : 'border-amber-400/60 bg-amber-50/40 dark:bg-amber-950/20'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">{n.title}</span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700">
                            {n.type}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{n.message}</p>
                        <div className="font-mono text-[11px] text-slate-400">
                          {new Date(n.timestamp).toLocaleString()}
                        </div>
                      </div>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.markNotificationRead(n.id);
                            await fetchAllData();
                          }}
                          className="self-start sm:self-center px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          Mark Read
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 11. PROFILE & SETTINGS */}
          {activeTab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveProfile}
                className="lg:col-span-7 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
              >
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Account Profile &amp; Security Settings
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Full Legal Name</label>
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Phone Number</label>
                    <input
                      type="text"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Country / Jurisdiction</label>
                    <input
                      type="text"
                      value={profileCountry}
                      onChange={(e) => setProfileCountry(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Registered Email</label>
                    <input
                      type="text"
                      disabled
                      value={user.email}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-xs text-slate-500"
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 cursor-pointer text-xs">
                  <div>
                    <div className="font-bold">Two-Factor Authentication (2FA)</div>
                    <div className="text-slate-500">Additional verification protection for sensitive transfers</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={twoFactorEnabled}
                    onChange={(e) => setTwoFactorEnabled(e.target.checked)}
                    className="w-4 h-4 rounded text-amber-500"
                  />
                </label>

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
                >
                  {savingProfile ? 'Saving Preferences...' : 'Save Account Preferences'}
                </button>
              </form>

              <div className="lg:col-span-5 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
                <h3 className="text-base font-bold">KYC &amp; Account Verification</h3>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-1.5 font-mono">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Account ID</span>
                    <span className="font-bold">{user.customerId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">KYC Status</span>
                    <span className="font-bold">{user.kycStatus}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Account Status</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">{user.status}</span>
                  </div>
                </div>
                {user.kycStatus !== 'VERIFIED' && (
                  <button
                    type="button"
                    onClick={handleSubmitKyc}
                    className="w-full min-h-[44px] py-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold cursor-pointer"
                  >
                    {user.kycStatus === 'SUBMITTED'
                      ? 'KYC Submitted — Pending Review'
                      : 'Submit KYC Verification Request'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 12. SUPPORT */}
          {activeTab === 'support' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                <h2 className="text-base font-bold">Help &amp; Client Support Desk</h2>
                {supportSubmitted ? (
                  <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs space-y-2">
                    <div className="font-bold text-emerald-700 dark:text-emerald-300">
                      Inquiry Logged for Client Relations
                    </div>
                    <p>
                      Our institutional support team responds to {user.email} or via {settings.supportEmail}.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSupportSubmitted(false);
                        setSupportSubject('');
                        setSupportMessage('');
                      }}
                      className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-bold cursor-pointer"
                    >
                      Send Another Inquiry
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setSupportSubmitted(true);
                      showToast('Support inquiry recorded.');
                    }}
                    className="space-y-4"
                  >
                    <div>
                      <label className="block text-xs font-semibold mb-1">Topic / Subject</label>
                      <input
                        type="text"
                        required
                        value={supportSubject}
                        onChange={(e) => setSupportSubject(e.target.value)}
                        placeholder="e.g. Wire settlement confirmation, loan underwriting..."
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Details</label>
                      <textarea
                        rows={4}
                        required
                        value={supportMessage}
                        onChange={(e) => setSupportMessage(e.target.value)}
                        placeholder="Include any relevant DEP- / WTH- / LN- / TRF- reference..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Submit Support Request
                    </button>
                  </form>
                )}
              </div>

              <div className="lg:col-span-5 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs">
                <h3 className="text-base font-bold">Direct Governance Contacts</h3>
                <p className="text-slate-500">Compliance &amp; Clearing: <strong className="font-mono">{settings.supportEmail}</strong></p>
                <p className="text-slate-500">Jurisdiction: {settings.regulatoryJurisdiction}</p>
                <div className="pt-2 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onNavigate?.('faq')}
                    className="block text-amber-600 dark:text-amber-400 font-semibold hover:underline cursor-pointer"
                  >
                    Read Platform FAQ →
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('legal-risk')}
                    className="block text-amber-600 dark:text-amber-400 font-semibold hover:underline cursor-pointer"
                  >
                    Review Risk &amp; Custody Disclosures →
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
