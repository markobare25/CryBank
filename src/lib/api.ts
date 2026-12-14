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
  CollateralMethod,
  CollateralAsset,
  SupportThread,
  SupportMessage,
  AdminAuthStatus,
  ReferralSummary,
  AppReview,
  AppStatsSummary,
} from '../types/index.ts';
import type { UserFintechState } from './fintechData.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_WALLETS,
} from './platformDefaults.ts';
import {
  serverFetch,
  refreshAuthSession,
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  BackendUnavailableError,
  isBackendUnavailableError,
  type AuthSessionMode,
} from './httpClient.ts';

export {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_WALLETS,
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  BackendUnavailableError,
  isBackendUnavailableError,
  type AuthSessionMode,
};

let syncedUserSnapshot: User | null = null;

export function getSyncedUserSnapshot(): User | null {
  return syncedUserSnapshot;
}

export function setSyncedUserSnapshot(user: User | null): void {
  syncedUserSnapshot = user;
}

function getClientBrowserToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    const key = 'hsbc_client_browser_token';
    let token = localStorage.getItem(key);
    if (!token || token.length < 12) {
      token = `brw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
      localStorage.setItem(key, token);
    }
    return token;
  } catch {
    return `brw_${Date.now().toString(36)}`;
  }
}

export function computeAdminPlatformOverview(params: {
  clients: (User & { financialOverview: ClientFinancialOverview })[];
  deposits: DepositRequest[];
  investments: Investment[];
  withdrawals: WithdrawalRequest[];
  loans: LoanApplication[];
  repayments: LoanRepayment[];
  transfers: InternalTransfer[];
  threads: SupportThread[];
}): AdminPlatformOverview {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  const { clients, deposits, investments, withdrawals, loans, repayments, transfers, threads } = params;

  const verifiedClients = clients.filter((c) => Boolean(c.isVerified || c.kycStatus === 'VERIFIED')).length;
  const unverifiedClients = clients.length - verifiedClients;
  const blockedAccounts = clients.filter((c) => c.status === 'SUSPENDED').length;
  const totalPlatformBalancesUSD = round2(
    clients.reduce((acc, c) => acc + (c.financialOverview?.availableBalanceUSD ?? 0), 0)
  );
  const unreadSupportMessagesCount = threads.reduce((acc, t) => acc + (t.unreadByAdminCount || 0), 0);

  const confirmedDeposits = deposits.filter((d) => d.status === 'CONFIRMED');
  const totalConfirmedDepositsUSD = round2(
    confirmedDeposits.reduce((acc, d) => acc + d.intendedAmountUSD, 0)
  );
  const pendingDeposits = deposits.filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED');
  const pendingDepositsUSD = round2(
    pendingDeposits.reduce((acc, d) => acc + d.intendedAmountUSD, 0)
  );

  const activeInvestments = investments.filter((i) => i.status === 'ACTIVE');
  const totalInvestedCapitalUSD = round2(
    activeInvestments.reduce((acc, i) => acc + i.principalAmountUSD, 0)
  );
  const totalRecordedEarningsUSD = round2(
    clients.reduce((acc, c) => acc + (c.financialOverview?.totalEarningsUSD ?? 0), 0)
  );

  const pendingWithdrawals = withdrawals.filter(
    (w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED'
  );
  const pendingWithdrawalsUSD = round2(
    pendingWithdrawals.reduce((acc, w) => acc + w.amountUSD, 0)
  );
  const completedWithdrawalsUSD = round2(
    withdrawals.filter((w) => w.status === 'COMPLETED').reduce((acc, w) => acc + w.amountUSD, 0)
  );

  const completedTransfers = transfers.filter((t) => t.status === 'COMPLETED');
  const totalTransfersVolumeUSD = round2(
    completedTransfers.reduce((acc, t) => acc + t.amountUSD, 0)
  );

  const pendingLoansCount = loans.filter(
    (l) => l.status === 'PENDING' || l.status === 'INFO_REQUESTED' || l.status === 'APPROVED'
  ).length;
  const activeLoans = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED');
  const activeLoansPrincipalUSD = round2(
    activeLoans.reduce((acc, l) => acc + l.principalAmountUSD, 0)
  );
  const outstandingLoanPortfolioUSD = round2(
    activeLoans.reduce((acc, l) => acc + l.outstandingBalanceUSD, 0)
  );
  const totalLoanRepaymentsUSD = round2(
    repayments.reduce((acc, r) => acc + r.amountUSD, 0)
  );

  const totalMiningAethelCirculating = round4(
    clients.reduce((acc, c) => acc + (c.financialOverview?.miningBalanceAethel ?? c.fintechState?.aethelBalance ?? 0), 0)
  );

  const rejectedTransactionsCount =
    deposits.filter((d) => d.status === 'REJECTED').length +
    withdrawals.filter((w) => w.status === 'REJECTED').length +
    loans.filter((l) => l.status === 'REJECTED').length;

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
    rejectedTransactionsCount,
    ledgerReconciliationStatus: 'BALANCED',
  };
}

export const api = {
  // --- Auth ---
  register: async (payload: {
    fullName: string;
    email: string;
    phone?: string;
    phoneDialCode?: string;
    country?: string;
    password: string;
    confirmPassword?: string;
    referralCode?: string;
    termsAccepted?: boolean;
    privacyAccepted?: boolean;
  }): Promise<{ user: User | null; token: string; message: string }> => {
    adminAuthStorage.clearAll();
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    if (res.token) {
      authStorage.setMode('backend');
      authStorage.setToken(res.token);
    }
    if (res.user) {
      syncedUserSnapshot = res.user;
    }
    return res;
  },

  login: async (payload: {
    email: string;
    password: string;
  }): Promise<{ user: User; token: string; message: string }> => {
    adminAuthStorage.clearAll();
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          identifier: payload.email,
          email: payload.email,
          password: payload.password,
        }),
      }
    );
    if (res.token) {
      authStorage.setMode('backend');
      authStorage.setToken(res.token);
    }
    if (res.user) {
      syncedUserSnapshot = res.user;
    }
    return res;
  },

  syncUser: async (patch: Partial<User>): Promise<{ user: User; syncedAt: string }> => {
    const res = await serverFetch<{ user: User; syncedAt: string }>('/api/user/sync', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    if (res.user) {
      syncedUserSnapshot = res.user;
    }
    return res;
  },

  getAdminAuthStatus: async (): Promise<AdminAuthStatus> => {
    return serverFetch<AdminAuthStatus>('/api/admin/auth/status', {
      useAdminAuth: true,
    });
  },

  setupSuperAdmin: async (payload: {
    email: string;
    password: string;
  }): Promise<{ user: User; token: string; message: string }> => {
    authStorage.clearAll();
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/admin/auth/setup',
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(payload),
      }
    );
    if (res.token) {
      adminAuthStorage.setMode('backend');
      adminAuthStorage.setToken(res.token);
      adminAuthStorage.setAuthenticated(true);
    }
    return res;
  },

  changeAdminPassword: async (payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ success: boolean; token?: string; message: string }> => {
    const res = await serverFetch<{ success: boolean; token?: string; message: string }>(
      '/api/admin/auth/change-password',
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(payload),
      }
    );
    if (res.token) {
      adminAuthStorage.setMode('backend');
      adminAuthStorage.setToken(res.token);
      adminAuthStorage.setAuthenticated(true);
    }
    return res;
  },

  adminLogin: async (payload: {
    email: string;
    password: string;
  }): Promise<{ user: User; token: string; message: string }> => {
    authStorage.clearAll();
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/admin/auth/login',
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(payload),
      }
    );
    if (res.token) {
      adminAuthStorage.setMode('backend');
      adminAuthStorage.setToken(res.token);
      adminAuthStorage.setAuthenticated(true);
    }
    return res;
  },

  getAdminMe: async (): Promise<{ user: User; token?: string }> => {
    const res = await serverFetch<{ user: User; token?: string }>('/api/admin/auth/me', {
      useAdminAuth: true,
    });
    if (res.token) {
      adminAuthStorage.setToken(res.token);
    }
    if (res.user) {
      adminAuthStorage.setMode('backend');
      adminAuthStorage.setAuthenticated(true);
    }
    return res;
  },

  refreshAdminSession: async (): Promise<string | null> => {
    return refreshAuthSession(true);
  },

  adminLogout: async () => {
    await serverFetch('/api/admin/auth/logout', {
      method: 'POST',
      useAdminAuth: true,
    }).catch(() => {});
    adminAuthStorage.clearAll();
  },

  logout: async () => {
    await serverFetch('/api/auth/logout', {
      method: 'POST',
    }).catch(() => {});
    authStorage.clearAll();
    syncedUserSnapshot = null;
  },

  getMe: async (): Promise<{ user: User; token?: string }> => {
    const res = await serverFetch<{ user: User; token?: string }>('/api/auth/me');
    if (res.token) {
      authStorage.setToken(res.token);
    }
    if (res.user) {
      authStorage.setMode('backend');
      syncedUserSnapshot = res.user;
    }
    return res;
  },

  refreshSession: async (): Promise<string | null> => {
    return refreshAuthSession(false);
  },

  updateProfile: async (updates: {
    fullName?: string;
    phone?: string;
    country?: string;
    twoFactorEnabled?: boolean;
  }): Promise<{ user: User; message: string }> => {
    const res = await serverFetch<{ user: User; message: string }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
    if (res.user) {
      syncedUserSnapshot = res.user;
    }
    return res;
  },

  getUserFintechStateFromCloud: async (): Promise<Partial<UserFintechState> | null> => {
    try {
      const res = await serverFetch<{ state: Partial<UserFintechState> }>('/api/client/fintech-state');
      return res.state || null;
    } catch {
      return null;
    }
  },

  saveUserFintechStateToCloud: async (state: UserFintechState): Promise<void> => {
    await serverFetch('/api/client/fintech-state', {
      method: 'PUT',
      body: JSON.stringify(state),
    });
  },

  forgotPassword: async (email: string): Promise<{ message: string }> => {
    return serverFetch<{ message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword: async (payload: {
    email: string;
    code: string;
    newPassword: string;
    confirmPassword?: string;
  }): Promise<{ message: string }> => {
    return serverFetch<{ message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitKyc: async () => {
    return serverFetch<{ user: User; message: string }>('/api/auth/kyc/submit', {
      method: 'POST',
    });
  },

  completeIdentityVerification: async (details: KycVerificationData) => {
    return serverFetch<{ user: User; message: string }>('/api/auth/kyc/complete', {
      method: 'POST',
      body: JSON.stringify(details),
    });
  },

  // --- Client Wallets & Deposits ---
  getWallets: async (): Promise<{ wallets: CryptoWallet[] }> => {
    return serverFetch<{ wallets: CryptoWallet[] }>('/api/client/wallets');
  },

  getDeposits: async (): Promise<{ deposits: DepositRequest[] }> => {
    return serverFetch<{ deposits: DepositRequest[] }>('/api/client/deposits');
  },

  submitDeposit: async (payload: {
    method: 'CRYPTO' | 'MPESA';
    currency: 'BTC' | 'ETH' | 'USDT' | 'SOL' | 'BNB' | 'KES';
    network?: string;
    walletAddress?: string;
    intendedAmountUSD: number;
    cryptoAmount?: number;
    txHash?: string;
    proofFileName?: string;
    proofNote?: string;
    purpose?: 'GENERAL' | 'LOAN_COLLATERAL';
    loanId?: string;
    loanReferenceNumber?: string;
  }) => {
    return serverFetch<{ deposit: DepositRequest; message: string }>('/api/client/deposits', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateDepositTxHash: async (
    id: string,
    txHash: string,
    proofFileName?: string,
    proofNote?: string
  ) => {
    return serverFetch<{ deposit: DepositRequest; message: string }>(
      `/api/client/deposits/${encodeURIComponent(id)}/tx-hash`,
      {
        method: 'PUT',
        body: JSON.stringify({ txHash, proofFileName, proofNote }),
      }
    );
  },

  // --- Investments ---
  getInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> => {
    return serverFetch<{ plans: InvestmentPlan[] }>('/api/client/investment-plans');
  },

  getInvestments: async (): Promise<{ investments: Investment[] }> => {
    return serverFetch<{ investments: Investment[] }>('/api/client/investments');
  },

  activateInvestment: async (payload: {
    principalAmountUSD: number;
    termsAccepted: boolean;
    planId?: string;
    durationWeeks?: number;
  }) => {
    return serverFetch<{ investment: Investment; message: string }>('/api/client/investments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  withdrawInvestment: async (investmentId: string, mode: 'MATURED' | 'EARLY') => {
    return serverFetch<{ investment: Investment; releasedUSD: number; message: string }>(
      `/api/client/investments/${encodeURIComponent(investmentId)}/withdraw`,
      {
        method: 'POST',
        body: JSON.stringify({ mode }),
      }
    );
  },

  // --- Withdrawals ---
  getWithdrawalMethods: async (): Promise<{ methods: WithdrawalMethod[] }> => {
    return serverFetch<{ methods: WithdrawalMethod[] }>('/api/client/withdrawal-methods');
  },

  saveWithdrawalMethod: async (payload: {
    label: string;
    type?: 'CRYPTO';
    currency: 'BTC' | 'ETH' | 'USDT' | 'SOL' | 'BNB' | 'USD';
    network: string;
    destinationAddress: string;
    isDefault?: boolean;
  }) => {
    return serverFetch<{ method: WithdrawalMethod; message: string }>(
      '/api/client/withdrawal-methods',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  deleteWithdrawalMethod: async (id: string) => {
    return serverFetch<{ success: boolean }>(
      `/api/client/withdrawal-methods/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    );
  },

  getWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    return serverFetch<{ withdrawals: WithdrawalRequest[] }>('/api/client/withdrawals');
  },

  submitWithdrawal: async (payload: {
    currency: 'BTC' | 'ETH' | 'USDT' | 'SOL' | 'BNB' | 'USD';
    network: string;
    destinationAddress: string;
    beneficiaryLabel?: string;
    amountUSD: number;
  }) => {
    return serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
      '/api/client/withdrawals',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  // --- Loans ---
  getLoanOffers: async (): Promise<{ offers: LoanOffer[] }> => {
    return serverFetch<{ offers: LoanOffer[] }>('/api/client/loan-offers');
  },

  getLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    return serverFetch<{ loans: LoanApplication[]; repayments: LoanRepayment[] }>('/api/client/loans');
  },

  assessLoanLimit: async (offerId?: string): Promise<{ assessment: LoanLimitAssessment }> => {
    return serverFetch<{ assessment: LoanLimitAssessment }>('/api/client/loans/assess-limit', {
      method: 'POST',
      body: JSON.stringify({ offerId }),
    });
  },

  applyForLoan: async (payload: {
    offerId?: string;
    principalAmountUSD: number;
    durationMonths: number;
    purpose: string;
    proceedWithCollateralArrangement?: boolean;
  }) => {
    return serverFetch<{ loan: LoanApplication; message: string }>('/api/client/loans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitLoanCollateral: async (
    loanId: string,
    payload: {
      method: CollateralMethod;
      walletId?: string;
      asset: CollateralAsset;
      network?: string;
      txHash?: string;
      proofNote?: string;
    }
  ) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/collateral`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  respondLoanInfo: async (loanId: string, response: string) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/respond-info`,
      {
        method: 'POST',
        body: JSON.stringify({ response }),
      }
    );
  },

  repayLoan: async (loanId: string, amountUSD: number, note?: string) => {
    return serverFetch<{ loan: LoanApplication; repayment: LoanRepayment; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/repay`,
      {
        method: 'POST',
        body: JSON.stringify({ amountUSD, note }),
      }
    );
  },

  // --- Internal Transfers ---
  lookupTransferRecipient: async (
    identifier: string
  ): Promise<{ recipient: TransferRecipientPreview }> => {
    return serverFetch<{ recipient: TransferRecipientPreview }>(
      `/api/client/transfers/lookup?identifier=${encodeURIComponent(identifier)}`
    );
  },

  getTransfers: async (): Promise<{ transfers: InternalTransfer[] }> => {
    return serverFetch<{ transfers: InternalTransfer[] }>('/api/client/transfers');
  },

  executeTransfer: async (payload: {
    recipientIdentifier: string;
    amountUSD: number;
    note?: string;
    idempotencyKey?: string;
  }) => {
    return serverFetch<{ transfer: InternalTransfer; message: string }>('/api/client/transfers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // --- Mining ---
  getMiningState: async (): Promise<{ mining: PersistentMiningStatus }> => {
    return serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/state');
  },

  startMining: async (packageId?: string): Promise<{ mining: PersistentMiningStatus }> => {
    return serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/start', {
      method: 'POST',
      body: JSON.stringify({ packageId }),
    });
  },

  syncMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    return serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/sync', {
      method: 'POST',
    });
  },

  stopMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    return serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/stop', {
      method: 'POST',
    });
  },

  getMiningPackages: async (): Promise<{ packages: MiningPackage[] }> => {
    return serverFetch<{ packages: MiningPackage[] }>('/api/client/mining/packages');
  },

  getMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> => {
    return serverFetch<{ logs: MiningActivityRecord[] }>('/api/client/mining/logs');
  },

  recordMiningLog: async (payload: {
    packageId?: string;
    packageName?: string;
    durationSeconds: number;
    aethelEarned: number;
    hashRateTH?: number;
    startedAt?: string;
  }) => {
    return serverFetch<{ log: MiningActivityRecord }>('/api/client/mining/logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // --- Ledger, Notifications, Overview, Referrals ---
  getLedger: async (): Promise<{ ledger: LedgerEntry[] }> => {
    return serverFetch<{ ledger: LedgerEntry[] }>('/api/client/ledger');
  },

  getNotifications: async (): Promise<{ notifications: NotificationItem[] }> => {
    return serverFetch<{ notifications: NotificationItem[] }>('/api/client/notifications');
  },

  markNotificationRead: async (id: string) => {
    return serverFetch<{ success: boolean }>(
      `/api/client/notifications/${encodeURIComponent(id)}/read`,
      {
        method: 'PUT',
      }
    );
  },

  markAllNotificationsRead: async () => {
    return serverFetch<{ success: boolean }>('/api/client/notifications/read-all', {
      method: 'PUT',
    });
  },

  getOverview: async (): Promise<{
    overview: ClientFinancialOverview;
    settings: PlatformSettings;
  }> => {
    return serverFetch<{ overview: ClientFinancialOverview; settings: PlatformSettings }>(
      '/api/client/overview'
    );
  },

  getReferrals: async (): Promise<ReferralSummary> => {
    return serverFetch<ReferralSummary>('/api/client/referrals');
  },

  // --- Client Support Messaging ---
  getClientSupportMessages: async (
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[] }> => {
    return serverFetch<{ thread: SupportThread | null; messages: SupportMessage[] }>(
      `/api/client/support/messages?markRead=${markRead ? 'true' : 'false'}`
    );
  },

  sendClientSupportMessage: async (
    body: string,
    subject?: string
  ): Promise<{ thread: SupportThread; message: SupportMessage }> => {
    return serverFetch<{ thread: SupportThread; message: SupportMessage }>(
      '/api/client/support/messages',
      {
        method: 'POST',
        body: JSON.stringify({ body, subject }),
      }
    );
  },

  subscribeClientSupport: (
    onUpdate: (data: { thread: SupportThread | null; messages: SupportMessage[] }) => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    let active = true;
    const poll = async () => {
      if (!active) return;
      try {
        const res = await serverFetch<{ thread: SupportThread | null; messages: SupportMessage[] }>(
          '/api/client/support/messages?markRead=false'
        );
        if (active) onUpdate(res);
      } catch (err) {
        if (active) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  },

  subscribeUserStatus: (
    _uid: string,
    onSuspended: (reason: string) => void
  ): (() => void) => {
    let active = true;
    const check = async () => {
      if (!active) return;
      try {
        const res = await serverFetch<{ user: User; token?: string }>('/api/auth/me');
        if (res.token) {
          authStorage.setToken(res.token);
        }
        if (active && res.user?.status === 'SUSPENDED') {
          onSuspended('Your account has been restricted by compliance oversight.');
        }
      } catch (err) {
        if (isBackendUnavailableError(err)) {
          return;
        }
        if (active && err instanceof Error && err.message.toLowerCase().includes('restricted')) {
          onSuspended(err.message);
        }
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void check();
      }
    }, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  },

  // --- Public App Reviews & Stats ---
  getPublicReviews: async (opts: {
    ratingFilter: number | null;
    sortBy: 'helpful' | 'newest' | 'highest' | 'lowest';
    offset: number;
    limit: number;
  }): Promise<{
    reviews: AppReview[];
    totalFiltered: number;
    hasMore: boolean;
    stats: AppStatsSummary;
  }> => {
    const params = new URLSearchParams();
    if (opts.ratingFilter) params.set('rating', String(opts.ratingFilter));
    params.set('sort', opts.sortBy);
    params.set('offset', String(opts.offset));
    params.set('limit', String(opts.limit));
    const voterToken = getClientBrowserToken();
    if (voterToken) params.set('voterToken', voterToken);

    return serverFetch<{
      reviews: AppReview[];
      totalFiltered: number;
      hasMore: boolean;
      stats: AppStatsSummary;
    }>(`/api/public/reviews?${params.toString()}`);
  },

  getMyAppReview: async (): Promise<{ review: AppReview | null }> => {
    try {
      return await serverFetch<{ review: AppReview | null }>('/api/client/reviews/mine');
    } catch {
      return { review: null };
    }
  },

  submitAppReview: async (payload: {
    rating: number;
    comment: string;
    reviewerName?: string;
  }): Promise<{ review: AppReview; stats: AppStatsSummary; message: string }> => {
    try {
      return await serverFetch<{ review: AppReview; stats: AppStatsSummary; message: string }>(
        '/api/client/reviews',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('update')) {
        return serverFetch<{ review: AppReview; stats: AppStatsSummary; message: string }>(
          '/api/client/reviews',
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        );
      }
      throw err;
    }
  },

  voteAppReviewHelpful: async (
    reviewId: string,
    helpful: boolean
  ): Promise<{ review: AppReview | null }> => {
    return serverFetch<{ review: AppReview | null }>(
      `/api/public/reviews/${encodeURIComponent(reviewId)}/helpful`,
      {
        method: 'POST',
        body: JSON.stringify({
          helpful,
          voterToken: getClientBrowserToken(),
        }),
      }
    );
  },

  getPublicAppStats: async (): Promise<{ stats: AppStatsSummary }> => {
    return serverFetch<{ stats: AppStatsSummary }>('/api/public/app-stats');
  },

  recordAppDownloadClick: async (): Promise<number | null> => {
    try {
      const res = await serverFetch<{ stats: AppStatsSummary }>('/api/public/app-stats/download', {
        method: 'POST',
        body: JSON.stringify({ clientToken: getClientBrowserToken() }),
      });
      return typeof res.stats?.downloadsCount === 'number' ? res.stats.downloadsCount : null;
    } catch {
      return null;
    }
  },

  // --- Admin ---
  getAdminOverview: async (): Promise<{
    overview: AdminPlatformOverview;
    settings: PlatformSettings;
  }> => {
    return serverFetch<{ overview: AdminPlatformOverview; settings: PlatformSettings }>(
      '/api/admin/overview',
      { useAdminAuth: true }
    );
  },

  getClients: async (_preloaded?: {
    deposits?: DepositRequest[];
    investments?: Investment[];
    withdrawals?: WithdrawalRequest[];
    loans?: LoanApplication[];
    transfers?: InternalTransfer[];
    ledger?: LedgerEntry[];
    settings?: PlatformSettings;
  }): Promise<{ clients: (User & { financialOverview: ClientFinancialOverview })[] }> => {
    return serverFetch<{
      clients: (User & { financialOverview: ClientFinancialOverview })[];
    }>('/api/admin/clients', { useAdminAuth: true });
  },

  subscribeAdminClients: (
    onChange: () => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    let lastSig = '';
    let active = true;
    const check = async () => {
      if (!active) return;
      try {
        const res = await serverFetch<{ clients: User[] }>('/api/admin/clients', {
          useAdminAuth: true,
        });
        const sig = res.clients
          .map((c) => `${c.id}:${c.status}:${c.kycStatus}:${c.balance}`)
          .join('|');
        if (lastSig && sig !== lastSig && active) {
          onChange();
        }
        lastSig = sig;
      } catch (err) {
        if (active) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void check();
      }
    }, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  },

  getClientStatement: async (customerIdOrUid: string) => {
    return serverFetch<{
      user: User;
      overview: ClientFinancialOverview;
      ledger: LedgerEntry[];
      deposits: DepositRequest[];
      investments: Investment[];
      withdrawals: WithdrawalRequest[];
      loans: LoanApplication[];
      repayments: LoanRepayment[];
      transfers: InternalTransfer[];
      miningLogs: MiningActivityRecord[];
    }>(`/api/admin/clients/${encodeURIComponent(customerIdOrUid)}/statement`, {
      useAdminAuth: true,
    });
  },

  updateClientStatus: async (customerIdOrUid: string, status: string) => {
    return serverFetch<{ client: User }>(
      `/api/admin/clients/${encodeURIComponent(customerIdOrUid)}/status`,
      {
        method: 'PUT',
        useAdminAuth: true,
        body: JSON.stringify({ status }),
      }
    );
  },

  updateClientKyc: async (customerIdOrUid: string, kycStatus: string) => {
    return serverFetch<{ client: User }>(
      `/api/admin/clients/${encodeURIComponent(customerIdOrUid)}/kyc`,
      {
        method: 'PUT',
        useAdminAuth: true,
        body: JSON.stringify({ kycStatus }),
      }
    );
  },

  issueAdminRecoveryCode: async (
    customerIdOrUid: string
  ): Promise<{ code: string; expiresAt: string; message: string }> => {
    return serverFetch<{ code: string; expiresAt: string; message: string }>(
      `/api/admin/clients/${encodeURIComponent(customerIdOrUid)}/recovery-code`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    );
  },

  getAllDeposits: async (): Promise<{ deposits: DepositRequest[] }> => {
    return serverFetch<{ deposits: DepositRequest[] }>('/api/admin/deposits', {
      useAdminAuth: true,
    });
  },

  verifyBlockchainTx: async (txHash: string, currency: string) => {
    return serverFetch<{
      verified: boolean;
      confirmations?: number;
      blockNumber?: number;
      verifiedAt?: string;
      reason?: string;
    }>('/api/admin/deposits/verify-blockchain', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify({ txHash, currency }),
    });
  },

  approveDeposit: async (id: string, notes?: string) => {
    return serverFetch<{ deposit: DepositRequest; message: string }>(
      `/api/admin/deposits/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ notes }),
      }
    );
  },

  rejectDeposit: async (id: string, reason?: string) => {
    return serverFetch<{ deposit: DepositRequest; message: string }>(
      `/api/admin/deposits/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ reason }),
      }
    );
  },

  getAdminInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> => {
    return serverFetch<{ plans: InvestmentPlan[] }>('/api/admin/investment-plans', {
      useAdminAuth: true,
    });
  },

  saveInvestmentPlan: async (plan: Partial<InvestmentPlan>) => {
    return serverFetch<{ plan: InvestmentPlan; message: string }>(
      '/api/admin/investment-plans',
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(plan),
      }
    );
  },

  getAllInvestments: async (): Promise<{ investments: Investment[] }> => {
    return serverFetch<{ investments: Investment[] }>('/api/admin/investments', {
      useAdminAuth: true,
    });
  },

  triggerAccrualBatch: async () => {
    return serverFetch<{
      result: { processedCount: number; totalDistributedUSD: number };
      message: string;
    }>('/api/admin/investments/accrue-batch', {
      method: 'POST',
      useAdminAuth: true,
    });
  },

  getAllWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    return serverFetch<{ withdrawals: WithdrawalRequest[] }>('/api/admin/withdrawals', {
      useAdminAuth: true,
    });
  },

  approveWithdrawal: async (id: string) => {
    return serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
      `/api/admin/withdrawals/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    );
  },

  completeWithdrawal: async (id: string, blockchainTxRef: string) => {
    return serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
      `/api/admin/withdrawals/${encodeURIComponent(id)}/complete`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ blockchainTxRef }),
      }
    );
  },

  rejectWithdrawal: async (id: string, reason: string) => {
    return serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
      `/api/admin/withdrawals/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ reason }),
      }
    );
  },

  getAdminLoanOffers: async (): Promise<{ offers: LoanOffer[] }> => {
    return serverFetch<{ offers: LoanOffer[] }>('/api/admin/loan-offers', {
      useAdminAuth: true,
    });
  },

  saveLoanOffer: async (offer: Partial<LoanOffer>) => {
    return serverFetch<{ offer: LoanOffer; message: string }>('/api/admin/loan-offers', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(offer),
    });
  },

  getAllLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    return serverFetch<{ loans: LoanApplication[]; repayments: LoanRepayment[] }>(
      '/api/admin/loans',
      { useAdminAuth: true }
    );
  },

  approveLoan: async (id: string) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    );
  },

  requestLoanInfo: async (id: string, question: string) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/request-info`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ question }),
      }
    );
  },

  rejectLoan: async (id: string, reason: string) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ reason }),
      }
    );
  },

  verifyLoanCollateral: async (
    id: string,
    decision: 'VERIFY' | 'REJECT',
    reason?: string
  ) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/collateral/verify`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ decision, reason }),
      }
    );
  },

  releaseLoanCollateral: async (id: string) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/collateral/release`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    );
  },

  disburseLoan: async (id: string) => {
    return serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/disburse`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    );
  },

  getAllTransfers: async (): Promise<{ transfers: InternalTransfer[] }> => {
    return serverFetch<{ transfers: InternalTransfer[] }>('/api/admin/transfers', {
      useAdminAuth: true,
    });
  },

  getAdminMiningPackages: async (): Promise<{ packages: MiningPackage[] }> => {
    return serverFetch<{ packages: MiningPackage[] }>('/api/admin/mining/packages', {
      useAdminAuth: true,
    });
  },

  saveMiningPackage: async (pkg: Partial<MiningPackage>) => {
    return serverFetch<{ package: MiningPackage; message: string }>(
      '/api/admin/mining/packages',
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(pkg),
      }
    );
  },

  getAllMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> => {
    return serverFetch<{ logs: MiningActivityRecord[] }>('/api/admin/mining/logs', {
      useAdminAuth: true,
    });
  },

  getAllLedger: async (): Promise<{ ledger: LedgerEntry[] }> => {
    return serverFetch<{ ledger: LedgerEntry[] }>('/api/admin/ledger', {
      useAdminAuth: true,
    });
  },

  sendAdminNotification: async (payload: {
    customerId: string;
    title: string;
    message: string;
    type?: NotificationItem['type'];
  }) => {
    return serverFetch<{ count: number; message: string }>('/api/admin/notifications', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(payload),
    });
  },

  getAllWallets: async (): Promise<{ wallets: CryptoWallet[] }> => {
    return serverFetch<{ wallets: CryptoWallet[] }>('/api/admin/wallets', {
      useAdminAuth: true,
    });
  },

  saveWallet: async (wallet: Partial<CryptoWallet>) => {
    return serverFetch<{ wallet: CryptoWallet; message: string }>('/api/admin/wallets', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(wallet),
    });
  },

  getSettings: async (): Promise<{ settings: PlatformSettings }> => {
    return serverFetch<{ settings: PlatformSettings }>('/api/admin/settings', {
      useAdminAuth: true,
    });
  },

  updateSettings: async (settings: Partial<PlatformSettings>) => {
    return serverFetch<{ settings: PlatformSettings; message: string }>('/api/admin/settings', {
      method: 'PUT',
      useAdminAuth: true,
      body: JSON.stringify(settings),
    });
  },

  getAuditLogs: async (): Promise<{ auditLogs: AuditLogItem[] }> => {
    return serverFetch<{ auditLogs: AuditLogItem[] }>('/api/admin/audit-logs', {
      useAdminAuth: true,
    });
  },

  deleteClient: async (customerIdOrUid: string) => {
    return serverFetch<{ success: boolean; email?: string; message: string }>(
      `/api/admin/clients/${encodeURIComponent(customerIdOrUid)}`,
      {
        method: 'DELETE',
        useAdminAuth: true,
      }
    );
  },

  adjustClientBalance: async (payload: {
    customerId: string;
    amountUSD: number;
    description: string;
  }) => {
    return serverFetch<{
      user: User;
      ledgerEntry: LedgerEntry;
      referenceNumber: string;
      previousBalanceUSD: number;
      newBalanceUSD: number;
      message: string;
    }>(`/api/admin/clients/${encodeURIComponent(payload.customerId)}/balance-adjust`, {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify({
        amountUSD: payload.amountUSD,
        description: payload.description,
      }),
    });
  },

  adjustClientMiningBalance: async (payload: {
    customerId: string;
    amountAethel: number;
    description: string;
    idempotencyKey?: string;
  }) => {
    return serverFetch<{
      user: User;
      miningLog: MiningActivityRecord;
      mining: PersistentMiningStatus;
      referenceNumber: string;
      previousBalanceAethel: number;
      newBalanceAethel: number;
      message: string;
    }>(`/api/admin/clients/${encodeURIComponent(payload.customerId)}/mining-adjust`, {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify({
        amountAethel: payload.amountAethel,
        description: payload.description,
        idempotencyKey: payload.idempotencyKey,
      }),
    });
  },

  // --- Admin Support Messaging ---
  getAdminSupportThreads: async (): Promise<{ threads: SupportThread[] }> => {
    return serverFetch<{ threads: SupportThread[] }>('/api/admin/support/threads', {
      useAdminAuth: true,
    });
  },

  getAdminSupportMessages: async (
    clientIdentifier: string,
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[]; client: User | null }> => {
    return serverFetch<{
      thread: SupportThread | null;
      messages: SupportMessage[];
      client: User | null;
    }>(
      `/api/admin/support/threads/${encodeURIComponent(clientIdentifier)}/messages?markRead=${
        markRead ? 'true' : 'false'
      }`,
      { useAdminAuth: true }
    );
  },

  markSupportThreadReadByAdmin: async (clientIdentifier: string) => {
    return serverFetch<{ thread: SupportThread | null }>(
      `/api/admin/support/threads/${encodeURIComponent(clientIdentifier)}/read`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    );
  },

  sendAdminSupportReply: async (clientIdentifier: string, body: string) => {
    return serverFetch<{ thread: SupportThread; message: SupportMessage }>(
      `/api/admin/support/threads/${encodeURIComponent(clientIdentifier)}/messages`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ body }),
      }
    );
  },

  subscribeAdminSupport: (
    selectedThreadId: string | null,
    onThreads: (threads: SupportThread[]) => void,
    onMessages: (messages: SupportMessage[]) => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    let active = true;
    const poll = async () => {
      if (!active) return;
      try {
        const threadsRes = await serverFetch<{ threads: SupportThread[] }>(
          '/api/admin/support/threads',
          { useAdminAuth: true }
        );
        if (active) {
          onThreads(threadsRes.threads);
        }
        if (selectedThreadId && active) {
          const msgRes = await serverFetch<{
            thread: SupportThread | null;
            messages: SupportMessage[];
            client: User | null;
          }>(
            `/api/admin/support/threads/${encodeURIComponent(selectedThreadId)}/messages?markRead=false`,
            { useAdminAuth: true }
          );
          if (active) {
            onMessages(msgRes.messages);
          }
        }
      } catch (err) {
        if (active) {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  },
};
