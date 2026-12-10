import React, { useState, useMemo, useEffect } from 'react';
import { api } from '../../lib/api.ts';
import { CRYPTO_NETWORK_CHANNELS, resolveWalletForChannel } from '../../lib/cryptoChannels.ts';
import {
  calculateLoanQuote,
  calculateRequiredCollateral,
  evaluateLoanEligibility,
  assessClientLoanLimit,
  LOAN_ELIGIBILITY_ERROR,
  DEFAULT_MIN_LOAN_USD,
  DEFAULT_MAX_LOAN_USD,
  DEFAULT_COLLATERAL_THRESHOLD_USD,
  DEFAULT_COLLATERAL_SMALL_PERCENT,
  DEFAULT_COLLATERAL_LARGE_PERCENT,
  DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
  DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
} from '../../lib/fintechData.ts';
import type {
  LoanOffer,
  LoanApplication,
  LoanRepayment,
  LoanLimitAssessment,
  ClientFinancialOverview,
  User,
  LedgerEntry,
  CryptoWallet,
  DepositRequest,
  PlatformSettings,
  CollateralDepositPrefill,
} from '../../types/index.ts';
import {
  Landmark,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  DollarSign,
  Lock,
  CheckCircle2,
  Clock,
  ArrowRight,
  ArrowLeft,
  XCircle,
  X,
} from 'lucide-react';

interface LoansPanelProps {
  user: User;
  offers: LoanOffer[];
  loans: LoanApplication[];
  repayments: LoanRepayment[];
  overview: ClientFinancialOverview;
  ledger: LedgerEntry[];
  wallets: CryptoWallet[];
  deposits?: DepositRequest[];
  settings: PlatformSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
  onReturnToDashboard?: () => void;
  onGoToCollateralDeposit?: (prefill: CollateralDepositPrefill) => void;
}

type BorrowStep = 'requirements' | 'application' | 'borrow_now' | 'collateral';

type CollateralDisplayStatus =
  | 'NOT_REQUIRED'
  | 'AWAITING_PAYMENT'
  | 'COLLATERAL_RECEIVED'
  | 'PAYMENT_FAILED'
  | 'RELEASED';

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtWholeUSD = (v: number) => `$${Math.round(v).toLocaleString()}`;

const PRESET_AMOUNTS = [5000, 10000, 25000, 50000, 100000, 250000, 500000, 800000];

function amountToSliderValue(amount: number, min: number, max: number): number {
  if (max <= min) return 0;
  const clamped = Math.max(min, Math.min(max, amount));
  const ratio = Math.log(clamped / min) / Math.log(max / min);
  return Math.round(ratio * 1000);
}

function sliderValueToAmount(sliderVal: number, min: number, max: number): number {
  if (max <= min) return min;
  const ratio = Math.max(0, Math.min(1, sliderVal / 1000));
  const raw = min * Math.pow(max / min, ratio);
  const step = raw >= 100000 ? 5000 : raw >= 20000 ? 1000 : 500;
  const rounded = Math.round(raw / step) * step;
  return Math.max(min, Math.min(max, rounded));
}

