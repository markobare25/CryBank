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
} from '../types/index.ts';
import { isUserVerified } from './countries.ts';
import { normalizePhoneToE164 } from './phone.ts';
import {
  DEFAULT_INVESTMENT_PLANS,
  DEFAULT_LOAN_OFFERS,
  DEFAULT_MINING_PACKAGES,
  REFERRAL_INVESTMENT_COMMISSION_RATE,
  AETHEL_PER_SECOND,
  BASE_HASH_RATE_TH,
  TOKEN_PRICE_USDT,
  calculateLoanQuote,
  calculateRequiredCollateral,
  generateOwnReferralCode,
  type UserFintechState,
} from './fintechData.ts';
import {
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  BackendUnavailableError,
  isBackendUnavailableError,
  serverFetch,
  type AuthSessionMode,
} from './httpClient.ts';
import {
  loginClientAccount,
  loginAdminAccount,
  registerClientAccount,
  requestPasswordReset,
} from './authService.ts';
import {
  isFreeModeActive,
  setFreeModeActive,
  getActiveFreeUser,
  mergeFreeUserRecord,
  syncFreeUser,
  clearActiveFreeUser,
} from './freeLocalStore.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_WALLETS,
  generateCustomerId,
  generateId,
  generateRef,
  round2,
  round4,
} from './platformDefaults.ts';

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

async function syncSnapshotToRedis(patch: Partial<User>): Promise<User | null> {
  if (isFreeModeActive()) {
    const localUpdated = syncFreeUser(patch, syncedUserSnapshot);
    if (localUpdated) {
      syncedUserSnapshot = localUpdated;
    }
    if (authStorage.getToken()?.startsWith('free-session-')) {
      return syncedUserSnapshot;
    }
  }
  try {
    const res = await serverFetch<{ user: User; syncedAt: string; storageMode?: string }>(
      '/api/user/sync',
      {
        method: 'POST',
        body: JSON.stringify(patch),
      }
    );
    if (res?.user) {
      if (res.storageMode === 'local-ephemeral') {
        setFreeModeActive(true);
        syncedUserSnapshot = mergeFreeUserRecord(res.user);
      } else {
        syncedUserSnapshot = res.user;
      }
      return syncedUserSnapshot;
    }
  } catch {
    // Non-blocking when offline or on unlinked serverless cold start
  }
  return syncedUserSnapshot;
}

async function syncAllClientCollectionsToRedis(overrideBalance?: number): Promise<void> {
  if (!syncedUserSnapshot) return;
  try {
    const [ovRes, depRes, invRes, wmRes, wthRes, loanRes, trfRes, ledRes, notifRes, minLogsRes, minStateRes] =
      await Promise.allSettled([
        serverFetch<{ overview: ClientFinancialOverview }>('/api/client/overview'),
        serverFetch<{ deposits: DepositRequest[] }>('/api/client/deposits'),
        serverFetch<{ investments: Investment[] }>('/api/client/investments'),
        serverFetch<{ methods: WithdrawalMethod[] }>('/api/client/withdrawal-methods'),
        serverFetch<{ withdrawals: WithdrawalRequest[] }>('/api/client/withdrawals'),
        serverFetch<{ loans: LoanApplication[]; repayments: LoanRepayment[] }>('/api/client/loans'),
        serverFetch<{ transfers: InternalTransfer[] }>('/api/client/transfers'),
        serverFetch<{ ledger: LedgerEntry[] }>('/api/client/ledger'),
        serverFetch<{ notifications: NotificationItem[] }>('/api/client/notifications'),
        serverFetch<{ logs: MiningActivityRecord[] }>('/api/client/mining/logs'),
        serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/state'),
      ]);

    const patch: Partial<User> = {};
    if (ovRes.status === 'fulfilled' && ovRes.value?.overview) {
      patch.balance = ovRes.value.overview.availableBalanceUSD;
      patch.fintechState = {
        ...(syncedUserSnapshot.fintechState || {}),
        sampleBalanceUSDT: ovRes.value.overview.availableBalanceUSD,
        investedBalanceUSDT: ovRes.value.overview.activeInvestmentsUSD,
        aethelBalance: ovRes.value.overview.miningBalanceAethel,
      };
    } else if (typeof overrideBalance === 'number') {
      patch.balance = overrideBalance;
    }
    if (depRes.status === 'fulfilled') patch.deposits = depRes.value.deposits;
    if (invRes.status === 'fulfilled') patch.investments = invRes.value.investments;
    if (wmRes.status === 'fulfilled') patch.withdrawalMethods = wmRes.value.methods;
    if (wthRes.status === 'fulfilled') patch.withdrawals = wthRes.value.withdrawals;
    if (loanRes.status === 'fulfilled') {
      patch.loans = loanRes.value.loans;
      patch.loanRepayments = loanRes.value.repayments;
    }
    if (trfRes.status === 'fulfilled') patch.transfers = trfRes.value.transfers;
    if (ledRes.status === 'fulfilled') patch.transactions = ledRes.value.ledger;
    if (notifRes.status === 'fulfilled') patch.notifications = notifRes.value.notifications;
    if (minLogsRes.status === 'fulfilled') patch.miningLogs = minLogsRes.value.logs;
    if (minStateRes.status === 'fulfilled' && minStateRes.value?.mining) {
      const m = minStateRes.value.mining;
      patch.fintechState = {
        ...(patch.fintechState || syncedUserSnapshot.fintechState || {}),
        aethelBalance: m.aethelBalance,
        referralsCount: m.referralsCount,
        miningActive: m.miningActive,
        miningStartedAt: m.miningStartedAt,
        miningLastCheckpointAt: m.miningLastCheckpointAt,
        miningPackageId: m.miningPackageId,
      };
    }
    await syncSnapshotToRedis(patch);
  } catch {
    // Non-blocking best-effort sync
  }
}

