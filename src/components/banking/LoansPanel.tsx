import React, { useState, useMemo, useEffect } from 'react';
import { api } from '../../lib/api.ts';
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
  DEFAULT_LATE_REPAYMENT_TERMS,
  DEFAULT_LOAN_APPROVAL_CRITERIA,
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
  PlatformSettings,
  CollateralMethod,
  CollateralAsset,
} from '../../types/index.ts';
import {
  Landmark,
  Calculator,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  DollarSign,
  ShieldCheck,
  Lock,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Wallet,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  FileText,
} from 'lucide-react';

interface LoansPanelProps {
  user: User;
  offers: LoanOffer[];
  loans: LoanApplication[];
  repayments: LoanRepayment[];
  overview: ClientFinancialOverview;
  ledger: LedgerEntry[];
  wallets: CryptoWallet[];
  settings: PlatformSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onReturnToDashboard?: () => void;
}

type BorrowStep = 'requirements' | 'application' | 'borrow_now' | 'collateral';

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtWholeUSD = (v: number) =>
  `$${Math.round(v).toLocaleString()}`;

const PRESET_AMOUNTS = [5000, 10000, 25000, 50000, 100000, 250000, 500000, 800000];

const COLLATERAL_STATUS_LABELS: Record<string, { label: string; style: string }> = {
  NOT_REQUIRED: { label: 'No Collateral Required', style: 'bg-slate-100 text-[#6B7280]' },
  AWAITING_PAYMENT: { label: 'Collateral Required', style: 'bg-[#FFF0E5] text-[#D95800]' },
  PENDING_VERIFICATION: { label: 'Pending Verification', style: 'bg-amber-50 text-amber-700' },
  VERIFIED: { label: 'Verified in Custody', style: 'bg-emerald-50 text-emerald-700' },
  REJECTED: { label: 'Proof Rejected', style: 'bg-rose-50 text-rose-700' },
  RELEASED: { label: 'Collateral Released', style: 'bg-emerald-50 text-emerald-700' },
};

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

