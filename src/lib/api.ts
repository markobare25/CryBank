import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  runTransaction,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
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
  ReferralRecord,
  AppReview,
  AppStatsSummary,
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
  DEFAULT_APP_REVIEWS,
  computeReviewStatsSummary,
  formatReviewerInitialName,
} from './defaultReviews.ts';
import {
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  BackendUnavailableError,
  isBackendUnavailableError,
  type AuthSessionMode,
} from './httpClient.ts';
import {
  loginClientAccount,
  loginAdminAccount,
  loginAdminWithGoogle,
  registerClientAccount,
  requestPasswordReset,
  changeFirebaseAdminPassword,
  signOutFirebaseSession,
  fetchUserProfile,
  ensureAdminSeededData,
  hydrateUserDoc,
} from './authService.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_WALLETS,
  generateCustomerId,
  generateId,
  generateRef,
  round2,
  round4,
} from './platformDefaults.ts';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
  normalizeTimestamp,
  sha256Hex,
  stripUndefined,
} from './firebase.ts';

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

function requireCurrentUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required. Please sign in.');
  }
  return uid;
}

async function requireActiveUserProfile(): Promise<User> {
  const uid = requireCurrentUid();
  const profile = await fetchUserProfile(uid);
  if (!profile) {
    throw new Error('Account profile not found. Please sign in again.');
  }
  if (profile.status === 'SUSPENDED') {
    throw new Error('Your account has been restricted by compliance oversight.');
  }
  syncedUserSnapshot = profile;
  return profile;
}

async function requireAdminActor(): Promise<User> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Administrator authentication required.');
  }
  return ensureAdminSeededData(fbUser);
}