export function computeAdminPlatformOverview(params: {
  clients: (User & { financialOverview?: ClientFinancialOverview })[];
  deposits: DepositRequest[];
  investments: Investment[];
  withdrawals: WithdrawalRequest[];
  loans: LoanApplication[];
  repayments: LoanRepayment[];
  transfers: InternalTransfer[];
  threads: SupportThread[];
}): AdminPlatformOverview {
  const { clients, deposits, investments, withdrawals, loans, repayments, transfers, threads } = params;
  const confirmedDeposits = deposits.filter((d) => d.status === 'CONFIRMED');
  const pendingDeposits = deposits.filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED');
  const activeInvestments = investments.filter((i) => i.status === 'ACTIVE');
  const pendingWithdrawals = withdrawals.filter((w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED');
  const completedWithdrawals = withdrawals.filter((w) => w.status === 'COMPLETED');
  const activeLoans = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED');
  const verifiedClients = clients.filter((c) => isUserVerified(c)).length;
  const blockedAccounts = clients.filter((c) => c.status === 'SUSPENDED').length;
  const totalPlatformBalancesUSD = round2(
    clients.reduce((sum, c) => sum + (c.financialOverview?.availableBalanceUSD || 0), 0)
  );
  const unreadSupportMessagesCount = threads.reduce((sum, t) => sum + (t.unreadByAdminCount || 0), 0);

  return {
    totalRegisteredClients: clients.length,
    verifiedClients,
    unverifiedClients: clients.length - verifiedClients,
    blockedAccounts,
    totalPlatformBalancesUSD,
    unreadSupportMessagesCount,
    totalConfirmedDepositsUSD: round2(confirmedDeposits.reduce((a, d) => a + d.intendedAmountUSD, 0)),
    pendingDepositsCount: pendingDeposits.length,
    pendingDepositsUSD: round2(pendingDeposits.reduce((a, d) => a + d.intendedAmountUSD, 0)),
    totalInvestedCapitalUSD: round2(activeInvestments.reduce((a, i) => a + i.principalAmountUSD, 0)),
    activeInvestmentsCount: activeInvestments.length,
    totalRecordedEarningsUSD: round2(investments.reduce((a, i) => a + (i.accumulatedEarningsUSD || 0), 0)),
    pendingWithdrawalsCount: pendingWithdrawals.length,
    pendingWithdrawalsUSD: round2(pendingWithdrawals.reduce((a, w) => a + w.amountUSD, 0)),
    completedWithdrawalsUSD: round2(completedWithdrawals.reduce((a, w) => a + w.amountUSD, 0)),
    totalTransfersVolumeUSD: round2(transfers.reduce((a, t) => a + t.amountUSD, 0)),
    totalTransfersCount: transfers.length,
    pendingLoansCount: loans.filter((l) => ['PENDING', 'INFO_REQUESTED', 'APPROVED'].includes(l.status)).length,
    activeLoansPrincipalUSD: round2(activeLoans.reduce((a, l) => a + l.principalAmountUSD, 0)),
    outstandingLoanPortfolioUSD: round2(activeLoans.reduce((a, l) => a + l.outstandingBalanceUSD, 0)),
    totalLoanRepaymentsUSD: round2(repayments.reduce((a, r) => a + r.amountUSD, 0)),
    totalMiningAethelCirculating: round4(
      clients.reduce((sum, c) => sum + (c.financialOverview?.miningBalanceAethel || 0), 0)
    ),
    rejectedTransactionsCount:
      deposits.filter((d) => d.status === 'REJECTED').length +
      withdrawals.filter((w) => w.status === 'REJECTED').length +
      loans.filter((l) => l.status === 'REJECTED').length,
    ledgerReconciliationStatus: 'BALANCED',
  };
}

function buildOverviewFromSnapshot(user: User | null): {
  overview: ClientFinancialOverview;
  settings: PlatformSettings;
} {
  const balance = round2(user?.balance ?? 0);
  const deposits = user?.deposits || [];
  const investments = user?.investments || [];
  const withdrawals = user?.withdrawals || [];
  const transfers = user?.transfers || [];
  const loans = user?.loans || [];

  const activeInvestmentsUSD = round2(
    investments.filter((i) => i.status === 'ACTIVE').reduce((s, i) => s + i.principalAmountUSD, 0)
  );
  const completedInvestmentsUSD = round2(
    investments
      .filter((i) => i.status === 'MATURED' || i.status === 'EARLY_WITHDRAWN')
      .reduce((s, i) => s + i.principalAmountUSD, 0)
  );
  const totalInvestedUSD = round2(investments.reduce((s, i) => s + i.principalAmountUSD, 0));
  const totalEarningsUSD = round2(investments.reduce((s, i) => s + (i.accumulatedEarningsUSD || 0), 0));
  const miningBalanceAethel = round4(user?.fintechState?.aethelBalance ?? 0);
  const miningBalanceUSD = round2(miningBalanceAethel * TOKEN_PRICE_USDT);
  const outstandingLoanBalanceUSD = round2(
    loans
      .filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED')
      .reduce((s, l) => s + l.outstandingBalanceUSD, 0)
  );
  const pendingDepositsUSD = round2(
    deposits
      .filter((d) => d.status !== 'CONFIRMED' && d.status !== 'REJECTED')
      .reduce((s, d) => s + d.intendedAmountUSD, 0)
  );
  const pendingWithdrawalsUSD = round2(
    withdrawals
      .filter((w) => w.status !== 'COMPLETED' && w.status !== 'REJECTED')
      .reduce((s, w) => s + w.amountUSD, 0)
  );
  const totalDepositsUSD = round2(
    deposits.filter((d) => d.status === 'CONFIRMED').reduce((s, d) => s + d.intendedAmountUSD, 0)
  );
  const totalWithdrawalsUSD = round2(
    withdrawals.filter((w) => w.status === 'COMPLETED').reduce((s, w) => s + w.amountUSD, 0)
  );
  const weeklyProjectedEarningsUSD = round2(
    investments
      .filter((i) => i.status === 'ACTIVE')
      .reduce((s, i) => s + i.principalAmountUSD * i.weeklyRate, 0)
  );

  return {
    overview: {
      totalBalanceUSD: round2(balance + activeInvestmentsUSD + miningBalanceUSD),
      availableBalanceUSD: balance,
      totalInvestedUSD,
      activeInvestmentsUSD,
      completedInvestmentsUSD,
      totalEarningsUSD,
      miningBalanceAethel,
      miningBalanceUSD,
      outstandingLoanBalanceUSD,
      totalDepositsUSD,
      totalWithdrawalsUSD,
      totalTransfersInUSD: round2(
        transfers
          .filter((t) => t.recipientCustomerId === user?.customerId)
          .reduce((s, t) => s + t.amountUSD, 0)
      ),
      totalTransfersOutUSD: round2(
        transfers
          .filter((t) => t.senderCustomerId === user?.customerId)
          .reduce((s, t) => s + t.amountUSD, 0)
      ),
      pendingDepositsUSD,
      pendingWithdrawalsUSD,
      weeklyProjectedEarningsUSD,
      monthlyActivity: [],
      balanceHistory: [],
      investmentPerformance: [],
    },
    settings: DEFAULT_PLATFORM_SETTINGS,
  };
}

async function withClientFallback<T>(
  serverCall: () => Promise<T>,
  fallback: () => T | Promise<T>
): Promise<T> {
  try {
    return await serverCall();
  } catch (err) {
    if (isBackendUnavailableError(err)) {
      return fallback();
    }
    throw err;
  }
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
  }) => {
    const res = await registerClientAccount(payload);
    if (res.user) {
      syncedUserSnapshot = res.user;
    }
    return res;
  },

  login: async (payload: { email: string; password: string }) => {
    const res = await loginClientAccount(payload);
    if (res.user) {
      syncedUserSnapshot = res.user;
    }
    return res;
  },

  syncUser: async (patch: Partial<User>): Promise<{ user: User; syncedAt: string }> => {
    let localUpdated: User | null = null;
    if (isFreeModeActive()) {
      localUpdated = syncFreeUser(patch, syncedUserSnapshot);
      if (localUpdated) syncedUserSnapshot = localUpdated;
      if (authStorage.getToken()?.startsWith('free-session-') && localUpdated) {
        return {
          user: localUpdated,
          syncedAt: localUpdated.updatedAt || new Date().toISOString(),
        };
      }
    }
    try {
      const res = await serverFetch<{ user: User; syncedAt: string; storageMode?: string }>(
        '/api/user/sync',
        {
          method: 'POST',
          body: JSON.stringify(patch),
        }
      );
      if (res?.user) {
        if (res.storageMode === 'local-ephemeral') {
          setFreeModeActive(true);
          syncedUserSnapshot = mergeFreeUserRecord(res.user);
          return { user: syncedUserSnapshot, syncedAt: res.syncedAt };
        }
        syncedUserSnapshot = res.user;
      }
      return res;
    } catch (err) {
      if (isFreeModeActive() && localUpdated) {
        return { user: localUpdated, syncedAt: localUpdated.updatedAt || new Date().toISOString() };
      }
      throw err;
    }
  },

  getAdminAuthStatus: async (): Promise<AdminAuthStatus> =>
    serverFetch<AdminAuthStatus>('/api/admin/auth/status'),

  setupSuperAdmin: async (payload: { email: string; password: string }) => {
    const res = await serverFetch<{ user: User; token: string; message: string }>(
      '/api/admin/auth/setup',
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(payload),
      }
    );
    adminAuthStorage.setMode('backend');
    adminAuthStorage.setToken(res.token);
    adminAuthStorage.setAuthenticated(true);
    return res;
  },

  changeAdminPassword: async (payload: { currentPassword: string; newPassword: string }) =>
    serverFetch<{ success: boolean; message: string }>('/api/admin/auth/change-password', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(payload),
    }),

  adminLogin: async (payload: { email: string; password: string }) =>
    loginAdminAccount(payload),

  getAdminMe: async (): Promise<{ user: User }> => {
    const res = await serverFetch<{ user: User }>('/api/admin/auth/me', { useAdminAuth: true });
    adminAuthStorage.setAuthenticated(true);
    if (!adminAuthStorage.getMode()) {
      adminAuthStorage.setMode('backend');
    }
    return res;
  },

  adminLogout: async () => {
    await serverFetch('/api/admin/auth/logout', { method: 'POST', useAdminAuth: true }).catch(() => {});
    adminAuthStorage.clearAll();
  },

  logout: async () => {
    await serverFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearActiveFreeUser();
    authStorage.clearToken();
    authStorage.clearMode();
    syncedUserSnapshot = null;
  },

  getMe: async (): Promise<{ user: User }> => {
    try {
      const res = await serverFetch<{ user: User; storageMode?: string }>('/api/auth/me');
      authStorage.setMode('backend');
      if (res.storageMode === 'local-ephemeral') {
        setFreeModeActive(true);
        syncedUserSnapshot = mergeFreeUserRecord(res.user);
        return { user: syncedUserSnapshot };
      }
      setFreeModeActive(false);
      syncedUserSnapshot = res.user;
      return { user: res.user };
    } catch (err) {
      if (isFreeModeActive()) {
        const freeUser = getActiveFreeUser();
        if (freeUser) {
          authStorage.setMode('backend');
          syncedUserSnapshot = freeUser;
          return { user: freeUser };
        }
      }
      throw err;
    }
  },

  updateProfile: async (updates: {
    fullName?: string;
    phone?: string;
    country?: string;
    twoFactorEnabled?: boolean;
  }) => {
    try {
      const res = await serverFetch<{ user: User; message: string }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
      if (res.user) {
        await syncSnapshotToRedis({
          fullName: res.user.fullName,
          country: res.user.country,
          twoFactorEnabled: res.user.twoFactorEnabled,
        });
      }
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const patch: Partial<User> = {};
      if (updates.fullName && updates.fullName.trim().length >= 2) {
        patch.fullName = updates.fullName.trim();
      }
      if (updates.country && updates.country.trim()) {
        patch.country = updates.country.trim();
      }
      if (typeof updates.twoFactorEnabled === 'boolean') {
        patch.twoFactorEnabled = updates.twoFactorEnabled;
      }
      if (updates.phone && updates.phone.trim()) {
        const norm = normalizePhoneToE164(updates.phone);
        if (!norm.valid) {
          throw new Error(norm.error || 'Please enter a valid international phone number.');
        }
      }
      const synced = await syncSnapshotToRedis(patch);
      if (!synced) throw new Error('Authentication required. Please sign in.');
      return { user: synced, message: 'Profile preferences saved.' };
    }
  },

  getUserFintechStateFromCloud: async (): Promise<Partial<UserFintechState> | null> => {
    try {
      const res = await serverFetch<{ state: Partial<UserFintechState> }>('/api/client/fintech-state');
      return res.state;
    } catch {
      return syncedUserSnapshot?.fintechState || null;
    }
  },

  saveUserFintechStateToCloud: async (state: UserFintechState): Promise<void> => {
    await serverFetch('/api/client/fintech-state', {
      method: 'PUT',
      body: JSON.stringify(state),
    }).catch(() => {});
    await syncSnapshotToRedis({
      fintechState: {
        ...(syncedUserSnapshot?.fintechState || {}),
        sampleBalanceUSDT: state.sampleBalanceUSDT,
        investedBalanceUSDT: state.investedBalanceUSDT,
        aethelBalance: state.aethelBalance,
        referralsCount: state.referralsCount,
        miningActive: state.mining?.isMining,
        miningStartedAt: state.mining?.sessionStartedAt,
        miningPackageId: state.mining?.activePackageId,
      },
    });
  },

  forgotPassword: async (email: string) => requestPasswordReset(email),

  submitKyc: async () => {
    try {
      const res = await serverFetch<{ user: User; message: string }>('/api/auth/kyc/submit', {
        method: 'POST',
      });
      await syncSnapshotToRedis({ kycStatus: 'SUBMITTED' });
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const synced = await syncSnapshotToRedis({ kycStatus: 'SUBMITTED' });
      if (!synced) throw new Error('Authentication required. Please sign in.');
      return { user: synced, message: 'Identity documentation submitted for compliance review.' };
    }
  },

  completeIdentityVerification: async (details: KycVerificationData) => {
    try {
      const res = await serverFetch<{ user: User; message: string }>('/api/auth/kyc/complete', {
        method: 'POST',
        body: JSON.stringify(details),
      });
      await syncSnapshotToRedis({
        fullName: res.user.fullName,
        country: res.user.country,
        kycStatus: 'VERIFIED',
        isVerified: true,
        kycDetails: res.user.kycDetails,
      });
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const now = new Date().toISOString();
      const synced = await syncSnapshotToRedis({
        fullName: details.fullLegalName.trim(),
        country: details.countryOfResidence.trim(),
        kycStatus: 'VERIFIED',
        isVerified: true,
        kycDetails: { ...details, verifiedAt: now },
      });
      if (!synced) throw new Error('Authentication required. Please sign in.');
      return { user: synced, message: 'Congratulations! You have been fully verified.' };
    }
  },

  // --- Client Wallets & Deposits ---
  getWallets: async (): Promise<{ wallets: CryptoWallet[] }> =>
    withClientFallback(
      () => serverFetch<{ wallets: CryptoWallet[] }>('/api/client/wallets'),
      () => ({ wallets: DEFAULT_WALLETS })
    ),

  getDeposits: async (): Promise<{ deposits: DepositRequest[] }> =>
    withClientFallback(
      () => serverFetch<{ deposits: DepositRequest[] }>('/api/client/deposits'),
      () => ({ deposits: syncedUserSnapshot?.deposits || [] })
    ),

  submitDeposit: async (payload: {
    method: 'CRYPTO';
    currency: string;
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
  }) => {
    try {
      const res = await serverFetch<{ deposit: DepositRequest; message: string }>('/api/client/deposits', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const now = new Date().toISOString();
      const deposit: DepositRequest = {
        id: generateId('dep'),
        referenceNumber: generateRef('DEP'),
        customerId: syncedUserSnapshot.customerId,
        userEmail: syncedUserSnapshot.email,
        method: payload.method || 'CRYPTO',
        currency: payload.currency as DepositRequest['currency'],
        network: payload.network,
        walletAddress: payload.walletAddress,
        intendedAmountUSD: round2(payload.intendedAmountUSD),
        cryptoAmount: payload.cryptoAmount,
        txHash: payload.txHash,
        proofFileName: payload.proofFileName,
        proofNote: payload.proofNote,
        purpose: payload.purpose || 'GENERAL',
        loanId: payload.loanId,
        loanReferenceNumber: payload.loanReferenceNumber,
        status: payload.txHash ? 'PENDING_CONFIRMATION' : 'AWAITING_PAYMENT',
        confirmations: 0,
        requiredConfirmations: 3,
        createdAt: now,
        updatedAt: now,
      };
      const nextDeposits = [deposit, ...(syncedUserSnapshot.deposits || [])];
      await syncSnapshotToRedis({ deposits: nextDeposits });
      return {
        deposit,
        message:
          deposit.purpose === 'LOAN_COLLATERAL'
            ? 'Collateral deposit recorded — Awaiting Payment verification.'
            : 'Deposit recorded. Awaiting verification.',
      };
    }
  },

  updateDepositTxHash: async (
    id: string,
    txHash: string,
    proofFileName?: string,
    proofNote?: string
  ) => {
    try {
      const res = await serverFetch<{ deposit: DepositRequest; message: string }>(
        `/api/client/deposits/${encodeURIComponent(id)}/tx-hash`,
        {
          method: 'PUT',
          body: JSON.stringify({ txHash, proofFileName, proofNote }),
        }
      );
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const now = new Date().toISOString();
      let updatedDep: DepositRequest | undefined;
      const nextDeposits = (syncedUserSnapshot.deposits || []).map((d) => {
        if (d.id !== id) return d;
        updatedDep = {
          ...d,
          txHash,
          proofFileName: proofFileName ?? d.proofFileName,
          proofNote: proofNote ?? d.proofNote,
          status: 'UNDER_REVIEW',
          updatedAt: now,
        };
        return updatedDep;
      });
      if (!updatedDep) throw new Error('Deposit request not found.');
      await syncSnapshotToRedis({ deposits: nextDeposits });
      return { deposit: updatedDep, message: 'Settlement proof submitted. Verification queue active.' };
    }
  },

  // --- Client Investments ---
  getInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> =>
    withClientFallback(
      () => serverFetch<{ plans: InvestmentPlan[] }>('/api/client/investment-plans'),
      () => ({ plans: DEFAULT_INVESTMENT_PLANS })
    ),

  getInvestments: async (): Promise<{ investments: Investment[] }> =>
    withClientFallback(
      () => serverFetch<{ investments: Investment[] }>('/api/client/investments'),
      () => ({ investments: syncedUserSnapshot?.investments || [] })
    ),

  activateInvestment: async (payload: {
    principalAmountUSD: number;
    termsAccepted: boolean;
    planId?: string;
    durationWeeks?: number;
  }) => {
    try {
      const res = await serverFetch<{ investment: Investment; message: string }>('/api/client/investments', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const principal = round2(payload.principalAmountUSD);
      const currentBal = round2(syncedUserSnapshot.balance ?? 0);
      if (!payload.termsAccepted) throw new Error('You must accept the investment terms.');
      if (principal <= 0 || principal > currentBal) throw new Error('Insufficient available balance.');
      const plan =
        DEFAULT_INVESTMENT_PLANS.find((p) => p.id === payload.planId) || DEFAULT_INVESTMENT_PLANS[0];
      const weeks = payload.durationWeeks || plan.durationOptionsWeeks[0] || 12;
      const nowMs = Date.now();
      const startIso = new Date(nowMs).toISOString();
      const maturityIso = new Date(nowMs + weeks * 7 * 86400 * 1000).toISOString();
      const nextAccrualIso = new Date(nowMs + 7 * 86400 * 1000).toISOString();
      const investment: Investment = {
        id: generateId('inv'),
        customerId: syncedUserSnapshot.customerId,
        planId: plan.id,
        planName: plan.name,
        principalAmountUSD: principal,
        weeklyRate: plan.weeklyRate,
        durationWeeks: weeks,
        paymentFrequency: plan.paymentFrequency,
        earlyWithdrawalAllowed: plan.earlyWithdrawalAllowed,
        earlyWithdrawalPenaltyPercent: plan.earlyWithdrawalPenaltyPercent,
        startDate: startIso,
        maturityDate: maturityIso,
        accumulatedEarningsUSD: 0,
        expectedTotalEarningsUSD: round2(principal * plan.weeklyRate * weeks),
        lastAccrualDate: startIso,
        nextAccrualDate: nextAccrualIso,
        status: 'ACTIVE',
        termsApproved: true,
        termsVersion: '2026.1',
        createdAt: startIso,
      };
      const nextBalance = round2(currentBal - principal);
      const entry: LedgerEntry = {
        id: generateId('led'),
        customerId: syncedUserSnapshot.customerId,
        type: 'INVESTMENT_COMMITTED',
        amountUSD: -principal,
        referenceId: investment.id,
        description: `Activated ${plan.name} (${weeks} weeks)`,
        balanceAfterUSD: nextBalance,
        timestamp: startIso,
      };
      await syncSnapshotToRedis({
        balance: nextBalance,
        investments: [investment, ...(syncedUserSnapshot.investments || [])],
        transactions: [entry, ...(syncedUserSnapshot.transactions || [])],
      });
      return {
        investment,
        message: `Investment of $${investment.principalAmountUSD.toLocaleString()} USD activated successfully.`,
      };
    }
  },

  withdrawInvestment: async (investmentId: string, mode: 'MATURED' | 'EARLY') => {
    try {
      const res = await serverFetch<{
        investment: Investment;
        releasedUSD: number;
        penaltyUSD: number;
        message: string;
      }>(`/api/client/investments/${encodeURIComponent(investmentId)}/withdraw`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const target = (syncedUserSnapshot.investments || []).find((i) => i.id === investmentId);
      if (!target || target.status !== 'ACTIVE') throw new Error('Active investment not found.');
      const penaltyPct = mode === 'EARLY' ? target.earlyWithdrawalPenaltyPercent || 10 : 0;
      const penaltyUSD = round2((target.principalAmountUSD * penaltyPct) / 100);
      const releasedUSD = round2(target.principalAmountUSD + target.accumulatedEarningsUSD - penaltyUSD);
      const now = new Date().toISOString();
      const updatedInv: Investment = {
        ...target,
        status: mode === 'EARLY' ? 'EARLY_WITHDRAWN' : 'MATURED',
        closedAt: now,
      };
      const nextBalance = round2((syncedUserSnapshot.balance ?? 0) + releasedUSD);
      const entry: LedgerEntry = {
        id: generateId('led'),
        customerId: syncedUserSnapshot.customerId,
        type: mode === 'EARLY' ? 'INVESTMENT_EARLY_EXIT' : 'INVESTMENT_PRINCIPAL_RELEASE',
        amountUSD: releasedUSD,
        referenceId: updatedInv.id,
        description: `Released investment ${target.planName || target.id}`,
        balanceAfterUSD: nextBalance,
        timestamp: now,
      };
      await syncSnapshotToRedis({
        balance: nextBalance,
        investments: (syncedUserSnapshot.investments || []).map((i) =>
          i.id === investmentId ? updatedInv : i
        ),
        transactions: [entry, ...(syncedUserSnapshot.transactions || [])],
      });
      return {
        investment: updatedInv,
        releasedUSD,
        penaltyUSD,
        message: `Released $${releasedUSD.toLocaleString()} USD to your available balance.`,
      };
    }
  },

  // --- Client Withdrawals ---
  getWithdrawalMethods: async (): Promise<{ methods: WithdrawalMethod[] }> =>
    withClientFallback(
      () => serverFetch<{ methods: WithdrawalMethod[] }>('/api/client/withdrawal-methods'),
      () => ({ methods: syncedUserSnapshot?.withdrawalMethods || [] })
    ),

  saveWithdrawalMethod: async (payload: {
    label: string;
    type?: 'CRYPTO';
    currency: WithdrawalMethod['currency'];
    network: string;
    destinationAddress: string;
    isDefault?: boolean;
  }) => {
    try {
      const res = await serverFetch<{ method: WithdrawalMethod; message: string }>(
        '/api/client/withdrawal-methods',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const method: WithdrawalMethod = {
        id: generateId('wm'),
        customerId: syncedUserSnapshot.customerId,
        label: payload.label,
        type: 'CRYPTO',
        currency: payload.currency,
        network: payload.network,
        destinationAddress: payload.destinationAddress,
        isDefault: Boolean(payload.isDefault),
        createdAt: new Date().toISOString(),
      };
      await syncSnapshotToRedis({
        withdrawalMethods: [method, ...(syncedUserSnapshot.withdrawalMethods || [])],
      });
      return { method, message: 'Beneficiary withdrawal method saved.' };
    }
  },

  deleteWithdrawalMethod: async (id: string) => {
    try {
      const res = await serverFetch<{ success: boolean }>(
        `/api/client/withdrawal-methods/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
        }
      );
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      await syncSnapshotToRedis({
        withdrawalMethods: (syncedUserSnapshot.withdrawalMethods || []).filter((m) => m.id !== id),
      });
      return { success: true };
    }
  },

  getWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> =>
    withClientFallback(
      () => serverFetch<{ withdrawals: WithdrawalRequest[] }>('/api/client/withdrawals'),
      () => ({ withdrawals: syncedUserSnapshot?.withdrawals || [] })
    ),

  submitWithdrawal: async (payload: {
    currency: string;
    network: string;
    destinationAddress: string;
    beneficiaryLabel?: string;
    amountUSD: number;
  }) => {
    try {
      const res = await serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
        '/api/client/withdrawals',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const amountUSD = round2(payload.amountUSD);
      const currentBal = round2(syncedUserSnapshot.balance ?? 0);
      if (amountUSD <= 0 || amountUSD > currentBal) {
        throw new Error('Insufficient available balance for withdrawal.');
      }
      const feeUSD = round2(amountUSD * (DEFAULT_PLATFORM_SETTINGS.withdrawalFeePercentage || 0.01));
      const netAmountUSD = round2(amountUSD - feeUSD);
      const now = new Date().toISOString();
      const withdrawal: WithdrawalRequest = {
        id: generateId('wth'),
        referenceNumber: generateRef('WTH'),
        customerId: syncedUserSnapshot.customerId,
        userEmail: syncedUserSnapshot.email,
        currency: payload.currency as WithdrawalRequest['currency'],
        network: payload.network,
        destinationAddress: payload.destinationAddress,
        beneficiaryLabel: payload.beneficiaryLabel,
        amountUSD,
        feeUSD,
        netAmountUSD,
        status: 'PENDING_REVIEW',
        submittedAt: now,
      };
      const nextBalance = round2(currentBal - amountUSD);
      const entry: LedgerEntry = {
        id: generateId('led'),
        customerId: syncedUserSnapshot.customerId,
        type: 'WITHDRAWAL_LOCK',
        amountUSD: -amountUSD,
        referenceId: withdrawal.referenceNumber || withdrawal.id,
        description: `Withdrawal request (${payload.currency} ${payload.network})`,
        balanceAfterUSD: nextBalance,
        timestamp: now,
      };
      await syncSnapshotToRedis({
        balance: nextBalance,
        withdrawals: [withdrawal, ...(syncedUserSnapshot.withdrawals || [])],
        transactions: [entry, ...(syncedUserSnapshot.transactions || [])],
      });
      return { withdrawal, message: 'Withdrawal request submitted for review.' };
    }
  },

  // --- Client Loans ---
  getLoanOffers: async (): Promise<{ offers: LoanOffer[] }> =>
    withClientFallback(
      () => serverFetch<{ offers: LoanOffer[] }>('/api/client/loan-offers'),
      () => ({ offers: DEFAULT_LOAN_OFFERS })
    ),

  getLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> =>
    withClientFallback(
      () => serverFetch<{ loans: LoanApplication[]; repayments: LoanRepayment[] }>('/api/client/loans'),
      () => ({
        loans: syncedUserSnapshot?.loans || [],
        repayments: syncedUserSnapshot?.loanRepayments || [],
      })
    ),

  assessLoanLimit: async (offerId?: string): Promise<{ assessment: LoanLimitAssessment }> =>
    withClientFallback(
      () =>
        serverFetch<{ assessment: LoanLimitAssessment }>('/api/client/loans/assess-limit', {
          method: 'POST',
          body: JSON.stringify({ offerId }),
        }),
      () => {
        const offer = DEFAULT_LOAN_OFFERS.find((o) => o.id === offerId) || DEFAULT_LOAN_OFFERS[0];
        const balance = round2(syncedUserSnapshot?.balance ?? 0);
        const activeInvestmentsUSD = round2(
          (syncedUserSnapshot?.investments || [])
            .filter((i) => i.status === 'ACTIVE')
            .reduce((s, i) => s + i.principalAmountUSD, 0)
        );
        const completedTx = (syncedUserSnapshot?.transactions || []).length;
        return {
          assessment: {
            assessedLimitUSD: Math.min(offer.maxLoanUSD, Math.max(offer.minLoanUSD, round2((balance + activeInvestmentsUSD) * 0.8))),
            minLoanUSD: offer.minLoanUSD,
            maxLoanUSD: offer.maxLoanUSD,
            eligibleForDirectBorrow: isUserVerified(syncedUserSnapshot || {}),
            hasRequiredHistory: completedTx >= (offer.minRequiredTransactions || 0),
            kycOk: isUserVerified(syncedUserSnapshot || {}),
            completedTransactions: completedTx,
            requiredTransactions: offer.minRequiredTransactions || 0,
            completedVolumeUSD: 0,
            requiredVolumeUSD: 0,
            accountAgeDays: 1,
            availableBalanceUSD: balance,
            activeInvestmentsUSD,
            totalDepositsUSD: 0,
            totalRepaidUSD: 0,
            outstandingLoanBalanceUSD: 0,
            breakdown: {
              baseLimitUSD: offer.minLoanUSD,
              activityBonusUSD: 0,
              capitalStandingBonusUSD: round2((balance + activeInvestmentsUSD) * 0.8),
              repaymentBonusUSD: 0,
              kycBonusUSD: 0,
              existingDebtDeductionUSD: 0,
            },
            factors: ['Standard account credit assessment'],
            assessedAt: new Date().toISOString(),
          },
        };
      }
    ),

  applyForLoan: async (payload: {
    offerId?: string;
    principalAmountUSD: number;
    durationMonths: number;
    purpose: string;
    proceedWithCollateralArrangement?: boolean;
  }) => {
    try {
      const res = await serverFetch<{ loan: LoanApplication; message: string }>('/api/client/loans', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const offer = DEFAULT_LOAN_OFFERS.find((o) => o.id === payload.offerId) || DEFAULT_LOAN_OFFERS[0];
      const quote = calculateLoanQuote(
        payload.principalAmountUSD,
        payload.durationMonths,
        offer.monthlyInterestRatePercent,
        offer.repaymentFrequency
      );
      const col = calculateRequiredCollateral(payload.principalAmountUSD);
      const now = new Date().toISOString();
      const loan: LoanApplication = {
        id: generateId('loan'),
        referenceNumber: generateRef('LN'),
        customerId: syncedUserSnapshot.customerId,
        userEmail: syncedUserSnapshot.email,
        offerId: offer.id,
        offerName: offer.name,
        principalAmountUSD: round2(payload.principalAmountUSD),
        durationMonths: payload.durationMonths,
        monthlyInterestRatePercent: offer.monthlyInterestRatePercent,
        repaymentFrequency: offer.repaymentFrequency,
        monthlyRepaymentUSD: quote.monthlyRepaymentUSD,
        totalInterestPayableUSD: quote.totalInterestPayableUSD,
        totalRepaymentUSD: quote.totalRepaymentUSD,
        outstandingBalanceUSD: quote.totalRepaymentUSD,
        totalPaidUSD: 0,
        purpose: payload.purpose,
        collateralRequired: col.collateralRequired,
        collateralPercent: col.collateralPercent,
        collateralRequiredUSD: col.collateralRequiredUSD,
        collateralStatus: col.collateralRequired ? 'AWAITING_PAYMENT' : 'NOT_REQUIRED',
        collateralArrangementAccepted: payload.proceedWithCollateralArrangement === true,
        status: 'PENDING',
        schedule: quote.schedule,
        createdAt: now,
        updatedAt: now,
      };
      await syncSnapshotToRedis({ loans: [loan, ...(syncedUserSnapshot.loans || [])] });
      return { loan, message: `Loan application ${loan.referenceNumber} submitted for review.` };
    }
  },

  submitLoanCollateral: async (
    loanId: string,
    payload: {
      method: CollateralMethod;
      walletId?: string;
      asset?: CollateralAsset;
      network?: string;
      txHash?: string;
      proofNote?: string;
    }
  ) => {
    const res = await serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/collateral`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    void syncAllClientCollectionsToRedis();
    return res;
  },

  respondLoanInfo: async (loanId: string, response: string) => {
    const res = await serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/respond-info`,
      {
        method: 'POST',
        body: JSON.stringify({ response }),
      }
    );
    void syncAllClientCollectionsToRedis();
    return res;
  },

  repayLoan: async (loanId: string, amountUSD: number, note?: string) => {
    const res = await serverFetch<{ loan: LoanApplication; repayment: LoanRepayment; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/repay`,
      {
        method: 'POST',
        body: JSON.stringify({ amountUSD, note }),
      }
    );
    void syncAllClientCollectionsToRedis();
    return res;
  },

  // --- Client Transfers ---
  lookupTransferRecipient: async (
    identifier: string
  ): Promise<{ recipient: TransferRecipientPreview }> =>
    serverFetch<{ recipient: TransferRecipientPreview }>(
      `/api/client/transfers/lookup?identifier=${encodeURIComponent(identifier)}`
    ),

  getTransfers: async (): Promise<{ transfers: InternalTransfer[] }> =>
    withClientFallback(
      () => serverFetch<{ transfers: InternalTransfer[] }>('/api/client/transfers'),
      () => ({ transfers: syncedUserSnapshot?.transfers || [] })
    ),

  executeTransfer: async (payload: {
    recipientIdentifier: string;
    amountUSD: number;
    note?: string;
    idempotencyKey?: string;
  }) => {
    const res = await serverFetch<{ transfer: InternalTransfer; message: string }>(
      '/api/client/transfers',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    void syncAllClientCollectionsToRedis();
    return res;
  },

  // --- Client Mining ---
  getMiningState: async (): Promise<{ mining: PersistentMiningStatus }> =>
    withClientFallback(
      () => serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/state'),
      () => ({
        mining: {
          aethelBalance: syncedUserSnapshot?.fintechState?.aethelBalance ?? 0,
          miningActive: Boolean(syncedUserSnapshot?.fintechState?.miningActive),
          miningStartedAt: syncedUserSnapshot?.fintechState?.miningStartedAt ?? null,
          miningLastCheckpointAt: syncedUserSnapshot?.fintechState?.miningLastCheckpointAt ?? null,
          miningPackageId: syncedUserSnapshot?.fintechState?.miningPackageId || 'mp-standard',
          hashRateTH: BASE_HASH_RATE_TH,
          ratePerSecond: AETHEL_PER_SECOND,
          referralsCount: syncedUserSnapshot?.fintechState?.referralsCount ?? 0,
          serverNowMs: Date.now(),
        },
      })
    ),

  startMining: async (packageId?: string): Promise<{ mining: PersistentMiningStatus }> => {
    try {
      const res = await serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/start', {
        method: 'POST',
        body: JSON.stringify({ packageId }),
      });
      void syncSnapshotToRedis({
        fintechState: {
          ...(syncedUserSnapshot?.fintechState || {}),
          aethelBalance: res.mining.aethelBalance,
          miningActive: res.mining.miningActive,
          miningStartedAt: res.mining.miningStartedAt,
          miningLastCheckpointAt: res.mining.miningLastCheckpointAt,
          miningPackageId: res.mining.miningPackageId,
        },
      });
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const nowMs = Date.now();
      const prev = syncedUserSnapshot?.fintechState;
      const mining: PersistentMiningStatus = {
        aethelBalance: prev?.aethelBalance ?? 0,
        miningActive: true,
        miningStartedAt: nowMs,
        miningLastCheckpointAt: nowMs,
        miningPackageId: packageId || prev?.miningPackageId || 'mp-standard',
        hashRateTH: BASE_HASH_RATE_TH,
        ratePerSecond: AETHEL_PER_SECOND,
        referralsCount: prev?.referralsCount ?? 0,
        serverNowMs: nowMs,
      };
      await syncSnapshotToRedis({
        fintechState: {
          ...(prev || {}),
          aethelBalance: mining.aethelBalance,
          miningActive: true,
          miningStartedAt: nowMs,
          miningLastCheckpointAt: nowMs,
          miningPackageId: mining.miningPackageId,
        },
      });
      return { mining };
    }
  },

  syncMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    try {
      const res = await serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/sync', {
        method: 'POST',
      });
      void syncSnapshotToRedis({
        fintechState: {
          ...(syncedUserSnapshot?.fintechState || {}),
          aethelBalance: res.mining.aethelBalance,
          miningActive: res.mining.miningActive,
          miningStartedAt: res.mining.miningStartedAt,
          miningLastCheckpointAt: res.mining.miningLastCheckpointAt,
          miningPackageId: res.mining.miningPackageId,
        },
      });
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const nowMs = Date.now();
      const prev = syncedUserSnapshot?.fintechState;
      const last = prev?.miningLastCheckpointAt || prev?.miningStartedAt || nowMs;
      const elapsedSec = prev?.miningActive ? Math.max(0, (nowMs - last) / 1000) : 0;
      const nextAethel = round4((prev?.aethelBalance ?? 0) + elapsedSec * AETHEL_PER_SECOND);
      const mining: PersistentMiningStatus = {
        aethelBalance: nextAethel,
        miningActive: Boolean(prev?.miningActive),
        miningStartedAt: prev?.miningStartedAt ?? null,
        miningLastCheckpointAt: nowMs,
        miningPackageId: prev?.miningPackageId || 'mp-standard',
        hashRateTH: BASE_HASH_RATE_TH,
        ratePerSecond: AETHEL_PER_SECOND,
        referralsCount: prev?.referralsCount ?? 0,
        serverNowMs: nowMs,
      };
      await syncSnapshotToRedis({
        fintechState: {
          ...(prev || {}),
          aethelBalance: nextAethel,
          miningLastCheckpointAt: nowMs,
        },
      });
      return { mining };
    }
  },

  stopMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    try {
      const res = await serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/stop', {
        method: 'POST',
      });
      void syncSnapshotToRedis({
        fintechState: {
          ...(syncedUserSnapshot?.fintechState || {}),
          aethelBalance: res.mining.aethelBalance,
          miningActive: false,
          miningStartedAt: null,
          miningLastCheckpointAt: res.mining.miningLastCheckpointAt,
          miningPackageId: res.mining.miningPackageId,
        },
      });
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      const nowMs = Date.now();
      const prev = syncedUserSnapshot?.fintechState;
      const mining: PersistentMiningStatus = {
        aethelBalance: prev?.aethelBalance ?? 0,
        miningActive: false,
        miningStartedAt: null,
        miningLastCheckpointAt: nowMs,
        miningPackageId: prev?.miningPackageId || 'mp-standard',
        hashRateTH: BASE_HASH_RATE_TH,
        ratePerSecond: AETHEL_PER_SECOND,
        referralsCount: prev?.referralsCount ?? 0,
        serverNowMs: nowMs,
      };
      await syncSnapshotToRedis({
        fintechState: {
          ...(prev || {}),
          miningActive: false,
          miningStartedAt: null,
          miningLastCheckpointAt: nowMs,
        },
      });
      return { mining };
    }
  },

  getMiningPackages: async (): Promise<{ packages: MiningPackage[] }> =>
    withClientFallback(
      () => serverFetch<{ packages: MiningPackage[] }>('/api/client/mining/packages'),
      () => ({ packages: DEFAULT_MINING_PACKAGES })
    ),

  getMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> =>
    withClientFallback(
      () => serverFetch<{ logs: MiningActivityRecord[] }>('/api/client/mining/logs'),
      () => ({ logs: syncedUserSnapshot?.miningLogs || [] })
    ),

  recordMiningLog: async (payload: {
    packageId?: string;
    packageName?: string;
    durationSeconds: number;
    aethelEarned: number;
    hashRateTH?: number;
    startedAt?: string;
  }) => {
    try {
      const res = await serverFetch<{ log: MiningActivityRecord }>('/api/client/mining/logs', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      void syncAllClientCollectionsToRedis();
      return res;
    } catch (err) {
      if (!isBackendUnavailableError(err)) throw err;
      if (!syncedUserSnapshot) throw new Error('Authentication required. Please sign in.');
      const log: MiningActivityRecord = {
        id: generateId('mlog'),
        customerId: syncedUserSnapshot.customerId,
        packageId: payload.packageId,
        packageName: payload.packageName || 'Standard Hash Core',
        durationSeconds: payload.durationSeconds,
        aethelEarned: round4(payload.aethelEarned),
        usdtEquivalent: round2(payload.aethelEarned * TOKEN_PRICE_USDT),
        hashRateTH: payload.hashRateTH ?? BASE_HASH_RATE_TH,
        startedAt: payload.startedAt || new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };
      await syncSnapshotToRedis({
        miningLogs: [log, ...(syncedUserSnapshot.miningLogs || [])],
      });
      return { log };
    }
  },

  // --- Client Ledger, Notifications, Overview, Referrals & Support ---
  getLedger: async (): Promise<{ ledger: LedgerEntry[] }> =>
    withClientFallback(
      () => serverFetch<{ ledger: LedgerEntry[] }>('/api/client/ledger'),
      () => ({ ledger: syncedUserSnapshot?.transactions || [] })
    ),

  getNotifications: async (): Promise<{ notifications: NotificationItem[] }> =>
    withClientFallback(
      () => serverFetch<{ notifications: NotificationItem[] }>('/api/client/notifications'),
      () => ({ notifications: syncedUserSnapshot?.notifications || [] })
    ),

  markNotificationRead: async (id: string) =>
    withClientFallback(
      () =>
        serverFetch<{ success: boolean }>(`/api/client/notifications/${encodeURIComponent(id)}/read`, {
          method: 'PUT',
        }),
      async () => {
        if (syncedUserSnapshot) {
          await syncSnapshotToRedis({
            notifications: (syncedUserSnapshot.notifications || []).map((n) =>
              n.id === id ? { ...n, read: true } : n
            ),
          });
        }
        return { success: true };
      }
    ),

  markAllNotificationsRead: async () =>
    withClientFallback(
      () =>
        serverFetch<{ success: boolean }>('/api/client/notifications/read-all', {
          method: 'PUT',
        }),
      async () => {
        if (syncedUserSnapshot) {
          await syncSnapshotToRedis({
            notifications: (syncedUserSnapshot.notifications || []).map((n) => ({ ...n, read: true })),
          });
        }
        return { success: true };
      }
    ),

  getOverview: async (): Promise<{ overview: ClientFinancialOverview; settings: PlatformSettings }> =>
    withClientFallback(
      () =>
        serverFetch<{ overview: ClientFinancialOverview; settings: PlatformSettings }>(
          '/api/client/overview'
        ),
      () => buildOverviewFromSnapshot(syncedUserSnapshot)
    ),

  getReferrals: async (): Promise<ReferralSummary> =>
    withClientFallback(
      () => serverFetch<ReferralSummary>('/api/client/referrals'),
      () => {
        const cid = syncedUserSnapshot?.customerId || generateCustomerId('guest');
        return {
          referralCode:
            syncedUserSnapshot?.ownReferralCode || generateOwnReferralCode(cid, syncedUserSnapshot?.id),
          verifiedReferralsCount: syncedUserSnapshot?.fintechState?.referralsCount ?? 0,
          totalReferralEarningsUSD: syncedUserSnapshot?.referralEarningsUSD ?? 0,
          commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
          referrals: [],
        };
      }
    ),

  getClientSupportMessages: async (
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[] }> =>
    withClientFallback(
      () =>
        serverFetch<{ thread: SupportThread | null; messages: SupportMessage[] }>(
          `/api/client/support/messages?markRead=${String(markRead)}`
        ),
      () => ({ thread: null, messages: [] })
    ),

  sendClientSupportMessage: async (
    body: string,
    subject?: string
  ): Promise<{ thread: SupportThread; message: SupportMessage }> =>
    serverFetch<{ thread: SupportThread; message: SupportMessage }>('/api/client/support/messages', {
      method: 'POST',
      body: JSON.stringify({ body, subject }),
    }),

  subscribeClientSupport: (
    onUpdate: (data: { thread: SupportThread | null; messages: SupportMessage[] }) => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    let active = true;
    let timer = 0;
    const poll = async () => {
      try {
        const res = await serverFetch<{ thread: SupportThread | null; messages: SupportMessage[] }>(
          '/api/client/support/messages?markRead=false'
        );
        if (active) onUpdate(res);
      } catch (err) {
        if (!active) return;
        if (isBackendUnavailableError(err)) {
          active = false;
          if (timer) window.clearInterval(timer);
          onUpdate({ thread: null, messages: [] });
          return;
        }
        onError?.(err instanceof Error ? err : new Error('Unable to sync support chat.'));
      }
    };
    void poll();
    timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    }, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  },

  subscribeUserStatus: (
    _uid: string,
    onBlockedOrDeleted: (reason: string) => void
  ): (() => void) => {
    let active = true;
    const check = async () => {
      if (isFreeModeActive() && authStorage.getToken()?.startsWith('free-session-')) {
        return;
      }
      try {
        const res = await serverFetch<{ user: User }>('/api/auth/me');
        if (active && res.user?.status === 'SUSPENDED') {
          onBlockedOrDeleted('Your account has been restricted by compliance oversight.');
        }
      } catch {
        // ignore transient poll failures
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

  // --- Admin ---
  getAdminOverview: async (): Promise<{ overview: AdminPlatformOverview; settings: PlatformSettings }> =>
    serverFetch<{ overview: AdminPlatformOverview; settings: PlatformSettings }>('/api/admin/overview', {
      useAdminAuth: true,
    }),

  getClients: async (_preloaded?: {
    deposits?: DepositRequest[];
    investments?: Investment[];
    withdrawals?: WithdrawalRequest[];
    loans?: LoanApplication[];
    transfers?: InternalTransfer[];
    ledger?: LedgerEntry[];
    settings?: PlatformSettings;
  }): Promise<{ clients: (User & { financialOverview: ClientFinancialOverview })[] }> =>
    serverFetch<{ clients: (User & { financialOverview: ClientFinancialOverview })[] }>(
      '/api/admin/clients',
      { useAdminAuth: true }
    ),

  subscribeAdminClients: (
    onChange: () => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    let active = true;
    let lastCount: number | null = null;
    const poll = async () => {
      try {
        const res = await serverFetch<{ clients: User[] }>('/api/admin/clients', {
          useAdminAuth: true,
        });
        if (!active) return;
        const count = res.clients.length;
        if (lastCount !== null && count !== lastCount) {
          onChange();
        }
        lastCount = count;
      } catch (err) {
        if (active) onError?.(err instanceof Error ? err : new Error('Unable to sync clients.'));
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  },

  getClientStatement: async (customerId: string) =>
    serverFetch<{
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
    }>(`/api/admin/clients/${encodeURIComponent(customerId)}/statement`, {
      useAdminAuth: true,
    }),

  updateClientStatus: async (customerId: string, status: string) =>
    serverFetch<{ client: User }>(`/api/admin/clients/${encodeURIComponent(customerId)}/status`, {
      method: 'PUT',
      useAdminAuth: true,
      body: JSON.stringify({ status }),
    }),

  updateClientKyc: async (customerId: string, kycStatus: string) =>
    serverFetch<{ client: User }>(`/api/admin/clients/${encodeURIComponent(customerId)}/kyc`, {
      method: 'PUT',
      useAdminAuth: true,
      body: JSON.stringify({ kycStatus }),
    }),

  getAllDeposits: async (): Promise<{ deposits: DepositRequest[] }> =>
    serverFetch<{ deposits: DepositRequest[] }>('/api/admin/deposits', { useAdminAuth: true }),

  verifyBlockchainTx: async (txHash: string, currency: string) =>
    serverFetch<{
      verified: boolean;
      blockNumber?: number;
      confirmations?: number;
      message?: string;
      reason?: string;
    }>('/api/admin/deposits/verify-blockchain', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify({ txHash, currency }),
    }),

  approveDeposit: async (id: string, notes?: string) =>
    serverFetch<{ deposit: DepositRequest; message: string }>(
      `/api/admin/deposits/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ notes }),
      }
    ),

  rejectDeposit: async (id: string, reason?: string) =>
    serverFetch<{ deposit: DepositRequest; message: string }>(
      `/api/admin/deposits/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ reason }),
      }
    ),

  getAdminInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> =>
    serverFetch<{ plans: InvestmentPlan[] }>('/api/admin/investment-plans', {
      useAdminAuth: true,
    }),

  saveInvestmentPlan: async (plan: Partial<InvestmentPlan>) =>
    serverFetch<{ plan: InvestmentPlan; message: string }>('/api/admin/investment-plans', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(plan),
    }),

  getAllInvestments: async (): Promise<{ investments: Investment[] }> =>
    serverFetch<{ investments: Investment[] }>('/api/admin/investments', { useAdminAuth: true }),

  triggerAccrualBatch: async () =>
    serverFetch<{
      result: { processedCount: number; totalDistributedUSD: number };
      message: string;
    }>('/api/admin/investments/accrue-batch', {
      method: 'POST',
      useAdminAuth: true,
    }),

  getAllWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> =>
    serverFetch<{ withdrawals: WithdrawalRequest[] }>('/api/admin/withdrawals', {
      useAdminAuth: true,
    }),

  approveWithdrawal: async (id: string) =>
    serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
      `/api/admin/withdrawals/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    ),

  completeWithdrawal: async (id: string, blockchainTxRef: string) =>
    serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
      `/api/admin/withdrawals/${encodeURIComponent(id)}/complete`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ blockchainTxRef }),
      }
    ),

  rejectWithdrawal: async (id: string, reason: string) =>
    serverFetch<{ withdrawal: WithdrawalRequest; message: string }>(
      `/api/admin/withdrawals/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ reason }),
      }
    ),

  getAdminLoanOffers: async (): Promise<{ offers: LoanOffer[] }> =>
    serverFetch<{ offers: LoanOffer[] }>('/api/admin/loan-offers', { useAdminAuth: true }),

  saveLoanOffer: async (offer: Partial<LoanOffer>) =>
    serverFetch<{ offer: LoanOffer; message: string }>('/api/admin/loan-offers', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(offer),
    }),

  getAllLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> =>
    serverFetch<{ loans: LoanApplication[]; repayments: LoanRepayment[] }>('/api/admin/loans', {
      useAdminAuth: true,
    }),

  approveLoan: async (id: string) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    ),

  requestLoanInfo: async (id: string, question: string) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/request-info`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ question }),
      }
    ),

  rejectLoan: async (id: string, reason: string) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ reason }),
      }
    ),

  verifyLoanCollateral: async (id: string, decision: 'VERIFY' | 'REJECT', reason?: string) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/collateral/verify`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ decision, reason }),
      }
    ),

  releaseLoanCollateral: async (id: string) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/collateral/release`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    ),

  disburseLoan: async (id: string) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/admin/loans/${encodeURIComponent(id)}/disburse`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    ),

  getAllTransfers: async (): Promise<{ transfers: InternalTransfer[] }> =>
    serverFetch<{ transfers: InternalTransfer[] }>('/api/admin/transfers', { useAdminAuth: true }),

  getAdminMiningPackages: async (): Promise<{ packages: MiningPackage[] }> =>
    serverFetch<{ packages: MiningPackage[] }>('/api/admin/mining/packages', { useAdminAuth: true }),

  saveMiningPackage: async (pkg: Partial<MiningPackage>) =>
    serverFetch<{ package: MiningPackage; message: string }>('/api/admin/mining/packages', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(pkg),
    }),

  getAllMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> =>
    serverFetch<{ logs: MiningActivityRecord[] }>('/api/admin/mining/logs', { useAdminAuth: true }),

  getAllLedger: async (): Promise<{ ledger: LedgerEntry[] }> =>
    serverFetch<{ ledger: LedgerEntry[] }>('/api/admin/ledger', { useAdminAuth: true }),

  sendAdminNotification: async (payload: {
    customerId: string;
    title: string;
    message: string;
    type?: string;
  }) =>
    serverFetch<{ count: number; message: string }>('/api/admin/notifications', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(payload),
    }),

  getAllWallets: async (): Promise<{ wallets: CryptoWallet[] }> =>
    serverFetch<{ wallets: CryptoWallet[] }>('/api/admin/wallets', { useAdminAuth: true }),

  saveWallet: async (wallet: Partial<CryptoWallet>) =>
    serverFetch<{ wallet: CryptoWallet; message: string }>('/api/admin/wallets', {
      method: 'POST',
      useAdminAuth: true,
      body: JSON.stringify(wallet),
    }),

  getSettings: async (): Promise<{ settings: PlatformSettings }> =>
    withClientFallback(
      () => serverFetch<{ settings: PlatformSettings }>('/api/public/settings'),
      () => ({ settings: DEFAULT_PLATFORM_SETTINGS })
    ),

  updateSettings: async (settings: Partial<PlatformSettings>) =>
    serverFetch<{ settings: PlatformSettings; message: string }>('/api/admin/settings', {
      method: 'PUT',
      useAdminAuth: true,
      body: JSON.stringify(settings),
    }),

  getAuditLogs: async (): Promise<{ auditLogs: AuditLogItem[] }> =>
    serverFetch<{ auditLogs: AuditLogItem[] }>('/api/admin/audit-logs', { useAdminAuth: true }),

  deleteClient: async (customerId: string) =>
    serverFetch<{ deletedCustomerId: string; email: string; message: string }>(
      `/api/admin/clients/${encodeURIComponent(customerId)}`,
      {
        method: 'DELETE',
        useAdminAuth: true,
      }
    ),

  adjustClientBalance: async (payload: {
    customerId: string;
    amountUSD: number;
    description: string;
  }) =>
    serverFetch<{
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
    }),

  adjustClientMiningBalance: async (payload: {
    customerId: string;
    amountAethel: number;
    description: string;
    idempotencyKey?: string;
  }) =>
    serverFetch<{
      user: User;
      miningLog: MiningActivityRecord;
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
    }),

  getAdminSupportThreads: async (): Promise<{ threads: SupportThread[] }> =>
    serverFetch<{ threads: SupportThread[] }>('/api/admin/support/threads', {
      useAdminAuth: true,
    }),

  getAdminSupportMessages: async (
    clientIdentifier: string,
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[]; client: User | null }> =>
    serverFetch<{ thread: SupportThread | null; messages: SupportMessage[]; client: User | null }>(
      `/api/admin/support/threads/${encodeURIComponent(clientIdentifier)}/messages?markRead=${String(
        markRead
      )}`,
      { useAdminAuth: true }
    ),

  markSupportThreadReadByAdmin: async (clientIdentifier: string) =>
    serverFetch<{ thread: SupportThread | null }>(
      `/api/admin/support/threads/${encodeURIComponent(clientIdentifier)}/read`,
      {
        method: 'POST',
        useAdminAuth: true,
      }
    ),

  sendAdminSupportReply: async (clientIdentifier: string, body: string) =>
    serverFetch<{ thread: SupportThread; message: SupportMessage }>(
      `/api/admin/support/threads/${encodeURIComponent(clientIdentifier)}/messages`,
      {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ body }),
      }
    ),

  subscribeAdminSupport: (
    selectedThreadId: string | null,
    onThreads: (threads: SupportThread[]) => void,
    onMessages: (messages: SupportMessage[]) => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    let active = true;
    const poll = async () => {
      try {
        const threadsRes = await serverFetch<{ threads: SupportThread[] }>(
          '/api/admin/support/threads',
          { useAdminAuth: true }
        );
        if (!active) return;
        onThreads(threadsRes.threads);
        if (selectedThreadId) {
          const msgRes = await serverFetch<{
            thread: SupportThread | null;
            messages: SupportMessage[];
          }>(
            `/api/admin/support/threads/${encodeURIComponent(
              selectedThreadId
            )}/messages?markRead=false`,
            { useAdminAuth: true }
          );
          if (active) onMessages(msgRes.messages);
        }
      } catch (err) {
        if (active) onError?.(err instanceof Error ? err : new Error('Unable to sync support threads.'));
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    }, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  },
};