export const LoansPanel: React.FC<LoansPanelProps> = ({
  user,
  offers,
  loans,
  repayments,
  overview,
  ledger,
  wallets,
  settings,
  onRefresh,
  onNotify,
  onReturnToDashboard,
}) => {
  const activeOffers = offers.filter((o) => o.status === 'ACTIVE');
  const [selectedOfferId, setSelectedOfferId] = useState<string>(() => activeOffers[0]?.id || '');
  const currentOffer = activeOffers.find((o) => o.id === selectedOfferId) || activeOffers[0];

  const [step, setStep] = useState<BorrowStep>('requirements');
  const [assessment, setAssessment] = useState<LoanLimitAssessment | null>(null);
  const [checkingLimit, setCheckingLimit] = useState<boolean>(false);
  const [activityAlertVisible, setActivityAlertVisible] = useState<boolean>(false);
  const [collateralAcknowledged, setCollateralAcknowledged] = useState<boolean>(false);
  const [submittedLoanRef, setSubmittedLoanRef] = useState<string | null>(null);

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

  const [repayAmountByLoan, setRepayAmountByLoan] = useState<Record<string, string>>({});
  const [infoReplyByLoan, setInfoReplyByLoan] = useState<Record<string, string>>({});
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Per-loan collateral submission state
  const activeWallets = useMemo(() => wallets.filter((w) => w.isActive), [wallets]);
  const [collateralMethodByLoan, setCollateralMethodByLoan] = useState<Record<string, CollateralMethod>>({});
  const [collateralWalletByLoan, setCollateralWalletByLoan] = useState<Record<string, string>>({});
  const [collateralTxHashByLoan, setCollateralTxHashByLoan] = useState<Record<string, string>>({});
  const [collateralNoteByLoan, setCollateralNoteByLoan] = useState<Record<string, string>>({});
  const [copiedWalletId, setCopiedWalletId] = useState<string | null>(null);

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

  const handleSelectOffer = (offer: LoanOffer) => {
    setSelectedOfferId(offer.id);
    setDurationMonths(offer.durationOptionsMonths[0] || 6);
    const nextMin = Math.max(offer.minLoanUSD, settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD);
    setAmountStr(String(nextMin));
    setAssessment(null);
    setActivityAlertVisible(false);
    setCollateralAcknowledged(false);
    setStep('requirements');
    setError(null);
  };

  const principal = Math.max(0, parseFloat(amountStr) || 0);
  const sliderVal = useMemo(
    () => amountToSliderValue(principal || minAllowed, minAllowed, effectiveMaxLimit),
    [principal, minAllowed, effectiveMaxLimit]
  );

  // Illustrative quote for Step 1 Requirements Page
  const illustrativeQuote = useMemo(() => {
    if (!currentOffer) return null;
    const samplePrincipal = Math.min(
      offerMaxAllowed,
      Math.max(minAllowed, 10000)
    );
    const sampleDuration = currentOffer.durationOptionsMonths.includes(12)
      ? 12
      : currentOffer.durationOptionsMonths[0] || 6;
    return calculateLoanQuote(
      samplePrincipal,
      currentOffer.monthlyInterestRatePercent,
      sampleDuration,
      currentOffer.repaymentFrequency
    );
  }, [currentOffer, minAllowed, offerMaxAllowed]);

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

  const liveEligibility = useMemo(() => {
    return evaluateLoanEligibility({
      user,
      offer: currentOffer,
      settings,
      ledger,
    });
  }, [user, currentOffer, settings, ledger]);

  const handleCheckLoanLimit = async () => {
    if (!currentOffer) return;
    setError(null);
    setActivityAlertVisible(false);
    setCollateralAcknowledged(false);
    setSubmittedLoanRef(null);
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
        `Please choose an amount between ${fmtWholeUSD(minAllowed)} and your assessed limit of ${fmtWholeUSD(effectiveMaxLimit)}.`
      );
      return;
    }
    if (!purpose.trim() || purpose.trim().length < 3) {
      setError('Please enter the purpose of your loan.');
      return;
    }
    setActivityAlertVisible(false);
    setCollateralAcknowledged(false);
    setStep('borrow_now');
  };

  const submitApplication = async (proceedWithCollateralArrangement: boolean) => {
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
      setSubmittedLoanRef(res.loan.referenceNumber);
      setActivityAlertVisible(false);
      setCollateralAcknowledged(false);
      setStep('requirements');
      onNotify(res.message);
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
    await submitApplication(false);
  };

  const handleSubmitCollateral = async (loan: LoanApplication) => {
    const method: CollateralMethod = collateralMethodByLoan[loan.id] || 'CRYPTO_ESCROW';
    const selectedWallet =
      activeWallets.find((w) => w.id === collateralWalletByLoan[loan.id]) || activeWallets[0];
    const txHash = (collateralTxHashByLoan[loan.id] || '').trim();
    const proofNote = (collateralNoteByLoan[loan.id] || '').trim();

    setError(null);
    if (method === 'CRYPTO_ESCROW') {
      if (!selectedWallet) {
        setError('No active custody wallet is available right now. Use Balance Pledge or contact support.');
        return;
      }
      if (txHash.length < 10) {
        setError('Please enter a valid blockchain transaction hash (minimum 10 characters).');
        return;
      }
    } else if (overview.availableBalanceUSD < (loan.collateralRequiredUSD || 0)) {
      setError(
        `Insufficient available balance (${fmtUSD(overview.availableBalanceUSD)}) to pledge ${fmtUSD(
          loan.collateralRequiredUSD || 0
        )} collateral.`
      );
      return;
    }

    setActionLoadingId(loan.id);
    try {
      const assetMap: Record<string, CollateralAsset> = {
        BTC: 'BTC',
        ETH: 'ETH',
        USDT: 'USDT',
      };
      const res = await api.submitLoanCollateral(loan.id, {
        method,
        walletId: method === 'CRYPTO_ESCROW' ? selectedWallet?.id : undefined,
        asset:
          method === 'CRYPTO_ESCROW'
            ? assetMap[selectedWallet?.currency || 'USDT'] || 'USDT'
            : 'USD_BALANCE',
        network: method === 'CRYPTO_ESCROW' ? selectedWallet?.network : 'Aethelgard Custody Reserve',
        walletAddress: method === 'CRYPTO_ESCROW' ? selectedWallet?.address : undefined,
        txHash: method === 'CRYPTO_ESCROW' ? txHash : undefined,
        proofNote: proofNote || undefined,
      });
      setCollateralTxHashByLoan((prev) => ({ ...prev, [loan.id]: '' }));
      setCollateralNoteByLoan((prev) => ({ ...prev, [loan.id]: '' }));
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Collateral submission failed.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCopyWallet = (walletId: string, address: string) => {
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopiedWalletId(walletId);
    setTimeout(() => setCopiedWalletId(null), 1800);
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
      onNotify(res.message);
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
      onNotify(res.message);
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
  const lateTermsDisplay =
    currentOffer?.lateRepaymentTerms ||
    settings.lateRepaymentTerms ||
    DEFAULT_LATE_REPAYMENT_TERMS;
  const approvalCriteriaDisplay =
    currentOffer?.approvalCriteria ||
    settings.loanApprovalCriteria ||
    DEFAULT_LOAN_APPROVAL_CRITERIA;

  const stepIndex =
    step === 'requirements' ? 1 : step === 'application' ? 2 : step === 'borrow_now' ? 3 : 4;

  return (
    <div className="space-y-5">
      {/* Top Balances Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="aeth-card p-5">
          <div className="text-xs text-[#6B7280]">Outstanding</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#1A1D26] mt-1">
            {fmtUSD(overview.outstandingLoanBalanceUSD)}
          </div>
        </div>
        <div className="aeth-card p-5">
          <div className="text-xs text-[#6B7280]">Available</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-600 mt-1">
            {fmtUSD(overview.availableBalanceUSD)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#FFF0E5] p-5 shadow-xs">
          <div className="text-xs text-[#6B7280]">Total Repaid</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#FA6800] mt-1">
            {fmtUSD(repayments.reduce((s, r) => s + r.amountUSD, 0))}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">{repayments.length} payments</div>
        </div>
      </div>

      {submittedLoanRef && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          <div>
            <div className="font-bold">Loan Application {submittedLoanRef} Recorded</div>
            <p className="mt-0.5 text-emerald-700">
              Your request is now queued under underwriting review in the Loans section below. Submit or pledge required collateral there when ready.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Borrow Flow Header & Step Progress */}
      {currentOffer && (
        <div className="aeth-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl aeth-gradient text-white flex items-center justify-center shrink-0 shadow-xs">
                <Landmark className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-[#1A1D26]">
                  {step === 'requirements' && 'Loan Requirements & Terms'}
                  {step === 'application' && 'Your Assessed Limit & Loan Application'}
                  {step === 'borrow_now' && 'Confirm & Borrow Now'}
                  {step === 'collateral' && 'Review Collateral Arrangement'}
                </h2>
                <p className="text-xs text-[#6B7280]">
                  {currentOffer.name} · {fmtWholeUSD(minAllowed)} – {fmtWholeUSD(offerMaxAllowed)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] font-mono">
              {[
                { num: 1, label: 'Requirements' },
                { num: 2, label: 'Limit & Terms' },
                { num: 3, label: 'Borrow' },
              ].map((item) => {
                const active = stepIndex === item.num || (stepIndex === 4 && item.num === 3);
                const passed = stepIndex > item.num;
                return (
                  <span
                    key={item.num}
                    className={`px-2.5 py-1 rounded-full font-bold ${
                      active
                        ? 'bg-[#FA6800] text-white'
                        : passed
                          ? 'bg-[#FFF0E5] text-[#D95800]'
                          : 'bg-[#F3F2F8] text-[#6B7280]'
                    }`}
                  >
                    {item.num}. {item.label}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Offer Selector (shown on Step 1 when multiple active facilities exist) */}
          {step === 'requirements' && activeOffers.length > 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeOffers.map((offer) => {
                const selected = currentOffer.id === offer.id;
                const offerMin = Math.max(
                  offer.minLoanUSD,
                  settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD
                );
                const offerMax = Math.max(
                  offerMin,
                  Math.min(offer.maxLoanUSD, settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD)
                );
                return (
                  <button
                    key={offer.id}
                    type="button"
                    onClick={() => handleSelectOffer(offer)}
                    className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                      selected
                        ? 'border-[#FA6800] bg-[#FFF0E5]/60 ring-1 ring-[#FA6800]/40'
                        : 'border-slate-200 bg-[#F3F2F8]/60 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#1A1D26]">{offer.name}</span>
                      <span className="text-xs font-mono font-extrabold text-[#FA6800]">
                        {offer.monthlyInterestRatePercent}% / mo
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#6B7280] mt-1">
                      {fmtWholeUSD(offerMin)} – {fmtWholeUSD(offerMax)} ·{' '}
                      {offer.durationOptionsMonths.join(', ')} months
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* =========================================================
              STEP 1: LOAN REQUIREMENTS PAGE
              ========================================================= */}
          {step === 'requirements' && illustrativeQuote && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-[#FFF0E5] space-y-1">
                  <div className="text-[11px] font-semibold text-[#6B7280]">Loan Range</div>
                  <div className="text-sm font-extrabold font-mono text-[#1A1D26]">
                    {fmtWholeUSD(minAllowed)} – {fmtWholeUSD(offerMaxAllowed)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1">
                  <div className="text-[11px] font-semibold text-[#6B7280]">Interest Rate</div>
                  <div className="text-sm font-extrabold font-mono text-[#FA6800]">
                    {currentOffer.monthlyInterestRatePercent}% per month
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1">
                  <div className="text-[11px] font-semibold text-[#6B7280]">Repayment Period</div>
                  <div className="text-sm font-extrabold font-mono text-[#1A1D26]">
                    {currentOffer.durationOptionsMonths.join(', ')} months
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1">
                  <div className="text-[11px] font-semibold text-[#6B7280]">Repayment Frequency</div>
                  <div className="text-sm font-extrabold font-mono text-[#1A1D26]">
                    {currentOffer.repaymentFrequency === 'BIWEEKLY' ? 'Bi-Weekly' : 'Monthly'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                <div className="p-4 rounded-2xl border border-slate-200/80 bg-white space-y-1.5">
                  <div className="font-bold text-[#1A1D26] flex items-center gap-1.5">
                    <Calculator className="w-3.5 h-3.5 text-[#FA6800]" />
                    <span>Total Repayment Example</span>
                  </div>
                  <p className="text-[#6B7280] leading-relaxed">
                    Borrowing <strong className="font-mono text-[#1A1D26]">{fmtWholeUSD(illustrativeQuote.principalUSD)}</strong> over{' '}
                    <strong className="font-mono text-[#1A1D26]">{illustrativeQuote.durationMonths} months</strong> at{' '}
                    <strong className="font-mono text-[#1A1D26]">{illustrativeQuote.monthlyInterestRatePercent}%/mo</strong> results in an estimated{' '}
                    <strong className="font-mono text-[#1A1D26]">{fmtUSD(illustrativeQuote.monthlyRepaymentUSD)}</strong>/month and a total repayment of{' '}
                    <strong className="font-mono text-[#FA6800]">{fmtUSD(illustrativeQuote.totalRepaymentUSD)}</strong>.
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200/80 bg-white space-y-1.5">
                  <div className="font-bold text-[#1A1D26] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#FA6800]" />
                    <span>Collateral Requirements</span>
                  </div>
                  <p className="text-[#6B7280] leading-relaxed">
                    {currentOffer.requiresCollateral !== false ? (
                      <>
                        Loans above <strong className="font-mono text-[#1A1D26]">{fmtWholeUSD(thresholdDisplay)}</strong> require{' '}
                        <strong className="font-mono text-[#FA6800]">{largePctDisplay}%</strong> refundable collateral
                        {minAllowed <= thresholdDisplay && (
                          <>
                            {' '}(<strong className="font-mono text-[#1A1D26]">{smallPctDisplay}%</strong> for {fmtWholeUSD(minAllowed)}–{fmtWholeUSD(thresholdDisplay)})
                          </>
                        )}
                        . Held in segregated custody and released upon full repayment or decline.
                      </>
                    ) : (
                      'No collateral pledge is required for this credit facility.'
                    )}
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200/80 bg-white space-y-1.5">
                  <div className="font-bold text-[#1A1D26] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#FA6800]" />
                    <span>Eligibility Requirements</span>
                  </div>
                  <p className="text-[#6B7280] leading-relaxed">
                    Minimum <strong className="font-mono text-[#1A1D26]">{liveEligibility.requiredTransactions}</strong> completed account transactions
                    {liveEligibility.requiredVolumeUSD > 0 && (
                      <>
                        {' '}and <strong className="font-mono text-[#1A1D26]">{fmtWholeUSD(liveEligibility.requiredVolumeUSD)}</strong> historical volume
                      </>
                    )}
                    {currentOffer.requiresKycVerified || settings.loanRequiresKycVerified
                      ? ', plus verified KYC status.'
                      : '.'}{' '}
                    <span className="font-mono text-[#1A1D26]">
                      (Your account: {liveEligibility.completedTransactions}/{liveEligibility.requiredTransactions} txs)
                    </span>
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200/80 bg-white space-y-1.5">
                  <div className="font-bold text-[#1A1D26] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#FA6800]" />
                    <span>Late Repayment Terms</span>
                  </div>
                  <p className="text-[#6B7280] leading-relaxed">
                    {graceDaysDisplay}-day grace period after each due date; overdue balances incur{' '}
                    <strong className="font-mono text-[#1A1D26]">{lateFeeDisplay}%</strong>/mo late fee.{' '}
                    {lateTermsDisplay}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#F3F2F8] text-xs space-y-1.5">
                <div className="font-bold text-[#1A1D26] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#FA6800]" />
                  <span>Other Applicable Loan Conditions</span>
                </div>
                <p className="text-[#6B7280] leading-relaxed">
                  {currentOffer.otherConditions ||
                    'Early repayment is accepted at any time with no prepayment penalty. Funds disburse directly into your available account balance upon underwriting approval.'}{' '}
                  Approval criteria: {approvalCriteriaDisplay}
                </p>
              </div>

              <button
                type="button"
                disabled={checkingLimit}
                onClick={handleCheckLoanLimit}
                className="w-full min-h-[48px] py-3.5 px-5 rounded-2xl aeth-gradient hover:opacity-95 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-opacity"
              >
                <Sparkles className="w-4 h-4" />
                <span>{checkingLimit ? 'ASSESSING ACCOUNT...' : 'CHECK MY LOAN LIMIT'}</span>
              </button>
            </div>
          )}

          {/* =========================================================
              STEP 2: LOAN LIMIT CHECKER RESULT + LOAN APPLICATION
              ========================================================= */}
          {step === 'application' && assessment && quote && collateralPreview && (
            <form onSubmit={handleContinueToApply} className="space-y-5">
              {/* Assessed Loan Limit Banner */}
              <div className="p-5 rounded-2xl bg-[#FFF0E5] border border-[#FADBC5] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#D95800]">
                      Loan Limit Assessment Result
                    </div>
                    {assessment.assessedLimitUSD > 0 ? (
                      <div className="text-base sm:text-lg font-extrabold text-[#1A1D26]">
                        Congratulations! Your assessed loan limit is{' '}
                        <span className="font-mono text-[#FA6800]">
                          {fmtWholeUSD(assessment.assessedLimitUSD)}
                        </span>
                        .
                      </div>
                    ) : (
                      <div className="text-base font-extrabold text-rose-700">
                        Your account is currently ineligible for a credit limit.
                      </div>
                    )}
                  </div>
                  <div className="px-4 py-2.5 rounded-2xl bg-white text-right shrink-0 shadow-xs">
                    <div className="text-[10px] font-semibold text-[#6B7280]">Assessed Limit</div>
                    <div className="text-lg font-extrabold font-mono text-[#FA6800]">
                      {fmtWholeUSD(assessment.assessedLimitUSD)}
                    </div>
                  </div>
                </div>

                {/* Transparent Rule Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-2 border-t border-[#FADBC5]">
                  <div>
                    <span className="text-[#6B7280] block">Account Txs</span>
                    <span className="font-mono font-bold text-[#1A1D26]">
                      {assessment.completedTransactions} / {assessment.requiredTransactions} req
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7280] block">Tx Volume</span>
                    <span className="font-mono font-bold text-[#1A1D26]">
                      {fmtWholeUSD(assessment.completedVolumeUSD)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7280] block">Account Tenure</span>
                    <span className="font-mono font-bold text-[#1A1D26]">
                      {assessment.accountAgeDays} days
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B7280] block">KYC Standing</span>
                    <span
                      className={`font-mono font-bold ${
                        user.kycStatus === 'VERIFIED' ? 'text-emerald-600' : 'text-[#D95800]'
                      }`}
                    >
                      {user.kycStatus}
                    </span>
                  </div>
                </div>

                <ul className="space-y-1 text-[11px] text-[#6B7280]">
                  {assessment.factors.map((factor, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#FA6800] shrink-0 mt-0.5" />
                      <span>{factor}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Amount Selector & Duration */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-[#6B7280]">
                        Select Loan Amount (USD)
                      </label>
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
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                      Repayment Duration
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {currentOffer.durationOptionsMonths.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDurationMonths(m)}
                          className={`flex-1 min-h-[44px] px-2.5 rounded-xl text-xs font-mono font-bold cursor-pointer ${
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

                {/* Logarithmic Amount Range Slider & Presets */}
                <div className="space-y-2">
                  <input
                    type="range"
                    min={0}
                    max={1000}
                    value={sliderVal}
                    aria-label="Loan Amount Range Selector"
                    onChange={(e) => {
                      const nextAmount = sliderValueToAmount(
                        Number(e.target.value),
                        minAllowed,
                        effectiveMaxLimit
                      );
                      setAmountStr(String(nextAmount));
                    }}
                    className="w-full accent-[#FA6800] cursor-pointer"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {visiblePresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmountStr(String(preset))}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                          Math.round(principal) === preset
                            ? 'bg-[#FA6800] text-white'
                            : 'bg-[#F3F2F8] text-[#6B7280] hover:text-[#1A1D26]'
                        }`}
                      >
                        ${preset >= 1000 ? `${preset / 1000}K` : preset}
                      </button>
                    ))}
                    {effectiveMaxLimit > minAllowed && (
                      <button
                        type="button"
                        onClick={() => setAmountStr(String(effectiveMaxLimit))}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                          Math.round(principal) === Math.round(effectiveMaxLimit)
                            ? 'bg-[#FA6800] text-white'
                            : 'bg-[#FFF0E5] text-[#D95800] hover:bg-[#FADBC5]'
                        }`}
                      >
                        Max ({fmtWholeUSD(effectiveMaxLimit)})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Repayment Terms Summary */}
              <div className="p-4 rounded-2xl bg-[#FFF0E5] space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Assessed Loan Limit</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {fmtWholeUSD(assessment.assessedLimitUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Applicable Interest Rate</span>
                  <span className="font-mono font-semibold text-[#FA6800]">
                    {quote.monthlyInterestRatePercent}% / month
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Repayment Duration</span>
                  <span className="font-mono font-semibold text-[#1A1D26]">
                    {durationMonths} months ({currentOffer.repaymentFrequency})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">
                    Estimated Instalment ({currentOffer.repaymentFrequency === 'BIWEEKLY' ? 'per 2 wks' : 'monthly'})
                  </span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">
                    {fmtUSD(quote.periodicRepaymentUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Total Interest</span>
                  <span className="font-mono font-semibold text-[#1A1D26]">
                    {fmtUSD(quote.totalInterestPayableUSD)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#FCD9BD]">
                  <span className="font-bold text-[#1A1D26]">Total Repayment Amount</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">
                    {fmtUSD(quote.totalRepaymentUSD)}
                  </span>
                </div>
              </div>

              {/* Expandable Schedule */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowSchedule((prev) => !prev)}
                  className="text-xs font-semibold text-[#FA6800] flex items-center gap-1 cursor-pointer"
                >
                  {showSchedule ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>
                    {showSchedule ? 'Hide' : 'View'} Instalment Schedule ({quote.schedule.length})
                  </span>
                </button>
                {showSchedule && (
                  <div className="mt-2 max-h-48 overflow-y-auto rounded-2xl bg-[#F3F2F8]">
                    <table className="w-full text-[11px] font-mono">
                      <thead className="bg-white/70 text-[#6B7280]">
                        <tr>
                          <th className="p-2 text-left">#</th>
                          <th className="p-2 text-left">Due</th>
                          <th className="p-2 text-right">Principal</th>
                          <th className="p-2 text-right">Interest</th>
                          <th className="p-2 text-right">Instalment</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60 text-[#1A1D26]">
                        {quote.schedule.map((row) => (
                          <tr key={row.installmentNumber}>
                            <td className="p-2">{row.installmentNumber}</td>
                            <td className="p-2">{new Date(row.dueDate).toLocaleDateString()}</td>
                            <td className="p-2 text-right">{fmtUSD(row.principalComponentUSD)}</td>
                            <td className="p-2 text-right">{fmtUSD(row.interestComponentUSD)}</td>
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
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('requirements');
                  }}
                  className="min-h-[46px] px-5 py-3 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Requirements</span>
                </button>
                <button
                  type="submit"
                  disabled={!assessment || assessment.assessedLimitUSD <= 0}
                  className="flex-1 min-h-[46px] py-3 px-5 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-extrabold text-xs tracking-wide flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <span>CONTINUE TO APPLY</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* =========================================================
              STEP 3: BORROW NOW + ACTIVITY CHECK & OPTIONS
              ========================================================= */}
          {step === 'borrow_now' && quote && collateralPreview && (
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-[#F3F2F8] space-y-2.5 text-xs">
                <div className="text-sm font-bold text-[#1A1D26] pb-2 border-b border-slate-200/70">
                  Final Loan Application Summary
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Facility</span>
                  <span className="font-bold text-[#1A1D26]">{currentOffer.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Requested Principal</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">{fmtUSD(principal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Interest Rate</span>
                  <span className="font-mono font-semibold text-[#FA6800]">
                    {quote.monthlyInterestRatePercent}% / mo
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Repayment Duration</span>
                  <span className="font-mono font-semibold text-[#1A1D26]">
                    {durationMonths} months ({currentOffer.repaymentFrequency})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Estimated Instalment</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {fmtUSD(quote.periodicRepaymentUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Total Repayment Amount</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">
                    {fmtUSD(quote.totalRepaymentUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Purpose</span>
                  <span className="font-semibold text-[#1A1D26]">{purpose}</span>
                </div>
              </div>

              {activityAlertVisible && (
                <div className="p-5 rounded-2xl bg-[#FFF0E5] border border-[#FA6800]/40 space-y-4">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-[#D95800] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="text-xs font-extrabold text-[#1A1D26]">
                        Transaction Activity Requirement Not Yet Met
                      </div>
                      <p className="text-xs text-[#1A1D26] leading-relaxed">
                        {LOAN_ELIGIBILITY_ERROR}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setStep('collateral');
                      }}
                      className="min-h-[46px] px-4 py-3 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                    >
                      <Lock className="w-4 h-4" />
                      <span>REVIEW COLLATERAL</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onReturnToDashboard) {
                          onReturnToDashboard();
                        } else {
                          setStep('requirements');
                        }
                      }}
                      className="min-h-[46px] px-4 py-3 rounded-2xl bg-white hover:bg-slate-50 border border-[#FADBC5] text-[#1A1D26] font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>CONTINUE TRANSACTING</span>
                    </button>
                  </div>
                </div>
              )}

              {!activityAlertVisible && (
                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={() => setStep('application')}
                    className="min-h-[46px] px-5 py-3 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Edit Application</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleBorrowNow}
                    className="flex-1 min-h-[48px] py-3.5 px-5 rounded-2xl aeth-gradient hover:opacity-95 disabled:opacity-40 text-white font-extrabold text-xs sm:text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    <Landmark className="w-4 h-4" />
                    <span>{submitting ? 'PROCESSING...' : 'BORROW NOW'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* =========================================================
              STEP 4: OPTION 1 - REVIEW COLLATERAL TERMS
              ========================================================= */}
          {step === 'collateral' && quote && collateralPreview && (
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-[#FFF0E5] border border-[#FADBC5] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#1A1D26]">
                    <Lock className="w-4 h-4 text-[#FA6800]" />
                    <span>Applicable Collateral Terms</span>
                  </div>
                  <span className="font-mono text-sm font-extrabold text-[#FA6800]">
                    {collateralPreview.collateralPercent}% ·{' '}
                    {fmtUSD(collateralPreview.collateralRequiredUSD)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                  <div className="p-3 rounded-xl bg-white">
                    <div className="text-[11px] text-[#6B7280]">Selected Loan</div>
                    <div className="font-mono font-bold text-[#1A1D26] mt-0.5">
                      {fmtUSD(principal)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white">
                    <div className="text-[11px] text-[#6B7280]">Collateral Rate</div>
                    <div className="font-mono font-bold text-[#FA6800] mt-0.5">
                      {principal > thresholdDisplay
                        ? `Loans above ${fmtWholeUSD(thresholdDisplay)}: ${largePctDisplay}%`
                        : `${smallPctDisplay}% (up to ${fmtWholeUSD(thresholdDisplay)})`}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white">
                    <div className="text-[11px] text-[#6B7280]">Calculated Collateral</div>
                    <div className="font-mono font-extrabold text-[#1A1D26] mt-0.5">
                      {fmtUSD(collateralPreview.collateralRequiredUSD)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-[#F3F2F8] space-y-3 text-xs">
                <h4 className="font-bold text-[#1A1D26]">
                  How Collateral Is Held, Protected &amp; Released
                </h4>
                <ul className="space-y-2 text-[#6B7280] leading-relaxed">
                  <li>
                    <strong className="text-[#1A1D26]">Held in Segregated Custody:</strong>{' '}
                    Your collateral reserve ({fmtUSD(collateralPreview.collateralRequiredUSD)}) is held separately from operating funds via verified balance pledge or on-chain crypto custody escrow.
                  </li>
                  <li>
                    <strong className="text-[#1A1D26]">Protected &amp; Never an Unlock Fee:</strong>{' '}
                    No upfront fee is ever charged merely to unlock a loan, and submission does not misrepresent a loan as pre-approved. Both your collateral proof and credit file remain <strong className="font-mono text-[#1A1D26]">PENDING</strong> until verified by an administrator.
                  </li>
                  <li>
                    <strong className="text-[#1A1D26]">Released in Full:</strong>{' '}
                    Once all loan instalments are repaid—or immediately if your application is declined—100% of the custody collateral is released back to you.
                  </li>
                </ul>
              </div>

              <label className="flex items-start gap-2.5 p-4 rounded-2xl border border-slate-200 bg-white text-xs text-[#1A1D26] cursor-pointer">
                <input
                  type="checkbox"
                  checked={collateralAcknowledged}
                  onChange={(e) => setCollateralAcknowledged(e.target.checked)}
                  className="mt-0.5 accent-[#FA6800]"
                />
                <span>
                  I understand these collateral custody terms and wish to submit a documented loan application for{' '}
                  <strong className="font-mono">{fmtUSD(principal)}</strong> with a{' '}
                  <strong className="font-mono">{fmtUSD(collateralPreview.collateralRequiredUSD)}</strong>{' '}
                  ({collateralPreview.collateralPercent}%) refundable collateral arrangement subject to administrator verification.
                </span>
              </label>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (onReturnToDashboard) {
                      onReturnToDashboard();
                    } else {
                      setStep('requirements');
                    }
                  }}
                  className="min-h-[46px] px-5 py-3 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>CONTINUE TRANSACTING</span>
                </button>
                <button
                  type="button"
                  disabled={submitting || !collateralAcknowledged || !collateralPreview.collateralRequired}
                  onClick={() => submitApplication(true)}
                  className="flex-1 min-h-[46px] py-3 px-5 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Submitting Underwriting File...'
                      : 'Submit Documented Collateral Application'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Applications & Active Loans */}
      <div className="aeth-card p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-[#1A1D26]">Loans ({loans.length})</h3>
        {loans.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#6B7280]">No loan applications yet.</div>
        ) : (
          <div className="space-y-4">
            {loans.map((loan) => {
              const isActive = loan.status === 'ACTIVE' || loan.status === 'DISBURSED';
              const collateralStatus =
                loan.collateralStatus ||
                (loan.collateralRequired ? 'AWAITING_PAYMENT' : 'NOT_REQUIRED');
              const collateralBadge =
                COLLATERAL_STATUS_LABELS[collateralStatus] ||
                COLLATERAL_STATUS_LABELS.AWAITING_PAYMENT;
              const canSubmitCollateral =
                Boolean(loan.collateralRequired) &&
                (collateralStatus === 'AWAITING_PAYMENT' || collateralStatus === 'REJECTED') &&
                !['ACTIVE', 'DISBURSED', 'REPAID', 'REJECTED'].includes(loan.status);

              const selectedMethod: CollateralMethod =
                collateralMethodByLoan[loan.id] || 'CRYPTO_ESCROW';
              const chosenWallet =
                activeWallets.find((w) => w.id === collateralWalletByLoan[loan.id]) ||
                activeWallets[0];

              return (
                <div key={loan.id} className="p-4 sm:p-5 rounded-2xl bg-[#F3F2F8] space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#6B7280]">
                          {loan.referenceNumber}
                        </span>
                        <span className="text-sm font-bold text-[#1A1D26]">{loan.offerName}</span>
                        <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white font-bold text-[#FA6800]">
                          {loan.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B7280] mt-0.5">{loan.purpose}</p>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-xs text-[#6B7280]">Balance / Total</div>
                      <div className="text-sm font-extrabold text-[#1A1D26] tabular-nums">
                        {fmtUSD(loan.outstandingBalanceUSD)}{' '}
                        <span className="text-xs font-normal text-[#6B7280]">
                          / {fmtUSD(loan.totalRepaymentUSD)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Collateral Custody & Verification Block */}
                  {loan.collateralRequired && (
                    <div className="p-4 rounded-2xl bg-white space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Lock className="w-3.5 h-3.5 text-[#FA6800]" />
                          <span className="font-bold text-[#1A1D26]">
                            Collateral Reserve: {fmtUSD(loan.collateralRequiredUSD || 0)} (
                            {loan.collateralPercent || 0}%)
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${collateralBadge.style}`}
                        >
                          {collateralBadge.label}
                        </span>
                      </div>

                      <p className="text-[11px] text-[#6B7280] leading-relaxed">
                        Refundable security deposit held in segregated Aethelgard custody until full
                        repayment or application decline. Never treated as a fee.
                      </p>

                      {loan.collateralTxHash && (
                        <div className="text-[11px] font-mono text-[#1A1D26] bg-[#F3F2F8] px-3 py-2 rounded-xl break-all">
                          Proof TX ({loan.collateralAsset} · {loan.collateralNetwork}):{' '}
                          {loan.collateralTxHash}
                        </div>
                      )}

                      {loan.collateralMethod === 'BALANCE_PLEDGE' && loan.collateralBalanceLocked && (
                        <div className="text-[11px] text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {fmtUSD(loan.collateralRequiredUSD || 0)} pledged from Available Balance
                            into segregated custody reserve.
                          </span>
                        </div>
                      )}

                      {collateralStatus === 'PENDING_VERIFICATION' && (
                        <div className="text-[11px] text-amber-800 bg-amber-50 px-3 py-2 rounded-xl flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Collateral proof received and queued for administrator verification. Not
                            marked verified until review completes.
                          </span>
                        </div>
                      )}

                      {collateralStatus === 'VERIFIED' && (
                        <div className="text-[11px] text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Collateral verified and secured in custody. Eligible for underwriting approval
                            &amp; disbursement.
                          </span>
                        </div>
                      )}

                      {collateralStatus === 'REJECTED' && loan.collateralRejectionReason && (
                        <div className="text-[11px] text-rose-700 bg-rose-50 px-3 py-2 rounded-xl">
                          Collateral rejected: {loan.collateralRejectionReason}. Please submit updated
                          proof below.
                        </div>
                      )}

                      {canSubmitCollateral && (
                        <div className="pt-2 border-t border-slate-100 space-y-3">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setCollateralMethodByLoan((prev) => ({
                                  ...prev,
                                  [loan.id]: 'CRYPTO_ESCROW',
                                }))
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                selectedMethod === 'CRYPTO_ESCROW'
                                  ? 'bg-[#FA6800] text-white'
                                  : 'bg-[#F3F2F8] text-[#1A1D26]'
                              }`}
                            >
                              Crypto Escrow Deposit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setCollateralMethodByLoan((prev) => ({
                                  ...prev,
                                  [loan.id]: 'BALANCE_PLEDGE',
                                }))
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                selectedMethod === 'BALANCE_PLEDGE'
                                  ? 'bg-[#FA6800] text-white'
                                  : 'bg-[#F3F2F8] text-[#1A1D26]'
                              }`}
                            >
                              Pledge Available Balance
                            </button>
                          </div>

                          {selectedMethod === 'CRYPTO_ESCROW' ? (
                            <div className="space-y-2.5">
                              {activeWallets.length > 0 ? (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <select
                                      value={chosenWallet?.id || ''}
                                      onChange={(e) =>
                                        setCollateralWalletByLoan((prev) => ({
                                          ...prev,
                                          [loan.id]: e.target.value,
                                        }))
                                      }
                                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs font-semibold text-[#1A1D26]"
                                    >
                                      {activeWallets.map((w) => (
                                        <option key={w.id} value={w.id}>
                                          {w.currency} — {w.network}
                                        </option>
                                      ))}
                                    </select>
                                    <div className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FFF0E5] flex items-center justify-between gap-2">
                                      <span className="font-mono text-[11px] text-[#1A1D26] truncate">
                                        {chosenWallet?.address}
                                      </span>
                                      {chosenWallet && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleCopyWallet(chosenWallet.id, chosenWallet.address)
                                          }
                                          className="text-[#FA6800] shrink-0 cursor-pointer"
                                          title="Copy custody wallet address"
                                        >
                                          {copiedWalletId === chosenWallet.id ? (
                                            <Check className="w-3.5 h-3.5" />
                                          ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <input
                                      type="text"
                                      value={collateralTxHashByLoan[loan.id] || ''}
                                      onChange={(e) =>
                                        setCollateralTxHashByLoan((prev) => ({
                                          ...prev,
                                          [loan.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Enter escrow TX hash..."
                                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26]"
                                    />
                                    <input
                                      type="text"
                                      value={collateralNoteByLoan[loan.id] || ''}
                                      onChange={(e) =>
                                        setCollateralNoteByLoan((prev) => ({
                                          ...prev,
                                          [loan.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Optional custody note"
                                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26]"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === loan.id}
                                    onClick={() => handleSubmitCollateral(loan)}
                                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs cursor-pointer"
                                  >
                                    {actionLoadingId === loan.id
                                      ? 'Submitting...'
                                      : 'Submit Collateral Proof'}
                                  </button>
                                </>
                              ) : (
                                <p className="text-[11px] text-[#6B7280]">
                                  No active escrow wallets configured. Please use Balance Pledge.
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#FFF0E5] px-3 py-2 rounded-xl">
                                <span className="text-[#6B7280]">Available Balance:</span>
                                <span className="font-mono font-bold text-[#1A1D26]">
                                  {fmtUSD(overview.availableBalanceUSD)} (Required:{' '}
                                  {fmtUSD(loan.collateralRequiredUSD || 0)})
                                </span>
                              </div>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  value={collateralNoteByLoan[loan.id] || ''}
                                  onChange={(e) =>
                                    setCollateralNoteByLoan((prev) => ({
                                      ...prev,
                                      [loan.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Optional pledge reference note"
                                  className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26]"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    actionLoadingId === loan.id ||
                                    overview.availableBalanceUSD < (loan.collateralRequiredUSD || 0)
                                  }
                                  onClick={() => handleSubmitCollateral(loan)}
                                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs cursor-pointer"
                                >
                                  {actionLoadingId === loan.id
                                    ? 'Locking...'
                                    : `Pledge ${fmtUSD(loan.collateralRequiredUSD || 0)}`}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {loan.status === 'INFO_REQUESTED' && loan.additionalInfoRequested && (
                    <div className="p-3 rounded-2xl bg-[#FFF0E5] space-y-2 text-xs">
                      <div className="font-bold text-[#D95800] flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Info Requested: {loan.additionalInfoRequested}</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={infoReplyByLoan[loan.id] || ''}
                          onChange={(e) =>
                            setInfoReplyByLoan((prev) => ({ ...prev, [loan.id]: e.target.value }))
                          }
                          placeholder="Enter response..."
                          className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-white text-xs text-[#1A1D26]"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleReplyInfo(loan.id)}
                          className="min-h-[40px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs cursor-pointer"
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
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
                      <div className="text-xs font-mono text-[#6B7280]">
                        Payment:{' '}
                        <strong className="text-[#1A1D26]">{fmtUSD(loan.monthlyRepaymentUSD)}</strong>{' '}
                        · Paid: {fmtUSD(loan.totalPaidUSD)}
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
                          className="w-32 min-h-[40px] px-3 py-1.5 rounded-xl bg-white font-mono text-xs font-bold text-[#1A1D26]"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleRepay(loan)}
                          className="min-h-[40px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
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
      <div className="aeth-card p-5 sm:p-6 space-y-3">
        <h3 className="text-base font-bold text-[#1A1D26]">Repayment History</h3>
        {repayments.length === 0 ? (
          <p className="text-xs text-[#6B7280]">No repayments yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-100 text-[#6B7280]">
                <tr>
                  <th className="py-2.5 px-3 text-left">Ref</th>
                  <th className="py-2.5 px-3 text-left">Date</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[#1A1D26]">
                {repayments.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-3 font-semibold">{r.referenceNumber}</td>
                    <td className="py-2.5 px-3 text-[#6B7280]">
                      {new Date(r.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-600 font-bold">
                      {fmtUSD(r.amountUSD)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {fmtUSD(r.remainingBalanceAfterUSD)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