function resolveLoanCollateralState(
  loan: LoanApplication,
  deposits: DepositRequest[]
): {
  status: CollateralDisplayStatus;
  label: string;
  badgeStyle: string;
  latestDeposit?: DepositRequest;
} {
  if (!loan.collateralRequired || loan.collateralStatus === 'NOT_REQUIRED') {
    return {
      status: 'NOT_REQUIRED',
      label: 'No Collateral',
      badgeStyle: 'bg-slate-100 text-[#6B7280]',
    };
  }

  if (loan.collateralStatus === 'RELEASED') {
    return {
      status: 'RELEASED',
      label: 'Collateral Released',
      badgeStyle: 'bg-slate-100 text-[#1A1D26]',
    };
  }

  const matchingDeposits = deposits
    .filter(
      (d) =>
        d.id === loan.collateralDepositId ||
        d.loanId === loan.id ||
        (d.proofNote && d.proofNote.includes(loan.id))
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const latestDeposit = matchingDeposits[0];
  const requiredUSD = loan.collateralRequiredUSD || 0;

  const hasVerifiedDeposit = matchingDeposits.some(
    (d) =>
      d.status === 'CONFIRMED' &&
      d.intendedAmountUSD >= requiredUSD &&
      (!d.txHash || d.blockchainVerification?.verified !== false)
  );

  if (loan.collateralStatus === 'VERIFIED' || hasVerifiedDeposit) {
    return {
      status: 'COLLATERAL_RECEIVED',
      label: 'Collateral Received',
      badgeStyle: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      latestDeposit,
    };
  }

  if (
    loan.collateralStatus === 'REJECTED' ||
    (latestDeposit && latestDeposit.status === 'REJECTED')
  ) {
    return {
      status: 'PAYMENT_FAILED',
      label: 'Payment Failed',
      badgeStyle: 'bg-rose-50 text-rose-700 border border-rose-200',
      latestDeposit,
    };
  }

  return {
    status: 'AWAITING_PAYMENT',
    label: 'Awaiting Payment',
    badgeStyle: 'bg-[#FFF0E5] text-[#D95800] border border-[#FADBC5]',
    latestDeposit,
  };
}

export const LoansPanel: React.FC<LoansPanelProps> = ({
  user,
  offers,
  loans,
  repayments,
  overview,
  ledger,
  wallets,
  deposits = [],
  settings,
  onRefresh,
  onNotify,
  onReturnToDashboard,
  onGoToCollateralDeposit,
}) => {
  const activeOffers = offers.filter((o) => o.status === 'ACTIVE');
  const [selectedOfferId, setSelectedOfferId] = useState<string>(() => activeOffers[0]?.id || '');
  const currentOffer = activeOffers.find((o) => o.id === selectedOfferId) || activeOffers[0];

  const [step, setStep] = useState<BorrowStep>('requirements');
  const [assessment, setAssessment] = useState<LoanLimitAssessment | null>(null);
  const [checkingLimit, setCheckingLimit] = useState<boolean>(false);
  const [activityAlertVisible, setActivityAlertVisible] = useState<boolean>(false);
  const [limitAlert, setLimitAlert] = useState<{
    assessedLimitUSD: number;
    offerName: string;
  } | null>(null);

  const minAllowed = currentOffer
    ? Math.max(currentOffer.minLoanUSD, settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD)
    : settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD;
  const offerMaxAllowed = currentOffer
    ? Math.max(
        minAllowed,
        Math.min(currentOffer.maxLoanUSD, settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD)
      )
    : settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD;

  const effectiveMaxLimit = assessment
    ? assessment.assessedLimitUSD > 0
      ? Math.max(minAllowed, Math.min(offerMaxAllowed, assessment.assessedLimitUSD))
      : minAllowed
    : offerMaxAllowed;

  const [amountStr, setAmountStr] = useState<string>(() => String(minAllowed));
  const [durationMonths, setDurationMonths] = useState<number>(
    () => currentOffer?.durationOptionsMonths[0] || 6
  );
  const [purpose, setPurpose] = useState<string>('Working capital');
  const [showSchedule, setShowSchedule] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Payment channel selection for Collateral -> Deposit redirect
  const channelOptions = useMemo(() => {
    const withStatus = CRYPTO_NETWORK_CHANNELS.map((ch) => ({
      channel: ch,
      wallet: resolveWalletForChannel(ch, wallets),
    }));
    const activeOnly = withStatus.filter((o) => Boolean(o.wallet));
    return activeOnly.length > 0 ? activeOnly : withStatus;
  }, [wallets]);

  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    () => channelOptions[0]?.channel.id || CRYPTO_NETWORK_CHANNELS[0].id
  );
  const [loanChannelById, setLoanChannelById] = useState<Record<string, string>>({});

  const [repayAmountByLoan, setRepayAmountByLoan] = useState<Record<string, string>>({});
  const [infoReplyByLoan, setInfoReplyByLoan] = useState<Record<string, string>>({});
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!channelOptions.some((o) => o.channel.id === selectedChannelId) && channelOptions[0]) {
      setSelectedChannelId(channelOptions[0].channel.id);
    }
  }, [channelOptions, selectedChannelId]);

  useEffect(() => {
    if (!currentOffer) return;
    setDurationMonths((prev) =>
      currentOffer.durationOptionsMonths.includes(prev)
        ? prev
        : currentOffer.durationOptionsMonths[0] || 6
    );
    const num = parseFloat(amountStr) || 0;
    if (num < minAllowed || num > effectiveMaxLimit) {
      setAmountStr(String(minAllowed));
    }
  }, [currentOffer?.id, minAllowed, effectiveMaxLimit]);

  useEffect(() => {
    if (!limitAlert) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLimitAlert(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [limitAlert]);

  const handleSelectOffer = (offer: LoanOffer) => {
    setSelectedOfferId(offer.id);
    setDurationMonths(offer.durationOptionsMonths[0] || 6);
    const nextMin = Math.max(offer.minLoanUSD, settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD);
    setAmountStr(String(nextMin));
    setAssessment(null);
    setActivityAlertVisible(false);
    setStep('requirements');
    setError(null);
  };

  const principal = Math.max(0, parseFloat(amountStr) || 0);
  const sliderVal = useMemo(
    () => amountToSliderValue(principal || minAllowed, minAllowed, effectiveMaxLimit),
    [principal, minAllowed, effectiveMaxLimit]
  );

  const quote = useMemo(() => {
    if (!currentOffer) return null;
    return calculateLoanQuote(
      principal,
      currentOffer.monthlyInterestRatePercent,
      durationMonths,
      currentOffer.repaymentFrequency
    );
  }, [currentOffer, principal, durationMonths]);

  const collateralPreview = useMemo(() => {
    if (!currentOffer) return null;
    return calculateRequiredCollateral(principal, currentOffer, settings);
  }, [principal, currentOffer, settings]);

  const liveEligibility = useMemo(
    () =>
      evaluateLoanEligibility({
        user,
        offer: currentOffer,
        settings,
        ledger,
      }),
    [user, currentOffer, settings, ledger]
  );

  const handleCheckLoanLimit = async () => {
    if (!currentOffer) return;
    setError(null);
    setActivityAlertVisible(false);
    setCheckingLimit(true);
    try {
      let assessed: LoanLimitAssessment;
      try {
        const res = await api.assessLoanLimit(currentOffer.id);
        assessed = res.assessment;
      } catch {
        assessed = assessClientLoanLimit({
          user,
          offer: currentOffer,
          settings,
          ledger,
          overview,
          repayments,
        });
      }
      setAssessment(assessed);
      const boundedDefault = Math.max(
        minAllowed,
        Math.min(
          assessed.assessedLimitUSD > 0 ? assessed.assessedLimitUSD : minAllowed,
          Math.max(minAllowed, Math.min(assessed.assessedLimitUSD, 10000))
        )
      );
      setAmountStr(String(boundedDefault));
      setStep('application');
      setLimitAlert({
        assessedLimitUSD: assessed.assessedLimitUSD,
        offerName: currentOffer.name,
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to run loan limit assessment right now.');
    } finally {
      setCheckingLimit(false);
    }
  };

  const handleContinueToApply = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!assessment || assessment.assessedLimitUSD <= 0) {
      setError('Your account is not currently eligible for a loan limit.');
      return;
    }
    if (principal < minAllowed || principal > effectiveMaxLimit) {
      setError(
        `Choose an amount between ${fmtWholeUSD(minAllowed)} and ${fmtWholeUSD(effectiveMaxLimit)}.`
      );
      return;
    }
    if (!purpose.trim() || purpose.trim().length < 3) {
      setError('Enter the purpose of your loan.');
      return;
    }
    setActivityAlertVisible(false);
    setStep('borrow_now');
  };

  const getOptionByChannelId = (channelId?: string) =>
    channelOptions.find((o) => o.channel.id === channelId) || channelOptions[0];

  const redirectLoanToDeposit = (loan: LoanApplication, channelId?: string) => {
    const picked = getOptionByChannelId(channelId);
    if (!onGoToCollateralDeposit) return;
    onGoToCollateralDeposit({
      loanId: loan.id,
      loanReferenceNumber: loan.referenceNumber,
      amountUSD: loan.collateralRequiredUSD || collateralPreview?.collateralRequiredUSD || 0,
      currency: picked?.channel.currency || 'USDT',
      network: picked?.wallet?.network || picked?.channel.canonicalNetwork,
    });
  };

  const submitApplication = async (
    proceedWithCollateralArrangement: boolean,
    redirectToDepositAfter = false
  ) => {
    if (!currentOffer) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.applyForLoan({
        offerId: currentOffer.id,
        principalAmountUSD: principal,
        durationMonths,
        purpose: purpose.trim(),
        proceedWithCollateralArrangement,
      });
      await onRefresh();
      setActivityAlertVisible(false);
      setStep('requirements');

      if (res.loan.collateralRequired) {
        onNotify(
          `Loan ${res.loan.referenceNumber} recorded — Awaiting Payment for collateral.`,
          'info'
        );
        if (redirectToDepositAfter) {
          redirectLoanToDeposit(res.loan, selectedChannelId);
        }
      } else {
        onNotify(res.message, 'info');
      }
    } catch (err: any) {
      if (err?.message === LOAN_ELIGIBILITY_ERROR) {
        setActivityAlertVisible(true);
      } else {
        setError(err?.message || 'Loan application failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBorrowNow = async () => {
    if (!currentOffer) return;
    setError(null);

    const hasHistory = assessment ? assessment.hasRequiredHistory : liveEligibility.hasRequiredHistory;
    const kycOk = assessment ? assessment.kycOk : liveEligibility.kycOk;

    if (!hasHistory) {
      setActivityAlertVisible(true);
      return;
    }
    if (!kycOk) {
      setError('Verified KYC status is required before submitting this loan application.');
      return;
    }
    await submitApplication(false, false);
  };

  const handleRepay = async (loan: LoanApplication) => {
    const raw = parseFloat(
      repayAmountByLoan[loan.id] ||
        String(Math.min(loan.monthlyRepaymentUSD, loan.outstandingBalanceUSD))
    );
    if (!raw || raw <= 0) return;
    setActionLoadingId(loan.id);
    setError(null);
    try {
      const res = await api.repayLoan(loan.id, raw, 'Client portal repayment');
      setRepayAmountByLoan((prev) => ({ ...prev, [loan.id]: '' }));
      await onRefresh();
      onNotify(res.message, 'success');
    } catch (err: any) {
      setError(err.message || 'Repayment failed.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReplyInfo = async (loanId: string) => {
    const reply = (infoReplyByLoan[loanId] || '').trim();
    if (!reply) return;
    setActionLoadingId(loanId);
    setError(null);
    try {
      const res = await api.respondLoanInfo(loanId, reply);
      setInfoReplyByLoan((prev) => ({ ...prev, [loanId]: '' }));
      await onRefresh();
      onNotify(res.message, 'info');
    } catch (err: any) {
      setError(err.message || 'Failed to submit details.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const visiblePresets = PRESET_AMOUNTS.filter(
    (amt) => amt >= minAllowed && amt <= effectiveMaxLimit
  );
  const thresholdDisplay =
    currentOffer?.collateralThresholdUSD ??
    settings.collateralThresholdUSD ??
    DEFAULT_COLLATERAL_THRESHOLD_USD;
  const smallPctDisplay =
    currentOffer?.collateralSmallPercent ??
    settings.defaultCollateralSmallPercent ??
    DEFAULT_COLLATERAL_SMALL_PERCENT;
  const largePctDisplay =
    currentOffer?.collateralLargePercent ??
    settings.defaultCollateralLargePercent ??
    DEFAULT_COLLATERAL_LARGE_PERCENT;
  const graceDaysDisplay =
    currentOffer?.lateRepaymentGraceDays ??
    settings.lateRepaymentGraceDays ??
    DEFAULT_LATE_REPAYMENT_GRACE_DAYS;
  const lateFeeDisplay =
    currentOffer?.lateRepaymentFeePercent ??
    settings.lateRepaymentFeePercent ??
    DEFAULT_LATE_REPAYMENT_FEE_PERCENT;

  const selectedOption = getOptionByChannelId(selectedChannelId);

  return (
    <div className="space-y-5">
      {/* Loan Limit Assessment Alert Modal */}
      {limitAlert && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="loan-limit-alert-title"
          aria-describedby="loan-limit-alert-message"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div className="relative w-full max-w-md rounded-3xl bg-white p-6 sm:p-7 shadow-2xl border border-slate-100 space-y-5">
            <button
              type="button"
              onClick={() => setLimitAlert(null)}
              aria-label="Close loan limit alert"
              className="absolute right-4 top-4 w-8 h-8 rounded-full bg-[#F3F2F8] hover:bg-slate-200 text-[#6B7280] hover:text-[#1A1D26] flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-col items-center text-center space-y-3 pt-1">
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                  limitAlert.assessedLimitUSD > 0
                    ? 'bg-emerald-50 text-emerald-600'
                    : 'bg-amber-50 text-amber-600'
                }`}
              >
                {limitAlert.assessedLimitUSD > 0 ? (
                  <CheckCircle2 className="w-8 h-8" />
                ) : (
                  <AlertCircle className="w-8 h-8" />
                )}
              </div>

              <div className="space-y-1.5">
                <div
                  id="loan-limit-alert-title"
                  className="text-xs font-extrabold uppercase tracking-wider text-[#FA6800]"
                >
                  {limitAlert.offerName}
                </div>
                <p
                  id="loan-limit-alert-message"
                  data-testid="loan-limit-alert-message"
                  className="text-base sm:text-lg font-extrabold text-[#1A1D26] leading-snug"
                >
                  {limitAlert.assessedLimitUSD > 0
                    ? `Congratulations! You qualify for a loan limit of up to ${fmtWholeUSD(
                        limitAlert.assessedLimitUSD
                      )}`
                    : 'Your account does not currently qualify for a loan limit.'}
                </p>
                {limitAlert.assessedLimitUSD > 0 && (
                  <p className="text-xs text-[#6B7280]">
                    You can select any amount up to {fmtWholeUSD(limitAlert.assessedLimitUSD)} on your loan application.
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setLimitAlert(null)}
              data-testid="loan-limit-alert-ok"
              className="w-full min-h-[46px] py-3 px-5 rounded-2xl aeth-gradient hover:opacity-95 text-white font-extrabold text-xs tracking-wide cursor-pointer shadow-xs"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Compact Balances Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="aeth-card p-4">
          <div className="text-[11px] text-[#6B7280]">Outstanding</div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-[#1A1D26] mt-0.5">
            {fmtUSD(overview.outstandingLoanBalanceUSD)}
          </div>
        </div>
        <div className="aeth-card p-4">
          <div className="text-[11px] text-[#6B7280]">Available</div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-[#1A1D26] mt-0.5">
            {fmtUSD(overview.availableBalanceUSD)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#FFF0E5] p-4 shadow-xs">
          <div className="text-[11px] text-[#6B7280]">Total Repaid</div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-[#FA6800] mt-0.5">
            {fmtUSD(repayments.reduce((s, r) => s + r.amountUSD, 0))}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Borrow Card */}
      {currentOffer && (
        <div className="aeth-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl aeth-gradient text-white flex items-center justify-center shrink-0">
                <Landmark className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#1A1D26]">
                  {step === 'requirements' && 'Loan Conditions'}
                  {step === 'application' && 'Loan Application'}
                  {step === 'borrow_now' && 'Confirm Loan'}
                  {step === 'collateral' && 'Collateral Deposit'}
                </h2>
                <div className="text-xs text-[#6B7280]">{currentOffer.name}</div>
              </div>
            </div>

            {activeOffers.length > 1 && step === 'requirements' && (
              <div className="flex flex-wrap gap-1.5">
                {activeOffers.map((offer) => (
                  <button
                    key={offer.id}
                    type="button"
                    onClick={() => handleSelectOffer(offer)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      currentOffer.id === offer.id
                        ? 'bg-[#FA6800] text-white'
                        : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
                    }`}
                  >
                    {offer.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* STEP 1: BRIEF LOAN CONDITIONS */}
          {step === 'requirements' && (
            <div className="space-y-4">
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <li className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">• Loan amount</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {fmtWholeUSD(minAllowed)} – {fmtWholeUSD(offerMaxAllowed)}
                  </span>
                </li>
                <li className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">• Interest rate</span>
                  <span className="font-mono font-bold text-[#FA6800]">
                    {currentOffer.monthlyInterestRatePercent}% / month
                  </span>
                </li>
                <li className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">• Repayment period</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {currentOffer.durationOptionsMonths.join(', ')} months
                  </span>
                </li>
                <li className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">• Repayment frequency</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {currentOffer.repaymentFrequency === 'BIWEEKLY' ? 'Bi-Weekly' : 'Monthly'}
                  </span>
                </li>
                <li className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">• Collateral</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {currentOffer.requiresCollateral !== false
                      ? `${largePctDisplay}% above ${fmtWholeUSD(thresholdDisplay)}`
                      : 'None'}
                  </span>
                </li>
                <li className="p-3 rounded-xl bg-[#F3F2F8] flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">• Late repayment</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {graceDaysDisplay}d grace · {lateFeeDisplay}%/mo fee
                  </span>
                </li>
              </ul>

              <button
                type="button"
                disabled={checkingLimit}
                onClick={handleCheckLoanLimit}
                className="w-full min-h-[46px] py-3 px-5 rounded-2xl aeth-gradient hover:opacity-95 disabled:opacity-50 text-white font-extrabold text-xs tracking-wide flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                <span>{checkingLimit ? 'CHECKING LIMIT...' : 'CHECK MY LOAN LIMIT'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* STEP 2: ASSESSED LIMIT & LOAN APPLICATION */}
          {step === 'application' && assessment && quote && collateralPreview && (
            <form onSubmit={handleContinueToApply} className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#FFF0E5] border border-[#FADBC5] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-extrabold text-[#1A1D26]">
                    {assessment.assessedLimitUSD > 0 ? (
                      <>
                        Assessed loan limit:{' '}
                        <span className="font-mono text-[#FA6800]">
                          {fmtWholeUSD(assessment.assessedLimitUSD)}
                        </span>
                      </>
                    ) : (
                      'Account not eligible for a credit limit'
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[#6B7280] mt-0.5">
                    Txs {assessment.completedTransactions}/{assessment.requiredTransactions} · KYC{' '}
                    {user.kycStatus}
                  </div>
                </div>
                <span className="font-mono text-sm font-extrabold text-[#FA6800]">
                  {fmtWholeUSD(assessment.assessedLimitUSD)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#6B7280]">Loan Amount (USD)</label>
                    <span className="text-[11px] font-mono text-[#6B7280]">
                      {fmtWholeUSD(minAllowed)} – {fmtWholeUSD(effectiveMaxLimit)}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={minAllowed}
                    max={effectiveMaxLimit}
                    step="100"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                    Repayment Period
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {currentOffer.durationOptionsMonths.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDurationMonths(m)}
                        className={`flex-1 min-h-[42px] px-2.5 rounded-xl text-xs font-mono font-bold cursor-pointer ${
                          durationMonths === m
                            ? 'bg-[#FA6800] text-white'
                            : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
                        }`}
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <input
                  type="range"
                  min={0}
                  max={1000}
                  value={sliderVal}
                  aria-label="Loan Amount Range"
                  onChange={(e) =>
                    setAmountStr(
                      String(sliderValueToAmount(Number(e.target.value), minAllowed, effectiveMaxLimit))
                    )
                  }
                  className="w-full accent-[#FA6800] cursor-pointer"
                />
                <div className="flex flex-wrap gap-1.5">
                  {visiblePresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmountStr(String(preset))}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold cursor-pointer ${
                        Math.round(principal) === preset
                          ? 'bg-[#FA6800] text-white'
                          : 'bg-[#F3F2F8] text-[#6B7280] hover:text-[#1A1D26]'
                      }`}
                    >
                      ${preset >= 1000 ? `${preset / 1000}K` : preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Brief Terms Summary */}
              <ul className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1.5 text-xs">
                <li className="flex justify-between">
                  <span className="text-[#6B7280]">Interest rate</span>
                  <span className="font-mono font-semibold text-[#FA6800]">
                    {quote.monthlyInterestRatePercent}% / mo
                  </span>
                </li>
                <li className="flex justify-between">
                  <span className="text-[#6B7280]">
                    Instalment ({currentOffer.repaymentFrequency === 'BIWEEKLY' ? 'bi-weekly' : 'monthly'})
                  </span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {fmtUSD(quote.periodicRepaymentUSD)}
                  </span>
                </li>
                <li className="flex justify-between">
                  <span className="text-[#6B7280]">Total repayment</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">
                    {fmtUSD(quote.totalRepaymentUSD)}
                  </span>
                </li>
                {collateralPreview.collateralRequired && (
                  <li className="flex justify-between">
                    <span className="text-[#6B7280]">
                      Collateral ({collateralPreview.collateralPercent}%)
                    </span>
                    <span className="font-mono font-bold text-[#D95800]">
                      {fmtUSD(collateralPreview.collateralRequiredUSD)}
                    </span>
                  </li>
                )}
              </ul>

              <div>
                <button
                  type="button"
                  onClick={() => setShowSchedule((prev) => !prev)}
                  className="text-xs font-semibold text-[#FA6800] flex items-center gap-1 cursor-pointer"
                >
                  {showSchedule ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>
                    {showSchedule ? 'Hide' : 'View'} Schedule ({quote.schedule.length})
                  </span>
                </button>
                {showSchedule && (
                  <div className="mt-2 max-h-44 overflow-y-auto rounded-2xl bg-[#F3F2F8]">
                    <table className="w-full text-[11px] font-mono">
                      <thead className="bg-white/70 text-[#6B7280]">
                        <tr>
                          <th className="p-2 text-left">#</th>
                          <th className="p-2 text-left">Due</th>
                          <th className="p-2 text-right">Instalment</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60 text-[#1A1D26]">
                        {quote.schedule.map((row) => (
                          <tr key={row.installmentNumber}>
                            <td className="p-2">{row.installmentNumber}</td>
                            <td className="p-2">{new Date(row.dueDate).toLocaleDateString()}</td>
                            <td className="p-2 text-right font-bold">{fmtUSD(row.totalPaymentUSD)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Loan Purpose</label>
                <input
                  type="text"
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Purpose of loan"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('requirements');
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
                <button
                  type="submit"
                  disabled={!assessment || assessment.assessedLimitUSD <= 0}
                  className="flex-1 min-h-[44px] py-2.5 px-5 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-extrabold text-xs tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>CONTINUE TO APPLY</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: BORROW NOW */}
          {step === 'borrow_now' && quote && collateralPreview && (
            <div className="space-y-4">
              <ul className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1.5 text-xs">
                <li className="flex justify-between">
                  <span className="text-[#6B7280]">Loan amount</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">{fmtUSD(principal)}</span>
                </li>
                <li className="flex justify-between">
                  <span className="text-[#6B7280]">Interest &amp; period</span>
                  <span className="font-mono font-semibold text-[#1A1D26]">
                    {quote.monthlyInterestRatePercent}%/mo · {durationMonths} months
                  </span>
                </li>
                <li className="flex justify-between">
                  <span className="text-[#6B7280]">Total repayment</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">
                    {fmtUSD(quote.totalRepaymentUSD)}
                  </span>
                </li>
                {collateralPreview.collateralRequired && (
                  <li className="flex justify-between">
                    <span className="text-[#6B7280]">Required collateral</span>
                    <span className="font-mono font-bold text-[#D95800]">
                      {fmtUSD(collateralPreview.collateralRequiredUSD)} ({collateralPreview.collateralPercent}%)
                    </span>
                  </li>
                )}
              </ul>

              {activityAlertVisible ? (
                <div className="p-4 rounded-2xl bg-[#FFF0E5] border border-[#FADBC5] space-y-3">
                  <div className="flex items-start gap-2.5 text-xs text-[#1A1D26]">
                    <AlertCircle className="w-4 h-4 text-[#D95800] shrink-0 mt-0.5" />
                    <span>{LOAN_ELIGIBILITY_ERROR}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setStep('collateral');
                      }}
                      className="min-h-[44px] px-4 py-2.5 rounded-2xl aeth-gradient hover:opacity-95 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      <span>Collateral</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => (onReturnToDashboard ? onReturnToDashboard() : setStep('requirements'))}
                      className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-white border border-[#FADBC5] text-[#1A1D26] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Continue Transacting</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStep('application')}
                    className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleBorrowNow}
                    className="flex-1 min-h-[44px] py-2.5 px-5 rounded-2xl aeth-gradient hover:opacity-95 disabled:opacity-40 text-white font-extrabold text-xs tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{submitting ? 'PROCESSING...' : 'BORROW NOW'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: COLLATERAL -> DEPOSIT REDIRECT */}
          {step === 'collateral' && quote && collateralPreview && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#FFF0E5] border border-[#FADBC5] flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold text-[#D95800]">Required Collateral</div>
                  <div className="text-xl font-extrabold font-mono text-[#1A1D26] tabular-nums">
                    {fmtUSD(collateralPreview.collateralRequiredUSD)}
                  </div>
                </div>
                <div className="text-right text-xs font-mono text-[#6B7280]">
                  <div>{collateralPreview.collateralPercent}% of {fmtWholeUSD(principal)}</div>
                  <div className="text-[#D95800] font-bold">Awaiting Payment</div>
                </div>
              </div>

              <ul className="space-y-1 text-xs text-[#6B7280] px-1">
                <li>• Collateral is held in custody and released on full repayment or decline.</li>
                <li>• Status remains <strong className="text-[#D95800]">Awaiting Payment</strong> until your deposit TX is verified.</li>
              </ul>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                  Payment Currency &amp; Network
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {channelOptions.map(({ channel, wallet }) => {
                    const active = selectedOption?.channel.id === channel.id;
                    return (
                      <button
                        key={channel.id}
                        type="button"
                        onClick={() => setSelectedChannelId(channel.id)}
                        className={`p-3 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-[#FA6800] bg-[#FFF0E5]/70'
                            : 'border-slate-200 bg-[#F3F2F8] hover:bg-white'
                        }`}
                      >
                        <div className="font-bold text-[#1A1D26]">{channel.title}</div>
                        <div className="text-[11px] text-[#6B7280] mt-0.5">
                          {channel.networkLabel}
                          {!wallet && ' · Pending setup'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => (onReturnToDashboard ? onReturnToDashboard() : setStep('requirements'))}
                  className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Continue Transacting</span>
                </button>
                <button
                  type="button"
                  disabled={submitting || !collateralPreview.collateralRequired}
                  onClick={() => submitApplication(true, true)}
                  className="flex-1 min-h-[44px] py-2.5 px-5 rounded-2xl aeth-gradient hover:opacity-95 disabled:opacity-40 text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Opening Deposit...'
                      : `Collateral · Pay ${fmtUSD(collateralPreview.collateralRequiredUSD)}`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Loans List */}
      <div className="aeth-card p-5 sm:p-6 space-y-3.5">
        <h3 className="text-base font-bold text-[#1A1D26]">Your Loans ({loans.length})</h3>
        {loans.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#6B7280]">No loan applications yet.</div>
        ) : (
          <div className="space-y-3">
            {loans.map((loan) => {
              const isActive = loan.status === 'ACTIVE' || loan.status === 'DISBURSED';
              const collateralState = resolveLoanCollateralState(loan, deposits);
              const needsPayment =
                Boolean(loan.collateralRequired) &&
                (collateralState.status === 'AWAITING_PAYMENT' ||
                  collateralState.status === 'PAYMENT_FAILED') &&
                !['ACTIVE', 'DISBURSED', 'REPAID', 'REJECTED'].includes(loan.status);

              const pickedLoanChannel = getOptionByChannelId(loanChannelById[loan.id]);

              return (
                <div key={loan.id} className="p-4 rounded-2xl bg-[#F3F2F8] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#6B7280]">
                        {loan.referenceNumber}
                      </span>
                      <span className="text-sm font-bold text-[#1A1D26]">{loan.offerName}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white font-bold text-[#FA6800]">
                        {loan.status}
                      </span>
                    </div>
                    <div className="text-right font-mono text-xs">
                      <span className="font-extrabold text-[#1A1D26] tabular-nums">
                        {fmtUSD(loan.outstandingBalanceUSD)}
                      </span>{' '}
                      <span className="text-[#6B7280]">/ {fmtUSD(loan.totalRepaymentUSD)}</span>
                    </div>
                  </div>

                  {/* Collateral Status & Deposit Redirect */}
                  {loan.collateralRequired && (
                    <div className="p-3.5 rounded-xl bg-white space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-[#1A1D26] font-mono">
                          Collateral: {fmtUSD(loan.collateralRequiredUSD || 0)} ({loan.collateralPercent || 0}%)
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${collateralState.badgeStyle}`}
                        >
                          {collateralState.status === 'COLLATERAL_RECEIVED' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : collateralState.status === 'PAYMENT_FAILED' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          <span>{collateralState.label}</span>
                        </span>
                      </div>

                      {collateralState.latestDeposit && (
                        <div className="text-[11px] font-mono text-[#6B7280] flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Deposit {collateralState.latestDeposit.referenceNumber} ·{' '}
                            {collateralState.latestDeposit.currency} (
                            {collateralState.latestDeposit.network})
                          </span>
                          <span>{collateralState.latestDeposit.status}</span>
                        </div>
                      )}

                      {collateralState.status === 'PAYMENT_FAILED' && (
                        <div className="text-[11px] text-rose-700">
                          {loan.collateralRejectionReason ||
                            collateralState.latestDeposit?.rejectionReason ||
                            'Deposit verification failed. Complete a new collateral deposit.'}
                        </div>
                      )}

                      {needsPayment && onGoToCollateralDeposit && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <select
                            value={pickedLoanChannel?.channel.id || ''}
                            onChange={(e) =>
                              setLoanChannelById((prev) => ({ ...prev, [loan.id]: e.target.value }))
                            }
                            aria-label="Collateral currency and network"
                            className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs font-semibold text-[#1A1D26]"
                          >
                            {channelOptions.map(({ channel }) => (
                              <option key={channel.id} value={channel.id}>
                                {channel.title} · {channel.networkLabel}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => redirectLoanToDeposit(loan, pickedLoanChannel?.channel.id)}
                            className="min-h-[38px] px-4 py-1.5 rounded-xl aeth-gradient hover:opacity-95 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>
                              {collateralState.latestDeposit ? 'Collateral · Complete Deposit' : 'Collateral'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {loan.status === 'INFO_REQUESTED' && loan.additionalInfoRequested && (
                    <div className="p-3 rounded-xl bg-[#FFF0E5] space-y-2 text-xs">
                      <div className="font-bold text-[#D95800] flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Info Requested: {loan.additionalInfoRequested}</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={infoReplyByLoan[loan.id] || ''}
                          onChange={(e) =>
                            setInfoReplyByLoan((prev) => ({ ...prev, [loan.id]: e.target.value }))
                          }
                          placeholder="Enter response..."
                          className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-white text-xs text-[#1A1D26]"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleReplyInfo(loan.id)}
                          className="min-h-[38px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs cursor-pointer"
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  )}

                  {loan.status === 'REJECTED' && loan.rejectionReason && (
                    <div className="text-xs text-rose-600">Reason: {loan.rejectionReason}</div>
                  )}

                  {isActive && loan.outstandingBalanceUSD > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                      <div className="text-xs font-mono text-[#6B7280]">
                        Instalment: <strong className="text-[#1A1D26]">{fmtUSD(loan.monthlyRepaymentUSD)}</strong> · Paid:{' '}
                        {fmtUSD(loan.totalPaidUSD)}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max={Math.min(loan.outstandingBalanceUSD, overview.availableBalanceUSD)}
                          step="0.01"
                          value={
                            repayAmountByLoan[loan.id] ??
                            String(Math.min(loan.monthlyRepaymentUSD, loan.outstandingBalanceUSD))
                          }
                          onChange={(e) =>
                            setRepayAmountByLoan((prev) => ({ ...prev, [loan.id]: e.target.value }))
                          }
                          className="w-28 min-h-[38px] px-3 py-1.5 rounded-xl bg-white font-mono text-xs font-bold text-[#1A1D26]"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleRepay(loan)}
                          className="min-h-[38px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <DollarSign className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === loan.id ? 'Paying...' : 'Repay'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Repayment History */}
      {repayments.length > 0 && (
        <div className="aeth-card p-5 sm:p-6 space-y-3">
          <h3 className="text-base font-bold text-[#1A1D26]">Repayment History</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-100 text-[#6B7280]">
                <tr>
                  <th className="py-2 px-3 text-left">Ref</th>
                  <th className="py-2 px-3 text-left">Date</th>
                  <th className="py-2 px-3 text-right">Paid</th>
                  <th className="py-2 px-3 text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[#1A1D26]">
                {repayments.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 px-3 font-semibold">{r.referenceNumber}</td>
                    <td className="py-2 px-3 text-[#6B7280]">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-2 px-3 text-right text-emerald-600 font-bold">
                      {fmtUSD(r.amountUSD)}
                    </td>
                    <td className="py-2 px-3 text-right">{fmtUSD(r.remainingBalanceAfterUSD)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
