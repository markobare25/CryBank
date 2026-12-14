import React, { useState, useMemo, useEffect } from 'react';
import { api } from '../../lib/api.ts';
import { calculateInvestmentProjection } from '../../lib/fintechData.ts';
import type {
  InvestmentPlan,
  Investment,
  ClientFinancialOverview,
  PlatformSettings,
} from '../../types/index.ts';
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  X,
  Lock,
  Calendar,
  ShieldAlert,
  FileText,
} from 'lucide-react';

interface InvestmentsPanelProps {
  plans: InvestmentPlan[];
  investments: Investment[];
  overview: ClientFinancialOverview;
  settings: PlatformSettings;
  isVerified?: boolean;
  onOpenVerification?: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtShortDate = (dateInput: string | number | Date) =>
  new Date(dateInput).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

const fmtDurationLabel = (weeksList: number[]) => {
  if (!weeksList || weeksList.length === 0) return '12 Weeks';
  if (weeksList.length === 1) return `${weeksList[0]} Weeks`;
  return `${weeksList.join(' / ')} Weeks`;
};

const fmtFrequencyLabel = (freq: InvestmentPlan['paymentFrequency']) => {
  if (freq === 'MONTHLY') return 'Monthly settlement';
  if (freq === 'AT_MATURITY') return 'Settled at maturity';
  return 'Weekly settlement';
};

export const InvestmentsPanel: React.FC<InvestmentsPanelProps> = ({
  plans,
  investments,
  overview,
  isVerified = true,
  onOpenVerification,
  onRefresh,
  onNotify,
}) => {
  const activePlans = useMemo(
    () => plans.filter((p) => p.status === 'ACTIVE'),
    [plans]
  );

  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const selectedPlan = useMemo(
    () => (selectedPlanId ? activePlans.find((p) => p.id === selectedPlanId) || null : null),
    [activePlans, selectedPlanId]
  );

  const [amountStr, setAmountStr] = useState<string>('500');
  const [durationWeeks, setDurationWeeks] = useState<number>(4);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'active' | 'completed'>('active');

  const [exitTarget, setExitTarget] = useState<Investment | null>(null);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (selectedPlanId && !activePlans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(null);
      setConfirmationOpen(false);
    }
  }, [activePlans, selectedPlanId]);

  const handleOpenPlanDetails = (plan: InvestmentPlan) => {
    const defaultWeeks = plan.durationOptionsWeeks[0] || 4;
    setSelectedPlanId(plan.id);
    setDurationWeeks(defaultWeeks);
    setAmountStr(String(plan.minInvestmentUSD));
    setTermsAccepted(false);
    setConfirmationOpen(false);
    setError(null);
  };

  const handleBackToPlans = () => {
    setSelectedPlanId(null);
    setTermsAccepted(false);
    setConfirmationOpen(false);
    setError(null);
  };

  const numericPrincipal = parseFloat(amountStr) || 0;

  const projection = useMemo(() => {
    if (!selectedPlan) {
      return { weeklyEarningsUSD: 0, totalProjectedEarningsUSD: 0, totalProjectedValueUSD: 0 };
    }
    return calculateInvestmentProjection(numericPrincipal, selectedPlan.weeklyRate, durationWeeks);
  }, [selectedPlan, numericPrincipal, durationWeeks]);

  const startDateDisplay = useMemo(() => fmtShortDate(Date.now()), []);
  const maturityDateDisplay = useMemo(
    () => fmtShortDate(Date.now() + durationWeeks * 7 * 86400000),
    [durationWeeks]
  );

  const activeList = investments.filter((i) => i.status === 'ACTIVE');
  const completedList = investments.filter((i) => i.status !== 'ACTIVE');

  const handleApplyPreset = (ratio: number | 'min') => {
    if (!selectedPlan) return;
    setError(null);
    if (ratio === 'min') {
      setAmountStr(String(selectedPlan.minInvestmentUSD));
      return;
    }
    const maxAllowed = Math.min(selectedPlan.maxInvestmentUSD, Math.max(0, overview.availableBalanceUSD));
    const computed = Math.floor(maxAllowed * ratio * 100) / 100;
    const clamped = Math.max(selectedPlan.minInvestmentUSD, Math.min(selectedPlan.maxInvestmentUSD, computed));
    setAmountStr(String(clamped));
  };

  const handleRequestConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    setError(null);

    if (!isVerified) {
      setError('Complete identity verification before applying for an investment plan.');
      onOpenVerification?.();
      return;
    }

    if (
      !Number.isFinite(numericPrincipal) ||
      numericPrincipal < selectedPlan.minInvestmentUSD ||
      numericPrincipal > selectedPlan.maxInvestmentUSD
    ) {
      setError(
        `Enter an amount between ${fmtUSD(selectedPlan.minInvestmentUSD)} and ${fmtUSD(
          selectedPlan.maxInvestmentUSD
        )}.`
      );
      return;
    }

    if (numericPrincipal > overview.availableBalanceUSD) {
      setError(
        `Insufficient available balance (${fmtUSD(overview.availableBalanceUSD)} available).`
      );
      return;
    }

    if (!termsAccepted) {
      setError('Review and accept the plan terms and risk disclosures before proceeding.');
      return;
    }

    setConfirmationOpen(true);
  };

  const handleConfirmActivation = async () => {
    if (!selectedPlan) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.activateInvestment({
        planId: selectedPlan.id,
        principalAmountUSD: numericPrincipal,
        durationWeeks,
        termsAccepted: true,
      });
      setConfirmationOpen(false);
      setTermsAccepted(false);
      setSelectedPlanId(null);
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Unable to activate investment.');
      setConfirmationOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmExit = async () => {
    if (!exitTarget) return;
    setExiting(true);
    setError(null);
    try {
      const isMature = new Date() >= new Date(exitTarget.maturityDate);
      const res = await api.withdrawInvestment(exitTarget.id, isMature ? 'MATURED' : 'EARLY');
      setExitTarget(null);
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Failed to release principal.');
      setExitTarget(null);
    } finally {
      setExiting(false);
    }
  };

  return (
    <div className="space-y-6">
      {!isVerified && (
        <div className="rounded-2xl bg-white border border-[#9B1C31]/30 p-4 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 text-xs font-bold text-[#1A1D26]">
            <Lock className="w-4 h-4 text-[#9B1C31] shrink-0" />
            <span>Identity verification is required to activate a live investment position.</span>
          </div>
          {onOpenVerification && (
            <button
              type="button"
              onClick={onOpenVerification}
              className="px-4 py-2 rounded-xl bg-[#9B1C31] hover:bg-[#801628] text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Verify
            </button>
          )}
        </div>
      )}

      {!selectedPlan ? (
        /* 1. PLAN DURATION CARDS VIEW */
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-[#1A1D26] tracking-tight">
                Investment Plans
              </h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Select a term option below to review full plan details, dates, disclosures, and illustrative return estimates.
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-[#6B7280] shrink-0">
              Available Balance:{' '}
              <span className="font-bold text-[#1A1D26]">
                {fmtUSD(overview.availableBalanceUSD)}
              </span>
            </div>
          </div>

          {activePlans.length === 0 ? (
            <div className="aeth-card p-8 text-xs text-[#6B7280] text-center">
              No active investment plans are currently available.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {activePlans.map((plan) => {
                const primaryWeeks = plan.durationOptionsWeeks[0] || 4;
                const sampleProjection = calculateInvestmentProjection(
                  plan.minInvestmentUSD,
                  plan.weeklyRate,
                  primaryWeeks
                );

                return (
                  <button
                    key={plan.id}
                    type="button"
                    data-testid={`investment-plan-card-${plan.id}`}
                    onClick={() => handleOpenPlanDetails(plan)}
                    className="group text-left bg-white border border-slate-200/90 hover:border-[#FA6800] rounded-2xl p-5 sm:p-6 flex flex-col justify-between transition-all hover:shadow-[0_10px_28px_rgba(26,29,38,0.06)] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30 min-w-0"
                  >
                    <div className="space-y-4 w-full">
                      {/* Duration Eyebrow & Rate */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#FA6800]">
                            {fmtDurationLabel(plan.durationOptionsWeeks)}
                          </div>
                          <h3 className="text-base font-extrabold text-[#1A1D26] mt-1 leading-snug">
                            {plan.name}
                          </h3>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xl font-extrabold font-mono tabular-nums text-[#1A1D26] group-hover:text-[#FA6800] transition-colors">
                            {(plan.weeklyRate * 100).toFixed(2)}%
                          </div>
                          <div className="text-[11px] font-mono text-[#6B7280]">per week</div>
                        </div>
                      </div>

                      <p className="text-xs text-[#6B7280] leading-relaxed line-clamp-2">
                        {plan.description}
                      </p>

                      {/* Key Specs Table */}
                      <div className="border-t border-slate-100 pt-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280]">Term Duration</span>
                          <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                            {fmtDurationLabel(plan.durationOptionsWeeks)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280]">Amount Range</span>
                          <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                            {fmtUSD(plan.minInvestmentUSD)} – {fmtUSD(plan.maxInvestmentUSD)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280]">Distributions</span>
                          <span className="font-semibold text-[#1A1D26]">
                            {fmtFrequencyLabel(plan.paymentFrequency)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280]">Redemption</span>
                          <span className="font-semibold text-[#1A1D26]">
                            {plan.earlyWithdrawalAllowed
                              ? `Early exit (${plan.earlyWithdrawalPenaltyPercent}% fee)`
                              : 'Held to maturity'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                          <span className="text-[#6B7280]">
                            Illustrative at {fmtUSD(plan.minInvestmentUSD)}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-emerald-700">
                            +{fmtUSD(sampleProjection.totalProjectedEarningsUSD)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 mt-5 border-t border-slate-100 w-full flex items-center justify-between text-xs font-bold text-[#FA6800]">
                      <span>View Plan Details</span>
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <p className="text-[11px] text-[#6B7280]">
            All displayed rates and return figures are illustrative estimates subject to plan terms and are not guaranteed. Clicking a plan opens its full disclosure view without starting any transaction.
          </p>
        </section>
      ) : (
        /* 2. DETAILED VIEW FOR SELECTED INVESTMENT PLAN */
        <section data-testid="investment-plan-detail-view" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              data-testid="investment-back-to-plans"
              onClick={handleBackToPlans}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-xs font-bold text-[#1A1D26] inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4 text-[#FA6800]" />
              <span>Back to Investment Plans</span>
            </button>

            <div className="text-xs font-mono tabular-nums text-[#6B7280]">
              Available Balance:{' '}
              <span className="font-bold text-[#1A1D26]">
                {fmtUSD(overview.availableBalanceUSD)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Plan Terms, Dates, Conditions & Risk Disclosures */}
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#FA6800]">
                      {durationWeeks} Weeks Investment Term
                    </div>
                    <h2 className="text-xl font-extrabold text-[#1A1D26] mt-1">
                      {selectedPlan.name}
                    </h2>
                    <p className="text-xs text-[#6B7280] mt-1.5 leading-relaxed">
                      {selectedPlan.description}
                    </p>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-[#FA6800]">
                      {(selectedPlan.weeklyRate * 100).toFixed(2)}%
                    </div>
                    <div className="text-[11px] font-mono text-[#6B7280]">Applicable Weekly Rate</div>
                  </div>
                </div>

                {/* Structured Term Schedule Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#F8F7FC] border border-slate-200/60">
                    <span className="text-[11px] text-[#6B7280] block">Investment Amount Range</span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26] mt-0.5 block">
                      {fmtUSD(selectedPlan.minInvestmentUSD)} – {fmtUSD(selectedPlan.maxInvestmentUSD)}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F8F7FC] border border-slate-200/60">
                    <span className="text-[11px] text-[#6B7280] block">Selected Duration</span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26] mt-0.5 block">
                      {durationWeeks} Weeks ({durationWeeks * 7} Days)
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F8F7FC] border border-slate-200/60">
                    <span className="text-[11px] text-[#6B7280] flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#FA6800]" />
                      <span>Start Date</span>
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26] mt-0.5 block">
                      {startDateDisplay}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F8F7FC] border border-slate-200/60">
                    <span className="text-[11px] text-[#6B7280] flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Maturity Date</span>
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26] mt-0.5 block">
                      {maturityDateDisplay}
                    </span>
                  </div>
                </div>

                {/* Terms & Conditions */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1A1D26] flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#FA6800]" />
                    <span>Terms and Conditions</span>
                  </h3>
                  <ul className="space-y-1.5 text-xs text-[#6B7280] leading-relaxed list-disc pl-4">
                    <li>
                      Principal is committed from your Available Balance for{' '}
                      <strong className="text-[#1A1D26]">{durationWeeks} weeks</strong> starting{' '}
                      <strong className="text-[#1A1D26]">{startDateDisplay}</strong> through{' '}
                      <strong className="text-[#1A1D26]">{maturityDateDisplay}</strong>.
                    </li>
                    <li>
                      Distribution cadence:{' '}
                      <strong className="text-[#1A1D26]">
                        {fmtFrequencyLabel(selectedPlan.paymentFrequency)}
                      </strong>{' '}
                      credited to your Available Balance upon scheduled settlement execution.
                    </li>
                    <li>
                      Early redemption:{' '}
                      {selectedPlan.earlyWithdrawalAllowed ? (
                        <>
                          Permitted prior to maturity subject to a{' '}
                          <strong className="text-[#1A1D26]">
                            {selectedPlan.earlyWithdrawalPenaltyPercent}% principal fee
                          </strong>
                          .
                        </>
                      ) : (
                        <strong className="text-[#1A1D26]">
                          Capital remains allocated until maturity; early exit is not permitted under this term.
                        </strong>
                      )}
                    </li>
                    <li>
                      Minimum allocation {fmtUSD(selectedPlan.minInvestmentUSD)} and maximum{' '}
                      {fmtUSD(selectedPlan.maxInvestmentUSD)} per position. Identity verification (KYC) is required.
                    </li>
                  </ul>
                </div>

                {/* Applicable Risk Disclosures */}
                <div className="p-4 rounded-xl bg-amber-50/75 border border-amber-200/80 space-y-1.5">
                  <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Applicable Risk Disclosures</span>
                  </div>
                  <p className="text-xs text-amber-900/90 leading-relaxed">
                    {selectedPlan.riskDisclosure}
                  </p>
                  <p className="text-[11px] text-amber-900/80 leading-relaxed">
                    Digital asset allocations carry market and liquidity risk and are not insured by statutory bank deposit protection schemes. Return calculations below are illustrative only and do not represent a guarantee of performance.
                  </p>
                </div>
              </div>
            </div>

            {/* Right Column: Amount Allocator, Illustrative Calculation & Explicit Confirmation */}
            <div className="lg:col-span-5">
              <form
                onSubmit={handleRequestConfirmation}
                className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-4 sticky top-20"
              >
                <div className="pb-3 border-b border-slate-100">
                  <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#FA6800]">
                    Application Estimator
                  </div>
                  <h3 className="text-base font-extrabold text-[#1A1D26] mt-0.5">
                    Configure &amp; Review Allocation
                  </h3>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Amount Input + Quick Presets */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <label htmlFor="investment-amount-input" className="font-semibold text-[#1A1D26]">
                      Investment Amount (USD)
                    </label>
                    <span className="font-mono text-[11px] text-[#6B7280]">
                      Range: {fmtUSD(selectedPlan.minInvestmentUSD)}–{fmtUSD(selectedPlan.maxInvestmentUSD)}
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-[#6B7280]">
                      $
                    </span>
                    <input
                      id="investment-amount-input"
                      type="number"
                      min={selectedPlan.minInvestmentUSD}
                      max={selectedPlan.maxInvestmentUSD}
                      step="10"
                      value={amountStr}
                      onChange={(e) => {
                        setAmountStr(e.target.value);
                        setConfirmationOpen(false);
                        setError(null);
                      }}
                      className="w-full min-h-[46px] pl-8 pr-4 py-2 rounded-xl bg-[#F3F2F8] border border-transparent focus:border-[#FA6800] focus:bg-white font-mono tabular-nums text-sm font-bold text-[#1A1D26] focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('min')}
                      className="py-1.5 rounded-lg bg-[#F3F2F8] hover:bg-slate-200 text-[11px] font-mono font-bold text-[#1A1D26] cursor-pointer"
                    >
                      Min
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(0.25)}
                      className="py-1.5 rounded-lg bg-[#F3F2F8] hover:bg-slate-200 text-[11px] font-mono font-bold text-[#1A1D26] cursor-pointer"
                    >
                      25%
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(0.5)}
                      className="py-1.5 rounded-lg bg-[#F3F2F8] hover:bg-slate-200 text-[11px] font-mono font-bold text-[#1A1D26] cursor-pointer"
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(1)}
                      className="py-1.5 rounded-lg bg-[#F3F2F8] hover:bg-slate-200 text-[11px] font-mono font-bold text-[#1A1D26] cursor-pointer"
                    >
                      Max
                    </button>
                  </div>
                </div>

                {/* Duration selector (shown when admin configures multiple durations on a single plan) */}
                {selectedPlan.durationOptionsWeeks.length > 1 && (
                  <div>
                    <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                      Select Duration
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {selectedPlan.durationOptionsWeeks.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => {
                            setDurationWeeks(w);
                            setConfirmationOpen(false);
                          }}
                          className={`min-h-[40px] rounded-xl text-xs font-mono font-bold cursor-pointer transition-colors ${
                            durationWeeks === w
                              ? 'bg-[#FA6800] text-white'
                              : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
                          }`}
                        >
                          {w} Weeks
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Illustrative Return Calculation */}
                <div className="p-4 rounded-2xl bg-[#FFF6F0] border border-[#FCD9BD]/80 space-y-2.5 text-xs">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#D95800]">
                    Illustrative Return Calculation (Non-Guaranteed)
                  </div>

                  <div className="flex justify-between gap-2">
                    <span className="text-[#6B7280]">Principal</span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                      {fmtUSD(numericPrincipal)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#6B7280]">Applicable Rate</span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                      {(selectedPlan.weeklyRate * 100).toFixed(2)}% / week
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#6B7280]">Duration</span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                      {durationWeeks} Weeks
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#6B7280]">Start → Maturity</span>
                    <span className="font-mono font-semibold tabular-nums text-[#1A1D26]">
                      {startDateDisplay} → {maturityDateDisplay}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#6B7280]">Est. Weekly Return</span>
                    <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                      +{fmtUSD(projection.weeklyEarningsUSD)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 pt-2 border-t border-[#FCD9BD]">
                    <span className="font-bold text-[#1A1D26]">Illustrative Est. Return</span>
                    <span className="font-mono font-extrabold tabular-nums text-[#FA6800]">
                      +{fmtUSD(projection.totalProjectedEarningsUSD)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-bold text-[#1A1D26]">Illustrative Total Value</span>
                    <span className="font-mono font-extrabold tabular-nums text-emerald-700">
                      {fmtUSD(projection.totalProjectedValueUSD)}
                    </span>
                  </div>
                </div>

                {/* Terms Acceptance */}
                <label className="flex items-start gap-2.5 text-xs text-[#6B7280] cursor-pointer leading-relaxed">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      setTermsAccepted(e.target.checked);
                      if (!e.target.checked) setConfirmationOpen(false);
                    }}
                    className="w-4 h-4 mt-0.5 accent-[#FA6800] shrink-0"
                  />
                  <span>
                    I have reviewed the plan terms, maturity schedule, and risk disclosures, and acknowledge projected figures are illustrative and not guaranteed.
                  </span>
                </label>

                {!confirmationOpen ? (
                  <button
                    type="submit"
                    disabled={
                      !isVerified ||
                      submitting ||
                      overview.availableBalanceUSD < selectedPlan.minInvestmentUSD
                    }
                    className="w-full min-h-[46px] py-3 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <span>Review Investment Application</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  /* Explicit Second Confirmation Step before submission */
                  <div
                    data-testid="investment-confirmation-step"
                    className="p-4 rounded-xl bg-[#F8F7FC] border border-slate-300 space-y-3"
                  >
                    <div className="text-xs font-extrabold text-[#1A1D26]">
                      Confirm Investment Commitment
                    </div>
                    <p className="text-[11px] text-[#6B7280] leading-relaxed">
                      You are about to allocate{' '}
                      <strong className="font-mono text-[#1A1D26]">
                        {fmtUSD(numericPrincipal)}
                      </strong>{' '}
                      from your Available Balance into{' '}
                      <strong className="text-[#1A1D26]">{selectedPlan.name}</strong> for{' '}
                      <strong className="text-[#1A1D26]">{durationWeeks} Weeks</strong> maturing{' '}
                      <strong className="text-[#1A1D26]">{maturityDateDisplay}</strong>.
                    </p>
                    <div className="flex gap-2.5">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setConfirmationOpen(false)}
                        className="flex-1 min-h-[42px] rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#1A1D26] text-xs font-bold cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        data-testid="investment-confirm-activate-btn"
                        disabled={submitting}
                        onClick={handleConfirmActivation}
                        className="flex-2 min-h-[42px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{submitting ? 'Submitting...' : 'Confirm & Activate'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </form>
            </div>
          </div>
        </section>
      )}

      {/* 3. EXISTING POSITIONS (ACTIVE / COMPLETED) */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#1A1D26]">My Investments</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'active'
                  ? 'bg-[#FA6800] text-white'
                  : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
              }`}
            >
              Active ({activeList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('completed')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'completed'
                  ? 'bg-[#FA6800] text-white'
                  : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
              }`}
            >
              Completed ({completedList.length})
            </button>
          </div>
        </div>

        {(tab === 'active' ? activeList : completedList).length === 0 ? (
          <div className="py-8 text-center text-xs text-[#6B7280]">No {tab} investments.</div>
        ) : (
          <div className="space-y-3">
            {(tab === 'active' ? activeList : completedList).map((inv) => {
              const isMature = new Date() >= new Date(inv.maturityDate);
              const expected =
                inv.expectedTotalEarningsUSD ??
                inv.principalAmountUSD * inv.weeklyRate * inv.durationWeeks;
              return (
                <div
                  key={inv.id}
                  className="p-4 rounded-2xl bg-[#F8F7FC] border border-slate-200/70 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#1A1D26]">
                      {inv.planName || 'Investment Plan'}
                    </span>
                    <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-md bg-white border border-slate-200 text-[#1A1D26] font-semibold">
                      {inv.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Amount</span>
                      <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                        {fmtUSD(inv.principalAmountUSD)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Applicable Rate</span>
                      <span className="font-mono font-bold tabular-nums text-[#FA6800]">
                        {(inv.weeklyRate * 100).toFixed(2)}%/wk
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Duration</span>
                      <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                        {inv.durationWeeks} Weeks
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Illustrative Return</span>
                      <span className="font-mono font-bold tabular-nums text-emerald-700">
                        +{fmtUSD(expected)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Maturity Date</span>
                      <span className="font-mono font-semibold tabular-nums text-[#1A1D26]">
                        {fmtShortDate(inv.maturityDate)}
                      </span>
                    </div>
                  </div>

                  {inv.status === 'ACTIVE' && (isMature || inv.earlyWithdrawalAllowed !== false) && (
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setExitTarget(inv)}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#FDECE0] hover:bg-[#FADBC5] text-xs font-bold text-[#1A1D26] cursor-pointer"
                      >
                        {isMature ? 'Withdraw' : 'Early Exit'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {exitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-500/25 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1A1D26]">Confirm Release</h3>
              <button
                type="button"
                onClick={() => setExitTarget(null)}
                className="p-2 rounded-full text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {(() => {
              const isMature = new Date() >= new Date(exitTarget.maturityDate);
              const pct = isMature ? 0 : exitTarget.earlyWithdrawalPenaltyPercent ?? 10;
              const penalty = Math.round(exitTarget.principalAmountUSD * (pct / 100) * 100) / 100;
              const net = Math.round((exitTarget.principalAmountUSD - penalty) * 100) / 100;
              return (
                <div className="space-y-3 text-xs">
                  <div className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1.5 font-mono tabular-nums text-[#1A1D26]">
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Amount</span>
                      <span className="font-bold">{fmtUSD(exitTarget.principalAmountUSD)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Penalty ({pct}%)</span>
                      <span className="text-rose-600 font-bold">-{fmtUSD(penalty)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200">
                      <span className="font-bold">Net</span>
                      <span className="font-extrabold text-emerald-700">{fmtUSD(net)}</span>
                    </div>
                  </div>
                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setExitTarget(null)}
                      className="flex-1 min-h-[44px] rounded-2xl bg-[#F3F2F8] text-[#1A1D26] text-xs font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={exiting}
                      onClick={handleConfirmExit}
                      className="flex-1 min-h-[44px] rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{exiting ? 'Releasing...' : 'Confirm'}</span>
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
