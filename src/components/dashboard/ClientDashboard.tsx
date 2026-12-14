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
  CollateralDepositPrefill,
  PersistentMiningStatus,
  SupportThread,
  SupportMessage,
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
  ChevronLeft,
  CheckCheck,
  BellRing,
  Eye,
  EyeOff,
  Headphones,
  User as UserIcon,
  LogOut,
  Plus,
  Lock,
  Clock,
} from 'lucide-react';
import { FinancialOverviewCharts } from '../banking/BankingCharts.tsx';
import { DepositsPanel } from '../banking/DepositsPanel.tsx';
import { WithdrawalsPanel } from '../banking/WithdrawalsPanel.tsx';
import { TransferPanel } from '../banking/TransferPanel.tsx';
import { InvestmentsPanel } from '../banking/InvestmentsPanel.tsx';
import { LoansPanel } from '../banking/LoansPanel.tsx';
import { TransactionsPanel } from '../banking/TransactionsPanel.tsx';
import { MiningPage } from '../pages/MiningPage.tsx';
import { IdentityVerificationModal } from '../banking/IdentityVerificationModal.tsx';
import { isUserVerified } from '../../lib/countries.ts';

interface ClientDashboardProps {
  onNavigate?: (view: string) => void;
  initialTab?: string;
  fintechState: UserFintechState;
  onUpdateFintechState: React.Dispatch<React.SetStateAction<UserFintechState>>;
  persistentMining?: PersistentMiningStatus | null;
  miningReceivedAtMs?: number;
  onMiningStatusChange?: (mining: PersistentMiningStatus, receivedAtMs: number) => void;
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
  { id: 'investments', label: 'Invest', icon: TrendingUp },
  { id: 'loans', label: 'Borrow', icon: Landmark },
  { id: 'mining', label: 'Mining', icon: Zap },
  { id: 'transactions', label: 'History', icon: History },
  { id: 'notifications', label: 'Alerts', icon: Bell },
  { id: 'settings', label: 'Profile', icon: Settings },
  { id: 'support', label: 'Support', icon: LifeBuoy },
];

