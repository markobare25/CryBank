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
} from 'lucide-react';

interface InvestmentsPanelProps {
  plans: InvestmentPlan[];
  investments: Investment[];
  overview: ClientFinancialOverview;
  settings: PlatformSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const InvestmentsPanel: React.FC<InvestmentsPanelProps> = ({
  plans,
  investments,
  overview,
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

    if (numericPrincipal < currentPlan.minInvestmentUSD || numericPrincipal > currentPlan.maxInvestmentUSD) {
      setError(
        `Amount must be between ${fmtUSD(currentPlan.minInvestmentUSD)} and ${fmtUSD(
          currentPlan.maxInvestmentUSD
        )} for ${currentPlan.name}.`
      );
      return;
    }
    if (numericPrincipal > overview.availableBalanceUSD) {
      setError(`Insufficient available balance (${fmtUSD(overview.availableBalanceUSD)} available).`);
      return;
    }
    if (!termsAccepted) {
      setError('Please acknowledge the investment terms and non-guaranteed return disclosure.');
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
      setError(err.message || 'Failed to release investment principal.');
      setExitTarget(null);
    } finally {
      setExiting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Portfolio Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl border border-slate-200 bg-white">
          <div className="text-xs font-medium text-slate-600">Available Liquidity</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#0F2544] mt-1">
            {fmtUSD(overview.availableBalanceUSD)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Eligible for immediate allocation</div>
        </div>
        <div className="p-5 rounded-2xl border border-slate-200 bg-white">
          <div className="text-xs font-medium text-slate-600">Active Investments</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#0F2544] mt-1">
            {fmtUSD(overview.activeInvestmentsUSD)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{activeList.length} active term position(s)</div>
        </div>
        <div className="p-5 rounded-2xl border border-slate-200 bg-white">
          <div className="text-xs font-medium text-slate-600">Actual Interest Earned</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
            +{fmtUSD(overview.totalEarningsUSD)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Verified ledger credits</div>
        </div>
        <div className="p-5 rounded-2xl border border-[#E5DEC9] bg-[#FAF8F4]">
          <div className="text-xs font-medium text-slate-600">Projected Weekly Run-Rate</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#9A6B16] mt-1">
            {fmtUSD(overview.weeklyProjectedEarningsUSD)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Indicative only, non-guaranteed</div>
        </div>
      </div>

      {/* Plan Selection + Allocation Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Plans Catalog */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0F2544]">Institutional Investment Plans</h2>
              <p className="text-xs text-slate-600">
                Rates and terms configured by Treasury Oversight. Select a package to model projected returns.
              </p>
            </div>
          </div>

          {activePlans.length === 0 ? (
            <div className="p-8 rounded-2xl border border-slate-200 bg-white text-xs text-slate-500 text-center">
              No active investment packages are currently open for allocation.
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
                    className={`w-full text-left p-5 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                      selected
                        ? 'border-blue-600 bg-[#FAF8F4] shadow-sm ring-1 ring-blue-600/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#0F2544]">{plan.name}</h3>
                        <p className="text-xs text-slate-600 mt-0.5">{plan.description}</p>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-extrabold font-mono tabular-nums text-[#9A6B16]">
                          {(plan.weeklyRate * 100).toFixed(2)}% / wk
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Paid {plan.paymentFrequency.replace('_', ' ')}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-slate-500 block text-[11px]">Minimum</span>
                        <span className="font-mono font-bold text-[#0F2544]">
                          {fmtUSD(plan.minInvestmentUSD)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Maximum</span>
                        <span className="font-mono font-bold text-[#0F2544]">
                          {fmtUSD(plan.maxInvestmentUSD)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Terms (Weeks)</span>
                        <span className="font-mono font-bold text-[#0F2544]">
                          {plan.durationOptionsWeeks.join(' / ')}w
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Early Exit</span>
                        <span className="font-mono font-semibold text-slate-700">
                          {plan.earlyWithdrawalAllowed
                            ? `${plan.earlyWithdrawalPenaltyPercent}% fee`
                            : 'Locked to maturity'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Interactive Allocation & Projection Calculator */}
        <div className="lg:col-span-5">
          {currentPlan && (
            <form
              onSubmit={handleInvest}
              className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4 sticky top-20"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F2544]">Allocate Capital</h3>
                  <p className="text-[11px] text-slate-600">{currentPlan.name}</p>
                </div>
                <TrendingUp className="w-4 h-4 text-[#9A6B16]" />
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label className="font-semibold text-slate-700">Principal Amount (USD)</label>
                  <span className="font-mono text-slate-500">
                    Avail: {fmtUSD(overview.availableBalanceUSD)}
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">$</span>
                  <input
                    type="number"
                    min={currentPlan.minInvestmentUSD}
                    max={Math.min(currentPlan.maxInvestmentUSD, Math.max(currentPlan.minInvestmentUSD, overview.availableBalanceUSD))}
                    step="10"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-full min-h-[44px] pl-8 pr-16 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm font-bold text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setAmountStr(
                        String(Math.min(currentPlan.maxInvestmentUSD, overview.availableBalanceUSD))
                      )
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-md bg-slate-200 hover:bg-slate-300 text-[10px] font-mono font-bold text-[#0F2544] cursor-pointer"
                  >
                    MAX
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Investment Duration
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {currentPlan.durationOptionsWeeks.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setDurationWeeks(w)}
                      className={`min-h-[40px] rounded-xl border text-xs font-mono font-bold cursor-pointer transition-colors ${
                        durationWeeks === w
                          ? 'border-blue-700 bg-blue-700 text-white'
                          : 'border-slate-200 bg-slate-50 text-[#0F2544] hover:bg-slate-100'
                      }`}
                    >
                      {w} Weeks
                    </button>
                  ))}
                </div>
              </div>

              {/* Clearly Labeled Projected Returns vs Terms */}
              <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9] space-y-2 text-xs">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#9A6B16]">
                  <span>Projected Return Estimate (Non-Guaranteed)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Configured Rate</span>
                  <span className="font-mono font-semibold text-[#0F2544]">
                    {(currentPlan.weeklyRate * 100).toFixed(2)}% / week
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Projected Weekly Yield</span>
                  <span className="font-mono font-semibold text-[#0F2544]">
                    {fmtUSD(projection.weeklyEarningsUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Projected Maturity Date</span>
                  <span className="font-mono text-[#0F2544]">{projectedMaturityDate}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E5DEC9]">
                  <span className="font-semibold text-[#0F2544]">Projected Term Return</span>
                  <span className="font-mono font-extrabold text-[#9A6B16]">
                    +{fmtUSD(projection.totalProjectedEarningsUSD)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 pt-1 leading-relaxed">
                  {currentPlan.riskDisclosure}
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 shrink-0"
                />
                <span className="leading-relaxed">
                  I accept the plan terms, early-withdrawal rule (
                  {currentPlan.earlyWithdrawalAllowed
                    ? `${currentPlan.earlyWithdrawalPenaltyPercent}% penalty on early exit`
                    : 'principal locked until maturity'}
                  ), and acknowledge projected yields are indicative and non-guaranteed.
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting || overview.availableBalanceUSD < currentPlan.minInvestmentUSD}
                className="w-full min-h-[44px] py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{submitting ? 'Allocating...' : `Invest ${fmtUSD(numericPrincipal)}`}</span>
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Holdings & Positions */}
      <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-white space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0F2544]">Portfolio Positions</h3>
            <p className="text-xs text-slate-600">
              Monitor actual accumulated interest vs projected term targets and maturity dates
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === 'active'
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-[#0F2544]'
              }`}
            >
              Active ({activeList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('completed')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === 'completed'
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-[#0F2544]'
              }`}
            >
              Completed ({completedList.length})
            </button>
          </div>
        </div>

        {(tab === 'active' ? activeList : completedList).length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No {tab} investment positions found.
          </div>
        ) : (
          <div className="space-y-3">
            {(tab === 'active' ? activeList : completedList).map((inv) => {
              const isMature = new Date() >= new Date(inv.maturityDate);
              const expected = inv.expectedTotalEarningsUSD ?? inv.principalAmountUSD * inv.weeklyRate * inv.durationWeeks;
              return (
                <div
                  key={inv.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0F2544]">
                        {inv.planName || 'Institutional Term'}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[#0F2544] font-semibold">
                        {inv.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 font-mono">
                      <span>Principal: <strong className="text-[#0F2544]">{fmtUSD(inv.principalAmountUSD)}</strong></span>
                      <span>Rate: {(inv.weeklyRate * 100).toFixed(2)}%/wk</span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        Maturity: {new Date(inv.maturityDate).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-left md:text-right">
                      <div className="text-[11px] text-slate-500">Actual Earned / Projected Target</div>
                      <div className="font-mono text-sm font-bold">
                        <span className="text-emerald-700">
                          +{fmtUSD(inv.accumulatedEarningsUSD)}
                        </span>
                        <span className="text-slate-500 text-xs font-normal"> / {fmtUSD(expected)}</span>
                      </div>
                    </div>

                    {inv.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => setExitTarget(inv)}
                        disabled={!isMature && inv.earlyWithdrawalAllowed === false}
                        className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-bold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>
                          {isMature
                            ? 'Withdraw Matured'
                            : inv.earlyWithdrawalAllowed === false
                            ? 'Locked Until Maturity'
                            : 'Early Withdraw'}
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

      {/* Confirmation Modal for Matured / Early Exit */}
      {exitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-500/30 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F2544]">Confirm Principal Release</h3>
              <button
                type="button"
                onClick={() => setExitTarget(null)}
                className="p-2 rounded-lg text-slate-500 hover:text-[#0F2544] cursor-pointer"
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
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 font-mono text-[#0F2544]">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Original Principal</span>
                      <span className="font-bold">{fmtUSD(exitTarget.principalAmountUSD)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Early Exit Penalty ({pct}%)</span>
                      <span className="text-rose-600 font-bold">-{fmtUSD(penalty)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200">
                      <span className="font-bold">Net Credit to Available Balance</span>
                      <span className="font-extrabold text-emerald-700">{fmtUSD(net)}</span>
                    </div>
                  </div>
                  {!isMature && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Maturity date is {new Date(exitTarget.maturityDate).toLocaleDateString()}. Proceeding now applies the stated {pct}% early redemption fee.
                      </span>
                    </div>
                  )}
                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setExitTarget(null)}
                      className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white text-[#0F2544] text-xs font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={exiting}
                      onClick={handleConfirmExit}
                      className="flex-1 min-h-[44px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{exiting ? 'Releasing...' : 'Confirm Release'}</span>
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
