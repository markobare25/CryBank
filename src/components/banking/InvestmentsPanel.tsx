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
  AlertCircle,
  CheckCircle2,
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

const fmtShortDate = (dateInput: string | number | Date) =>
  new Date(dateInput).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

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

  const projectedMaturityDate = useMemo(
    () => fmtShortDate(Date.now() + durationWeeks * 7 * 86400000),
    [durationWeeks]
  );

  const activeList = investments.filter((i) => i.status === 'ACTIVE');
  const completedList = investments.filter((i) => i.status !== 'ACTIVE');

  const handleInvest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlan) return;
    setError(null);

    if (!isVerified) {
      setError('Verify your identity to invest.');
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
      setError(`Insufficient balance (${fmtUSD(overview.availableBalanceUSD)}).`);
      return;
    }
    if (!termsAccepted) {
      setError('Accept plan terms to continue.');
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
        <div className="rounded-2xl bg-white border border-[#9B1C31]/30 p-4 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 text-xs font-bold text-[#1A1D26]">
            <Lock className="w-4 h-4 text-[#9B1C31] shrink-0" />
            <span>Verification Required</span>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Plans */}
        <div className="lg:col-span-7 space-y-3">
          <h2 className="text-base font-bold text-[#1A1D26]">Plans</h2>

          {activePlans.length === 0 ? (
            <div className="aeth-card p-6 text-xs text-[#6B7280] text-center">
              No active plans.
            </div>
          ) : (
            <div className="space-y-3">
              {activePlans.map((plan) => {
                const selected = currentPlan?.id === plan.id;
                const sampleWeeks = plan.durationOptionsWeeks[0] || 12;
                const sampleReturn = calculateInvestmentProjection(
                  plan.minInvestmentUSD,
                  plan.weeklyRate,
                  sampleWeeks
                ).totalProjectedEarningsUSD;
                const sampleMaturity = fmtShortDate(Date.now() + sampleWeeks * 7 * 86400000);

                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => handleSelectPlan(plan)}
                    className={`w-full text-left p-4 sm:p-5 rounded-2xl transition-all cursor-pointer space-y-3 bg-white shadow-[0_2px_14px_rgba(26,29,38,0.045)] ${
                      selected ? 'ring-2 ring-[#FA6800]' : 'hover:shadow-md'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#1A1D26]">{plan.name}</h3>
                      <span className="text-sm font-extrabold font-mono tabular-nums text-[#FA6800]">
                        {(plan.weeklyRate * 100).toFixed(2)}%/wk
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Amount</span>
                        <span className="font-mono font-bold text-[#1A1D26]">
                          {fmtUSD(plan.minInvestmentUSD)}–{fmtUSD(plan.maxInvestmentUSD)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Duration</span>
                        <span className="font-mono font-bold text-[#1A1D26]">
                          {plan.durationOptionsWeeks.join('/')}w
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Expected Return</span>
                        <span className="font-mono font-bold text-emerald-600">
                          +{fmtUSD(sampleReturn)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block text-[11px]">Maturity Date</span>
                        <span className="font-mono font-semibold text-[#1A1D26]">
                          {sampleMaturity}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Invest Card */}
        <div className="lg:col-span-5">
          {currentPlan && (
            <form onSubmit={handleInvest} className="aeth-card p-5 space-y-4 sticky top-20">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-[#1A1D26]">{currentPlan.name}</h3>
                </div>
                <div className="w-8 h-8 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label className="font-semibold text-[#6B7280]">Investment Amount</label>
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
                    className="w-full min-h-[44px] pl-8 pr-4 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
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
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Amount</span>
                  <span className="font-mono font-bold text-[#1A1D26]">{fmtUSD(numericPrincipal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Interest Rate</span>
                  <span className="font-mono font-bold text-[#1A1D26]">
                    {(currentPlan.weeklyRate * 100).toFixed(2)}% / wk
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Duration</span>
                  <span className="font-mono font-bold text-[#1A1D26]">{durationWeeks} weeks</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Maturity Date</span>
                  <span className="font-mono font-bold text-[#1A1D26]">{projectedMaturityDate}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#FCD9BD]">
                  <span className="font-semibold text-[#1A1D26]">Expected Return</span>
                  <span className="font-mono font-extrabold text-[#FA6800]">
                    +{fmtUSD(projection.totalProjectedEarningsUSD)}
                  </span>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#6B7280] cursor-pointer">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="w-4 h-4 accent-[#FA6800] shrink-0"
                />
                <span>Accept plan terms</span>
              </label>

              <button
                type="submit"
                disabled={!isVerified || submitting || overview.availableBalanceUSD < currentPlan.minInvestmentUSD}
                className="w-full min-h-[46px] py-3 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center cursor-pointer transition-colors shadow-xs"
              >
                {submitting ? 'Processing...' : `Invest ${fmtUSD(numericPrincipal)}`}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Positions */}
      <div className="aeth-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#1A1D26]">My Investments</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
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
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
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
                  className="p-4 rounded-2xl bg-[#F3F2F8] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#1A1D26]">
                      {inv.planName || 'Investment Plan'}
                    </span>
                    <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white text-[#1A1D26] font-semibold">
                      {inv.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Amount</span>
                      <span className="font-mono font-bold text-[#1A1D26]">
                        {fmtUSD(inv.principalAmountUSD)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Interest Rate</span>
                      <span className="font-mono font-bold text-[#FA6800]">
                        {(inv.weeklyRate * 100).toFixed(2)}%/wk
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Duration</span>
                      <span className="font-mono font-bold text-[#1A1D26]">
                        {inv.durationWeeks}w
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Expected Return</span>
                      <span className="font-mono font-bold text-emerald-600">
                        +{fmtUSD(expected)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block text-[11px]">Maturity Date</span>
                      <span className="font-mono font-semibold text-[#1A1D26]">
                        {fmtShortDate(inv.maturityDate)}
                      </span>
                    </div>
                  </div>

                  {inv.status === 'ACTIVE' && (isMature || inv.earlyWithdrawalAllowed !== false) && (
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setExitTarget(inv)}
                        className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-xs font-bold text-[#1A1D26] cursor-pointer"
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
                  <div className="p-4 rounded-2xl bg-[#F3F2F8] space-y-1.5 font-mono text-[#1A1D26]">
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
                      <span className="font-extrabold text-emerald-600">{fmtUSD(net)}</span>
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