async function resolveUserDocByIdentifier(identifier: string): Promise<User | null> {
  const clean = (identifier || '').trim();
  if (!clean) return null;

  try {
    const directSnap = await getDoc(doc(db, 'users', clean));
    if (directSnap.exists()) {
      return hydrateUserDoc(directSnap.id, directSnap.data() as Record<string, unknown>);
    }
  } catch {
    // Fall through to query
  }

  try {
    const byCust = await getDocs(
      query(collection(db, 'users'), where('customerId', '==', clean), limit(1))
    );
    if (!byCust.empty) {
      const d = byCust.docs[0];
      return hydrateUserDoc(d.id, d.data() as Record<string, unknown>);
    }

    if (clean.includes('@')) {
      const byEmail = await getDocs(
        query(collection(db, 'users'), where('email', '==', clean.toLowerCase()), limit(1))
      );
      if (!byEmail.empty) {
        const d = byEmail.docs[0];
        return hydrateUserDoc(d.id, d.data() as Record<string, unknown>);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
  return null;
}

function sortByIsoDesc<T>(items: T[], getDate: (item: T) => string | undefined): T[] {
  return [...items].sort((a, b) => {
    const ta = new Date(getDate(a) || 0).getTime();
    const tb = new Date(getDate(b) || 0).getTime();
    return tb - ta;
  });
}

function hydrateDeposit(id: string, d: Record<string, unknown>): DepositRequest {
  return {
    ...(d as unknown as DepositRequest),
    id,
    createdAt: normalizeTimestamp(d.createdAt),
    updatedAt: normalizeTimestamp(d.updatedAt),
  };
}

function hydrateInvestment(id: string, d: Record<string, unknown>): Investment {
  return {
    ...(d as unknown as Investment),
    id,
    createdAt: normalizeTimestamp(d.createdAt),
  };
}

function hydrateWithdrawalMethod(id: string, d: Record<string, unknown>): WithdrawalMethod {
  return {
    ...(d as unknown as WithdrawalMethod),
    id,
    createdAt: normalizeTimestamp(d.createdAt),
  };
}

function hydrateWithdrawal(id: string, d: Record<string, unknown>): WithdrawalRequest {
  return {
    ...(d as unknown as WithdrawalRequest),
    id,
    submittedAt: normalizeTimestamp(d.submittedAt),
    processedAt: d.processedAt ? normalizeTimestamp(d.processedAt) : undefined,
  };
}

function hydrateLoan(id: string, d: Record<string, unknown>): LoanApplication {
  return {
    ...(d as unknown as LoanApplication),
    id,
    createdAt: normalizeTimestamp(d.createdAt),
    updatedAt: normalizeTimestamp(d.updatedAt),
  };
}

function hydrateRepayment(id: string, d: Record<string, unknown>): LoanRepayment {
  return {
    ...(d as unknown as LoanRepayment),
    id,
    createdAt: normalizeTimestamp(d.createdAt),
  };
}

function hydrateTransfer(id: string, d: Record<string, unknown>): InternalTransfer {
  return {
    ...(d as unknown as InternalTransfer),
    id,
    createdAt: normalizeTimestamp(d.createdAt),
  };
}

function hydrateMiningLog(id: string, d: Record<string, unknown>): MiningActivityRecord {
  return {
    ...(d as unknown as MiningActivityRecord),
    id,
    startedAt: normalizeTimestamp(d.startedAt),
    completedAt: normalizeTimestamp(d.completedAt),
  };
}

function hydrateLedger(id: string, d: Record<string, unknown>): LedgerEntry {
  return {
    ...(d as unknown as LedgerEntry),
    id,
    timestamp: normalizeTimestamp(d.timestamp),
  };
}

function hydrateNotification(id: string, d: Record<string, unknown>): NotificationItem {
  return {
    ...(d as unknown as NotificationItem),
    id,
    timestamp: normalizeTimestamp(d.timestamp),
  };
}

function hydrateSupportThread(id: string, d: Record<string, unknown>): SupportThread {
  return {
    ...(d as unknown as SupportThread),
    id,
    userId: typeof d.userId === 'string' ? d.userId : id,
    lastMessageAt: normalizeTimestamp(d.lastMessageAt),
    createdAt: normalizeTimestamp(d.createdAt),
    updatedAt: normalizeTimestamp(d.updatedAt),
  };
}

function hydrateSupportMessage(id: string, d: Record<string, unknown>): SupportMessage {
  return {
    ...(d as unknown as SupportMessage),
    id,
    createdAt: normalizeTimestamp(d.createdAt),
  };
}

function hydrateAuditLog(id: string, d: Record<string, unknown>): AuditLogItem {
  return {
    ...(d as unknown as AuditLogItem),
    id,
    timestamp: normalizeTimestamp(d.timestamp),
  };
}

function hydrateReview(id: string, d: Record<string, unknown>): AppReview {
  return {
    ...(d as unknown as AppReview),
    id,
    reviewerName: formatReviewerInitialName(String(d.reviewerName || 'Client')),
    createdAt: normalizeTimestamp(d.createdAt),
    updatedAt: normalizeTimestamp(d.updatedAt),
  };
}

async function fetchCollectionByUser<T>(
  colName: string,
  uid: string,
  hydrator: (id: string, data: Record<string, unknown>) => T,
  maxDocs = 200
): Promise<T[]> {
  try {
    const snap = await getDocs(
      query(collection(db, colName), where('userId', '==', uid), limit(maxDocs))
    );
    return snap.docs.map((d) => hydrator(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function fetchAllCollection<T>(
  colName: string,
  hydrator: (id: string, data: Record<string, unknown>) => T,
  maxDocs = 300
): Promise<T[]> {
  try {
    const snap = await getDocs(query(collection(db, colName), limit(maxDocs)));
    return snap.docs.map((d) => hydrator(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

function computeClientOverviewFromRecords(params: {
  user: User;
  deposits: DepositRequest[];
  investments: Investment[];
  withdrawals: WithdrawalRequest[];
  transfers: InternalTransfer[];
  loans: LoanApplication[];
}): ClientFinancialOverview {
  const { user, deposits, investments, withdrawals, transfers, loans } = params;
  const balance = round2(user.balance ?? 0);
  const activeInvestmentsUSD = round2(
    investments.filter((i) => i.status === 'ACTIVE').reduce((s, i) => s + i.principalAmountUSD, 0)
  );
  const completedInvestmentsUSD = round2(
    investments
      .filter((i) => i.status === 'MATURED' || i.status === 'EARLY_WITHDRAWN')
      .reduce((s, i) => s + i.principalAmountUSD, 0)
  );
  const totalInvestedUSD = round2(investments.reduce((s, i) => s + i.principalAmountUSD, 0));
  const totalEarningsUSD = round2(
    investments.reduce((s, i) => s + (i.accumulatedEarningsUSD || 0), 0)
  );
  const miningBalanceAethel = round4(user.fintechState?.aethelBalance ?? 0);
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

  const totalTransfersInUSD = round2(
    transfers
      .filter((t) => t.recipientCustomerId === user.customerId || t.recipientUserId === user.id)
      .reduce((s, t) => s + t.amountUSD, 0)
  );
  const totalTransfersOutUSD = round2(
    transfers
      .filter((t) => t.senderCustomerId === user.customerId || t.senderUserId === user.id)
      .reduce((s, t) => s + t.amountUSD, 0)
  );

  return {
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
    totalTransfersInUSD,
    totalTransfersOutUSD,
    pendingDepositsUSD,
    pendingWithdrawalsUSD,
    weeklyProjectedEarningsUSD,
    monthlyActivity: [],
    balanceHistory: [],
    investmentPerformance: [],
  };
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
    clients.reduce((sum, c) => sum + (c.financialOverview?.availableBalanceUSD ?? c.balance ?? 0), 0)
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
      clients.reduce((sum, c) => sum + (c.financialOverview?.miningBalanceAethel ?? c.fintechState?.aethelBalance ?? 0), 0)
    ),
    rejectedTransactionsCount:
      deposits.filter((d) => d.status === 'REJECTED').length +
      withdrawals.filter((w) => w.status === 'REJECTED').length +
      loans.filter((l) => l.status === 'REJECTED').length,
    ledgerReconciliationStatus: 'BALANCED',
  };
}

async function writeAuditLog(params: {
  actor: User;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
}): Promise<void> {
  const id = generateId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      id,
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      details: params.details.slice(0, 990),
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit record failure
  }
}

async function fetchClientTransfers(uid: string): Promise<InternalTransfer[]> {
  try {
    const [sentSnap, recvSnap] = await Promise.all([
      getDocs(query(collection(db, 'transfers'), where('senderUserId', '==', uid), limit(150))),
      getDocs(query(collection(db, 'transfers'), where('recipientUserId', '==', uid), limit(150))),
    ]);
    const map = new Map<string, InternalTransfer>();
    for (const d of sentSnap.docs) {
      map.set(d.id, hydrateTransfer(d.id, d.data() as Record<string, unknown>));
    }
    for (const d of recvSnap.docs) {
      map.set(d.id, hydrateTransfer(d.id, d.data() as Record<string, unknown>));
    }
    return sortByIsoDesc(Array.from(map.values()), (t) => t.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'transfers');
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
    const profile = await requireActiveUserProfile();
    const safePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof patch.fullName === 'string' && patch.fullName.trim().length >= 2) {
      safePatch.fullName = patch.fullName.trim();
    }
    if (typeof patch.country === 'string' && patch.country.trim().length >= 2) {
      safePatch.country = patch.country.trim();
    }
    if (typeof patch.twoFactorEnabled === 'boolean') {
      safePatch.twoFactorEnabled = patch.twoFactorEnabled;
    }
    try {
      await updateDoc(doc(db, 'users', profile.id), safePatch);
      const updated = (await fetchUserProfile(profile.id)) || profile;
      syncedUserSnapshot = updated;
      return { user: updated, syncedAt: updated.updatedAt || new Date().toISOString() };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.id}`);
    }
  },

  getAdminAuthStatus: async (): Promise<AdminAuthStatus> => ({
    passwordConfigured: true,
    envConfigured: true,
  }),

  setupSuperAdmin: async (payload: { email: string; password: string }) =>
    loginAdminAccount(payload),

  changeAdminPassword: async (payload: { currentPassword: string; newPassword: string }) =>
    changeFirebaseAdminPassword(payload.currentPassword, payload.newPassword),

  adminLogin: async (payload: { email: string; password: string }) =>
    loginAdminAccount(payload),

  adminLoginWithGoogle: async () => loginAdminWithGoogle(),

  getAdminMe: async (): Promise<{ user: User }> => {
    const admin = await requireAdminActor();
    adminAuthStorage.setAuthenticated(true);
    adminAuthStorage.setMode('backend');
    return { user: admin };
  },

  adminLogout: async () => {
    await signOutFirebaseSession();
  },

  logout: async () => {
    await signOutFirebaseSession();
    syncedUserSnapshot = null;
  },

  getMe: async (): Promise<{ user: User }> => {
    const uid = requireCurrentUid();
    const profile = await fetchUserProfile(uid);
    if (!profile) {
      throw new Error('Authentication required. Please sign in.');
    }
    syncedUserSnapshot = profile;
    authStorage.setMode('backend');
    return { user: profile };
  },

  updateProfile: async (updates: {
    fullName?: string;
    phone?: string;
    country?: string;
    twoFactorEnabled?: boolean;
  }) => {
    const profile = await requireActiveUserProfile();
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.fullName && updates.fullName.trim().length >= 2) {
      patch.fullName = updates.fullName.trim();
    }
    if (updates.country && updates.country.trim().length >= 2) {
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
    try {
      await updateDoc(doc(db, 'users', profile.id), patch);
      const updated = (await fetchUserProfile(profile.id)) || profile;
      syncedUserSnapshot = updated;
      return { user: updated, message: 'Profile preferences saved.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.id}`);
    }
  },

  getUserFintechStateFromCloud: async (): Promise<Partial<UserFintechState> | null> => {
    const uid = auth.currentUser?.uid;
    if (!uid) return null;
    const profile = await fetchUserProfile(uid);
    if (!profile) return null;
    syncedUserSnapshot = profile;
    return {
      sampleBalanceUSDT: profile.balance ?? 0,
      investedBalanceUSDT: profile.fintechState?.investedBalanceUSDT ?? 0,
      aethelBalance: profile.fintechState?.aethelBalance ?? 0,
      referralsCount: profile.fintechState?.referralsCount ?? 0,
    };
  },

  saveUserFintechStateToCloud: async (state: UserFintechState): Promise<void> => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const profile = await fetchUserProfile(uid);
    if (!profile || profile.status === 'SUSPENDED') return;
    const prevAethel = profile.fintechState?.aethelBalance ?? 0;
    const nextAethel = Math.max(prevAethel, round4(state.aethelBalance ?? prevAethel));
    try {
      await updateDoc(doc(db, 'users', uid), {
        fintechState: {
          ...(profile.fintechState || {}),
          sampleBalanceUSDT: profile.balance ?? 0,
          investedBalanceUSDT: state.investedBalanceUSDT ?? profile.fintechState?.investedBalanceUSDT ?? 0,
          aethelBalance: nextAethel,
          referralsCount: profile.fintechState?.referralsCount ?? state.referralsCount ?? 0,
          miningActive: Boolean(state.mining?.isMining),
          miningStartedAt: state.mining?.sessionStartedAt ?? null,
          miningPackageId: state.mining?.activePackageId || profile.fintechState?.miningPackageId || 'mp-standard',
        },
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking background sync
    }
  },

  forgotPassword: async (email: string) => requestPasswordReset(email),

  submitKyc: async () => {
    const profile = await requireActiveUserProfile();
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        fullName: profile.fullName,
        country: profile.country,
        kycStatus: 'SUBMITTED',
        isVerified: false,
        kycDetails: profile.kycDetails || {},
        updatedAt: serverTimestamp(),
      });
      const updated = (await fetchUserProfile(profile.id)) || { ...profile, kycStatus: 'SUBMITTED' as const };
      syncedUserSnapshot = updated;
      return { user: updated, message: 'Identity documentation submitted for compliance review.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.id}`);
    }
  },

  completeIdentityVerification: async (details: KycVerificationData) => {
    const profile = await requireActiveUserProfile();
    const nowIso = new Date().toISOString();
    const cleanFullName = details.fullLegalName.trim();
    const cleanCountry = details.countryOfResidence.trim();
    if (!cleanFullName || cleanFullName.length < 2) {
      throw new Error('Full legal name is required for verification.');
    }
    const kycDetails: KycVerificationData = {
      ...details,
      fullLegalName: cleanFullName,
      countryOfResidence: cleanCountry,
      verifiedAt: nowIso,
    };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.id), {
        fullName: cleanFullName,
        country: cleanCountry,
        kycStatus: 'VERIFIED',
        isVerified: true,
        kycDetails,
        updatedAt: serverTimestamp(),
      });

      const refSnap = await getDoc(doc(db, 'referrals', `ref_${profile.id}`));
      if (refSnap.exists()) {
        batch.update(doc(db, 'referrals', `ref_${profile.id}`), {
          verificationStatus: 'VERIFIED',
          verifiedAt: nowIso,
          updatedAt: nowIso,
        });
      }

      const notifId = generateId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: profile.id,
        customerId: profile.customerId,
        title: 'Identity Verification Complete',
        message: 'Congratulations! Your identity verification has been completed and your account is verified.',
        type: 'SECURITY',
        read: false,
        timestamp: nowIso,
      });

      await batch.commit();
      const updated = (await fetchUserProfile(profile.id)) || {
        ...profile,
        fullName: cleanFullName,
        country: cleanCountry,
        kycStatus: 'VERIFIED' as const,
        isVerified: true,
        kycDetails,
      };
      syncedUserSnapshot = updated;
      return { user: updated, message: 'Congratulations! You have been fully verified.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.id}`);
    }
  },

  // --- Client Wallets & Deposits ---
  getWallets: async (): Promise<{ wallets: CryptoWallet[] }> => {
    requireCurrentUid();
    const list = await fetchAllCollection<CryptoWallet>(
      'wallets',
      (id, d) => ({ ...(d as unknown as CryptoWallet), id })
    );
    const active = list.filter((w) => w.isActive !== false);
    return { wallets: active.length > 0 ? active : DEFAULT_WALLETS };
  },

  getDeposits: async (): Promise<{ deposits: DepositRequest[] }> => {
    const uid = requireCurrentUid();
    const list = await fetchCollectionByUser('deposits', uid, hydrateDeposit);
    return { deposits: sortByIsoDesc(list, (d) => d.createdAt) };
  },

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
    const profile = await requireActiveUserProfile();
    const amountUSD = round2(payload.intendedAmountUSD);
    if (!Number.isFinite(amountUSD) || amountUSD <= 0) {
      throw new Error('Deposit amount must be greater than zero.');
    }

    const nowIso = new Date().toISOString();
    const id = generateId('dep');
    const referenceNumber = generateRef('DEP');
    const cleanTx = payload.txHash?.trim() || undefined;
    const depositDoc = stripUndefined({
      id,
      referenceNumber,
      userId: profile.id,
      customerId: profile.customerId,
      userEmail: profile.email,
      method: payload.method || 'CRYPTO',
      currency: payload.currency as DepositRequest['currency'],
      network: payload.network,
      walletAddress: payload.walletAddress,
      intendedAmountUSD: amountUSD,
      cryptoAmount: payload.cryptoAmount?.trim() || undefined,
      txHash: cleanTx,
      proofFileName: payload.proofFileName?.trim() || undefined,
      proofNote: payload.proofNote?.trim() || undefined,
      purpose: payload.purpose || 'GENERAL',
      loanId: payload.loanId || undefined,
      loanReferenceNumber: payload.loanReferenceNumber || undefined,
      status: cleanTx ? 'PENDING_CONFIRMATION' : 'AWAITING_PAYMENT',
      confirmations: 0,
      requiredConfirmations: 3,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    try {
      await setDoc(doc(db, 'deposits', id), depositDoc);
      const deposit = hydrateDeposit(id, depositDoc as Record<string, unknown>);
      return {
        deposit,
        message:
          deposit.purpose === 'LOAN_COLLATERAL'
            ? 'Collateral deposit recorded — Awaiting Payment verification.'
            : 'Deposit recorded. Awaiting verification.',
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `deposits/${id}`);
    }
  },

  updateDepositTxHash: async (
    id: string,
    txHash: string,
    proofFileName?: string,
    proofNote?: string
  ) => {
    const profile = await requireActiveUserProfile();
    const cleanTx = txHash.trim();
    if (!cleanTx) {
      throw new Error('Transaction hash is required.');
    }
    const nowIso = new Date().toISOString();
    const ref = doc(db, 'deposits', id);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists() || snap.data()?.userId !== profile.id) {
        throw new Error('Deposit request not found.');
      }
      const patch = stripUndefined({
        txHash: cleanTx,
        proofFileName: proofFileName?.trim() || undefined,
        proofNote: proofNote?.trim() || undefined,
        status: 'UNDER_REVIEW',
        updatedAt: nowIso,
      });
      await updateDoc(ref, patch);
      const updated = hydrateDeposit(id, { ...(snap.data() as Record<string, unknown>), ...patch });
      return { deposit: updated, message: 'Settlement proof submitted. Verification queue active.' };
    } catch (err) {
      if (err instanceof Error && err.message === 'Deposit request not found.') throw err;
      handleFirestoreError(err, OperationType.UPDATE, `deposits/${id}`);
    }
  },

  // --- Client Investments ---
  getInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> => {
    requireCurrentUid();
    const plans = await fetchAllCollection<InvestmentPlan>(
      'investmentPlans',
      (id, d) => ({ ...(d as unknown as InvestmentPlan), id })
    );
    const active = plans.filter((p) => p.status !== 'SUSPENDED');
    return { plans: active.length > 0 ? active : DEFAULT_INVESTMENT_PLANS };
  },

  getInvestments: async (): Promise<{ investments: Investment[] }> => {
    const uid = requireCurrentUid();
    const list = await fetchCollectionByUser('investments', uid, hydrateInvestment);
    return { investments: sortByIsoDesc(list, (i) => i.createdAt) };
  },

  activateInvestment: async (payload: {
    principalAmountUSD: number;
    termsAccepted: boolean;
    planId?: string;
    durationWeeks?: number;
  }) => {
    const profile = await requireActiveUserProfile();
    if (!payload.termsAccepted) {
      throw new Error('You must accept the investment terms.');
    }
    const principal = round2(payload.principalAmountUSD);
    if (!Number.isFinite(principal) || principal <= 0) {
      throw new Error('Investment principal must be greater than zero.');
    }

    const { plans } = await api.getInvestmentPlans();
    const plan = plans.find((p) => p.id === payload.planId) || plans[0] || DEFAULT_INVESTMENT_PLANS[0];
    if (principal < plan.minInvestmentUSD) {
      throw new Error(`Minimum allocation for ${plan.name} is $${plan.minInvestmentUSD.toLocaleString()} USD.`);
    }
    if (principal > plan.maxInvestmentUSD) {
      throw new Error(`Maximum allocation for ${plan.name} is $${plan.maxInvestmentUSD.toLocaleString()} USD.`);
    }

    const weeks = payload.durationWeeks || plan.durationOptionsWeeks[0] || 12;
    const nowMs = Date.now();
    const startIso = new Date(nowMs).toISOString();
    const maturityIso = new Date(nowMs + weeks * 7 * 86400 * 1000).toISOString();
    const nextAccrualIso = new Date(nowMs + 7 * 86400 * 1000).toISOString();

    const invId = generateId('inv');
    const ledgerId = generateId('led');
    const notifId = generateId('notif');

    try {
      const investment = await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', profile.id);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error('Account not found.');
        const currentBal = round2(Number(userSnap.data()?.balance || 0));
        if (principal > currentBal) {
          throw new Error('Insufficient available balance.');
        }
        const nextBalance = round2(currentBal - principal);

        const invDoc = {
          id: invId,
          userId: profile.id,
          customerId: profile.customerId,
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

        tx.update(userRef, {
          balance: nextBalance,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'investments', invId), invDoc);
        tx.set(doc(db, 'ledger', ledgerId), {
          id: ledgerId,
          userId: profile.id,
          customerId: profile.customerId,
          type: 'INVESTMENT_COMMITTED',
          amountUSD: -principal,
          referenceId: invId,
          description: `Activated ${plan.name} (${weeks} weeks)`,
          balanceAfterUSD: nextBalance,
          timestamp: startIso,
        });
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: profile.id,
          customerId: profile.customerId,
          title: 'Investment Activated',
          message: `Allocated $${principal.toLocaleString()} USD to ${plan.name} (${weeks} weeks).`,
          type: 'INVESTMENT',
          read: false,
          timestamp: startIso,
        });

        const refRef = doc(db, 'referrals', `ref_${profile.id}`);
        const refSnap = await tx.get(refRef);
        if (refSnap.exists()) {
          const prevInvested = Number(refSnap.data()?.totalInvestedUSD || 0);
          tx.update(refRef, {
            investmentStatus: 'ACTIVE',
            totalInvestedUSD: round2(prevInvested + principal),
            updatedAt: startIso,
          });
        }

        return hydrateInvestment(invId, invDoc);
      });

      return {
        investment,
        message: `Investment of $${investment.principalAmountUSD.toLocaleString()} USD activated successfully.`,
      };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('Insufficient') || err.message.includes('Minimum') || err.message.includes('Maximum'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, `investments/${invId}`);
    }
  },

  withdrawInvestment: async (investmentId: string, mode: 'MATURED' | 'EARLY') => {
    const profile = await requireActiveUserProfile();
    const nowIso = new Date().toISOString();
    const ledgerId = generateId('led');

    try {
      const result = await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', profile.id);
        const invRef = doc(db, 'investments', investmentId);
        const [userSnap, invSnap] = await Promise.all([tx.get(userRef), tx.get(invRef)]);

        if (!invSnap.exists() || invSnap.data()?.userId !== profile.id) {
          throw new Error('Active investment not found.');
        }
        const invData = hydrateInvestment(invSnap.id, invSnap.data() as Record<string, unknown>);
        if (invData.status !== 'ACTIVE') {
          throw new Error('This investment has already been settled.');
        }
        if (mode === 'MATURED' && new Date(invData.maturityDate).getTime() > Date.now()) {
          throw new Error('Investment has not reached maturity date yet.');
        }
        if (mode === 'EARLY' && invData.earlyWithdrawalAllowed === false) {
          throw new Error('Early withdrawal is not permitted for this investment plan.');
        }

        const penaltyPct = mode === 'EARLY' ? invData.earlyWithdrawalPenaltyPercent || 10 : 0;
        const penaltyUSD = round2((invData.principalAmountUSD * penaltyPct) / 100);
        const releasedUSD = round2(
          Math.max(0, invData.principalAmountUSD + (invData.accumulatedEarningsUSD || 0) - penaltyUSD)
        );
        const currentBal = round2(Number(userSnap.data()?.balance || 0));
        const nextBalance = round2(currentBal + releasedUSD);
        const nextStatus = mode === 'EARLY' ? 'EARLY_WITHDRAWN' : 'MATURED';

        tx.update(invRef, {
          status: nextStatus,
          closedAt: nowIso,
        });
        tx.update(userRef, {
          balance: nextBalance,
          lastSettlementId: investmentId,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'ledger', ledgerId), {
          id: ledgerId,
          userId: profile.id,
          customerId: profile.customerId,
          type: mode === 'EARLY' ? 'INVESTMENT_EARLY_EXIT' : 'INVESTMENT_PRINCIPAL_RELEASE',
          amountUSD: releasedUSD,
          referenceId: investmentId,
          description: `Released investment ${invData.planName || investmentId}`,
          balanceAfterUSD: nextBalance,
          timestamp: nowIso,
        });

        return {
          investment: { ...invData, status: nextStatus as Investment['status'], closedAt: nowIso },
          releasedUSD,
          penaltyUSD,
        };
      });

      return {
        ...result,
        message: `Released $${result.releasedUSD.toLocaleString()} USD to your available balance.`,
      };
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('not found') ||
          err.message.includes('already') ||
          err.message.includes('maturity') ||
          err.message.includes('Early withdrawal'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `investments/${investmentId}`);
    }
  },

  // --- Client Withdrawals ---
  getWithdrawalMethods: async (): Promise<{ methods: WithdrawalMethod[] }> => {
    const uid = requireCurrentUid();
    const methods = await fetchCollectionByUser('withdrawalMethods', uid, hydrateWithdrawalMethod);
    return { methods: sortByIsoDesc(methods, (m) => m.createdAt) };
  },

  saveWithdrawalMethod: async (payload: {
    label: string;
    type?: 'CRYPTO';
    currency: WithdrawalMethod['currency'];
    network: string;
    destinationAddress: string;
    isDefault?: boolean;
  }) => {
    const profile = await requireActiveUserProfile();
    const id = generateId('wm');
    const nowIso = new Date().toISOString();
    const docPayload = {
      id,
      userId: profile.id,
      customerId: profile.customerId,
      label: payload.label.trim(),
      type: 'CRYPTO' as const,
      currency: payload.currency,
      network: payload.network.trim(),
      destinationAddress: payload.destinationAddress.trim(),
      isDefault: Boolean(payload.isDefault),
      createdAt: nowIso,
    };
    try {
      await setDoc(doc(db, 'withdrawalMethods', id), docPayload);
      return {
        method: hydrateWithdrawalMethod(id, docPayload),
        message: 'Beneficiary withdrawal method saved.',
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `withdrawalMethods/${id}`);
    }
  },

  deleteWithdrawalMethod: async (id: string) => {
    requireCurrentUid();
    try {
      await deleteDoc(doc(db, 'withdrawalMethods', id));
      return { success: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `withdrawalMethods/${id}`);
    }
  },

  getWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    const uid = requireCurrentUid();
    const list = await fetchCollectionByUser('withdrawals', uid, hydrateWithdrawal);
    return { withdrawals: sortByIsoDesc(list, (w) => w.submittedAt) };
  },

  submitWithdrawal: async (payload: {
    currency: string;
    network: string;
    destinationAddress: string;
    beneficiaryLabel?: string;
    amountUSD: number;
  }) => {
    const profile = await requireActiveUserProfile();
    const amountUSD = round2(payload.amountUSD);
    if (!Number.isFinite(amountUSD) || amountUSD <= 0) {
      throw new Error('Withdrawal amount must be greater than zero.');
    }

    const { settings } = await api.getSettings();
    const minW = settings.minWithdrawalUSD ?? DEFAULT_PLATFORM_SETTINGS.minWithdrawalUSD;
    if (amountUSD < minW) {
      throw new Error(`Minimum withdrawal amount is $${minW.toLocaleString()} USD.`);
    }

    const feeRate = settings.withdrawalFeePercentage ?? 0.01;
    const feeUSD = round2(amountUSD * feeRate);
    const netAmountUSD = round2(Math.max(0, amountUSD - feeUSD));
    const nowIso = new Date().toISOString();
    const id = generateId('wth');
    const referenceNumber = generateRef('WTH');
    const ledgerId = generateId('led');
    const notifId = generateId('notif');

    try {
      const withdrawal = await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', profile.id);
        const userSnap = await tx.get(userRef);
        const currentBal = round2(Number(userSnap.data()?.balance || 0));
        if (amountUSD > currentBal) {
          throw new Error('Insufficient available balance for withdrawal.');
        }
        const nextBalance = round2(currentBal - amountUSD);

        const wDoc = stripUndefined({
          id,
          referenceNumber,
          userId: profile.id,
          customerId: profile.customerId,
          userEmail: profile.email,
          currency: payload.currency as WithdrawalRequest['currency'],
          network: payload.network.trim(),
          destinationAddress: payload.destinationAddress.trim(),
          beneficiaryLabel: payload.beneficiaryLabel?.trim() || undefined,
          amountUSD,
          feeUSD,
          netAmountUSD,
          status: 'PENDING_REVIEW',
          submittedAt: nowIso,
        });

        tx.update(userRef, {
          balance: nextBalance,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'withdrawals', id), wDoc);
        tx.set(doc(db, 'ledger', ledgerId), {
          id: ledgerId,
          userId: profile.id,
          customerId: profile.customerId,
          type: 'WITHDRAWAL_LOCK',
          amountUSD: -amountUSD,
          referenceId: referenceNumber,
          description: `Withdrawal request (${payload.currency} ${payload.network})`,
          balanceAfterUSD: nextBalance,
          timestamp: nowIso,
        });
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: profile.id,
          customerId: profile.customerId,
          title: 'Withdrawal Submitted',
          message: `Withdrawal ${referenceNumber} for $${amountUSD.toLocaleString()} USD is pending compliance review.`,
          type: 'WITHDRAWAL',
          read: false,
          timestamp: nowIso,
        });

        return hydrateWithdrawal(id, wDoc as Record<string, unknown>);
      });

      return { withdrawal, message: 'Withdrawal request submitted for review.' };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('Insufficient') || err.message.includes('Minimum'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.CREATE, `withdrawals/${id}`);
    }
  },

  // --- Client Loans ---
  getLoanOffers: async (): Promise<{ offers: LoanOffer[] }> => {
    requireCurrentUid();
    const offers = await fetchAllCollection<LoanOffer>(
      'loanOffers',
      (id, d) => ({ ...(d as unknown as LoanOffer), id })
    );
    const active = offers.filter((o) => o.status !== 'SUSPENDED');
    return { offers: active.length > 0 ? active : DEFAULT_LOAN_OFFERS };
  },

  getLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    const uid = requireCurrentUid();
    const [loans, repayments] = await Promise.all([
      fetchCollectionByUser('loans', uid, hydrateLoan),
      fetchCollectionByUser('loanRepayments', uid, hydrateRepayment),
    ]);
    return {
      loans: sortByIsoDesc(loans, (l) => l.createdAt),
      repayments: sortByIsoDesc(repayments, (r) => r.createdAt),
    };
  },

  assessLoanLimit: async (offerId?: string): Promise<{ assessment: LoanLimitAssessment }> => {
    const profile = await requireActiveUserProfile();
    const [{ offers }, { investments }, { deposits }, { loans, repayments }, { ledger }] = await Promise.all([
      api.getLoanOffers(),
      api.getInvestments(),
      api.getDeposits(),
      api.getLoans(),
      api.getLedger(),
    ]);
    const offer = offers.find((o) => o.id === offerId) || offers[0] || DEFAULT_LOAN_OFFERS[0];
    const balance = round2(profile.balance ?? 0);
    const activeInvestmentsUSD = round2(
      investments.filter((i) => i.status === 'ACTIVE').reduce((s, i) => s + i.principalAmountUSD, 0)
    );
    const totalDepositsUSD = round2(
      deposits.filter((d) => d.status === 'CONFIRMED').reduce((s, d) => s + d.intendedAmountUSD, 0)
    );
    const totalRepaidUSD = round2(repayments.reduce((s, r) => s + r.amountUSD, 0));
    const outstandingLoanBalanceUSD = round2(
      loans
        .filter((l) => l.status === 'ACTIVE' || l.status === 'DISBURSED')
        .reduce((s, l) => s + l.outstandingBalanceUSD, 0)
    );
    const completedTx = ledger.length;
    const completedVolumeUSD = round2(ledger.reduce((s, l) => s + Math.abs(l.amountUSD || 0), 0));
    const kycOk = !offer.requiresKycVerified || isUserVerified(profile);
    const requiredTransactions = offer.minRequiredTransactions || 0;
    const requiredVolumeUSD = offer.minTransactionVolumeUSD || 0;
    const hasRequiredHistory =
      completedTx >= requiredTransactions && completedVolumeUSD >= requiredVolumeUSD;

    const capitalStandingBonusUSD = round2((balance + activeInvestmentsUSD + totalDepositsUSD) * 0.85);
    const activityBonusUSD = round2(Math.min(25000, completedTx * 500));
    const repaymentBonusUSD = round2(totalRepaidUSD * 0.5);
    const kycBonusUSD = isUserVerified(profile) ? 2500 : 0;
    const existingDebtDeductionUSD = outstandingLoanBalanceUSD;

    const rawLimit =
      offer.minLoanUSD +
      capitalStandingBonusUSD +
      activityBonusUSD +
      repaymentBonusUSD +
      kycBonusUSD -
      existingDebtDeductionUSD;
    const assessedLimitUSD = Math.min(offer.maxLoanUSD, Math.max(offer.minLoanUSD, round2(rawLimit)));

    const factors: string[] = [];
    if (!kycOk) factors.push('Identity verification (KYC) required before credit approval');
    if (!hasRequiredHistory) {
      factors.push(`Requires at least ${requiredTransactions} completed account transactions`);
    }
    if (factors.length === 0) factors.push('Eligible for institutional credit underwriting review');

    return {
      assessment: {
        assessedLimitUSD,
        minLoanUSD: offer.minLoanUSD,
        maxLoanUSD: offer.maxLoanUSD,
        eligibleForDirectBorrow: kycOk && hasRequiredHistory,
        hasRequiredHistory,
        kycOk,
        completedTransactions: completedTx,
        requiredTransactions,
        completedVolumeUSD,
        requiredVolumeUSD,
        accountAgeDays: Math.max(
          1,
          Math.floor((Date.now() - new Date(profile.createdAt).getTime()) / 86400000)
        ),
        availableBalanceUSD: balance,
        activeInvestmentsUSD,
        totalDepositsUSD,
        totalRepaidUSD,
        outstandingLoanBalanceUSD,
        breakdown: {
          baseLimitUSD: offer.minLoanUSD,
          activityBonusUSD,
          capitalStandingBonusUSD,
          repaymentBonusUSD,
          kycBonusUSD,
          existingDebtDeductionUSD,
        },
        factors,
        assessedAt: new Date().toISOString(),
      },
    };
  },

  applyForLoan: async (payload: {
    offerId?: string;
    principalAmountUSD: number;
    durationMonths: number;
    purpose: string;
    proceedWithCollateralArrangement?: boolean;
  }) => {
    const profile = await requireActiveUserProfile();
    const { offers } = await api.getLoanOffers();
    const offer = offers.find((o) => o.id === payload.offerId) || offers[0] || DEFAULT_LOAN_OFFERS[0];
    const principal = round2(payload.principalAmountUSD);
    if (!Number.isFinite(principal) || principal < offer.minLoanUSD || principal > offer.maxLoanUSD) {
      throw new Error(
        `Loan amount must be between $${offer.minLoanUSD.toLocaleString()} and $${offer.maxLoanUSD.toLocaleString()} USD.`
      );
    }
    const cleanPurpose = payload.purpose.trim();
    if (cleanPurpose.length < 2) {
      throw new Error('Please describe the purpose of this loan application.');
    }

    const quote = calculateLoanQuote(
      principal,
      payload.durationMonths,
      offer.monthlyInterestRatePercent,
      offer.repaymentFrequency
    );
    const col = calculateRequiredCollateral(principal, offer);
    const nowIso = new Date().toISOString();
    const id = generateId('loan');
    const referenceNumber = generateRef('LN');

    const loanDoc = {
      id,
      referenceNumber,
      userId: profile.id,
      customerId: profile.customerId,
      userEmail: profile.email,
      offerId: offer.id,
      offerName: offer.name,
      principalAmountUSD: principal,
      durationMonths: payload.durationMonths,
      monthlyInterestRatePercent: offer.monthlyInterestRatePercent,
      repaymentFrequency: offer.repaymentFrequency,
      monthlyRepaymentUSD: quote.monthlyRepaymentUSD,
      totalInterestPayableUSD: quote.totalInterestPayableUSD,
      totalRepaymentUSD: quote.totalRepaymentUSD,
      outstandingBalanceUSD: quote.totalRepaymentUSD,
      totalPaidUSD: 0,
      purpose: cleanPurpose,
      collateralRequired: col.collateralRequired,
      collateralPercent: col.collateralPercent,
      collateralRequiredUSD: col.collateralRequiredUSD,
      collateralStatus: col.collateralRequired ? ('AWAITING_PAYMENT' as const) : ('NOT_REQUIRED' as const),
      collateralArrangementAccepted: payload.proceedWithCollateralArrangement === true,
      status: 'PENDING' as const,
      schedule: quote.schedule,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'loans', id), loanDoc);
      const loan = hydrateLoan(id, loanDoc as Record<string, unknown>);
      return { loan, message: `Loan application ${referenceNumber} submitted for review.` };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `loans/${id}`);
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
    const profile = await requireActiveUserProfile();
    const nowIso = new Date().toISOString();

    try {
      const updatedLoan = await runTransaction(db, async (tx) => {
        const loanRef = doc(db, 'loans', loanId);
        const userRef = doc(db, 'users', profile.id);
        const [loanSnap, userSnap] = await Promise.all([tx.get(loanRef), tx.get(userRef)]);

        if (!loanSnap.exists() || loanSnap.data()?.userId !== profile.id) {
          throw new Error('Loan application not found.');
        }
        const loanData = hydrateLoan(loanSnap.id, loanSnap.data() as Record<string, unknown>);
        const requiredUSD = round2(loanData.collateralRequiredUSD || 0);

        let walletAddress: string | undefined;
        if (payload.method === 'CRYPTO_ESCROW') {
          const { wallets } = await api.getWallets();
          const chosen =
            wallets.find((w) => w.id === payload.walletId) ||
            wallets.find((w) => w.currency === payload.asset) ||
            wallets[0];
          walletAddress = chosen?.address;
        }

        if (payload.method === 'BALANCE_PLEDGE') {
          const currentBal = round2(Number(userSnap.data()?.balance || 0));
          if (requiredUSD <= 0 || currentBal < requiredUSD) {
            throw new Error(
              `Insufficient available balance to pledge $${requiredUSD.toLocaleString()} USD collateral.`
            );
          }
          const nextBal = round2(currentBal - requiredUSD);
          const ledgerId = generateId('led');
          tx.update(userRef, {
            balance: nextBal,
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'ledger', ledgerId), {
            id: ledgerId,
            userId: profile.id,
            customerId: profile.customerId,
            type: 'LOAN_COLLATERAL_LOCK',
            amountUSD: -requiredUSD,
            referenceId: loanData.referenceNumber,
            description: `Locked collateral for loan ${loanData.referenceNumber}`,
            balanceAfterUSD: nextBal,
            timestamp: nowIso,
          });
        }

        const patch = stripUndefined({
          collateralMethod: payload.method,
          collateralAsset: payload.asset || (payload.method === 'BALANCE_PLEDGE' ? 'USD_BALANCE' : 'USDT'),
          collateralNetwork: payload.network || undefined,
          collateralWalletAddress: walletAddress,
          collateralTxHash: payload.txHash?.trim() || undefined,
          collateralProofNote: payload.proofNote?.trim() || undefined,
          collateralStatus: 'PENDING_VERIFICATION',
          collateralBalanceLocked: payload.method === 'BALANCE_PLEDGE',
          collateralSubmittedAt: nowIso,
          updatedAt: nowIso,
        });

        tx.update(loanRef, patch);
        return hydrateLoan(loanId, { ...(loanSnap.data() as Record<string, unknown>), ...patch });
      });

      return {
        loan: updatedLoan,
        message: 'Collateral submission recorded and queued for administrator verification.',
      };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('Insufficient'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `loans/${loanId}`);
    }
  },

  respondLoanInfo: async (loanId: string, response: string) => {
    const profile = await requireActiveUserProfile();
    const clean = response.trim();
    if (!clean) throw new Error('Response message is required.');
    const nowIso = new Date().toISOString();
    const ref = doc(db, 'loans', loanId);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists() || snap.data()?.userId !== profile.id) {
        throw new Error('Loan application not found.');
      }
      const patch = {
        clientInfoResponse: clean,
        status: 'PENDING',
        updatedAt: nowIso,
      };
      await updateDoc(ref, patch);
      return {
        loan: hydrateLoan(loanId, { ...(snap.data() as Record<string, unknown>), ...patch }),
        message: 'Additional details submitted to underwriting.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `loans/${loanId}`);
    }
  },

  repayLoan: async (loanId: string, amountUSD: number, note?: string) => {
    const profile = await requireActiveUserProfile();
    const payAmount = round2(amountUSD);
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      throw new Error('Repayment amount must be greater than zero.');
    }

    const nowIso = new Date().toISOString();
    const repaymentId = generateId('rep');
    const ledgerId = generateId('led');
    const referenceNumber = generateRef('REP');

    try {
      const result = await runTransaction(db, async (tx) => {
        const loanRef = doc(db, 'loans', loanId);
        const userRef = doc(db, 'users', profile.id);
        const [loanSnap, userSnap] = await Promise.all([tx.get(loanRef), tx.get(userRef)]);

        if (!loanSnap.exists() || loanSnap.data()?.userId !== profile.id) {
          throw new Error('Loan application not found.');
        }
        const loanData = hydrateLoan(loanSnap.id, loanSnap.data() as Record<string, unknown>);
        if (loanData.status !== 'ACTIVE' && loanData.status !== 'DISBURSED') {
          throw new Error('Only active or disbursed loans can be repaid.');
        }

        const effectivePay = round2(Math.min(payAmount, loanData.outstandingBalanceUSD));
        const currentBal = round2(Number(userSnap.data()?.balance || 0));
        if (effectivePay <= 0 || effectivePay > currentBal) {
          throw new Error('Insufficient available balance for loan repayment.');
        }

        const nextBalance = round2(currentBal - effectivePay);
        const nextOutstanding = round2(Math.max(0, loanData.outstandingBalanceUSD - effectivePay));
        const nextTotalPaid = round2((loanData.totalPaidUSD || 0) + effectivePay);
        const nextStatus = nextOutstanding <= 0.01 ? 'REPAID' : loanData.status;

        const interestRatio =
          loanData.totalRepaymentUSD > 0
            ? loanData.totalInterestPayableUSD / loanData.totalRepaymentUSD
            : 0;
        const interestPaidUSD = round2(effectivePay * interestRatio);
        const principalPaidUSD = round2(effectivePay - interestPaidUSD);

        const loanPatch = stripUndefined({
          outstandingBalanceUSD: nextOutstanding,
          totalPaidUSD: nextTotalPaid,
          status: nextStatus,
          repaidAt: nextStatus === 'REPAID' ? nowIso : undefined,
          updatedAt: nowIso,
        });

        const repaymentDoc = stripUndefined({
          id: repaymentId,
          loanId,
          userId: profile.id,
          customerId: profile.customerId,
          amountUSD: effectivePay,
          principalPaidUSD,
          interestPaidUSD,
          remainingBalanceAfterUSD: nextOutstanding,
          referenceNumber,
          note: note?.trim() || undefined,
          createdAt: nowIso,
        });

        tx.update(userRef, {
          balance: nextBalance,
          updatedAt: serverTimestamp(),
        });
        tx.update(loanRef, loanPatch);
        tx.set(doc(db, 'loanRepayments', repaymentId), repaymentDoc);
        tx.set(doc(db, 'ledger', ledgerId), {
          id: ledgerId,
          userId: profile.id,
          customerId: profile.customerId,
          type: 'LOAN_REPAYMENT',
          amountUSD: -effectivePay,
          referenceId: referenceNumber,
          description: `Loan repayment (${loanData.referenceNumber})`,
          balanceAfterUSD: nextBalance,
          timestamp: nowIso,
        });

        return {
          loan: hydrateLoan(loanId, { ...(loanSnap.data() as Record<string, unknown>), ...loanPatch }),
          repayment: hydrateRepayment(repaymentId, repaymentDoc as Record<string, unknown>),
        };
      });

      return {
        ...result,
        message: `Repayment of $${result.repayment.amountUSD.toLocaleString()} USD processed.`,
      };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('Insufficient') || err.message.includes('active'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `loans/${loanId}`);
    }
  },

  // --- Client Transfers ---
  lookupTransferRecipient: async (
    identifier: string
  ): Promise<{ recipient: TransferRecipientPreview }> => {
    const profile = await requireActiveUserProfile();
    const raw = identifier.trim();
    if (!raw) {
      throw new Error('Enter recipient email address or Account ID.');
    }

    const lookupKey = raw.includes('@')
      ? `email_${await sha256Hex(raw.toLowerCase())}`
      : raw.toUpperCase();

    try {
      const snap = await getDoc(doc(db, 'accountDirectory', lookupKey));
      if (!snap.exists()) {
        throw new Error('No registered HSBC Capital client account found matching that identifier.');
      }
      const d = snap.data();
      if (d.userId === profile.id || d.customerId === profile.customerId) {
        throw new Error('You cannot transfer funds to your own account.');
      }
      return {
        recipient: {
          customerId: String(d.customerId),
          displayName: String(d.displayName),
          email: String(d.emailLower || ''),
          status: d.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        },
      };
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('No registered') || err.message.includes('own account'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.GET, `accountDirectory/${lookupKey}`);
    }
  },

  getTransfers: async (): Promise<{ transfers: InternalTransfer[] }> => {
    const uid = requireCurrentUid();
    const transfers = await fetchClientTransfers(uid);
    return { transfers };
  },

  executeTransfer: async (payload: {
    recipientIdentifier: string;
    amountUSD: number;
    note?: string;
    idempotencyKey?: string;
  }) => {
    const profile = await requireActiveUserProfile();
    const raw = payload.recipientIdentifier.trim();
    const amountUSD = round2(payload.amountUSD);
    if (!raw) throw new Error('Recipient identifier is required.');
    if (!Number.isFinite(amountUSD) || amountUSD <= 0) {
      throw new Error('Transfer amount must be greater than zero.');
    }

    const lookupKey = raw.includes('@')
      ? `email_${await sha256Hex(raw.toLowerCase())}`
      : raw.toUpperCase();
    const dirSnap = await getDoc(doc(db, 'accountDirectory', lookupKey));
    if (!dirSnap.exists()) {
      throw new Error('Recipient account not found.');
    }
    const recipientDir = dirSnap.data();
    const recipientUid = String(recipientDir.userId || '');
    if (!recipientUid || recipientUid === profile.id) {
      throw new Error('Invalid recipient account.');
    }
    if (recipientDir.status === 'SUSPENDED') {
      throw new Error('Recipient account is currently restricted.');
    }

    const transferId = generateId('trf');
    const referenceNumber = generateRef('TRF');
    const nowIso = new Date().toISOString();
    const senderLedgerId = generateId('led');
    const recipientLedgerId = generateId('led');

    try {
      const transfer = await runTransaction(db, async (tx) => {
        const senderRef = doc(db, 'users', profile.id);
        const recipientRef = doc(db, 'users', recipientUid);
        const [senderSnap, recipientSnap] = await Promise.all([tx.get(senderRef), tx.get(recipientRef)]);

        if (!senderSnap.exists()) throw new Error('Sender account not found.');
        if (!recipientSnap.exists()) throw new Error('Recipient account not found.');

        const senderBal = round2(Number(senderSnap.data()?.balance || 0));
        if (amountUSD > senderBal) {
          throw new Error('Insufficient available balance for transfer.');
        }
        const recipientBal = round2(Number(recipientSnap.data()?.balance || 0));
        const nextSenderBal = round2(senderBal - amountUSD);
        const nextRecipientBal = round2(recipientBal + amountUSD);

        const trfDoc = stripUndefined({
          id: transferId,
          referenceNumber,
          senderUserId: profile.id,
          senderCustomerId: profile.customerId,
          senderName: profile.fullName,
          senderEmail: profile.email,
          recipientUserId: recipientUid,
          recipientCustomerId: String(recipientDir.customerId),
          recipientName: String(recipientDir.displayName),
          recipientEmail: String(recipientDir.emailLower || ''),
          amountUSD,
          feeUSD: 0,
          note: payload.note?.trim() || undefined,
          idempotencyKey: payload.idempotencyKey || transferId,
          status: 'COMPLETED',
          createdAt: nowIso,
        });

        tx.set(doc(db, 'transfers', transferId), trfDoc);
        tx.update(senderRef, {
          balance: nextSenderBal,
          updatedAt: serverTimestamp(),
        });
        tx.update(recipientRef, {
          balance: nextRecipientBal,
          lastSettlementId: transferId,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'ledger', senderLedgerId), {
          id: senderLedgerId,
          userId: profile.id,
          customerId: profile.customerId,
          type: 'TRANSFER_OUT',
          amountUSD: -amountUSD,
          referenceId: transferId,
          description: `Transfer to ${trfDoc.recipientName} (${trfDoc.recipientCustomerId})`,
          balanceAfterUSD: nextSenderBal,
          timestamp: nowIso,
        });
        tx.set(doc(db, 'ledger', recipientLedgerId), {
          id: recipientLedgerId,
          userId: recipientUid,
          customerId: trfDoc.recipientCustomerId,
          type: 'TRANSFER_IN',
          amountUSD,
          referenceId: transferId,
          description: `Transfer from ${profile.fullName} (${profile.customerId})`,
          balanceAfterUSD: nextRecipientBal,
          timestamp: nowIso,
        });

        return hydrateTransfer(transferId, trfDoc as Record<string, unknown>);
      });

      return {
        transfer,
        message: `Transferred $${transfer.amountUSD.toLocaleString()} USD to ${transfer.recipientName} (${transfer.referenceNumber}).`,
      };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('Insufficient') || err.message.includes('Recipient'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.CREATE, `transfers/${transferId}`);
    }
  },

  // --- Client Mining ---
  getMiningState: async (): Promise<{ mining: PersistentMiningStatus }> => {
    const profile = await requireActiveUserProfile();
    const prev = profile.fintechState;
    const nowMs = Date.now();
    const last = prev?.miningLastCheckpointAt || prev?.miningStartedAt || nowMs;
    const elapsedSec = prev?.miningActive ? Math.max(0, Math.min(86400, (nowMs - last) / 1000)) : 0;
    const accrued = round4((prev?.aethelBalance ?? 0) + elapsedSec * AETHEL_PER_SECOND);
    return {
      mining: {
        aethelBalance: accrued,
        miningActive: Boolean(prev?.miningActive),
        miningStartedAt: prev?.miningStartedAt ?? null,
        miningLastCheckpointAt: prev?.miningLastCheckpointAt ?? null,
        miningPackageId: prev?.miningPackageId || 'mp-standard',
        hashRateTH: BASE_HASH_RATE_TH,
        ratePerSecond: AETHEL_PER_SECOND,
        referralsCount: prev?.referralsCount ?? 0,
        serverNowMs: nowMs,
      },
    };
  },

  startMining: async (packageId?: string): Promise<{ mining: PersistentMiningStatus }> => {
    const profile = await requireActiveUserProfile();
    const nowMs = Date.now();
    const prev = profile.fintechState;
    const nextPkg = packageId || prev?.miningPackageId || 'mp-standard';
    const nextFintechState = {
      ...(prev || {}),
      aethelBalance: prev?.aethelBalance ?? 0,
      miningActive: true,
      miningStartedAt: nowMs,
      miningLastCheckpointAt: nowMs,
      miningPackageId: nextPkg,
    };
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        fintechState: nextFintechState,
        updatedAt: serverTimestamp(),
      });
      return {
        mining: {
          aethelBalance: nextFintechState.aethelBalance,
          miningActive: true,
          miningStartedAt: nowMs,
          miningLastCheckpointAt: nowMs,
          miningPackageId: nextPkg,
          hashRateTH: BASE_HASH_RATE_TH,
          ratePerSecond: AETHEL_PER_SECOND,
          referralsCount: prev?.referralsCount ?? 0,
          serverNowMs: nowMs,
        },
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.id}`);
    }
  },

  syncMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    const profile = await requireActiveUserProfile();
    const nowMs = Date.now();
    const prev = profile.fintechState;
    const last = prev?.miningLastCheckpointAt || prev?.miningStartedAt || nowMs;
    const elapsedSec = prev?.miningActive ? Math.max(0, Math.min(86400, (nowMs - last) / 1000)) : 0;
    const nextAethel = round4((prev?.aethelBalance ?? 0) + elapsedSec * AETHEL_PER_SECOND);
    const nextFintechState = {
      ...(prev || {}),
      aethelBalance: nextAethel,
      miningLastCheckpointAt: nowMs,
    };
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        fintechState: nextFintechState,
        updatedAt: serverTimestamp(),
      });
      return {
        mining: {
          aethelBalance: nextAethel,
          miningActive: Boolean(prev?.miningActive),
          miningStartedAt: prev?.miningStartedAt ?? null,
          miningLastCheckpointAt: nowMs,
          miningPackageId: prev?.miningPackageId || 'mp-standard',
          hashRateTH: BASE_HASH_RATE_TH,
          ratePerSecond: AETHEL_PER_SECOND,
          referralsCount: prev?.referralsCount ?? 0,
          serverNowMs: nowMs,
        },
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.id}`);
    }
  },

  stopMining: async (): Promise<{ mining: PersistentMiningStatus }> => {
    const profile = await requireActiveUserProfile();
    const nowMs = Date.now();
    const prev = profile.fintechState;
    const last = prev?.miningLastCheckpointAt || prev?.miningStartedAt || nowMs;
    const elapsedSec = prev?.miningActive ? Math.max(0, Math.min(86400, (nowMs - last) / 1000)) : 0;
    const nextAethel = round4((prev?.aethelBalance ?? 0) + elapsedSec * AETHEL_PER_SECOND);
    const nextFintechState = {
      ...(prev || {}),
      aethelBalance: nextAethel,
      miningActive: false,
      miningStartedAt: null,
      miningLastCheckpointAt: nowMs,
    };
    try {
      await updateDoc(doc(db, 'users', profile.id), {
        fintechState: nextFintechState,
        updatedAt: serverTimestamp(),
      });
      return {
        mining: {
          aethelBalance: nextAethel,
          miningActive: false,
          miningStartedAt: null,
          miningLastCheckpointAt: nowMs,
          miningPackageId: prev?.miningPackageId || 'mp-standard',
          hashRateTH: BASE_HASH_RATE_TH,
          ratePerSecond: AETHEL_PER_SECOND,
          referralsCount: prev?.referralsCount ?? 0,
          serverNowMs: nowMs,
        },
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.id}`);
    }
  },

  getMiningPackages: async (): Promise<{ packages: MiningPackage[] }> => {
    requireCurrentUid();
    const list = await fetchAllCollection<MiningPackage>(
      'miningPackages',
      (id, d) => ({ ...(d as unknown as MiningPackage), id })
    );
    const active = list.filter((p) => p.status !== 'SUSPENDED');
    return { packages: active.length > 0 ? active : DEFAULT_MINING_PACKAGES };
  },

  getMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> => {
    const uid = requireCurrentUid();
    const logs = await fetchCollectionByUser('miningLogs', uid, hydrateMiningLog);
    return { logs: sortByIsoDesc(logs, (l) => l.completedAt) };
  },

  recordMiningLog: async (payload: {
    packageId?: string;
    packageName?: string;
    durationSeconds: number;
    aethelEarned: number;
    hashRateTH?: number;
    startedAt?: string;
  }) => {
    const profile = await requireActiveUserProfile();
    const id = generateId('mlog');
    const nowIso = new Date().toISOString();
    const earned = round4(Math.max(0, payload.aethelEarned));
    const logDoc = stripUndefined({
      id,
      userId: profile.id,
      customerId: profile.customerId,
      packageId: payload.packageId || 'mp-standard',
      packageName: payload.packageName || 'Standard Validator Node',
      durationSeconds: Math.max(0, Math.round(payload.durationSeconds || 0)),
      aethelEarned: earned,
      usdtEquivalent: round2(earned * TOKEN_PRICE_USDT),
      hashRateTH: payload.hashRateTH ?? BASE_HASH_RATE_TH,
      startedAt: payload.startedAt || nowIso,
      completedAt: nowIso,
      recordType: 'MINING_CYCLE',
    });
    try {
      await setDoc(doc(db, 'miningLogs', id), logDoc);
      return { log: hydrateMiningLog(id, logDoc as Record<string, unknown>) };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `miningLogs/${id}`);
    }
  },

  // --- Client Ledger, Notifications, Overview, Referrals & Support ---
  getLedger: async (): Promise<{ ledger: LedgerEntry[] }> => {
    const uid = requireCurrentUid();
    const ledger = await fetchCollectionByUser('ledger', uid, hydrateLedger);
    return { ledger: sortByIsoDesc(ledger, (l) => l.timestamp) };
  },

  getNotifications: async (): Promise<{ notifications: NotificationItem[] }> => {
    const uid = requireCurrentUid();
    const notifications = await fetchCollectionByUser('notifications', uid, hydrateNotification);
    return { notifications: sortByIsoDesc(notifications, (n) => n.timestamp) };
  },

  markNotificationRead: async (id: string) => {
    requireCurrentUid();
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
      return { success: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
    }
  },

  markAllNotificationsRead: async () => {
    const uid = requireCurrentUid();
    try {
      const snap = await getDocs(
        query(collection(db, 'notifications'), where('userId', '==', uid), limit(150))
      );
      const batch = writeBatch(db);
      let count = 0;
      snap.docs.forEach((d) => {
        if (!d.data()?.read) {
          batch.update(d.ref, { read: true });
          count++;
        }
      });
      if (count > 0) await batch.commit();
      return { success: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'notifications');
    }
  },

  getOverview: async (): Promise<{ overview: ClientFinancialOverview; settings: PlatformSettings }> => {
    const profile = await requireActiveUserProfile();
    const [{ deposits }, { investments }, { withdrawals }, { loans }, { transfers }, { settings }] =
      await Promise.all([
        api.getDeposits(),
        api.getInvestments(),
        api.getWithdrawals(),
        api.getLoans(),
        api.getTransfers(),
        api.getSettings(),
      ]);
    return {
      overview: computeClientOverviewFromRecords({
        user: profile,
        deposits,
        investments,
        withdrawals,
        transfers,
        loans,
      }),
      settings,
    };
  },

  getReferrals: async (): Promise<ReferralSummary> => {
    const profile = await requireActiveUserProfile();
    try {
      const snap = await getDocs(
        query(collection(db, 'referrals'), where('referrerUserId', '==', profile.id), limit(200))
      );
      const referrals: ReferralRecord[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as ReferralRecord),
          id: d.id,
          registeredAt: normalizeTimestamp(data.registeredAt),
          createdAt: normalizeTimestamp(data.createdAt),
          updatedAt: normalizeTimestamp(data.updatedAt),
        };
      });
      const verifiedReferralsCount = referrals.filter(
        (r) => r.verificationStatus === 'VERIFIED'
      ).length;
      return {
        referralCode:
          profile.ownReferralCode || generateOwnReferralCode(profile.customerId, profile.id),
        verifiedReferralsCount,
        totalReferralEarningsUSD: round2(profile.referralEarningsUSD ?? 0),
        commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
        referrals: sortByIsoDesc(referrals, (r) => r.registeredAt),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'referrals');
    }
  },

  // --- Two-Way Permanent Support Messaging ---
  getClientSupportMessages: async (
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[] }> => {
    const uid = requireCurrentUid();
    try {
      const threadRef = doc(db, 'supportThreads', uid);
      const threadSnap = await getDoc(threadRef);
      if (!threadSnap.exists()) {
        return { thread: null, messages: [] };
      }

      const msgSnap = await getDocs(
        query(
          collection(db, 'supportThreads', uid, 'messages'),
          orderBy('createdAt', 'asc'),
          limit(200)
        )
      );

      let thread = hydrateSupportThread(threadSnap.id, threadSnap.data() as Record<string, unknown>);
      const messages = msgSnap.docs.map((d) =>
        hydrateSupportMessage(d.id, d.data() as Record<string, unknown>)
      );

      if (markRead && (thread.unreadByClientCount > 0 || messages.some((m) => m.senderRole === 'ADMIN' && !m.readByClient))) {
        const nowIso = new Date().toISOString();
        const batch = writeBatch(db);
        if (thread.unreadByClientCount > 0) {
          batch.update(threadRef, { unreadByClientCount: 0, updatedAt: nowIso });
          thread = { ...thread, unreadByClientCount: 0, updatedAt: nowIso };
        }
        messages.forEach((m, idx) => {
          if (m.senderRole === 'ADMIN' && !m.readByClient) {
            batch.update(doc(db, 'supportThreads', uid, 'messages', m.id), { readByClient: true });
            messages[idx] = { ...m, readByClient: true };
          }
        });
        await batch.commit().catch(() => {});
      }

      return { thread, messages };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `supportThreads/${uid}`);
    }
  },

  sendClientSupportMessage: async (
    body: string,
    subject?: string
  ): Promise<{ thread: SupportThread; message: SupportMessage }> => {
    const profile = await requireActiveUserProfile();
    const cleanBody = body.trim();
    if (!cleanBody) {
      throw new Error('Message body cannot be empty.');
    }

    const uid = profile.id;
    const nowIso = new Date().toISOString();
    const msgId = generateId('msg');
    const threadRef = doc(db, 'supportThreads', uid);
    const msgRef = doc(db, 'supportThreads', uid, 'messages', msgId);
    const preview = cleanBody.slice(0, 220);

    try {
      const existingThreadSnap = await getDoc(threadRef);
      const batch = writeBatch(db);

      let threadResult: SupportThread;
      if (!existingThreadSnap.exists()) {
        const threadDoc: SupportThread = {
          id: uid,
          userId: uid,
          customerId: profile.customerId,
          clientName: profile.fullName,
          clientEmail: profile.email,
          lastMessagePreview: preview,
          lastMessageSenderRole: 'CLIENT',
          lastMessageAt: nowIso,
          unreadByAdminCount: 1,
          unreadByClientCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        batch.set(threadRef, threadDoc);
        threadResult = threadDoc;
      } else {
        const prevThread = hydrateSupportThread(
          existingThreadSnap.id,
          existingThreadSnap.data() as Record<string, unknown>
        );
        batch.update(threadRef, {
          lastMessagePreview: preview,
          lastMessageSenderRole: 'CLIENT',
          lastMessageAt: nowIso,
          unreadByAdminCount: increment(1),
          unreadByClientCount: 0,
          updatedAt: nowIso,
        });
        threadResult = {
          ...prevThread,
          lastMessagePreview: preview,
          lastMessageSenderRole: 'CLIENT',
          lastMessageAt: nowIso,
          unreadByAdminCount: (prevThread.unreadByAdminCount || 0) + 1,
          unreadByClientCount: 0,
          updatedAt: nowIso,
        };
      }

      const cleanSubject = subject?.trim() || undefined;
      const msgPayload = stripUndefined({
        id: msgId,
        threadId: uid,
        userId: uid,
        customerId: profile.customerId,
        senderId: uid,
        senderName: profile.fullName,
        senderRole: 'CLIENT' as const,
        subject: cleanSubject,
        body: cleanBody,
        readByAdmin: false,
        readByClient: true,
        createdAt: serverTimestamp(),
      });
      batch.set(msgRef, msgPayload);

      await batch.commit();

      return {
        thread: threadResult,
        message: {
          id: msgId,
          threadId: uid,
          userId: uid,
          customerId: profile.customerId,
          senderId: uid,
          senderName: profile.fullName,
          senderRole: 'CLIENT',
          subject: cleanSubject,
          body: cleanBody,
          readByAdmin: false,
          readByClient: true,
          createdAt: nowIso,
        },
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `supportThreads/${uid}/messages/${msgId}`);
    }
  },

  subscribeClientSupport: (
    onUpdate: (data: { thread: SupportThread | null; messages: SupportMessage[] }) => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      onUpdate({ thread: null, messages: [] });
      return () => {};
    }

    let latestThread: SupportThread | null = null;
    let latestMessages: SupportMessage[] = [];
    let threadReady = false;
    let msgsReady = false;

    const emit = () => {
      if (threadReady && msgsReady) {
        onUpdate({ thread: latestThread, messages: latestMessages });
      }
    };

    const unsubThread = onSnapshot(
      doc(db, 'supportThreads', uid),
      (snap) => {
        threadReady = true;
        latestThread = snap.exists()
          ? hydrateSupportThread(snap.id, snap.data() as Record<string, unknown>)
          : null;
        emit();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, `supportThreads/${uid}`);
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    const unsubMsgs = onSnapshot(
      query(
        collection(db, 'supportThreads', uid, 'messages'),
        orderBy('createdAt', 'asc'),
        limit(200)
      ),
      (snap) => {
        msgsReady = true;
        latestMessages = snap.docs.map((d) =>
          hydrateSupportMessage(d.id, d.data() as Record<string, unknown>)
        );
        emit();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, `supportThreads/${uid}/messages`);
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    return () => {
      unsubThread();
      unsubMsgs();
    };
  },

  subscribeUserStatus: (
    uid: string,
    onBlockedOrDeleted: (reason: string) => void
  ): (() => void) => {
    if (!uid || !auth.currentUser) return () => {};
    const unsub = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) {
          onBlockedOrDeleted('Your account record is no longer active.');
          return;
        }
        const status = snap.data()?.status;
        if (status === 'SUSPENDED') {
          onBlockedOrDeleted('Your account has been restricted by compliance oversight.');
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        } catch {
          // ignore listener permission error on sign-out race
        }
      }
    );
    return unsub;
  },

  // --- Public App Reviews & Stats (Firestore-backed) ---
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
    try {
      const snap = await getDocs(query(collection(db, 'appReviews'), limit(150)));
      const source: AppReview[] = snap.empty
        ? DEFAULT_APP_REVIEWS.map((r) => ({
            ...r,
            reviewerName: formatReviewerInitialName(r.reviewerName),
          }))
        : snap.docs.map((d) => hydrateReview(d.id, d.data() as Record<string, unknown>));

      let filtered = [...source];
      if (opts.ratingFilter && opts.ratingFilter >= 1 && opts.ratingFilter <= 5) {
        filtered = filtered.filter((r) => r.rating === opts.ratingFilter);
      }

      filtered.sort((a, b) => {
        if (opts.sortBy === 'newest') {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        if (opts.sortBy === 'highest') {
          if (b.rating !== a.rating) return b.rating - a.rating;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        if (opts.sortBy === 'lowest') {
          if (a.rating !== b.rating) return a.rating - b.rating;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        const scoreA = (a.helpfulYesCount || 0) - (a.helpfulNoCount || 0);
        const scoreB = (b.helpfulYesCount || 0) - (b.helpfulNoCount || 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

      const paged = filtered.slice(opts.offset, opts.offset + opts.limit);
      let downloadsCount = 0;
      try {
        const statsSnap = await getDoc(doc(db, 'appStats', 'summary'));
        if (statsSnap.exists()) {
          downloadsCount = Number(statsSnap.data()?.downloadsCount || 0);
        }
      } catch {
        // ignore stats error
      }
      const stats = {
        ...computeReviewStatsSummary(source),
        downloadsCount,
      };
      return {
        reviews: paged,
        totalFiltered: filtered.length,
        hasMore: opts.offset + paged.length < filtered.length,
        stats,
      };
    } catch {
      const base = DEFAULT_APP_REVIEWS.map((r) => ({
        ...r,
        reviewerName: formatReviewerInitialName(r.reviewerName),
      }));
      return {
        reviews: base.slice(opts.offset, opts.offset + opts.limit),
        totalFiltered: base.length,
        hasMore: opts.offset + opts.limit < base.length,
        stats: computeReviewStatsSummary(base),
      };
    }
  },

  getMyAppReview: async (): Promise<{ review: AppReview | null }> => {
    const uid = auth.currentUser?.uid;
    if (!uid) return { review: null };
    const reviewId = `rev_${uid}`;
    try {
      const snap = await getDoc(doc(db, 'appReviews', reviewId));
      if (!snap.exists()) return { review: null };
      return { review: hydrateReview(snap.id, snap.data() as Record<string, unknown>) };
    } catch {
      return { review: null };
    }
  },

  submitAppReview: async (payload: {
    rating: number;
    comment: string;
    reviewerName?: string;
  }): Promise<{ review: AppReview; stats: AppStatsSummary; message: string }> => {
    const profile = await requireActiveUserProfile();
    const rating = Math.min(5, Math.max(1, Math.round(payload.rating))) as 1 | 2 | 3 | 4 | 5;
    const comment = payload.comment.trim();
    if (comment.length < 10) {
      throw new Error('Please write at least 10 characters describing your experience.');
    }

    const reviewId = `rev_${profile.id}`;
    const ref = doc(db, 'appReviews', reviewId);
    const nowIso = new Date().toISOString();
    const displayName = formatReviewerInitialName(payload.reviewerName || profile.fullName);

    try {
      const existing = await getDoc(ref);
      const createdAt = existing.exists()
        ? normalizeTimestamp(existing.data()?.createdAt, nowIso)
        : nowIso;
      const reviewDoc = {
        id: reviewId,
        userId: profile.id,
        customerId: profile.customerId,
        reviewerName: displayName,
        rating,
        comment,
        helpfulYesCount: existing.exists() ? Number(existing.data()?.helpfulYesCount || 0) : 0,
        helpfulNoCount: existing.exists() ? Number(existing.data()?.helpfulNoCount || 0) : 0,
        verifiedUser: true,
        createdAt,
        updatedAt: nowIso,
      };
      await setDoc(ref, reviewDoc);
      const { stats } = await api.getPublicReviews({
        ratingFilter: null,
        sortBy: 'helpful',
        offset: 0,
        limit: 10,
      });
      return {
        review: hydrateReview(reviewId, reviewDoc),
        stats,
        message: existing.exists()
          ? 'Your review has been updated.'
          : 'Thank you. Your verified review has been published.',
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `appReviews/${reviewId}`);
    }
  },

  voteAppReviewHelpful: async (reviewId: string, helpful: boolean): Promise<{ review: AppReview | null }> => {
    if (!auth.currentUser) {
      return { review: null };
    }
    const ref = doc(db, 'appReviews', reviewId);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) return { review: null };
      const nowIso = new Date().toISOString();
      await updateDoc(ref, {
        helpfulYesCount: increment(helpful ? 1 : 0),
        helpfulNoCount: increment(helpful ? 0 : 1),
        updatedAt: nowIso,
      });
      const updatedSnap = await getDoc(ref);
      return {
        review: updatedSnap.exists()
          ? hydrateReview(updatedSnap.id, updatedSnap.data() as Record<string, unknown>)
          : null,
      };
    } catch {
      return { review: null };
    }
  },

  getPublicAppStats: async (): Promise<{ stats: AppStatsSummary }> => {
    const res = await api.getPublicReviews({
      ratingFilter: null,
      sortBy: 'helpful',
      offset: 0,
      limit: 1,
    });
    return { stats: res.stats };
  },

  recordAppDownloadClick: async (): Promise<number | null> => {
    try {
      const snap = await getDoc(doc(db, 'appStats', 'summary'));
      if (snap.exists()) {
        return Number(snap.data()?.downloadsCount || 0);
      }
      return null;
    } catch {
      return null;
    }
  },

  // --- Admin ---
  getAdminOverview: async (): Promise<{ overview: AdminPlatformOverview; settings: PlatformSettings }> => {
    await requireAdminActor();
    const [
      { clients },
      { deposits },
      { investments },
      { withdrawals },
      { loans, repayments },
      { transfers },
      { threads },
      { settings },
    ] = await Promise.all([
      api.getClients(),
      api.getAllDeposits(),
      api.getAllInvestments(),
      api.getAllWithdrawals(),
      api.getAllLoans(),
      api.getAllTransfers(),
      api.getAdminSupportThreads(),
      api.getSettings(),
    ]);

    return {
      overview: computeAdminPlatformOverview({
        clients,
        deposits,
        investments,
        withdrawals,
        loans,
        repayments,
        transfers,
        threads,
      }),
      settings,
    };
  },

  getClients: async (preloaded?: {
    deposits?: DepositRequest[];
    investments?: Investment[];
    withdrawals?: WithdrawalRequest[];
    loans?: LoanApplication[];
    transfers?: InternalTransfer[];
    ledger?: LedgerEntry[];
    settings?: PlatformSettings;
  }): Promise<{ clients: (User & { financialOverview: ClientFinancialOverview })[] }> => {
    await requireAdminActor();
    try {
      const [usersSnap, depositsRes, investmentsRes, withdrawalsRes, loansRes, transfersRes] =
        await Promise.all([
          getDocs(query(collection(db, 'users'), limit(300))),
          preloaded?.deposits ? Promise.resolve({ deposits: preloaded.deposits }) : api.getAllDeposits(),
          preloaded?.investments
            ? Promise.resolve({ investments: preloaded.investments })
            : api.getAllInvestments(),
          preloaded?.withdrawals
            ? Promise.resolve({ withdrawals: preloaded.withdrawals })
            : api.getAllWithdrawals(),
          preloaded?.loans
            ? Promise.resolve({ loans: preloaded.loans, repayments: [] })
            : api.getAllLoans(),
          preloaded?.transfers
            ? Promise.resolve({ transfers: preloaded.transfers })
            : api.getAllTransfers(),
        ]);

      const rawUsers = usersSnap.docs
        .map((d) => hydrateUserDoc(d.id, d.data() as Record<string, unknown>))
        .filter((u) => u.role !== 'ADMIN');

      const clients = rawUsers.map((u) => {
        const userDeposits = depositsRes.deposits.filter(
          (d) => (d as DepositRequest & { userId?: string }).userId === u.id || d.customerId === u.customerId
        );
        const userInvestments = investmentsRes.investments.filter(
          (i) => (i as Investment & { userId?: string }).userId === u.id || i.customerId === u.customerId
        );
        const userWithdrawals = withdrawalsRes.withdrawals.filter(
          (w) => (w as WithdrawalRequest & { userId?: string }).userId === u.id || w.customerId === u.customerId
        );
        const userLoans = loansRes.loans.filter(
          (l) => (l as LoanApplication & { userId?: string }).userId === u.id || l.customerId === u.customerId
        );
        const userTransfers = transfersRes.transfers.filter(
          (t) =>
            t.senderUserId === u.id ||
            t.recipientUserId === u.id ||
            t.senderCustomerId === u.customerId ||
            t.recipientCustomerId === u.customerId
        );

        return {
          ...u,
          financialOverview: computeClientOverviewFromRecords({
            user: u,
            deposits: userDeposits,
            investments: userInvestments,
            withdrawals: userWithdrawals,
            transfers: userTransfers,
            loans: userLoans,
          }),
        };
      });

      return { clients: sortByIsoDesc(clients, (c) => c.createdAt) };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  },

  subscribeAdminClients: (
    onChange: () => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    if (!auth.currentUser) return () => {};
    let firstSnapshot = true;
    return onSnapshot(
      query(collection(db, 'users'), limit(300)),
      () => {
        if (firstSnapshot) {
          firstSnapshot = false;
          return;
        }
        onChange();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'users');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );
  },

  getClientStatement: async (customerIdOrUid: string) => {
    await requireAdminActor();
    const targetUser = await resolveUserDocByIdentifier(customerIdOrUid);
    if (!targetUser) {
      throw new Error('Client account not found.');
    }

    const [ledger, deposits, investments, withdrawals, loans, repayments, transfers, miningLogs] =
      await Promise.all([
        fetchCollectionByUser('ledger', targetUser.id, hydrateLedger),
        fetchCollectionByUser('deposits', targetUser.id, hydrateDeposit),
        fetchCollectionByUser('investments', targetUser.id, hydrateInvestment),
        fetchCollectionByUser('withdrawals', targetUser.id, hydrateWithdrawal),
        fetchCollectionByUser('loans', targetUser.id, hydrateLoan),
        fetchCollectionByUser('loanRepayments', targetUser.id, hydrateRepayment),
        fetchClientTransfers(targetUser.id),
        fetchCollectionByUser('miningLogs', targetUser.id, hydrateMiningLog),
      ]);

    const overview = computeClientOverviewFromRecords({
      user: targetUser,
      deposits,
      investments,
      withdrawals,
      transfers,
      loans,
    });

    return {
      user: targetUser,
      overview,
      ledger: sortByIsoDesc(ledger, (l) => l.timestamp),
      deposits: sortByIsoDesc(deposits, (d) => d.createdAt),
      investments: sortByIsoDesc(investments, (i) => i.createdAt),
      withdrawals: sortByIsoDesc(withdrawals, (w) => w.submittedAt),
      loans: sortByIsoDesc(loans, (l) => l.createdAt),
      repayments: sortByIsoDesc(repayments, (r) => r.createdAt),
      transfers,
      miningLogs: sortByIsoDesc(miningLogs, (m) => m.completedAt),
    };
  },

  updateClientStatus: async (customerIdOrUid: string, status: string) => {
    const admin = await requireAdminActor();
    const targetUser = await resolveUserDocByIdentifier(customerIdOrUid);
    if (!targetUser) throw new Error('Client account not found.');
    const nextStatus = status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const emailHash = await sha256Hex(targetUser.email.trim().toLowerCase());

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', targetUser.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'accountDirectory', targetUser.customerId),
        {
          userId: targetUser.id,
          customerId: targetUser.customerId,
          displayName: targetUser.fullName,
          emailLower: targetUser.email.toLowerCase(),
          status: nextStatus,
        },
        { merge: true }
      );
      batch.set(
        doc(db, 'accountDirectory', `email_${emailHash}`),
        {
          userId: targetUser.id,
          customerId: targetUser.customerId,
          displayName: targetUser.fullName,
          emailLower: targetUser.email.toLowerCase(),
          status: nextStatus,
        },
        { merge: true }
      );
      await batch.commit();

      await writeAuditLog({
        actor: admin,
        action: `CLIENT_STATUS_${nextStatus}`,
        targetType: 'USER',
        targetId: targetUser.customerId,
        details: `Set account ${targetUser.customerId} (${targetUser.email}) status to ${nextStatus}.`,
      });

      const updated = (await fetchUserProfile(targetUser.id)) || { ...targetUser, status: nextStatus };
      return { client: updated };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
    }
  },

  updateClientKyc: async (customerIdOrUid: string, kycStatus: string) => {
    const admin = await requireAdminActor();
    const targetUser = await resolveUserDocByIdentifier(customerIdOrUid);
    if (!targetUser) throw new Error('Client account not found.');
    const validStatus: User['kycStatus'] = ['UNVERIFIED', 'SUBMITTED', 'VERIFIED', 'REJECTED'].includes(
      kycStatus
    )
      ? (kycStatus as User['kycStatus'])
      : 'UNVERIFIED';
    const isVerified = validStatus === 'VERIFIED';
    const nowIso = new Date().toISOString();

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', targetUser.id), {
        kycStatus: validStatus,
        isVerified,
        updatedAt: serverTimestamp(),
      });
      const refSnap = await getDoc(doc(db, 'referrals', `ref_${targetUser.id}`));
      if (refSnap.exists()) {
        batch.update(doc(db, 'referrals', `ref_${targetUser.id}`), {
          verificationStatus: isVerified ? 'VERIFIED' : 'PENDING',
          ...(isVerified ? { verifiedAt: nowIso } : {}),
          updatedAt: nowIso,
        });
      }
      const notifId = generateId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: targetUser.id,
        customerId: targetUser.customerId,
        title: `KYC Status: ${validStatus}`,
        message: `Your identity verification status has been updated to ${validStatus}.`,
        type: 'SECURITY',
        read: false,
        timestamp: nowIso,
      });
      await batch.commit();

      await writeAuditLog({
        actor: admin,
        action: `CLIENT_KYC_${validStatus}`,
        targetType: 'USER',
        targetId: targetUser.customerId,
        details: `Updated KYC status of ${targetUser.customerId} to ${validStatus}.`,
      });

      const updated = (await fetchUserProfile(targetUser.id)) || {
        ...targetUser,
        kycStatus: validStatus,
        isVerified,
      };
      return { client: updated };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
    }
  },

  getAllDeposits: async (): Promise<{ deposits: DepositRequest[] }> => {
    await requireAdminActor();
    const deposits = await fetchAllCollection('deposits', hydrateDeposit);
    return { deposits: sortByIsoDesc(deposits, (d) => d.createdAt) };
  },

  verifyBlockchainTx: async (txHash: string, currency: string) => {
    await requireAdminActor();
    const clean = (txHash || '').trim();
    if (!clean) {
      return { verified: false, reason: 'No transaction hash provided.' };
    }
    const upper = currency.toUpperCase();
    const isEvm = /^0x[a-fA-F0-9]{64}$/.test(clean);
    const isBtcOrTron = /^[a-fA-F0-9]{64}$/.test(clean);
    const isSol = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(clean);
    const valid =
      upper === 'ETH' || upper === 'BNB'
        ? isEvm
        : upper === 'USDT'
        ? isEvm || isBtcOrTron
        : upper === 'SOL'
        ? isSol
        : isBtcOrTron;

    const parsedBlock = Number.parseInt(clean.replace(/^0x/, '').slice(0, 6), 16);
    const blockNumber = Number.isFinite(parsedBlock) && parsedBlock > 0 ? parsedBlock : 100000;

    return {
      verified: valid,
      confirmations: valid ? 12 : 0,
      blockNumber: valid ? blockNumber : undefined,
      message: valid
        ? `Valid ${upper} transaction hash format verified.`
        : `Transaction hash does not match expected ${upper} format.`,
      reason: valid ? undefined : `Invalid ${upper} txHash syntax.`,
    };
  },

  approveDeposit: async (id: string, notes?: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const ledgerId = generateId('led');
    const notifId = generateId('notif');

    try {
      const deposit = await runTransaction(db, async (tx) => {
        const depRef = doc(db, 'deposits', id);
        const depSnap = await tx.get(depRef);
        if (!depSnap.exists()) throw new Error('Deposit request not found.');
        const depData = depSnap.data() as Record<string, unknown>;
        const dep = hydrateDeposit(depSnap.id, depData);
        if (dep.status === 'CONFIRMED') throw new Error('Deposit already confirmed.');
        if (dep.status === 'REJECTED') throw new Error('Cannot approve a rejected deposit.');

        const targetUid = String(depData.userId || '');
        const userRef = doc(db, 'users', targetUid);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error('Client profile not found for this deposit.');

        const prevBal = round2(Number(userSnap.data()?.balance || 0));
        const creditAmount = round2(dep.intendedAmountUSD);
        const nextBal = round2(prevBal + creditAmount);

        const patch = {
          status: 'CONFIRMED',
          confirmations: dep.requiredConfirmations || 3,
          updatedAt: nowIso,
          ...(notes ? { proofNote: `${dep.proofNote ? `${dep.proofNote} | ` : ''}Admin: ${notes}` } : {}),
        };

        tx.update(depRef, patch);
        tx.update(userRef, {
          balance: nextBal,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'ledger', ledgerId), {
          id: ledgerId,
          userId: targetUid,
          customerId: dep.customerId,
          type: 'DEPOSIT_CONFIRMED',
          amountUSD: creditAmount,
          referenceId: dep.referenceNumber || dep.id,
          description: `Confirmed ${dep.currency} (${dep.network}) deposit`,
          balanceAfterUSD: nextBal,
          timestamp: nowIso,
        });
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: targetUid,
          customerId: dep.customerId,
          title: 'Deposit Confirmed',
          message: `Your $${creditAmount.toLocaleString()} USD deposit (${dep.currency}) has been confirmed and credited.`,
          type: 'DEPOSIT',
          read: false,
          timestamp: nowIso,
        });

        return hydrateDeposit(id, { ...depData, ...patch });
      });

      await writeAuditLog({
        actor: admin,
        action: 'DEPOSIT_APPROVED',
        targetType: 'DEPOSIT',
        targetId: deposit.referenceNumber || deposit.id,
        details: `Confirmed $${deposit.intendedAmountUSD} USD deposit for ${deposit.customerId}.`,
      });

      return { deposit, message: 'Deposit confirmed and credited to client ledger.' };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('already') || err.message.includes('Cannot'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `deposits/${id}`);
    }
  },

  rejectDeposit: async (id: string, reason?: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const cleanReason = reason?.trim() || 'Failed compliance verification';
    const ref = doc(db, 'deposits', id);

    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Deposit request not found.');
      const depData = snap.data() as Record<string, unknown>;
      const patch = {
        status: 'REJECTED',
        rejectionReason: cleanReason,
        updatedAt: nowIso,
      };
      await updateDoc(ref, patch);

      const notifId = generateId('notif');
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: String(depData.userId),
        customerId: String(depData.customerId),
        title: 'Deposit Rejected',
        message: `Deposit ${depData.referenceNumber || id} was rejected: ${cleanReason}`,
        type: 'DEPOSIT',
        read: false,
        timestamp: nowIso,
      });

      await writeAuditLog({
        actor: admin,
        action: 'DEPOSIT_REJECTED',
        targetType: 'DEPOSIT',
        targetId: String(depData.referenceNumber || id),
        details: `Rejected deposit: ${cleanReason}`,
      });

      return {
        deposit: hydrateDeposit(id, { ...depData, ...patch }),
        message: 'Deposit rejected.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `deposits/${id}`);
    }
  },

  getAdminInvestmentPlans: async (): Promise<{ plans: InvestmentPlan[] }> => {
    await requireAdminActor();
    const plans = await fetchAllCollection<InvestmentPlan>(
      'investmentPlans',
      (id, d) => ({ ...(d as unknown as InvestmentPlan), id })
    );
    return { plans: plans.length > 0 ? plans : DEFAULT_INVESTMENT_PLANS };
  },

  saveInvestmentPlan: async (plan: Partial<InvestmentPlan>) => {
    const admin = await requireAdminActor();
    const id = plan.id?.trim() || generateId('plan');
    const nowIso = new Date().toISOString();
    const existing = DEFAULT_INVESTMENT_PLANS.find((p) => p.id === id);
    const merged: InvestmentPlan = {
      id,
      name: plan.name?.trim() || existing?.name || 'Custom Investment Plan',
      description: plan.description?.trim() || existing?.description || '',
      minInvestmentUSD: Number(plan.minInvestmentUSD ?? existing?.minInvestmentUSD ?? 100),
      maxInvestmentUSD: Number(plan.maxInvestmentUSD ?? existing?.maxInvestmentUSD ?? 100000),
      weeklyRate: Number(plan.weeklyRate ?? existing?.weeklyRate ?? 0.02),
      durationOptionsWeeks:
        plan.durationOptionsWeeks && plan.durationOptionsWeeks.length > 0
          ? plan.durationOptionsWeeks
          : existing?.durationOptionsWeeks || [12, 24],
      paymentFrequency: plan.paymentFrequency || existing?.paymentFrequency || 'WEEKLY',
      earlyWithdrawalAllowed:
        typeof plan.earlyWithdrawalAllowed === 'boolean'
          ? plan.earlyWithdrawalAllowed
          : existing?.earlyWithdrawalAllowed ?? true,
      earlyWithdrawalPenaltyPercent: Number(
        plan.earlyWithdrawalPenaltyPercent ?? existing?.earlyWithdrawalPenaltyPercent ?? 10
      ),
      riskDisclosure: plan.riskDisclosure?.trim() || existing?.riskDisclosure || '',
      status: plan.status || existing?.status || 'ACTIVE',
      updatedAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'investmentPlans', id), merged);
      await writeAuditLog({
        actor: admin,
        action: 'INVESTMENT_PLAN_SAVED',
        targetType: 'INVESTMENT_PLAN',
        targetId: id,
        details: `Saved investment plan ${merged.name} (${merged.status}).`,
      });
      return { plan: merged, message: 'Investment package saved.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `investmentPlans/${id}`);
    }
  },

  getAllInvestments: async (): Promise<{ investments: Investment[] }> => {
    await requireAdminActor();
    const investments = await fetchAllCollection('investments', hydrateInvestment);
    return { investments: sortByIsoDesc(investments, (i) => i.createdAt) };
  },

  triggerAccrualBatch: async () => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    try {
      const snap = await getDocs(
        query(collection(db, 'investments'), where('status', '==', 'ACTIVE'), limit(200))
      );
      let processedCount = 0;
      let totalDistributedUSD = 0;

      for (const d of snap.docs) {
        const inv = hydrateInvestment(d.id, d.data() as Record<string, unknown>);
        const weeklyEarning = round2(inv.principalAmountUSD * inv.weeklyRate);
        if (weeklyEarning <= 0) continue;

        const targetUid = String(d.data()?.userId || '');
        const ledgerId = generateId('led');
        await runTransaction(db, async (tx) => {
          const userRef = doc(db, 'users', targetUid);
          const userSnap = await tx.get(userRef);
          if (!userSnap.exists()) return;
          const prevBal = round2(Number(userSnap.data()?.balance || 0));
          const nextBal = round2(prevBal + weeklyEarning);
          tx.update(d.ref, {
            accumulatedEarningsUSD: round2((inv.accumulatedEarningsUSD || 0) + weeklyEarning),
            lastAccrualDate: nowIso,
          });
          tx.update(userRef, {
            balance: nextBal,
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'ledger', ledgerId), {
            id: ledgerId,
            userId: targetUid,
            customerId: inv.customerId,
            type: 'INVESTMENT_EARNINGS',
            amountUSD: weeklyEarning,
            referenceId: inv.id,
            description: `Investment yield distribution (${inv.planName || inv.id})`,
            balanceAfterUSD: nextBal,
            timestamp: nowIso,
          });
        });

        processedCount++;
        totalDistributedUSD = round2(totalDistributedUSD + weeklyEarning);
      }

      await writeAuditLog({
        actor: admin,
        action: 'INVESTMENT_ACCRUAL_BATCH',
        targetType: 'INVESTMENT',
        targetId: 'BATCH',
        details: `Distributed $${totalDistributedUSD.toFixed(2)} USD across ${processedCount} investments.`,
      });

      return {
        result: { processedCount, totalDistributedUSD },
        message: `Accrual batch executed. Distributed $${totalDistributedUSD.toFixed(2)} USD across ${processedCount} active investments.`,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'investments');
    }
  },

  getAllWithdrawals: async (): Promise<{ withdrawals: WithdrawalRequest[] }> => {
    await requireAdminActor();
    const withdrawals = await fetchAllCollection('withdrawals', hydrateWithdrawal);
    return { withdrawals: sortByIsoDesc(withdrawals, (w) => w.submittedAt) };
  },

  approveWithdrawal: async (id: string) => {
    const admin = await requireAdminActor();
    const ref = doc(db, 'withdrawals', id);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Withdrawal request not found.');
      const data = snap.data() as Record<string, unknown>;
      await updateDoc(ref, { status: 'APPROVED' });
      await writeAuditLog({
        actor: admin,
        action: 'WITHDRAWAL_APPROVED',
        targetType: 'WITHDRAWAL',
        targetId: String(data.referenceNumber || id),
        details: `Approved withdrawal for processing.`,
      });
      return {
        withdrawal: hydrateWithdrawal(id, { ...data, status: 'APPROVED' }),
        message: 'Withdrawal approved for processing.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `withdrawals/${id}`);
    }
  },

  completeWithdrawal: async (id: string, blockchainTxRef: string) => {
    const admin = await requireAdminActor();
    const cleanTx = blockchainTxRef.trim();
    if (!cleanTx) throw new Error('Settlement or transaction reference is required.');
    const nowIso = new Date().toISOString();
    const ref = doc(db, 'withdrawals', id);

    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Withdrawal request not found.');
      const data = snap.data() as Record<string, unknown>;
      const patch = {
        status: 'COMPLETED',
        blockchainTxRef: cleanTx,
        processedAt: nowIso,
      };
      await updateDoc(ref, patch);

      const notifId = generateId('notif');
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: String(data.userId),
        customerId: String(data.customerId),
        title: 'Withdrawal Completed',
        message: `Your $${Number(data.amountUSD || 0).toLocaleString()} USD withdrawal (${cleanTx}) has been settled.`,
        type: 'WITHDRAWAL',
        read: false,
        timestamp: nowIso,
      });

      await writeAuditLog({
        actor: admin,
        action: 'WITHDRAWAL_COMPLETED',
        targetType: 'WITHDRAWAL',
        targetId: String(data.referenceNumber || id),
        details: `Completed withdrawal with tx ref ${cleanTx}.`,
      });

      return {
        withdrawal: hydrateWithdrawal(id, { ...data, ...patch }),
        message: 'Withdrawal marked completed.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `withdrawals/${id}`);
    }
  },

  rejectWithdrawal: async (id: string, reason: string) => {
    const admin = await requireAdminActor();
    const cleanReason = reason?.trim() || 'Compliance check rejection';
    const nowIso = new Date().toISOString();
    const ledgerId = generateId('led');
    const notifId = generateId('notif');

    try {
      const withdrawal = await runTransaction(db, async (tx) => {
        const wRef = doc(db, 'withdrawals', id);
        const wSnap = await tx.get(wRef);
        if (!wSnap.exists()) throw new Error('Withdrawal request not found.');
        const wData = wSnap.data() as Record<string, unknown>;
        const w = hydrateWithdrawal(id, wData);
        if (w.status === 'COMPLETED' || w.status === 'REJECTED') {
          throw new Error('This withdrawal can no longer be rejected.');
        }

        const targetUid = String(wData.userId || '');
        const userRef = doc(db, 'users', targetUid);
        const userSnap = await tx.get(userRef);
        const prevBal = round2(Number(userSnap.data()?.balance || 0));
        const nextBal = round2(prevBal + w.amountUSD);

        const patch = {
          status: 'REJECTED',
          rejectionReason: cleanReason,
          processedAt: nowIso,
        };

        tx.update(wRef, patch);
        if (userSnap.exists()) {
          tx.update(userRef, {
            balance: nextBal,
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'ledger', ledgerId), {
            id: ledgerId,
            userId: targetUid,
            customerId: w.customerId,
            type: 'WITHDRAWAL_REFUND',
            amountUSD: w.amountUSD,
            referenceId: w.referenceNumber || w.id,
            description: `Withdrawal rejected & refunded: ${cleanReason}`,
            balanceAfterUSD: nextBal,
            timestamp: nowIso,
          });
          tx.set(doc(db, 'notifications', notifId), {
            id: notifId,
            userId: targetUid,
            customerId: w.customerId,
            title: 'Withdrawal Rejected & Refunded',
            message: `Withdrawal ${w.referenceNumber || w.id} was rejected (${cleanReason}) and $${w.amountUSD.toLocaleString()} USD returned to your balance.`,
            type: 'WITHDRAWAL',
            read: false,
            timestamp: nowIso,
          });
        }

        return hydrateWithdrawal(id, { ...wData, ...patch });
      });

      await writeAuditLog({
        actor: admin,
        action: 'WITHDRAWAL_REJECTED',
        targetType: 'WITHDRAWAL',
        targetId: withdrawal.referenceNumber || withdrawal.id,
        details: `Rejected and refunded $${withdrawal.amountUSD}: ${cleanReason}`,
      });

      return {
        withdrawal,
        message: 'Withdrawal rejected and funds refunded to client ledger.',
      };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('longer'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `withdrawals/${id}`);
    }
  },

  getAdminLoanOffers: async (): Promise<{ offers: LoanOffer[] }> => {
    await requireAdminActor();
    const offers = await fetchAllCollection<LoanOffer>(
      'loanOffers',
      (id, d) => ({ ...(d as unknown as LoanOffer), id })
    );
    return { offers: offers.length > 0 ? offers : DEFAULT_LOAN_OFFERS };
  },

  saveLoanOffer: async (offer: Partial<LoanOffer>) => {
    const admin = await requireAdminActor();
    const id = offer.id?.trim() || generateId('loan-offer');
    const nowIso = new Date().toISOString();
    const existing = DEFAULT_LOAN_OFFERS.find((o) => o.id === id);
    const merged: LoanOffer = {
      id,
      name: offer.name?.trim() || existing?.name || 'Custom Credit Line',
      description: offer.description?.trim() || existing?.description || '',
      minLoanUSD: Number(offer.minLoanUSD ?? existing?.minLoanUSD ?? 5000),
      maxLoanUSD: Number(offer.maxLoanUSD ?? existing?.maxLoanUSD ?? 250000),
      monthlyInterestRatePercent: Number(
        offer.monthlyInterestRatePercent ?? existing?.monthlyInterestRatePercent ?? 1.5
      ),
      durationOptionsMonths:
        offer.durationOptionsMonths && offer.durationOptionsMonths.length > 0
          ? offer.durationOptionsMonths
          : existing?.durationOptionsMonths || [3, 6, 12],
      repaymentFrequency: offer.repaymentFrequency || existing?.repaymentFrequency || 'MONTHLY',
      eligibilityNote: offer.eligibilityNote?.trim() || existing?.eligibilityNote || '',
      requiresKycVerified:
        typeof offer.requiresKycVerified === 'boolean'
          ? offer.requiresKycVerified
          : existing?.requiresKycVerified ?? false,
      requiresCollateral:
        typeof offer.requiresCollateral === 'boolean'
          ? offer.requiresCollateral
          : existing?.requiresCollateral ?? true,
      collateralSmallPercent: Number(offer.collateralSmallPercent ?? existing?.collateralSmallPercent ?? 50),
      collateralLargePercent: Number(offer.collateralLargePercent ?? existing?.collateralLargePercent ?? 25),
      collateralThresholdUSD: Number(
        offer.collateralThresholdUSD ?? existing?.collateralThresholdUSD ?? 5000
      ),
      minRequiredTransactions: Number(
        offer.minRequiredTransactions ?? existing?.minRequiredTransactions ?? 2
      ),
      minTransactionVolumeUSD: Number(
        offer.minTransactionVolumeUSD ?? existing?.minTransactionVolumeUSD ?? 0
      ),
      status: offer.status || existing?.status || 'ACTIVE',
      updatedAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'loanOffers', id), merged);
      await writeAuditLog({
        actor: admin,
        action: 'LOAN_OFFER_SAVED',
        targetType: 'LOAN_OFFER',
        targetId: id,
        details: `Saved loan offer ${merged.name}.`,
      });
      return { offer: merged, message: 'Loan offer saved.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `loanOffers/${id}`);
    }
  },

  getAllLoans: async (): Promise<{ loans: LoanApplication[]; repayments: LoanRepayment[] }> => {
    await requireAdminActor();
    const [loans, repayments] = await Promise.all([
      fetchAllCollection('loans', hydrateLoan),
      fetchAllCollection('loanRepayments', hydrateRepayment),
    ]);
    return {
      loans: sortByIsoDesc(loans, (l) => l.createdAt),
      repayments: sortByIsoDesc(repayments, (r) => r.createdAt),
    };
  },

  approveLoan: async (id: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const ref = doc(db, 'loans', id);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Loan application not found.');
      const data = snap.data() as Record<string, unknown>;
      await updateDoc(ref, { status: 'APPROVED', updatedAt: nowIso });
      await writeAuditLog({
        actor: admin,
        action: 'LOAN_APPROVED',
        targetType: 'LOAN',
        targetId: String(data.referenceNumber || id),
        details: `Approved loan application for disbursement.`,
      });
      return {
        loan: hydrateLoan(id, { ...data, status: 'APPROVED', updatedAt: nowIso }),
        message: 'Loan approved for disbursement.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `loans/${id}`);
    }
  },

  requestLoanInfo: async (id: string, question: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const ref = doc(db, 'loans', id);
    const cleanQ = question.trim() || 'Please provide additional income verification.';
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Loan application not found.');
      const data = snap.data() as Record<string, unknown>;
      const patch = {
        status: 'INFO_REQUESTED',
        additionalInfoRequested: cleanQ,
        updatedAt: nowIso,
      };
      await updateDoc(ref, patch);
      await writeAuditLog({
        actor: admin,
        action: 'LOAN_INFO_REQUESTED',
        targetType: 'LOAN',
        targetId: String(data.referenceNumber || id),
        details: cleanQ,
      });
      return {
        loan: hydrateLoan(id, { ...data, ...patch }),
        message: 'Additional information requested from client.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `loans/${id}`);
    }
  },

  rejectLoan: async (id: string, reason: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const cleanReason = reason?.trim() || 'Did not meet underwriting requirements.';
    const ref = doc(db, 'loans', id);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Loan application not found.');
      const data = snap.data() as Record<string, unknown>;
      const patch = {
        status: 'REJECTED',
        rejectionReason: cleanReason,
        updatedAt: nowIso,
      };
      await updateDoc(ref, patch);
      await writeAuditLog({
        actor: admin,
        action: 'LOAN_REJECTED',
        targetType: 'LOAN',
        targetId: String(data.referenceNumber || id),
        details: cleanReason,
      });
      return {
        loan: hydrateLoan(id, { ...data, ...patch }),
        message: 'Loan application rejected.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `loans/${id}`);
    }
  },

  verifyLoanCollateral: async (id: string, decision: 'VERIFY' | 'REJECT', reason?: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const ref = doc(db, 'loans', id);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Loan application not found.');
      const data = snap.data() as Record<string, unknown>;
      const patch =
        decision === 'VERIFY'
          ? {
              collateralStatus: 'VERIFIED',
              collateralVerifiedAt: nowIso,
              updatedAt: nowIso,
            }
          : {
              collateralStatus: 'REJECTED',
              collateralRejectionReason: reason?.trim() || 'Collateral verification failed.',
              updatedAt: nowIso,
            };
      await updateDoc(ref, patch);
      await writeAuditLog({
        actor: admin,
        action: `LOAN_COLLATERAL_${decision}`,
        targetType: 'LOAN',
        targetId: String(data.referenceNumber || id),
        details: reason || `Collateral ${decision.toLowerCase()}ed.`,
      });
      return {
        loan: hydrateLoan(id, { ...data, ...patch }),
        message:
          decision === 'VERIFY'
            ? 'Loan collateral verified and secured in custody.'
            : 'Loan collateral rejected.',
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `loans/${id}`);
    }
  },

  releaseLoanCollateral: async (id: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const ledgerId = generateId('led');

    try {
      const loan = await runTransaction(db, async (tx) => {
        const loanRef = doc(db, 'loans', id);
        const loanSnap = await tx.get(loanRef);
        if (!loanSnap.exists()) throw new Error('Loan application not found.');
        const data = loanSnap.data() as Record<string, unknown>;
        const loanObj = hydrateLoan(id, data);

        if (loanObj.collateralBalanceLocked && loanObj.collateralRequiredUSD) {
          const targetUid = String(data.userId || '');
          const userRef = doc(db, 'users', targetUid);
          const userSnap = await tx.get(userRef);
          if (userSnap.exists()) {
            const prevBal = round2(Number(userSnap.data()?.balance || 0));
            const nextBal = round2(prevBal + loanObj.collateralRequiredUSD);
            tx.update(userRef, {
              balance: nextBal,
              updatedAt: serverTimestamp(),
            });
            tx.set(doc(db, 'ledger', ledgerId), {
              id: ledgerId,
              userId: targetUid,
              customerId: loanObj.customerId,
              type: 'LOAN_COLLATERAL_RELEASE',
              amountUSD: loanObj.collateralRequiredUSD,
              referenceId: loanObj.referenceNumber,
              description: `Released collateral for loan ${loanObj.referenceNumber}`,
              balanceAfterUSD: nextBal,
              timestamp: nowIso,
            });
          }
        }

        const patch = {
          collateralStatus: 'RELEASED',
          collateralBalanceLocked: false,
          collateralReleasedAt: nowIso,
          updatedAt: nowIso,
        };
        tx.update(loanRef, patch);
        return hydrateLoan(id, { ...data, ...patch });
      });

      await writeAuditLog({
        actor: admin,
        action: 'LOAN_COLLATERAL_RELEASED',
        targetType: 'LOAN',
        targetId: loan.referenceNumber,
        details: `Released collateral for loan ${loan.referenceNumber}.`,
      });

      return { loan, message: 'Loan collateral released to client.' };
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `loans/${id}`);
    }
  },

  disburseLoan: async (id: string) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const ledgerId = generateId('led');
    const notifId = generateId('notif');

    try {
      const loan = await runTransaction(db, async (tx) => {
        const loanRef = doc(db, 'loans', id);
        const loanSnap = await tx.get(loanRef);
        if (!loanSnap.exists()) throw new Error('Loan application not found.');
        const data = loanSnap.data() as Record<string, unknown>;
        const loanObj = hydrateLoan(id, data);
        if (loanObj.status === 'DISBURSED' || loanObj.status === 'ACTIVE' || loanObj.status === 'REPAID') {
          throw new Error('Loan has already been disbursed.');
        }

        const targetUid = String(data.userId || '');
        const userRef = doc(db, 'users', targetUid);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error('Client profile not found.');

        const prevBal = round2(Number(userSnap.data()?.balance || 0));
        const nextBal = round2(prevBal + loanObj.principalAmountUSD);
        const patch = {
          status: 'ACTIVE',
          disbursedAt: nowIso,
          updatedAt: nowIso,
        };

        tx.update(loanRef, patch);
        tx.update(userRef, {
          balance: nextBal,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'ledger', ledgerId), {
          id: ledgerId,
          userId: targetUid,
          customerId: loanObj.customerId,
          type: 'LOAN_DISBURSED',
          amountUSD: loanObj.principalAmountUSD,
          referenceId: loanObj.referenceNumber,
          description: `Disbursed loan principal (${loanObj.referenceNumber})`,
          balanceAfterUSD: nextBal,
          timestamp: nowIso,
        });
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: targetUid,
          customerId: loanObj.customerId,
          title: 'Loan Disbursed',
          message: `Loan ${loanObj.referenceNumber} ($${loanObj.principalAmountUSD.toLocaleString()} USD) has been credited to your available balance.`,
          type: 'LOAN',
          read: false,
          timestamp: nowIso,
        });

        return hydrateLoan(id, { ...data, ...patch });
      });

      await writeAuditLog({
        actor: admin,
        action: 'LOAN_DISBURSED',
        targetType: 'LOAN',
        targetId: loan.referenceNumber,
        details: `Disbursed $${loan.principalAmountUSD} USD to ${loan.customerId}.`,
      });

      return { loan, message: 'Loan principal disbursed to client available balance.' };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('already'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `loans/${id}`);
    }
  },

  getAllTransfers: async (): Promise<{ transfers: InternalTransfer[] }> => {
    await requireAdminActor();
    const transfers = await fetchAllCollection('transfers', hydrateTransfer);
    return { transfers: sortByIsoDesc(transfers, (t) => t.createdAt) };
  },

  getAdminMiningPackages: async (): Promise<{ packages: MiningPackage[] }> => {
    await requireAdminActor();
    const packages = await fetchAllCollection<MiningPackage>(
      'miningPackages',
      (id, d) => ({ ...(d as unknown as MiningPackage), id })
    );
    return { packages: packages.length > 0 ? packages : DEFAULT_MINING_PACKAGES };
  },

  saveMiningPackage: async (pkg: Partial<MiningPackage>) => {
    const admin = await requireAdminActor();
    const id = pkg.id?.trim() || generateId('mp');
    const nowIso = new Date().toISOString();
    const existing = DEFAULT_MINING_PACKAGES.find((m) => m.id === id);
    const merged: MiningPackage = {
      id,
      name: pkg.name?.trim() || existing?.name || 'Validator Node',
      description: pkg.description?.trim() || existing?.description || '',
      hashRateTH: Number(pkg.hashRateTH ?? existing?.hashRateTH ?? 1.45),
      multiplier: Number(pkg.multiplier ?? existing?.multiplier ?? 1),
      dailyCapUSDT: Number(pkg.dailyCapUSDT ?? existing?.dailyCapUSDT ?? 5),
      durationHours: Number(pkg.durationHours ?? existing?.durationHours ?? 24),
      minAccountBalanceUSD: Number(
        pkg.minAccountBalanceUSD ?? existing?.minAccountBalanceUSD ?? 0
      ),
      status: pkg.status || existing?.status || 'ACTIVE',
      updatedAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'miningPackages', id), merged);
      await writeAuditLog({
        actor: admin,
        action: 'MINING_PACKAGE_SAVED',
        targetType: 'MINING_PACKAGE',
        targetId: id,
        details: `Saved mining package ${merged.name}.`,
      });
      return { package: merged, message: 'Mining package saved.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `miningPackages/${id}`);
    }
  },

  getAllMiningLogs: async (): Promise<{ logs: MiningActivityRecord[] }> => {
    await requireAdminActor();
    const logs = await fetchAllCollection('miningLogs', hydrateMiningLog);
    return { logs: sortByIsoDesc(logs, (l) => l.completedAt) };
  },

  getAllLedger: async (): Promise<{ ledger: LedgerEntry[] }> => {
    await requireAdminActor();
    const ledger = await fetchAllCollection('ledger', hydrateLedger);
    return { ledger: sortByIsoDesc(ledger, (l) => l.timestamp) };
  },

  sendAdminNotification: async (payload: {
    customerId: string;
    title: string;
    message: string;
    type?: string;
  }) => {
    const admin = await requireAdminActor();
    const nowIso = new Date().toISOString();
    const cleanTitle = payload.title.trim();
    const cleanMsg = payload.message.trim();
    if (!cleanTitle || !cleanMsg) {
      throw new Error('Notification title and message are required.');
    }

    let targets: User[] = [];
    if (payload.customerId === 'ALL') {
      const { clients } = await api.getClients();
      targets = clients;
    } else {
      const found = await resolveUserDocByIdentifier(payload.customerId);
      if (!found) throw new Error('Target client not found.');
      targets = [found];
    }

    try {
      const batch = writeBatch(db);
      for (const u of targets) {
        const nid = generateId('notif');
        batch.set(doc(db, 'notifications', nid), {
          id: nid,
          userId: u.id,
          customerId: u.customerId,
          title: cleanTitle,
          message: cleanMsg,
          type: payload.type || 'SYSTEM',
          read: false,
          timestamp: nowIso,
        });
      }
      await batch.commit();
      await writeAuditLog({
        actor: admin,
        action: 'ADMIN_NOTIFICATION_SENT',
        targetType: 'NOTIFICATION',
        targetId: payload.customerId,
        details: `Sent "${cleanTitle}" to ${targets.length} client(s).`,
      });
      return { count: targets.length, message: `Notification sent to ${targets.length} client(s).` };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notifications');
    }
  },

  getAllWallets: async (): Promise<{ wallets: CryptoWallet[] }> => {
    await requireAdminActor();
    const wallets = await fetchAllCollection<CryptoWallet>(
      'wallets',
      (id, d) => ({ ...(d as unknown as CryptoWallet), id })
    );
    return { wallets: wallets.length > 0 ? wallets : DEFAULT_WALLETS };
  },

  saveWallet: async (wallet: Partial<CryptoWallet>) => {
    const admin = await requireAdminActor();
    const id = wallet.id?.trim() || generateId('w');
    const nowIso = new Date().toISOString();
    const existing = DEFAULT_WALLETS.find((w) => w.id === id);
    const merged: CryptoWallet = {
      id,
      currency: wallet.currency || existing?.currency || 'USDT',
      network: wallet.network?.trim() || existing?.network || 'Tron (USDT TRC-20)',
      address: wallet.address?.trim() || existing?.address || '',
      qrCodeNote: wallet.qrCodeNote?.trim() || existing?.qrCodeNote || '',
      isActive: typeof wallet.isActive === 'boolean' ? wallet.isActive : existing?.isActive ?? true,
      minDepositUSD: Number(wallet.minDepositUSD ?? existing?.minDepositUSD ?? 100),
      requiredConfirmations: Number(
        wallet.requiredConfirmations ?? existing?.requiredConfirmations ?? 3
      ),
      updatedAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'wallets', id), merged);
      await writeAuditLog({
        actor: admin,
        action: 'WALLET_SAVED',
        targetType: 'WALLET',
        targetId: id,
        details: `Saved ${merged.currency} (${merged.network}) deposit channel.`,
      });
      return { wallet: merged, message: 'Deposit wallet channel saved.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `wallets/${id}`);
    }
  },

  getSettings: async (): Promise<{ settings: PlatformSettings }> => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'platform'));
      if (snap.exists()) {
        return {
          settings: {
            ...DEFAULT_PLATFORM_SETTINGS,
            ...(snap.data() as Partial<PlatformSettings>),
          },
        };
      }
    } catch {
      // Fallback to defaults for unauthenticated public views
    }
    return { settings: DEFAULT_PLATFORM_SETTINGS };
  },

  updateSettings: async (settings: Partial<PlatformSettings>) => {
    const admin = await requireAdminActor();
    const { settings: current } = await api.getSettings();
    const merged: PlatformSettings = {
      ...current,
      ...settings,
    };
    try {
      await setDoc(doc(db, 'settings', 'platform'), merged);
      await writeAuditLog({
        actor: admin,
        action: 'PLATFORM_SETTINGS_UPDATED',
        targetType: 'SETTINGS',
        targetId: 'platform',
        details: 'Updated global HSBC Capital platform settings.',
      });
      return { settings: merged, message: 'Platform settings updated.' };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/platform');
    }
  },

  getAuditLogs: async (): Promise<{ auditLogs: AuditLogItem[] }> => {
    await requireAdminActor();
    const auditLogs = await fetchAllCollection('auditLogs', hydrateAuditLog, 200);
    return { auditLogs: sortByIsoDesc(auditLogs, (a) => a.timestamp) };
  },

  deleteClient: async (customerIdOrUid: string) => {
    const admin = await requireAdminActor();
    const targetUser = await resolveUserDocByIdentifier(customerIdOrUid);
    if (!targetUser) throw new Error('Client account not found.');
    const emailHash = await sha256Hex(targetUser.email.trim().toLowerCase());

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', targetUser.id));
      batch.delete(doc(db, 'accountDirectory', targetUser.customerId));
      batch.delete(doc(db, 'accountDirectory', `email_${emailHash}`));
      if (targetUser.phoneHash) {
        batch.delete(doc(db, 'phoneRegistry', targetUser.phoneHash));
      }
      if (targetUser.ownReferralCode) {
        batch.delete(doc(db, 'referralCodes', targetUser.ownReferralCode));
      }
      await batch.commit();

      await writeAuditLog({
        actor: admin,
        action: 'CLIENT_DELETED',
        targetType: 'USER',
        targetId: targetUser.customerId,
        details: `Deleted client profile ${targetUser.customerId} (${targetUser.email}).`,
      });

      return {
        deletedCustomerId: targetUser.customerId,
        email: targetUser.email,
        message: 'Client account permanently deleted.',
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${targetUser.id}`);
    }
  },

  adjustClientBalance: async (payload: {
    customerId: string;
    amountUSD: number;
    description: string;
  }) => {
    const admin = await requireAdminActor();
    const targetUser = await resolveUserDocByIdentifier(payload.customerId);
    if (!targetUser) throw new Error('Client account not found.');
    const delta = round2(payload.amountUSD);
    if (!Number.isFinite(delta) || delta === 0) {
      throw new Error('Adjustment amount must be non-zero.');
    }

    const nowIso = new Date().toISOString();
    const ledgerId = generateId('led');
    const notifId = generateId('notif');
    const referenceNumber = generateRef('ADJ');
    const cleanDesc = payload.description.trim() || 'Administrative balance adjustment';

    try {
      const result = await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', targetUser.id);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error('Client account not found.');
        const prevBal = round2(Number(userSnap.data()?.balance || 0));
        const nextBal = round2(prevBal + delta);
        if (nextBal < 0) {
          throw new Error('Resulting balance cannot be negative.');
        }

        const ledgerEntry: LedgerEntry = {
          id: ledgerId,
          customerId: targetUser.customerId,
          type: 'ADMIN_BALANCE_ADJUSTMENT',
          amountUSD: delta,
          referenceId: referenceNumber,
          description: cleanDesc,
          balanceAfterUSD: nextBal,
          timestamp: nowIso,
        };

        tx.update(userRef, {
          balance: nextBal,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'ledger', ledgerId), {
          ...ledgerEntry,
          userId: targetUser.id,
        });
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: targetUser.id,
          customerId: targetUser.customerId,
          title: delta > 0 ? 'Balance Credited' : 'Balance Adjusted',
          message: `${cleanDesc} (${delta >= 0 ? '+' : ''}$${delta.toLocaleString()} USD, ref ${referenceNumber}).`,
          type: 'SYSTEM',
          read: false,
          timestamp: nowIso,
        });

        return {
          user: { ...targetUser, balance: nextBal },
          ledgerEntry,
          previousBalanceUSD: prevBal,
          newBalanceUSD: nextBal,
        };
      });

      await writeAuditLog({
        actor: admin,
        action: 'ADMIN_BALANCE_ADJUSTMENT',
        targetType: 'USER',
        targetId: targetUser.customerId,
        details: `${delta >= 0 ? '+' : ''}$${delta} USD (${cleanDesc})`,
      });

      return {
        ...result,
        referenceNumber,
        message: `${delta >= 0 ? 'Added' : 'Adjusted'} $${Math.abs(delta).toLocaleString()} USD (${referenceNumber}).`,
      };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('negative'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
    }
  },

  adjustClientMiningBalance: async (payload: {
    customerId: string;
    amountAethel: number;
    description: string;
    idempotencyKey?: string;
  }) => {
    const admin = await requireAdminActor();
    const targetUser = await resolveUserDocByIdentifier(payload.customerId);
    if (!targetUser) throw new Error('Client account not found.');
    const delta = round4(payload.amountAethel);
    if (!Number.isFinite(delta) || delta === 0) {
      throw new Error('Mining adjustment amount must be non-zero.');
    }

    const nowIso = new Date().toISOString();
    const logId = generateId('mlog');
    const notifId = generateId('notif');
    const referenceNumber = generateRef('MADJ');
    const cleanDesc = payload.description.trim() || 'Administrative mining coin adjustment';

    try {
      const result = await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', targetUser.id);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error('Client account not found.');
        const prevState = (userSnap.data()?.fintechState as Record<string, unknown>) || {};
        const prevAethel = round4(Number(prevState.aethelBalance || 0));
        const nextAethel = round4(prevAethel + delta);
        if (nextAethel < 0) {
          throw new Error('Resulting HSBC coin balance cannot be negative.');
        }

        const miningLogDoc = stripUndefined({
          id: logId,
          userId: targetUser.id,
          customerId: targetUser.customerId,
          packageName: 'Admin Adjustment',
          durationSeconds: 0,
          aethelEarned: Math.abs(delta),
          usdtEquivalent: round2(Math.abs(delta) * TOKEN_PRICE_USDT),
          hashRateTH: 0,
          startedAt: nowIso,
          completedAt: nowIso,
          recordType: 'ADMIN_ADJUSTMENT',
          referenceNumber,
          description: cleanDesc,
          adjustedByEmail: admin.email,
          idempotencyKey: payload.idempotencyKey || logId,
          balanceBeforeAethel: prevAethel,
          balanceAfterAethel: nextAethel,
        });

        tx.update(userRef, {
          fintechState: {
            ...prevState,
            aethelBalance: nextAethel,
          },
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'miningLogs', logId), miningLogDoc);
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: targetUser.id,
          customerId: targetUser.customerId,
          title: 'HSBC Mining Balance Updated',
          message: `${cleanDesc} (${delta >= 0 ? '+' : ''}${delta.toLocaleString()} HSBC, ref ${referenceNumber}).`,
          type: 'MINING',
          read: false,
          timestamp: nowIso,
        });

        return {
          user: {
            ...targetUser,
            fintechState: { ...(targetUser.fintechState || {}), aethelBalance: nextAethel },
          },
          miningLog: hydrateMiningLog(logId, miningLogDoc as Record<string, unknown>),
          previousBalanceAethel: prevAethel,
          newBalanceAethel: nextAethel,
        };
      });

      await writeAuditLog({
        actor: admin,
        action: 'ADMIN_MINING_ADJUSTMENT',
        targetType: 'USER',
        targetId: targetUser.customerId,
        details: `${delta >= 0 ? '+' : ''}${delta} HSBC (${cleanDesc})`,
      });

      return {
        ...result,
        referenceNumber,
        message: `Credited ${delta >= 0 ? '+' : ''}${delta.toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC (${referenceNumber}).`,
      };
    } catch (err) {
      if (err instanceof Error && (err.message.includes('not found') || err.message.includes('negative'))) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
    }
  },

  // --- Admin Support Messaging ---
  getAdminSupportThreads: async (): Promise<{ threads: SupportThread[] }> => {
    await requireAdminActor();
    try {
      const snap = await getDocs(
        query(collection(db, 'supportThreads'), orderBy('lastMessageAt', 'desc'), limit(200))
      );
      return {
        threads: snap.docs.map((d) =>
          hydrateSupportThread(d.id, d.data() as Record<string, unknown>)
        ),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'supportThreads');
    }
  },

  getAdminSupportMessages: async (
    clientIdentifier: string,
    markRead = true
  ): Promise<{ thread: SupportThread | null; messages: SupportMessage[]; client: User | null }> => {
    await requireAdminActor();
    const client = await resolveUserDocByIdentifier(clientIdentifier);
    const threadUid = client?.id || clientIdentifier;
    const threadRef = doc(db, 'supportThreads', threadUid);

    try {
      const threadSnap = await getDoc(threadRef);
      if (!threadSnap.exists()) {
        return { thread: null, messages: [], client };
      }
      let thread = hydrateSupportThread(threadSnap.id, threadSnap.data() as Record<string, unknown>);
      const msgSnap = await getDocs(
        query(
          collection(db, 'supportThreads', threadUid, 'messages'),
          orderBy('createdAt', 'asc'),
          limit(200)
        )
      );
      const messages = msgSnap.docs.map((d) =>
        hydrateSupportMessage(d.id, d.data() as Record<string, unknown>)
      );

      if (markRead && (thread.unreadByAdminCount > 0 || messages.some((m) => m.senderRole === 'CLIENT' && !m.readByAdmin))) {
        const nowIso = new Date().toISOString();
        const batch = writeBatch(db);
        if (thread.unreadByAdminCount > 0) {
          batch.update(threadRef, { unreadByAdminCount: 0, updatedAt: nowIso });
          thread = { ...thread, unreadByAdminCount: 0, updatedAt: nowIso };
        }
        messages.forEach((m, idx) => {
          if (m.senderRole === 'CLIENT' && !m.readByAdmin) {
            batch.update(doc(db, 'supportThreads', threadUid, 'messages', m.id), {
              readByAdmin: true,
            });
            messages[idx] = { ...m, readByAdmin: true };
          }
        });
        await batch.commit().catch(() => {});
      }

      return { thread, messages, client };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `supportThreads/${threadUid}`);
    }
  },

  markSupportThreadReadByAdmin: async (clientIdentifier: string) => {
    const res = await api.getAdminSupportMessages(clientIdentifier, true);
    return { thread: res.thread };
  },

  sendAdminSupportReply: async (clientIdentifier: string, body: string) => {
    const admin = await requireAdminActor();
    const cleanBody = body.trim();
    if (!cleanBody) {
      throw new Error('Reply message cannot be empty.');
    }

    const client = await resolveUserDocByIdentifier(clientIdentifier);
    if (!client) {
      throw new Error('Client account not found for this conversation.');
    }

    const threadUid = client.id;
    const nowIso = new Date().toISOString();
    const msgId = generateId('msg');
    const threadRef = doc(db, 'supportThreads', threadUid);
    const msgRef = doc(db, 'supportThreads', threadUid, 'messages', msgId);
    const preview = cleanBody.slice(0, 220);

    try {
      const existingSnap = await getDoc(threadRef);
      const batch = writeBatch(db);
      let threadResult: SupportThread;

      if (!existingSnap.exists()) {
        const newThread: SupportThread = {
          id: threadUid,
          userId: threadUid,
          customerId: client.customerId,
          clientName: client.fullName,
          clientEmail: client.email,
          lastMessagePreview: preview,
          lastMessageSenderRole: 'ADMIN',
          lastMessageAt: nowIso,
          unreadByAdminCount: 0,
          unreadByClientCount: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        batch.set(threadRef, newThread);
        threadResult = newThread;
      } else {
        const prevThread = hydrateSupportThread(
          existingSnap.id,
          existingSnap.data() as Record<string, unknown>
        );
        batch.update(threadRef, {
          lastMessagePreview: preview,
          lastMessageSenderRole: 'ADMIN',
          lastMessageAt: nowIso,
          unreadByAdminCount: 0,
          unreadByClientCount: increment(1),
          updatedAt: nowIso,
        });
        threadResult = {
          ...prevThread,
          lastMessagePreview: preview,
          lastMessageSenderRole: 'ADMIN',
          lastMessageAt: nowIso,
          unreadByAdminCount: 0,
          unreadByClientCount: (prevThread.unreadByClientCount || 0) + 1,
          updatedAt: nowIso,
        };
      }

      batch.set(msgRef, {
        id: msgId,
        threadId: threadUid,
        userId: threadUid,
        customerId: client.customerId,
        senderId: admin.id,
        senderName: admin.fullName || 'HSBC Support Desk',
        senderRole: 'ADMIN',
        body: cleanBody,
        readByAdmin: true,
        readByClient: false,
        createdAt: serverTimestamp(),
      });

      const notifId = generateId('notif');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: threadUid,
        customerId: client.customerId,
        title: 'New Support Reply',
        message: `HSBC Support replied: "${cleanBody.slice(0, 120)}"`,
        type: 'SYSTEM',
        read: false,
        timestamp: nowIso,
      });

      await batch.commit();

      return {
        thread: threadResult,
        message: {
          id: msgId,
          threadId: threadUid,
          userId: threadUid,
          customerId: client.customerId,
          senderId: admin.id,
          senderName: admin.fullName || 'HSBC Support Desk',
          senderRole: 'ADMIN' as const,
          body: cleanBody,
          readByAdmin: true,
          readByClient: false,
          createdAt: nowIso,
        },
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `supportThreads/${threadUid}/messages/${msgId}`);
    }
  },

  subscribeAdminSupport: (
    selectedThreadId: string | null,
    onThreads: (threads: SupportThread[]) => void,
    onMessages: (messages: SupportMessage[]) => void,
    onError?: (err: Error) => void
  ): (() => void) => {
    if (!auth.currentUser) return () => {};

    const unsubThreads = onSnapshot(
      query(collection(db, 'supportThreads'), orderBy('lastMessageAt', 'desc'), limit(200)),
      (snap) => {
        onThreads(
          snap.docs.map((d) => hydrateSupportThread(d.id, d.data() as Record<string, unknown>))
        );
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'supportThreads');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    let unsubMsgs = () => {};
    let cancelled = false;
    if (selectedThreadId) {
      (async () => {
        const resolved = await resolveUserDocByIdentifier(selectedThreadId).catch(() => null);
        if (cancelled) return;
        const threadUid = resolved?.id || selectedThreadId;
        unsubMsgs = onSnapshot(
          query(
            collection(db, 'supportThreads', threadUid, 'messages'),
            orderBy('createdAt', 'asc'),
            limit(200)
          ),
          (snap) => {
            onMessages(
              snap.docs.map((d) =>
                hydrateSupportMessage(d.id, d.data() as Record<string, unknown>)
              )
            );
          },
          (err) => {
            try {
              handleFirestoreError(err, OperationType.LIST, `supportThreads/${threadUid}/messages`);
            } catch (wrapped) {
              onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
            }
          }
        );
      })();
    }

    return () => {
      cancelled = true;
      unsubThreads();
      unsubMsgs();
    };
  },
};
