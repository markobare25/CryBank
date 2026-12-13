import {
  signOut,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
} from 'firebase/auth';
import { auth, authPersistenceReady } from './firebase.ts';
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
  supabase,
  requireSupabase,
  loadOrProvisionSupabaseProfile,
  mapSupabaseProfileToUser,
  type SupabaseProfileRow,
} from './supabase.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_WALLETS,
  generateCustomerId,
  round2,
  round4,
  mapFirebaseAuthError,
} from './firebaseAuthProfile.ts';

export {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_WALLETS,
  mapFirebaseAuthError,
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  BackendUnavailableError,
  isBackendUnavailableError,
  type AuthSessionMode,
};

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

const EMPTY_CLIENT_OVERVIEW: ClientFinancialOverview = {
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

async function withClientFallback<T>(
  serverCall: () => Promise<T>,
  fallback: () => T | Promise<T>
): Promise<T> {
  if (authStorage.getMode() === 'supabase') {
    return fallback();
  }
  try {
    return await serverCall();
  } catch (err) {
    if (isBackendUnavailableError(err)) {
      return fallback();
    }
    throw err;
  }
}

async function getSupabaseOverviewPayload(): Promise<{
  overview: ClientFinancialOverview;
  settings: PlatformSettings;
}> {
  if (!supabase) {
    return { overview: EMPTY_CLIENT_OVERVIEW, settings: DEFAULT_PLATFORM_SETTINGS };
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user) {
    return { overview: EMPTY_CLIENT_OVERVIEW, settings: DEFAULT_PLATFORM_SETTINGS };
  }
  const { data: profile } = await supabase
    .from('profiles')
    .select('balance')
    .eq('id', session.user.id)
    .maybeSingle<{ balance: number | string }>();

  const balance = round2(Number(profile?.balance ?? 0));
  return {
    overview: {
      ...EMPTY_CLIENT_OVERVIEW,
      totalBalanceUSD: balance,
      availableBalanceUSD: balance,
    },
    settings: DEFAULT_PLATFORM_SETTINGS,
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
  }) => registerClientAccount(payload),

  login: async (payload: { email: string; password: string }) =>
    loginClientAccount(payload),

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

  adminLoginWithGoogle: async () => {
    await authPersistenceReady;
    authStorage.clearToken();
    authStorage.clearMode();
    adminAuthStorage.setMode('firebase');

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    let cred;
    try {
      cred = await signInWithPopup(auth, provider);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, provider);
        throw new Error('Redirecting to Google Sign-In...');
      }
      adminAuthStorage.clearAll();
      throw new Error(mapFirebaseAuthError(err));
    }

    const token = await cred.user.getIdToken();
    adminAuthStorage.setMode('firebase');
    adminAuthStorage.setToken(token);
    try {
      const res = await serverFetch<{ user: User }>('/api/admin/auth/me', { useAdminAuth: true });
      adminAuthStorage.setAuthenticated(true);
      return {
        user: { ...res.user, role: 'ADMIN' as const },
        token,
        message: 'Administrator session established.',
      };
    } catch (err: any) {
      await signOut(auth).catch(() => {});
      adminAuthStorage.clearAll();
      throw new Error(err?.message || 'Administrator clearance required. This Google account is not authorized as an administrator.');
    }
  },

  consumeAdminGoogleRedirect: async (): Promise<{ user: User } | null> => {
    await authPersistenceReady;
    const result = await getRedirectResult(auth).catch(() => null);
    if (!result?.user) return null;

    authStorage.clearToken();
    authStorage.clearMode();
    const token = await result.user.getIdToken();
    adminAuthStorage.setMode('firebase');
    adminAuthStorage.setToken(token);
    try {
      const res = await serverFetch<{ user: User }>('/api/admin/auth/me', { useAdminAuth: true });
      adminAuthStorage.setAuthenticated(true);
      return { user: { ...res.user, role: 'ADMIN' as const } };
    } catch {
      await signOut(auth).catch(() => {});
      adminAuthStorage.clearAll();
      return null;
    }
  },

  getAdminMe: async (): Promise<{ user: User }> => {
    if (adminAuthStorage.getMode() === 'firebase' && auth.currentUser) {
      const freshToken = await auth.currentUser.getIdToken();
      adminAuthStorage.setToken(freshToken);
    }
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
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }
  },

  logout: async () => {
    authStorage.clearToken();
    authStorage.clearMode();
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }
  },

  getMe: async (): Promise<{ user: User }> => {
    const client = requireSupabase();
    const {
      data: { session },
      error,
    } = await client.auth.getSession();
    if (error || !session?.user) {
      throw new Error('Authentication required. Please sign in.');
    }
    const user = await loadOrProvisionSupabaseProfile(session.user);
    authStorage.setMode('supabase');
    authStorage.setToken(session.access_token);
    return { user };
  },

  updateProfile: async (updates: {
    fullName?: string;
    phone?: string;
    country?: string;
    twoFactorEnabled?: boolean;
  }) => {
    const client = requireSupabase();
    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session?.user) {
      throw new Error('Authentication required. Please sign in.');
    }

    const patch: Record<string, unknown> = {};
    if (updates.fullName !== undefined) {
      const cleanName = updates.fullName.trim();
      if (cleanName.length < 2) {
        throw new Error('Full legal name must be at least 2 characters.');
      }
      patch.full_name = cleanName;
    }

    if (updates.phone !== undefined && updates.phone.trim()) {
      const phoneNorm = normalizePhoneToE164(updates.phone);
      if (!phoneNorm.valid) {
        throw new Error(phoneNorm.error || 'Please enter a valid international phone number.');
      }
      const { data: existingPhone, error: dupErr } = await client
        .from('profiles')
        .select('id')
        .eq('phone', phoneNorm.e164)
        .neq('id', session.user.id)
        .limit(1);
      if (dupErr) {
        throw new Error(dupErr.message || 'Unable to validate phone number.');
      }
      if (existingPhone && existingPhone.length > 0) {
        throw new Error('This phone number is already registered to another account.');
      }
      patch.phone = phoneNorm.e164;
    }

    if (Object.keys(patch).length > 0) {
      const { data: updated, error: updateErr } = await client
        .from('profiles')
        .update(patch)
        .eq('id', session.user.id)
        .select('id, full_name, email, phone, balance, country, role, kyc_status, status, customer_id, created_at')
        .maybeSingle<SupabaseProfileRow>();

      if (updateErr) {
        if (updateErr.code === '23505') {
          throw new Error('This email or phone number is already registered.');
        }
        throw new Error(updateErr.message || 'Unable to update profile.');
      }
      if (updated) {
        return {
          user: mapSupabaseProfileToUser(updated, session.user),
          message: 'Profile updated successfully.',
        };
      }
    }

    const user = await loadOrProvisionSupabaseProfile(session.user);
    return {
      user: {
        ...user,
        country: updates.country?.trim() || user.country,
      },
      message: 'Profile updated successfully.',
    };
  },

  getUserFintechStateFromCloud: async (): Promise<Partial<UserFintechState> | null> => {
    if (authStorage.getMode() === 'supabase') {
      return null;
    }
    try {
      const res = await serverFetch<{ state: Partial<UserFintechState> }>('/api/client/fintech-state');
      return res.state;
    } catch {
      return null;
    }
  },

  saveUserFintechStateToCloud: async (state: UserFintechState): Promise<void> => {
    if (authStorage.getMode() === 'supabase') {
      return;
    }
    await serverFetch('/api/client/fintech-state', {
      method: 'PUT',
      body: JSON.stringify(state),
    }).catch(() => {});
  },

  forgotPassword: async (email: string) => requestPasswordReset(email),

  submitKyc: async () => {
    const client = requireSupabase();
    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session?.user) {
      throw new Error('Authentication required. Please sign in.');
    }
    const user = await loadOrProvisionSupabaseProfile(session.user);
    return {
      user: { ...user, kycStatus: 'SUBMITTED' as const },
      message: 'Verification request submitted.',
    };
  },

  completeIdentityVerification: async (details: KycVerificationData) => {
    const client = requireSupabase();
    const {
      data: { session },
    } = await client.auth.getSession();
    if (!session?.user) {
      throw new Error('Authentication required. Please sign in.');
    }
    const user = await loadOrProvisionSupabaseProfile(session.user);
    return {
      user: {
        ...user,
        kycStatus: 'VERIFIED' as const,
        isVerified: true,
        kycDetails: details,
      },
      message: 'Identity verification completed.',
    };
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
      () => ({ deposits: [] })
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
  }) =>
    serverFetch<{ deposit: DepositRequest; message: string }>('/api/client/deposits', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDepositTxHash: async (
    id: string,
    txHash: string,
    proofFileName?: string,
    proofNote?: string
  ) =>
    serverFetch<{ deposit: DepositRequest; message: string }>(
      `/api/client/deposits/${encodeURIComponent(id)}/tx-hash`,
      {
        method: 'PUT',
        body: JSON.stringify({ txHash, proofFileName, proofNote }),
      }
    ),

  // --- Client Investments ---
  getInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> =>
    withClientFallback(
      () => serverFetch<{ plans: InvestmentPlan[] }>('/api/client/investment-plans'),
      () => ({ plans: DEFAULT_INVESTMENT_PLANS })
    ),

  getInvestments: async (): Promise<{ investments: Investment[] }> =>
    withClientFallback(
      () => serverFetch<{ investments: Investment[] }>('/api/client/investments'),
      () => ({ investments: [] })
    ),

  activateInvestment: async (payload: {
    principalAmountUSD: number;
    termsAccepted: boolean;
    planId?: string;
    durationWeeks?: number;
  }) =>
    serverFetch<{ investment: Investment; message: string }>('/api/client/investments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  withdrawInvestment: async (investmentId: string, mode: 'MATURED' | 'EARLY') =>
    serverFetch<{
      investment: Investment;
      releasedUSD: number;
      penaltyUSD: number;
      message: string;
    }>(`/api/client/investments/${encodeURIComponent(investmentId)}/withdraw`, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),

  // --- Client Withdrawals ---
  getWithdrawalMethods: async (): Promise<{ methods: WithdrawalMethod[] }> =>
    withClientFallback(
      () => serverFetch<{ methods: WithdrawalMethod[] }>('/api/client/withdrawal-methods'),
      () => ({ methods: [] })
    ),

  saveWithdrawalMethod: async (payload: {
    label: string;
    type?: 'CRYPTO';
    currency: WithdrawalMethod['currency'];
    network: string;
    destinationAddress: string;
    isDefault?: boolean;
  }) =>
    serverFetch<{ method: WithdrawalMethod; message: string }>('/api/client/withdrawal-methods', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteWithdrawalMethod: async (id: string) =>
    serverFetch<{ success: boolean }>(`/api/client/withdrawal-methods/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> =>
    withClientFallback(
      () => serverFetch<{ withdrawals: WithdrawalRequest[] }>('/api/client/withdrawals'),
      () => ({ withdrawals: [] })
    ),

  submitWithdrawal: async (payload: {
    currency: string;
    network: string;
    destinationAddress: string;
    beneficiaryLabel?: string;
    amountUSD: number;
  }) =>
    serverFetch<{ withdrawal: WithdrawalRequest; message: string }>('/api/client/withdrawals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // --- Client Loans ---
  getLoanOffers: async (): Promise<{ offers: LoanOffer[] }> =>
    withClientFallback(
      () => serverFetch<{ offers: LoanOffer[] }>('/api/client/loan-offers'),
      () => ({ offers: DEFAULT_LOAN_OFFERS })
    ),

  getLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> =>
    withClientFallback(
      () => serverFetch<{ loans: LoanApplication[]; repayments: LoanRepayment[] }>('/api/client/loans'),
      () => ({ loans: [], repayments: [] })
    ),

  assessLoanLimit: async (offerId?: string): Promise<{ assessment: LoanLimitAssessment }> =>
    serverFetch<{ assessment: LoanLimitAssessment }>('/api/client/loans/assess-limit', {
      method: 'POST',
      body: JSON.stringify({ offerId }),
    }),

  applyForLoan: async (payload: {
    offerId?: string;
    principalAmountUSD: number;
    durationMonths: number;
    purpose: string;
    proceedWithCollateralArrangement?: boolean;
  }) =>
    serverFetch<{ loan: LoanApplication; message: string }>('/api/client/loans', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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
  ) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/collateral`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  respondLoanInfo: async (loanId: string, response: string) =>
    serverFetch<{ loan: LoanApplication; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/respond-info`,
      {
        method: 'POST',
        body: JSON.stringify({ response }),
      }
    ),

  repayLoan: async (loanId: string, amountUSD: number, note?: string) =>
    serverFetch<{ loan: LoanApplication; repayment: LoanRepayment; message: string }>(
      `/api/client/loans/${encodeURIComponent(loanId)}/repay`,
      {
        method: 'POST',
        body: JSON.stringify({ amountUSD, note }),
      }
    ),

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
      () => ({ transfers: [] })
    ),

  executeTransfer: async (payload: {
    recipientIdentifier: string;
    amountUSD: number;
    note?: string;
    idempotencyKey?: string;
  }) =>
    serverFetch<{ transfer: InternalTransfer; message: string }>('/api/client/transfers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // --- Client Mining ---
  getMiningState: async (): Promise<{ mining: PersistentMiningStatus }> =>
    withClientFallback(
      () => serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/state'),
      () => ({
        mining: {
          aethelBalance: 0,
          miningActive: false,
          miningStartedAt: null,
          miningLastCheckpointAt: null,
          miningPackageId: 'mp-standard',
          hashRateTH: BASE_HASH_RATE_TH,
          ratePerSecond: AETHEL_PER_SECOND,
          referralsCount: 0,
          serverNowMs: Date.now(),
        },
      })
    ),

  startMining: async (packageId?: string): Promise<{ mining: PersistentMiningStatus }> =>
    serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/start', {
      method: 'POST',
      body: JSON.stringify({ packageId }),
    }),

  syncMining: async (): Promise<{ mining: PersistentMiningStatus }> =>
    serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/sync', {
      method: 'POST',
    }),

  stopMining: async (): Promise<{ mining: PersistentMiningStatus }> =>
    serverFetch<{ mining: PersistentMiningStatus }>('/api/client/mining/stop', {
      method: 'POST',
    }),

  getMiningPackages: async (): Promise<{ packages: MiningPackage[] }> =>
    withClientFallback(
      () => serverFetch<{ packages: MiningPackage[] }>('/api/client/mining/packages'),
      () => ({ packages: DEFAULT_MINING_PACKAGES })
    ),

  getMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> =>
    withClientFallback(
      () => serverFetch<{ logs: MiningActivityRecord[] }>('/api/client/mining/logs'),
      () => ({ logs: [] })
    ),

  recordMiningLog: async (payload: {
    packageId?: string;
    packageName?: string;
    durationSeconds: number;
    aethelEarned: number;
    hashRateTH?: number;
    startedAt?: string;
  }) =>
    serverFetch<{ log: MiningActivityRecord }>('/api/client/mining/logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // --- Client Ledger, Notifications, Overview, Referrals & Support ---
  getLedger: async (): Promise<{ ledger: LedgerEntry[] }> =>
    withClientFallback(
      () => serverFetch<{ ledger: LedgerEntry[] }>('/api/client/ledger'),
      () => ({ ledger: [] })
    ),

  getNotifications: async (): Promise<{ notifications: NotificationItem[] }> =>
    withClientFallback(
      () => serverFetch<{ notifications: NotificationItem[] }>('/api/client/notifications'),
      () => ({ notifications: [] })
    ),

  markNotificationRead: async (id: string) =>
    withClientFallback(
      () =>
        serverFetch<{ success: boolean }>(`/api/client/notifications/${encodeURIComponent(id)}/read`, {
          method: 'PUT',
        }),
      () => ({ success: true })
    ),

  markAllNotificationsRead: async () =>
    withClientFallback(
      () =>
        serverFetch<{ success: boolean }>('/api/client/notifications/read-all', {
          method: 'PUT',
        }),
      () => ({ success: true })
    ),

  getOverview: async (): Promise<{ overview: ClientFinancialOverview; settings: PlatformSettings }> =>
    withClientFallback(
      () =>
        serverFetch<{ overview: ClientFinancialOverview; settings: PlatformSettings }>(
          '/api/client/overview'
        ),
      () => getSupabaseOverviewPayload()
    ),

  getReferrals: async (): Promise<ReferralSummary> =>
    withClientFallback(
      () => serverFetch<ReferralSummary>('/api/client/referrals'),
      async () => {
        const uid = supabase ? (await supabase.auth.getSession()).data.session?.user?.id || '' : '';
        const cid = uid ? generateCustomerId(uid) : 'CLT-0000';
        return {
          referralCode: generateOwnReferralCode(cid, uid),
          verifiedReferralsCount: 0,
          totalReferralEarningsUSD: 0,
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
    if (authStorage.getMode() === 'supabase') {
      onUpdate({ thread: null, messages: [] });
      return () => {};
    }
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
    uid: string,
    onBlockedOrDeleted: (reason: string) => void
  ): (() => void) => {
    if (!supabase) return () => {};
    let active = true;
    const client = supabase;
    const check = async () => {
      try {
        const { data } = await client
          .from('profiles')
          .select('status')
          .eq('id', uid)
          .maybeSingle<{ status?: string | null }>();
        if (active && String(data?.status || '').toUpperCase() === 'SUSPENDED') {
          onBlockedOrDeleted('Your account has been restricted by compliance oversight.');
        }
      } catch {
        // ignore transient status poll failures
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