const MOBILE_BOTTOM_NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'investments', label: 'Invest', icon: TrendingUp },
  { id: 'loans', label: 'Borrow', icon: Landmark },
  { id: 'mining', label: 'Mining', icon: Zap },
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
  persistentMining,
  miningReceivedAtMs,
  onMiningStatusChange,
  onUnreadCountChange,
}) => {
  const { user, refreshUser, logout } = useAuth();

  const normalizeTab = (t: string) => {
    if (t === 'client-dashboard') return 'dashboard';
    if (t === 'wallet' || t === 'invest') return 'investments';
    if (t === 'history') return 'transactions';
    return SIDEBAR_ITEMS.some((i) => i.id === t) ? t : 'dashboard';
  };

  const [activeTab, setActiveTab] = useState<string>(() => normalizeTab(initialTab));
  const [heroSlide, setHeroSlide] = useState<number>(0);
  const [hideBalances, setHideBalances] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<{
    message: string;
    tone: 'success' | 'info' | 'warning' | 'error';
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [collateralDepositPrefill, setCollateralDepositPrefill] =
    useState<CollateralDepositPrefill | null>(null);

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
  const [savingProfile, setSavingProfile] = useState(false);

  // Live Customer Support Chat state
  const [supportThread, setSupportThread] = useState<SupportThread | null>(null);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportInput, setSupportInput] = useState('');
  const [sendingSupport, setSendingSupport] = useState(false);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [supportSendError, setSupportSendError] = useState<string | null>(null);
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  const prevNotifIdsRef = useRef<Set<string>>(new Set());
  const supportListEndRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<string>(activeTab);
  activeTabRef.current = activeTab;

  useEffect(() => {
    setActiveTab(normalizeTab(initialTab));
  }, [initialTab]);

  useEffect(() => {
    if (user) {
      setProfileName(user.fullName);
      setProfilePhone(user.phone || '');
      setProfileCountry(user.country || 'Global');
    }
  }, [user]);

  const showToast = useCallback(
    (msg: string, explicitTone?: 'success' | 'info' | 'warning' | 'error') => {
      const inferredTone: 'success' | 'info' | 'warning' | 'error' =
        explicitTone ||
        (/failed|error|rejected/i.test(msg)
          ? 'error'
          : /awaiting|pending|recorded|queued|under review|copied/i.test(msg)
          ? 'info'
          : 'success');
      setToast({ message: msg, tone: inferredTone });
      setTimeout(() => setToast(null), 4500);
    },
    []
  );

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

      api
        .getMiningState()
        .then((miningRes) => {
          if (miningRes?.mining) {
            onMiningStatusChange?.(miningRes.mining, Date.now());
          }
        })
        .catch(() => {});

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

      api
        .getClientSupportMessages(activeTabRef.current === 'support')
        .then((supRes) => {
          if (supRes.thread) {
            setSupportThread(supRes.thread);
            setSupportUnreadCount(
              activeTabRef.current === 'support' ? 0 : supRes.thread.unreadByClientCount || 0
            );
          }
          if (supRes.messages.length > 0) {
            setSupportMessages(supRes.messages);
          }
        })
        .catch(() => {});

      const unread = notifRes.notifications.filter((n) => !n.read);
      onUnreadCountChange?.(unread.length);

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
      setLoadError(err?.message || 'Unable to load account records.');
    } finally {
      setLoading(false);
    }
  }, [user, onUnreadCountChange, onMiningStatusChange]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const handleIdentityVerified = useCallback(async () => {
    await refreshUser();
    await fetchAllData();
  }, [refreshUser, fetchAllData]);

  // Keep client balances, ledger, and notifications synced immediately when admin applies credits
  useEffect(() => {
    if (!user) return;
    const syncNow = () => {
      fetchAllData();
    };
    const interval = setInterval(syncNow, 10000);
    window.addEventListener('focus', syncNow);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', syncNow);
    };
  }, [user?.id, fetchAllData]);

  // Real-time 2-way customer support chat subscription (active across all tabs so unread badge stays live)
  useEffect(() => {
    if (!user?.id) return;
    let markingRead = false;
    setSupportError(null);

    const unsub = api.subscribeClientSupport(
      ({ thread, messages }) => {
        setSupportError(null);
        setSupportThread(thread);
        setSupportMessages(messages);
        if (activeTabRef.current === 'support') {
          if (thread && thread.unreadByClientCount > 0 && !markingRead) {
            markingRead = true;
            api
              .getClientSupportMessages(true)
              .then((res) => {
                setSupportThread(res.thread);
                setSupportMessages(res.messages);
                setSupportUnreadCount(0);
              })
              .catch(() => {})
              .finally(() => {
                markingRead = false;
              });
          } else {
            setSupportUnreadCount(0);
          }
        } else {
          setSupportUnreadCount(thread?.unreadByClientCount || 0);
        }
      },
      (err) => {
        setSupportError(err?.message || 'Unable to connect to live support feed.');
      }
    );

    return unsub;
  }, [user?.id]);

  // Mark support thread as read immediately when opening the Support tab
  useEffect(() => {
    if (!user?.id || activeTab !== 'support') return;
    if ((supportThread?.unreadByClientCount || 0) > 0 || supportUnreadCount > 0) {
      api
        .getClientSupportMessages(true)
        .then((res) => {
          setSupportThread(res.thread);
          setSupportMessages(res.messages);
          setSupportUnreadCount(0);
        })
        .catch(() => {});
    }
  }, [user?.id, activeTab, supportThread?.unreadByClientCount, supportUnreadCount]);

  useEffect(() => {
    if (activeTab === 'support') {
      supportListEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [supportMessages.length, activeTab]);

  const switchTab = (tabId: string) => {
    setActiveTab(tabId);
    if (onNavigate) {
      onNavigate(tabId === 'dashboard' ? 'client-dashboard' : tabId);
    }
  };

  if (!user) return null;

  const verified = isUserVerified(user);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeInvestmentCount = investments.filter((i) => i.status === 'ACTIVE').length;
  const liveMiningAethel = persistentMining
    ? Math.max(overview.miningBalanceAethel, persistentMining.aethelBalance)
    : Math.max(overview.miningBalanceAethel, fintechState.aethelBalance);
  const liveMiningUSD =
    Math.round(liveMiningAethel * (settings.miningTokenPriceUSDT || 0.056) * 100) / 100;
  const displayedTotalBalanceUSD =
    Math.round(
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
      });
      await refreshUser();
      showToast(res.message);
    } catch (err: any) {
      showToast(err.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser alerts are not supported here.');
      return;
    }
    const perm = await Notification.requestPermission();
    showToast(
      perm === 'granted' ? 'Desktop alerts enabled.' : 'Browser notifications remain disabled.'
    );
  };

  const slides = [
    {
      title: 'Available Balance (USD)',
      amount: fmtUSD(overview.availableBalanceUSD),
      sub: `Total Portfolio: ${fmtUSD(displayedTotalBalanceUSD)}`,
      actions: [
        { label: 'Deposit', icon: Plus, tab: 'deposit' },
        { label: 'Withdraw', icon: ArrowUpRight, tab: 'withdraw' },
        { label: 'Transfer', icon: Send, tab: 'transfer' },
        { label: 'History', icon: History, tab: 'transactions' },
      ],
    },
    {
      title: 'Investment Balance (USD)',
      amount: fmtUSD(overview.activeInvestmentsUSD),
      sub: `Interest Earned: +${fmtUSD(overview.totalEarningsUSD)}`,
      actions: [
        { label: 'Invest', icon: TrendingUp, tab: 'investments' },
        { label: 'Deposit', icon: Plus, tab: 'deposit' },
        { label: 'History', icon: History, tab: 'transactions' },
      ],
    },
    {
      title: 'Outstanding Loan Balance (USD)',
      amount: fmtUSD(overview.outstandingLoanBalanceUSD),
      sub: `Available Liquidity: ${fmtUSD(overview.availableBalanceUSD)}`,
      actions: [
        { label: 'Borrow', icon: Landmark, tab: 'loans' },
        { label: 'Repay', icon: ArrowUpRight, tab: 'loans' },
      ],
    },
    {
      title: 'Mining Balance (AETHEL · Simulated)',
      amount: `${liveMiningAethel.toLocaleString(undefined, { maximumFractionDigits: 2 })} AETHEL`,
      sub: `Est. Index Value: ${fmtUSD(liveMiningUSD)}`,
      actions: [
        { label: 'Mining', icon: Zap, tab: 'mining' },
        { label: 'Accounts', icon: Wallet, tab: 'accounts' },
        { label: 'History', icon: History, tab: 'transactions' },
      ],
    },
  ];

  const activeSlide = slides[heroSlide] || slides[0];
  const activeTabLabel = SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] pb-24 lg:pb-8">
      <div className="max-w-7xl mx-auto flex flex-col lg:flex-row">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 shrink-0 flex-col border-r border-slate-200/70 bg-white min-h-[calc(100vh-4rem)] p-4 space-y-5">
          <div className="p-4 rounded-2xl aeth-gradient text-white space-y-2 shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-white/20">
              <img
                src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                alt="Aethelgard Capital"
                className="w-8 h-8 rounded-lg object-contain bg-white p-0.5 shrink-0 shadow-xs"
              />
              <span className="text-xs font-extrabold tracking-tight truncate">AETHELGARD CAPITAL</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] text-white/85">Account Holder</div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  verified
                    ? 'bg-emerald-500/25 text-white border border-emerald-200/40'
                    : 'bg-[#9B1C31] text-white border border-white/25'
                }`}
              >
                {verified ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertCircle className="w-3 h-3" />
                )}
                <span>{verified ? 'Verified' : 'Unverified'}</span>
              </span>
            </div>
            <div className="text-sm font-bold truncate">{user.fullName}</div>
            <div className="flex items-center justify-between pt-1 text-[11px] font-mono text-white/90">
              <span>{user.customerId}</span>
              <span>{verified ? 'KYC Complete' : 'KYC Pending'}</span>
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
                  className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#FA6800] text-white shadow-xs'
                      : 'text-[#1A1D26] hover:bg-[#F3F2F8]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                        isActive ? 'bg-white text-[#FA6800]' : 'bg-[#FFF0E5] text-[#FA6800]'
                      }`}
                    >
                      {unreadCount}
                    </span>
                  )}
                  {item.id === 'support' && supportUnreadCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                        isActive ? 'bg-white text-[#D81B60]' : 'bg-[#FCE4EC] text-[#D81B60]'
                      }`}
                    >
                      {supportUnreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-slate-100 space-y-1.5">
            <button
              type="button"
              onClick={() => onNavigate?.('referrals')}
              className="w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#1A1D26] hover:bg-[#F3F2F8] flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FA6800]" />
                <span>Referrals</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-60" />
            </button>
            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => onNavigate?.('admin-dashboard')}
                className="w-full px-3.5 py-2.5 rounded-xl text-xs font-bold text-[#D95800] bg-[#FFF0E5] hover:bg-[#FFE3CF] flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Admin Console</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </aside>

        {/* Main Viewport */}
        <div className="flex-1 min-w-0">
          {/* Mobile Compact Sub-Page Gradient Bar (when not on main dashboard) */}
          {activeTab !== 'dashboard' && (
            <div className="lg:hidden aeth-gradient text-white px-4 pt-4 pb-5 rounded-b-[24px] shadow-sm relative overflow-hidden">
              <div className="relative z-10 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => switchTab('dashboard')}
                  className="flex items-center gap-1.5 text-xs font-semibold text-white/95 hover:text-white cursor-pointer min-h-[40px]"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Dashboard</span>
                </button>
                <h1 className="text-sm font-bold tracking-tight">{activeTabLabel}</h1>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => switchTab('support')}
                    className="relative w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                    aria-label="Support"
                  >
                    <Headphones className="w-4.5 h-4.5" />
                    {supportUnreadCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-[#FA6800] ring-2 ring-white" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchTab('notifications')}
                    className="relative w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                    aria-label="Notifications"
                  >
                    <Bell className="w-4.5 h-4.5" />
                    {unreadCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-[#FA6800] ring-2 ring-white" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="p-0 sm:p-6 lg:p-8 space-y-5">
            {toast && (
              <div
                className={`mx-4 sm:mx-0 mt-4 sm:mt-0 p-3.5 rounded-2xl border text-xs font-medium flex items-center gap-2 ${
                  toast.tone === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : toast.tone === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-[#FFF0E5] border-[#FADBC5] text-[#9A3412]'
                }`}
              >
                {toast.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : toast.tone === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 shrink-0" />
                )}
                <span>{toast.message}</span>
              </div>
            )}

            {loadError && (
              <div className="mx-4 sm:mx-0 mt-4 sm:mt-0 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{loadError}</span>
              </div>
            )}

            {/* Desktop Section Header for sub-pages */}
            {activeTab !== 'dashboard' && (
              <div className="hidden lg:flex items-center justify-between pb-1">
                <div>
                  <h1 className="text-2xl font-extrabold text-[#1A1D26] tracking-tight">
                    {activeTabLabel}
                  </h1>
                  <p className="text-xs text-[#6B7280]">
                    Aethelgard Capital · {user.customerId}
                  </p>
                </div>
                <span className="text-[11px] font-mono text-[#6B7280]">
                  {loading ? 'Syncing...' : 'Synced'}
                </span>
              </div>
            )}

            {/* 1. DASHBOARD */}
            {activeTab === 'dashboard' && (
              <div className="space-y-4">
                {/* Signature Magenta-to-Orange Rounded Gradient Balance Card */}
                <div>
                  <div className="aeth-gradient text-white rounded-b-[28px] sm:rounded-3xl px-5 pt-5 pb-7 sm:px-8 sm:py-8 relative overflow-hidden shadow-md">
                    {/* Subtle geometric ribbon watermark matching reference */}
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 360 220"
                      className="pointer-events-none absolute -top-6 right-0 w-72 h-52 opacity-15"
                      fill="none"
                    >
                      <path
                        d="M95 -10 V105 C95 148 130 175 180 175 H250 C285 175 305 152 305 122 C305 92 285 70 250 70 H175 C150 70 135 86 135 108"
                        stroke="white"
                        strokeWidth="42"
                        strokeLinecap="round"
                      />
                    </svg>

                    {/* Top Welcome Bar */}
                    <div className="relative z-10 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => switchTab('settings')}
                        className="flex items-center gap-3 text-left min-w-0 cursor-pointer group"
                      >
                        <div className="w-10 h-10 rounded-full bg-white text-[#6B7280] flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                          <UserIcon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm sm:text-base font-bold text-white truncate tracking-wide">
                            Welcome,{' '}
                            <span className="uppercase">
                              {(user.fullName || '').trim().split(/\s+/)[0]?.replace(/,+$/, '') || 'CLIENT'}
                            </span>
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => switchTab('support')}
                          className="relative w-10 h-10 rounded-full flex items-center justify-center text-white/95 hover:bg-white/15 transition-colors cursor-pointer"
                          aria-label="Support"
                        >
                          <Headphones className="w-5 h-5" />
                          {supportUnreadCount > 0 && (
                            <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-[#FA6800] ring-2 ring-white" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => switchTab('notifications')}
                          className="relative w-10 h-10 rounded-full flex items-center justify-center text-white/95 hover:bg-white/15 transition-colors cursor-pointer"
                          aria-label="Notifications"
                        >
                          <Bell className="w-5 h-5" />
                          {unreadCount > 0 && (
                            <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-[#FA6800] ring-2 ring-white" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Centered Balance Display */}
                    <div className="relative z-10 text-center mt-6 space-y-2">
                      <div className="text-sm font-medium text-white/95">
                        {activeSlide.title}
                      </div>
                      <div className="flex items-center justify-center gap-3">
                        <span className="text-3xl sm:text-4xl font-extrabold text-white tabular-nums tracking-tight">
                          {hideBalances ? '****' : activeSlide.amount}
                        </span>
                        <button
                          type="button"
                          onClick={() => setHideBalances((v) => !v)}
                          aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
                          className="p-1.5 rounded-full text-white/90 hover:bg-white/15 transition-colors cursor-pointer"
                        >
                          {hideBalances ? (
                            <EyeOff className="w-5 h-5" />
                          ) : (
                            <Eye className="w-5 h-5" />
                          )}
                        </button>
                      </div>
                      <div className="text-xs text-white/90 font-medium">
                        {hideBalances ? 'Balance Hidden' : activeSlide.sub}
                      </div>
                    </div>

                    {/* Translucent Quick Action Buttons Inside Gradient */}
                    <div className="relative z-10 mt-6 flex items-center justify-center gap-5 sm:gap-8">
                      {activeSlide.actions.map((act) => {
                        const Icon = act.icon;
                        return (
                          <button
                            key={act.label}
                            type="button"
                            onClick={() => switchTab(act.tab)}
                            className="flex flex-col items-center gap-2 group cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-2xl bg-white/25 group-hover:bg-white/35 backdrop-blur-xs flex items-center justify-center text-white transition-all shadow-xs">
                              <Icon className="w-5 h-5" />
                            </div>
                            <span className="text-xs font-medium text-white">
                              {act.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Carousel Indicator Dots */}
                  <div className="flex items-center justify-center gap-1.5 pt-3">
                    {slides.map((s, idx) => (
                      <button
                        key={s.title}
                        type="button"
                        onClick={() => setHeroSlide(idx)}
                        aria-label={`View ${s.title}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          heroSlide === idx ? 'w-5 bg-[#2B2A4C]' : 'w-2 bg-[#CBD5E1]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Main Content Container */}
                <div className="px-4 sm:px-0 space-y-4">
                  {/* Prominent Post-Registration Verification Notification Banner (Unverified Only) */}
                  {!verified && (
                    <button
                      type="button"
                      onClick={() => setShowVerificationModal(true)}
                      className="w-full text-left rounded-2xl bg-white border-2 border-[#9B1C31]/30 hover:border-[#9B1C31] transition-all p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_6px_24px_rgba(155,28,49,0.08)] cursor-pointer group"
                    >
                      <div className="flex items-start gap-3.5">
                        <div className="w-11 h-11 rounded-xl bg-[#9B1C31]/10 text-[#9B1C31] flex items-center justify-center shrink-0">
                          <Lock className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-extrabold text-[#1A1D26]">
                              Identity Verification Required
                            </span>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#9B1C31]/10 text-[#9B1C31] text-[11px] font-bold">
                              <AlertCircle className="w-3 h-3" />
                              <span>Unverified</span>
                            </span>
                          </div>
                          <p className="text-xs text-[#6B7280] leading-relaxed">
                            Complete your Identity Verification to unlock live trading, deposits, and
                            withdrawals on your account.
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#9B1C31] group-hover:bg-[#801628] text-white text-xs font-bold shrink-0 transition-colors">
                        <span>Verify Identity</span>
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                  )}

                  {/* Quick Actions White Card */}
                  <div className="aeth-card p-5 space-y-4">
                    <h2 className="text-base font-bold text-[#1A1D26]">Quick Actions</h2>
                    <div className="grid grid-cols-3 gap-y-5 gap-x-2">
                      {[
                        { id: 'deposit', label: 'Deposit', icon: ArrowDownLeft },
                        { id: 'withdraw', label: 'Withdraw', icon: ArrowUpRight },
                        { id: 'transfer', label: 'Transfer', icon: Send },
                        { id: 'investments', label: 'Invest', icon: TrendingUp },
                        { id: 'loans', label: 'Borrow', icon: Landmark },
                        { id: 'mining', label: 'Mining', icon: Zap },
                        { id: 'transactions', label: 'History', icon: History },
                        { id: 'accounts', label: 'Accounts', icon: Wallet },
                        { id: 'referrals', label: 'Referrals', icon: Users },
                      ].map((qa) => {
                        const Icon = qa.icon;
                        return (
                          <button
                            key={qa.id}
                            type="button"
                            onClick={() =>
                              qa.id === 'referrals'
                                ? onNavigate?.('referrals')
                                : switchTab(qa.id)
                            }
                            className="flex flex-col items-center justify-center gap-2 py-2 rounded-2xl hover:bg-[#F3F2F8] transition-colors cursor-pointer"
                          >
                            <Icon className="w-6 h-6 text-[#1A1D26]" strokeWidth={1.75} />
                            <span className="text-xs font-medium text-[#1A1D26]">
                              {qa.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Product / Account Summary Cards (Matching Screenshot Card Style) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Accounts Card */}
                    <div className="aeth-card p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#1A1D26]">Accounts</h3>
                        <button
                          type="button"
                          onClick={() => switchTab('accounts')}
                          className="px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-full bg-[#F2F1F7] text-[#1A1D26] flex items-center justify-center shrink-0">
                          <Wallet className="w-5 h-5" strokeWidth={1.75} />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs text-[#6B7280] tabular-nums">
                            Available Balance: <strong className="text-[#1A1D26]">{fmtUSD(overview.availableBalanceUSD)}</strong>
                          </div>
                          <button
                            type="button"
                            onClick={() => switchTab('deposit')}
                            className="text-xs font-semibold text-[#FA6800] hover:underline cursor-pointer"
                          >
                            Deposit Now
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Invest Card */}
                    <div className="aeth-card p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#1A1D26]">Invest</h3>
                        <button
                          type="button"
                          onClick={() => switchTab('investments')}
                          className="px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-full bg-[#F2F1F7] text-[#1A1D26] flex items-center justify-center shrink-0">
                          <TrendingUp className="w-5 h-5" strokeWidth={1.75} />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs text-[#6B7280] tabular-nums">
                            Active Balance: <strong className="text-[#1A1D26]">{fmtUSD(overview.activeInvestmentsUSD)}</strong> ({activeInvestmentCount})
                          </div>
                          <button
                            type="button"
                            onClick={() => switchTab('investments')}
                            className="text-xs font-semibold text-[#FA6800] hover:underline cursor-pointer"
                          >
                            Invest Now
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Borrow Card */}
                    <div className="aeth-card p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#1A1D26]">Borrow</h3>
                        <button
                          type="button"
                          onClick={() => switchTab('loans')}
                          className="px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-full bg-[#F2F1F7] text-[#1A1D26] flex items-center justify-center shrink-0">
                          <Landmark className="w-5 h-5" strokeWidth={1.75} />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs text-[#6B7280] tabular-nums">
                            Outstanding: <strong className="text-[#1A1D26]">{fmtUSD(overview.outstandingLoanBalanceUSD)}</strong>
                          </div>
                          <button
                            type="button"
                            onClick={() => switchTab('loans')}
                            className="text-xs font-semibold text-[#FA6800] hover:underline cursor-pointer"
                          >
                            Apply Now
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Mining Card */}
                    <div className="aeth-card p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#1A1D26]">Mining</h3>
                        <button
                          type="button"
                          onClick={() => switchTab('mining')}
                          className="px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-full bg-[#F2F1F7] text-[#1A1D26] flex items-center justify-center shrink-0">
                          <Zap className="w-5 h-5" strokeWidth={1.75} />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs text-[#6B7280] tabular-nums">
                            Balance: <strong className="text-[#1A1D26]">{liveMiningAethel.toFixed(2)} AETHEL</strong> ({fmtUSD(liveMiningUSD)})
                          </div>
                          <button
                            type="button"
                            onClick={() => switchTab('mining')}
                            className="text-xs font-semibold text-[#FA6800] hover:underline cursor-pointer"
                          >
                            Open Mining
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Key Totals Row */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="aeth-card p-4">
                      <div className="text-[11px] text-[#6B7280]">Interest Earned</div>
                      <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-emerald-600 mt-1">
                        +{fmtUSD(overview.totalEarningsUSD)}
                      </div>
                    </div>
                    <div className="aeth-card p-4">
                      <div className="text-[11px] text-[#6B7280]">Total Deposits</div>
                      <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-[#1A1D26] mt-1">
                        {fmtUSD(overview.totalDepositsUSD)}
                      </div>
                    </div>
                    <div className="aeth-card p-4">
                      <div className="text-[11px] text-[#6B7280]">Total Withdrawals</div>
                      <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-[#1A1D26] mt-1">
                        {fmtUSD(overview.totalWithdrawalsUSD)}
                      </div>
                    </div>
                    <div className="aeth-card p-4">
                      <div className="text-[11px] text-[#6B7280]">Pending Activity</div>
                      <div className="text-xs font-mono font-bold tabular-nums text-[#FA6800] mt-1.5">
                        +{fmtUSD(overview.pendingDepositsUSD)} / -{fmtUSD(overview.pendingWithdrawalsUSD)}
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

                  {/* Recent History */}
                  <div className="aeth-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-[#1A1D26]">Recent History</h3>
                      <button
                        type="button"
                        onClick={() => switchTab('transactions')}
                        className="px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-semibold cursor-pointer"
                      >
                        View
                      </button>
                    </div>
                    {ledger.length === 0 ? (
                      <p className="text-xs text-[#6B7280] py-4">No transactions recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {ledger.slice(0, 6).map((item) => (
                          <div key={item.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-[#1A1D26] truncate">
                                {item.description}
                              </div>
                              <div className="font-mono text-[11px] text-[#6B7280]">
                                {new Date(item.timestamp).toLocaleDateString()} · {item.type}
                              </div>
                            </div>
                            <div className="text-right font-mono shrink-0">
                              <div
                                className={`font-bold tabular-nums ${
                                  item.amountUSD >= 0 ? 'text-emerald-600' : 'text-rose-600'
                                }`}
                              >
                                {item.amountUSD >= 0 ? '+' : '-'}
                                {fmtUSD(Math.abs(item.amountUSD))}
                              </div>
                              <div className="text-[11px] text-[#6B7280] tabular-nums">
                                {fmtUSD(item.balanceAfterUSD)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Sub-tab padding wrapper on mobile */}
            {activeTab !== 'dashboard' && (
              <div className="px-4 sm:px-0 space-y-5">
                {/* 2. ACCOUNTS */}
                {activeTab === 'accounts' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4">
                      <div className="aeth-card p-5 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-[#6B7280]">Primary Account</span>
                          <span className="font-mono text-xs font-bold text-[#FA6800]">
                            {user.customerId}
                          </span>
                        </div>
                        <div className="text-2xl font-extrabold font-mono tabular-nums text-[#1A1D26]">
                          {fmtUSD(overview.availableBalanceUSD)}
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => switchTab('deposit')}
                            className="px-4 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold cursor-pointer"
                          >
                            Deposit
                          </button>
                          <button
                            type="button"
                            onClick={() => switchTab('withdraw')}
                            className="px-4 py-2 rounded-xl bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-bold cursor-pointer"
                          >
                            Withdraw
                          </button>
                          <button
                            type="button"
                            onClick={() => switchTab('transfer')}
                            className="px-4 py-2 rounded-xl bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-bold cursor-pointer"
                          >
                            Transfer
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="aeth-card p-5 space-y-1">
                        <div className="text-xs text-[#6B7280]">Invest</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-[#1A1D26]">
                          {fmtUSD(overview.activeInvestmentsUSD)}
                        </div>
                        <div className="text-[11px] text-emerald-600">
                          +{fmtUSD(overview.totalEarningsUSD)} earned
                        </div>
                      </div>
                      <div className="aeth-card p-5 space-y-1">
                        <div className="text-xs text-[#6B7280]">Borrow</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-rose-600">
                          {fmtUSD(overview.outstandingLoanBalanceUSD)}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">{loans.length} facility</div>
                      </div>
                      <div className="aeth-card p-5 space-y-1">
                        <div className="text-xs text-[#6B7280]">Mining</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-[#FA6800]">
                          {liveMiningAethel.toFixed(2)} AETHEL
                        </div>
                        <div className="text-[11px] text-[#6B7280]">{fmtUSD(liveMiningUSD)}</div>
                      </div>
                    </div>

                    {user.role === 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() => onNavigate?.('admin-dashboard')}
                        className="w-full aeth-card p-4 flex items-center justify-between text-xs font-bold text-[#FA6800] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <ShieldCheck className="w-4 h-4" />
                          <span>Open Administrator Console</span>
                        </span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}

                {/* 3. DEPOSIT */}
                {activeTab === 'deposit' && (
                  <DepositsPanel
                    wallets={wallets}
                    deposits={deposits}
                    settings={settings}
                    isVerified={verified}
                    onOpenVerification={() => setShowVerificationModal(true)}
                    onRefresh={fetchAllData}
                    onNotify={showToast}
                    collateralPrefill={collateralDepositPrefill}
                    onClearCollateralPrefill={() => setCollateralDepositPrefill(null)}
                    onReturnToBorrow={() => switchTab('loans')}
                  />
                )}

                {/* 4. WITHDRAW */}
                {activeTab === 'withdraw' && (
                  <WithdrawalsPanel
                    overview={overview}
                    settings={settings}
                    methods={withdrawalMethods}
                    withdrawals={withdrawals}
                    isVerified={verified}
                    onOpenVerification={() => setShowVerificationModal(true)}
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
                    isVerified={verified}
                    onOpenVerification={() => setShowVerificationModal(true)}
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
                    ledger={ledger}
                    wallets={wallets}
                    deposits={deposits}
                    settings={settings}
                    onRefresh={fetchAllData}
                    onNotify={showToast}
                    onReturnToDashboard={() => switchTab('dashboard')}
                    onGoToCollateralDeposit={(prefill) => {
                      setCollateralDepositPrefill(prefill);
                      switchTab('deposit');
                    }}
                  />
                )}

                {/* 8. MINING */}
                {activeTab === 'mining' && (
                  <MiningPage
                    fintechState={fintechState}
                    onUpdateFintechState={onUpdateFintechState}
                    persistentMining={persistentMining}
                    miningReceivedAtMs={miningReceivedAtMs}
                    onMiningStatusChange={onMiningStatusChange}
                    onMiningSynced={() => {
                      fetchAllData().catch(() => {});
                    }}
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
                  <div className="aeth-card p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-bold text-[#1A1D26]">
                          Alerts ({unreadCount} unread)
                        </h2>
                        <p className="text-xs text-[#6B7280]">Account activity updates</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleEnableBrowserAlerts}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <BellRing className="w-3.5 h-3.5 text-[#FA6800]" />
                          <span>Push Alerts</span>
                        </button>
                        <button
                          type="button"
                          disabled={unreadCount === 0}
                          onClick={async () => {
                            await api.markAllNotificationsRead();
                            await fetchAllData();
                            showToast('All alerts marked as read.');
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>Mark All Read</span>
                        </button>
                      </div>
                    </div>

                    {notifications.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[#6B7280]">No alerts yet.</div>
                    ) : (
                      <div className="space-y-2.5">
                        {notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                              n.read ? 'bg-[#F3F2F8]' : 'bg-[#FFF0E5]'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#1A1D26]">{n.title}</span>
                                <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white text-[#6B7280]">
                                  {n.type}
                                </span>
                              </div>
                              <p className="text-[#6B7280]">{n.message}</p>
                              <div className="font-mono text-[11px] text-[#6B7280]">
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
                                className="self-start sm:self-center px-3 py-1.5 rounded-full bg-white text-[#FA6800] text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Read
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
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <form
                      onSubmit={handleSaveProfile}
                      className="lg:col-span-7 aeth-card p-5 sm:p-6 space-y-4"
                    >
                      <h2 className="text-base font-bold text-[#1A1D26]">Profile &amp; Security</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                            Full Name
                          </label>
                          <input
                            type="text"
                            value={profileName}
                            onChange={(e) => setProfileName(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                            Phone
                          </label>
                          <input
                            type="text"
                            value={profilePhone}
                            onChange={(e) => setProfilePhone(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                            Country
                          </label>
                          <input
                            type="text"
                            value={profileCountry}
                            onChange={(e) => setProfileCountry(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                            Email
                          </label>
                          <input
                            type="text"
                            disabled
                            value={user.email}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#6B7280]"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold cursor-pointer"
                      >
                        {savingProfile ? 'Saving...' : 'Save Changes'}
                      </button>
                    </form>

                    <div className="lg:col-span-5 space-y-4">
                      <div className="aeth-card p-5 sm:p-6 space-y-4 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-bold text-[#1A1D26]">Account Verification</h3>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                              verified
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-[#9B1C31]/10 text-[#9B1C31]'
                            }`}
                          >
                            {verified ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5" />
                            )}
                            <span>{verified ? 'Verified' : 'Unverified'}</span>
                          </span>
                        </div>
                        <div className="p-4 rounded-2xl bg-[#FFF0E5] space-y-1.5 font-mono text-[#1A1D26]">
                          <div className="flex justify-between">
                            <span className="text-[#6B7280]">Account ID</span>
                            <span className="font-bold">{user.customerId}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#6B7280]">Verification</span>
                            <span className={`font-bold ${verified ? 'text-emerald-700' : 'text-[#9B1C31]'}`}>
                              {verified ? 'Verified' : 'Unverified'}
                            </span>
                          </div>
                          {verified && user.kycDetails?.documentType && (
                            <div className="flex justify-between">
                              <span className="text-[#6B7280]">Document</span>
                              <span className="font-bold">
                                {user.kycDetails.documentType.replace('_', ' ')}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span className="text-[#6B7280]">Status</span>
                            <span className="font-bold text-emerald-600">{user.status}</span>
                          </div>
                        </div>
                        {!verified && (
                          <button
                            type="button"
                            onClick={() => setShowVerificationModal(true)}
                            className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#9B1C31] hover:bg-[#801628] text-white font-bold cursor-pointer transition-colors"
                          >
                            Complete Identity Verification
                          </button>
                        )}
                      </div>

                      <div className="aeth-card p-5 space-y-2.5">
                        {user.role === 'ADMIN' && (
                          <button
                            type="button"
                            onClick={() => onNavigate?.('admin-dashboard')}
                            className="w-full min-h-[44px] px-4 rounded-xl bg-[#FFF0E5] text-[#D95800] text-xs font-bold flex items-center justify-between cursor-pointer"
                          >
                            <span>Administrator Console</span>
                            <ShieldCheck className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await logout();
                            onNavigate?.('home');
                          }}
                          className="w-full min-h-[44px] px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold flex items-center justify-between cursor-pointer"
                        >
                          <span>Sign Out</span>
                          <LogOut className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 12. SUPPORT (LIVE 1-ON-1 CHAT) */}
                {activeTab === 'support' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-8 aeth-card overflow-hidden flex flex-col min-h-[540px] max-h-[700px]">
                      <div className="px-5 py-4 border-b border-slate-100 bg-white flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-2xl aeth-gradient text-white flex items-center justify-center shrink-0 shadow-xs">
                            <Headphones className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <h2 className="text-sm sm:text-base font-bold text-[#1A1D26] truncate">
                              Live Customer Support
                            </h2>
                            <p className="text-[11px] text-[#6B7280] font-mono truncate">
                              Account {user.customerId} · {supportThread ? `${supportMessages.length} messages` : 'Direct Desk'}
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold shrink-0">
                          Live Desk
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#F3F2F8]/60">
                        {supportError && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
                            <span className="font-medium">{supportError}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setSupportError(null);
                                api
                                  .getClientSupportMessages(true)
                                  .then((res) => {
                                    setSupportThread(res.thread);
                                    setSupportMessages(res.messages);
                                    setSupportUnreadCount(0);
                                  })
                                  .catch((err: any) =>
                                    setSupportError(err?.message || 'Unable to load support messages.')
                                  );
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold hover:bg-rose-100 shrink-0 cursor-pointer"
                            >
                              Retry
                            </button>
                          </div>
                        )}
                        {supportMessages.length === 0 ? (
                          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-4 space-y-2">
                            <div className="w-12 h-12 rounded-2xl bg-white text-[#D81B60] flex items-center justify-center shadow-xs">
                              <Headphones className="w-6 h-6" />
                            </div>
                            <p className="text-sm font-bold text-[#1A1D26]">Start a conversation</p>
                            <p className="text-xs text-[#6B7280] max-w-sm">
                              Send a message below and our support specialists will respond directly in this chat.
                            </p>
                          </div>
                        ) : (
                          supportMessages.map((msg) => {
                            const isClient = msg.senderRole === 'CLIENT';
                            return (
                              <div
                                key={msg.id}
                                className={`flex flex-col ${isClient ? 'items-end' : 'items-start'}`}
                              >
                                <div className="flex items-center gap-2 mb-1 px-1 text-[10px] text-[#6B7280]">
                                  <span className="font-bold text-[#1A1D26]">
                                    {isClient ? 'You' : msg.senderName || 'Aethelgard Support'}
                                  </span>
                                  <span className="font-mono">
                                    {new Date(msg.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                <div
                                  className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-xs ${
                                    isClient
                                      ? 'aeth-gradient text-white rounded-br-xs'
                                      : 'bg-white text-[#1A1D26] border border-slate-100 rounded-bl-xs'
                                  }`}
                                >
                                  {msg.subject && (
                                    <div
                                      className={`text-[11px] font-bold mb-1 ${
                                        isClient ? 'text-white/90' : 'text-[#D81B60]'
                                      }`}
                                    >
                                      Subject: {msg.subject}
                                    </div>
                                  )}
                                  <div className="whitespace-pre-wrap break-words">{msg.body}</div>
                                </div>
                                {isClient && (
                                  <span className="mt-1 px-1 text-[10px] text-[#6B7280] font-mono">
                                    {msg.readByAdmin ? 'Read by support' : 'Sent'}
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                        <div ref={supportListEndRef} />
                      </div>

                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const clean = supportInput.trim();
                          if (!clean || sendingSupport) return;
                          setSendingSupport(true);
                          setSupportSendError(null);
                          try {
                            const res = await api.sendClientSupportMessage(
                              clean,
                              supportMessages.length === 0 ? supportSubject.trim() || undefined : undefined
                            );
                            setSupportThread(res.thread);
                            setSupportMessages((prev) =>
                              prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
                            );
                            setSupportInput('');
                            setSupportSubject('');
                          } catch (err: any) {
                            const msg = err?.message || 'Unable to send message. Please retry.';
                            setSupportSendError(msg);
                            showToast(msg, 'error');
                          } finally {
                            setSendingSupport(false);
                          }
                        }}
                        className="p-4 bg-white border-t border-slate-100 space-y-2.5"
                      >
                        {supportSendError && (
                          <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
                            <span>{supportSendError}</span>
                            <button
                              type="submit"
                              disabled={sendingSupport || !supportInput.trim()}
                              className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold hover:bg-rose-100 shrink-0 cursor-pointer"
                            >
                              Retry Send
                            </button>
                          </div>
                        )}
                        {supportMessages.length === 0 && (
                          <input
                            type="text"
                            value={supportSubject}
                            onChange={(e) => setSupportSubject(e.target.value)}
                            placeholder="Optional topic (e.g. Deposit, Verification, Balance)"
                            className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] placeholder-[#6B7280]/70 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                          />
                        )}
                        <div className="flex items-end gap-2">
                          <textarea
                            rows={2}
                            required
                            value={supportInput}
                            onChange={(e) => {
                              setSupportInput(e.target.value);
                              if (supportSendError) setSupportSendError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                e.currentTarget.form?.requestSubmit();
                              }
                            }}
                            placeholder="Write your message to Aethelgard Support..."
                            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] placeholder-[#6B7280]/70 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30 resize-none"
                          />
                          <button
                            type="submit"
                            disabled={sendingSupport || !supportInput.trim()}
                            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{sendingSupport ? 'Sending...' : 'Send'}</span>
                          </button>
                        </div>
                      </form>
                    </div>

                    <div className="lg:col-span-4 space-y-4">
                      <div className="aeth-card p-5 sm:p-6 space-y-3 text-xs">
                        <h3 className="text-base font-bold text-[#1A1D26]">Direct Contact</h3>
                        <p className="text-[#6B7280]">
                          Support Email:{' '}
                          <strong className="font-mono text-[#1A1D26]">{settings.supportEmail}</strong>
                        </p>
                        <p className="text-[#6B7280]">Jurisdiction: {settings.regulatoryJurisdiction}</p>
                        <div className="pt-2 space-y-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => onNavigate?.('faq')}
                            className="block text-[#FA6800] font-semibold hover:underline cursor-pointer"
                          >
                            FAQ →
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigate?.('legal-risk')}
                            className="block text-[#FA6800] font-semibold hover:underline cursor-pointer"
                          >
                            Risk Disclosures →
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (Matching Reference Screenshot) */}
      <nav
        aria-label="Mobile banking navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200/80 shadow-[0_-4px_20px_rgba(26,29,38,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16">
          {MOBILE_BOTTOM_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className="relative flex flex-col items-center justify-center gap-1 cursor-pointer"
              >
                {isActive && (
                  <span className="absolute top-0 left-3 right-3 h-[3px] rounded-b-full bg-[#FA6800]" />
                )}
                <Icon
                  className={`w-5 h-5 ${isActive ? 'text-[#FA6800]' : 'text-[#6B7280]'}`}
                  strokeWidth={isActive ? 2.1 : 1.75}
                />
                <span
                  className={`text-[11px] leading-none whitespace-nowrap ${
                    isActive ? 'font-bold text-[#FA6800]' : 'font-medium text-[#6B7280]'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
      <IdentityVerificationModal
        isOpen={showVerificationModal}
        user={user}
        onClose={() => setShowVerificationModal(false)}
        onVerified={handleIdentityVerified}
        onNotify={showToast}
      />
    </div>
  );
};
