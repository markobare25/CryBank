import React, { useState, useMemo } from 'react';
import { api } from '../../lib/api.ts';
import { calculateInvestmentProjection } from '../../lib/fintechData.ts';
import type {
  InvestmentPlan,
  Investment,
  ClientFinancialOverview,
  PlatformSettings,
} from '../../types/index.ts';
import {
  TrendingUp,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Calendar,
  ArrowUpRight,
  Info,
  X,
  Lock,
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

export const InvestmentsPanel: React.FC<InvestmentsPanelProps> = ({
  plans,
  investments,
  overview,
  isVerified = true,
  onOpenVerification,
  onRefresh,
  onNotify,
}) => {
  const activePlans = plans.filter((p) => p.status === 'ACTIVE');
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => activePlans[0]?.id || '');
  const currentPlan = activePlans.find((p) => p.id === selectedPlanId) || activePlans[0];

  const [amountStr, setAmountStr] = useState<string>(() =>
    String(currentPlan?.minInvestmentUSD || 500)
  );
  const [durationWeeks, setDurationWeeks] = useState<number>(
    () => currentPlan?.durationOptionsWeeks[0] || 12
  );
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'active' | 'completed'>('active');

  const [exitTarget, setExitTarget] = useState<Investment | null>(null);
  const [exiting, setExiting] = useState(false);

  const handleSelectPlan = (plan: InvestmentPlan) => {
    setSelectedPlanId(plan.id);
    setDurationWeeks(plan.durationOptionsWeeks[0] || 12);
    const currentAmt = parseFloat(amountStr) || 0;
    if (currentAmt < plan.minInvestmentUSD || currentAmt > plan.maxInvestmentUSD) {
      setAmountStr(String(plan.minInvestmentUSD));
    }
    setError(null);
  };

  const numericPrincipal = parseFloat(amountStr) || 0;
  const projection = useMemo(() => {
    if (!currentPlan) return { weeklyEarningsUSD: 0, totalProjectedEarningsUSD: 0, totalProjectedValueUSD: 0 };
    return calculateInvestmentProjection(numericPrincipal, currentPlan.weeklyRate, durationWeeks);
  }, [currentPlan, numericPrincipal, durationWeeks]);

  const projectedMaturityDate = useMemo(() => {
    const dt = new Date(Date.now() + durationWeeks * 7 * 86400000);
    return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }, [durationWeeks]);

  const activeList = investments.filter((i) => i.status === 'ACTIVE');
  const completedList = investments.filter((i) => i.status !== 'ACTIVE');

  const handleInvest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlan) return;
    setError(null);

    if (!isVerified) {
      setError('Complete Identity Verification to unlock live trading and investments.');
      onOpenVerification?.();
      return;
    }

    if (numericPrincipal < currentPlan.minInvestmentUSD || numericPrincipal > currentPlan.maxInvestmentUSD) {
      setError(
        `Amount must be between ${fmtUSD(currentPlan.minInvestmentUSD)} and ${fmtUSD(
          currentPlan.maxInvestmentUSD
        )}.`
      );
      return;
    }
    if (numericPrincipal > overview.availableBalanceUSD) {
      setError(`Insufficient available balance (${fmtUSD(overview.availableBalanceUSD)}).`);
      return;
    }
    if (!termsAccepted) {
      setError('Accept the investment terms before proceeding.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.activateInvestment({
        planId: currentPlan.id,
        principalAmountUSD: numericPrincipal,
        durationWeeks,
        termsAccepted: true,
      });
      setTermsAccepted(false);
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Unable to activate investment.');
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
    <div className="space-y-5">
      {!isVerified && (
        <div className="rounded-2xl bg-white border-2 border-[#9B1C31]/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#9B1C31]/10 text-[#9B1C31] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <div className="text-sm font-extrabold text-[#1A1D26]">
                Live Trading Locked — Identity Verification Required
              </div>
              <p className="text-xs text-[#6B7280]">
                Complete your Identity Verification to unlock live trading and activate investment plans.
              </p>
            </div>
          </div>
          {onOpenVerification && (
            <button
              type="button"
              onClick={onOpenVerification}
              className="px-4 py-2.5 rounded-xl bg-[#9B1C31] hover:bg-[#801628] text-white text-xs font-bold shrink-0 cursor-pointer transition-colors"
            >
              Verify Identity →
            </button>
          )}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="aeth-card p-4 sm:p-5">
          <div className="text-xs text-[#6B7280]">Available</div>
          <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-[#1A1D26] mt-1">
            {fmtUSD(overview.availableBalanceUSD)}
          </div>
        </div>
        <div className="aeth-card p-4 sm:p-5">
          <div className="text-xs text-[#6B7280]">Active Invested</div>
          <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-[#1A1D26] mt-1">
            {fmtUSD(overview.activeInvestmentsUSD)}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">{activeList.length} active</div>
        </div>
        <div className="aeth-card p-4 sm:p-5">
          <div className="text-xs text-[#6B7280]">Total Earned</div>
          <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-emerald-600 mt-1">
            +{fmtUSD(overview.totalEarningsUSD)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#FFF0E5] p-4 sm:p-5 shadow-xs">
          <div className="text-xs text-[#6B7280]">Projected / Wk</div>
          <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-[#FA6800] mt-1">
            {fmtUSD(overview.weeklyProjectedEarningsUSD)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          <div>
            <h2 className="text-base font-bold text-[#1A1D26]">Investment Plans</h2>
            <p className="text-xs text-[#6B7280]">Choose a plan to calculate returns</p>
          </div>

          {activePlans.length === 0 ? (
            <div className="aeth-card p-8 text-xs text-[#6B7280] text-center">
              No active investment plans available.
            </div>
          ) : (
            <div className="space-y-3">
              {activePlans.map((plan) => {
                const selected = currentPlan?.id === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => handleSelectPlan(plan)}
                    className={`w-full text-left p-5 rounded-2xl transition-all cursor-pointer space-y-3 bg-white shadow-[0_2px_14px_rgba(26,29,38,0.045)] ${
                      selected ? 'ring-2 ring-[#FA6800]' : 'hover:shadow-md'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#1A1D26]">{plan.name}</h3>
                        <p className="text-xs text-[#6B7280] mt-0.5">{plan.description}</p>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-extrabold font-mono tabular-nums text-[#FA6800]">
                          {(plan.weeklyRate * 100).toFixed(2)}% / wk
                        </div>
                        <div className="text-[11px] text-[#6B7280] font-mono">
                          {plan.paymentFrequency.replace('_', ' ')}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Min</span>
                        <span className="font-mono font-bold text-[#1A1D26]">
                          {fmtUSD(plan.minInvestmentUSD)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Max</span>
                        <span className="font-mono font-bold text-[#1A1D26]">
                          {fmtUSD(plan.maxInvestmentUSD)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Duration</span>
                        <span className="font-mono font-bold text-[#1A1D26]">
                          {plan.durationOptionsWeeks.join(' / ')}w
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Early Exit</span>
                        <span className="font-mono font-semibold text-[#1A1D26]">
                          {plan.earlyWithdrawalAllowed
                            ? `${plan.earlyWithdrawalPenaltyPercent}% fee`
                            : 'Locked'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5">
          {currentPlan && (
            <form onSubmit={handleInvest} className="aeth-card p-5 sm:p-6 space-y-4 sticky top-20">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-[#1A1D26]">Invest</h3>
                  <p className="text-[11px] text-[#6B7280]">{currentPlan.name}</p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label className="font-semibold text-[#6B7280]">Amount (USD)</label>
                  <span className="font-mono text-[#6B7280]">
                    Avail: {fmtUSD(overview.availableBalanceUSD)}
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-[#6B7280]">
                    $
                  </span>
                  <input
                    type="number"
                    min={currentPlan.minInvestmentUSD}
                    max={Math.min(
                      currentPlan.maxInvestmentUSD,
                      Math.max(currentPlan.minInvestmentUSD, overview.availableBalanceUSD)
                    )}
                    step="10"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-full min-h-[44px] pl-8 pr-16 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setAmountStr(
                        String(Math.min(currentPlan.maxInvestmentUSD, overview.availableBalanceUSD))
                      )
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-[#FDECE0] hover:bg-[#FADBC5] text-[10px] font-mono font-bold text-[#D95800] cursor-pointer"
                  >
                    MAX
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">Duration</label>
                <div className="grid grid-cols-3 gap-2">
                  {currentPlan.durationOptionsWeeks.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setDurationWeeks(w)}
                      className={`min-h-[40px] rounded-xl text-xs font-mono font-bold cursor-pointer transition-colors ${
                        durationWeeks === w
                          ? 'bg-[#FA6800] text-white'
                          : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
                      }`}
                    >
                      {w}w
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#FFF0E5] space-y-2 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#FA6800]">
                  Projected Return (Non-Guaranteed)
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Weekly Rate</span>
                  <span className="font-mono font-semibold text-[#1A1D26]">
                    {(currentPlan.weeklyRate * 100).toFixed(2)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Weekly Yield</span>
                  <span className="font-mono font-semibold text-[#1A1D26]">
                    {fmtUSD(projection.weeklyEarningsUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Maturity</span>
                  <span className="font-mono text-[#1A1D26]">{projectedMaturityDate}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#FCD9BD]">
                  <span className="font-semibold text-[#1A1D26]">Total Return</span>
                  <span className="font-mono font-extrabold text-[#FA6800]">
                    +{fmtUSD(projection.totalProjectedEarningsUSD)}
                  </span>
                </div>
                <div className="text-[11px] text-[#6B7280] pt-1 leading-relaxed">
                  {currentPlan.riskDisclosure}
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#6B7280] cursor-pointer">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#FA6800] shrink-0"
                />
                <span className="leading-relaxed">
                  I accept the plan terms and acknowledge returns are indicative and non-guaranteed.
                </span>
              </label>

              <button
                type="submit"
                disabled={!isVerified || submitting || overview.availableBalanceUSD < currentPlan.minInvestmentUSD}
                className="w-full min-h-[46px] py-3 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {!isVerified
                    ? 'Verify Identity to Trade'
                    : submitting
                    ? 'Processing...'
                    : `Invest ${fmtUSD(numericPrincipal)}`}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Positions */}
      <div className="aeth-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#1A1D26]">Positions</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                tab === 'active'
                  ? 'bg-[#FA6800] text-white'
                  : 'bg-[#F3F2F8] text-[#1A1D26]'
              }`}
            >
              Active ({activeList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('completed')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                tab === 'completed'
                  ? 'bg-[#FA6800] text-white'
                  : 'bg-[#F3F2F8] text-[#1A1D26]'
              }`}
            >
              Completed ({completedList.length})
            </button>
          </div>
        </div>

        {(tab === 'active' ? activeList : completedList).length === 0 ? (
          <div className="py-10 text-center text-xs text-[#6B7280]">No {tab} positions.</div>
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
                  className="p-4 rounded-2xl bg-[#F3F2F8] flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#1A1D26]">
                        {inv.planName || 'Investment Term'}
                      </span>
                      <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white text-[#1A1D26] font-semibold">
                        {inv.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-[#6B7280] font-mono">
                      <span>
                        Principal: <strong className="text-[#1A1D26]">{fmtUSD(inv.principalAmountUSD)}</strong>
                      </span>
                      <span>{(inv.weeklyRate * 100).toFixed(2)}%/wk</span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(inv.maturityDate).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-left md:text-right">
                      <div className="text-[11px] text-[#6B7280]">Earned / Target</div>
                      <div className="font-mono text-sm font-bold tabular-nums">
                        <span className="text-emerald-600">
                          +{fmtUSD(inv.accumulatedEarningsUSD)}
                        </span>
                        <span className="text-[#6B7280] text-xs font-normal"> / {fmtUSD(expected)}</span>
                      </div>
                    </div>

                    {inv.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => setExitTarget(inv)}
                        disabled={!isMature && inv.earlyWithdrawalAllowed === false}
                        className="min-h-[40px] px-4 py-2 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] disabled:opacity-40 text-xs font-bold text-[#1A1D26] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>
                          {isMature
                            ? 'Withdraw'
                            : inv.earlyWithdrawalAllowed === false
                            ? 'Locked'
                            : 'Early Exit'}
                        </span>
                      </button>
                    )}
                  </div>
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
                  <div className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1.5 font-mono text-[#1A1D26]">
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Principal</span>
                      <span className="font-bold">{fmtUSD(exitTarget.principalAmountUSD)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Penalty ({pct}%)</span>
                      <span className="text-rose-600 font-bold">-{fmtUSD(penalty)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200">
                      <span className="font-bold">Net Credit</span>
                      <span className="font-extrabold text-emerald-600">{fmtUSD(net)}</span>
                    </div>
                  </div>
                  {!isMature && (
                    <div className="p-3 rounded-2xl bg-[#FFF0E5] text-[#D95800] flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Maturity is {new Date(exitTarget.maturityDate).toLocaleDateString()}. Early exit applies a {pct}% fee.
                      </span>
                    </div>
                  )}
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
