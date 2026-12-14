import React, { useState, useMemo } from 'react';
import { ArrowLeft, ArrowRight, Calendar, FileText, ShieldAlert } from 'lucide-react';
import { DEFAULT_INVESTMENT_PLANS, calculateInvestmentProjection } from '../../lib/fintechData.ts';
import type { InvestmentPlan } from '../../types/index.ts';

interface OpportunitiesPageProps {
  onNavigate: (view: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtShortDate = (dateInput: string | number | Date) =>
  new Date(dateInput).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

export const OpportunitiesPage: React.FC<OpportunitiesPageProps> = ({ onNavigate }) => {
  const [selectedPlan, setSelectedPlan] = useState<InvestmentPlan | null>(null);
  const [selectedHorizon, setSelectedHorizon] = useState<number>(4);
  const [inputPrincipal, setInputPrincipal] = useState<number>(1000);

  const handleSelectCard = (plan: InvestmentPlan) => {
    const defaultWeeks = plan.durationOptionsWeeks[0] || 4;
    setSelectedPlan(plan);
    setSelectedHorizon(defaultWeeks);
    setInputPrincipal((prev) =>
      Math.min(plan.maxInvestmentUSD, Math.max(plan.minInvestmentUSD, prev))
    );
  };

  const projection = useMemo(() => {
    const plan = selectedPlan || DEFAULT_INVESTMENT_PLANS[0];
    return calculateInvestmentProjection(inputPrincipal, plan.weeklyRate, selectedHorizon);
  }, [selectedPlan, inputPrincipal, selectedHorizon]);

  const startDateDisplay = useMemo(() => fmtShortDate(Date.now()), []);
  const maturityDateDisplay = useMemo(
    () => fmtShortDate(Date.now() + selectedHorizon * 7 * 86400000),
    [selectedHorizon]
  );

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-8 lg:py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="aeth-gradient text-white rounded-3xl p-6 sm:p-10 shadow-md">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/85">
            Investments
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-1">
            Fixed-Term Investment Plans
          </h1>
          <p className="text-xs sm:text-sm text-white/90 mt-2 max-w-2xl">
            Compare our 4-week, 8-week, and 12-week allocation options. Select any card to review full terms, maturity schedules, risk disclosures, and illustrative return estimates.
          </p>
        </div>

        {!selectedPlan ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {DEFAULT_INVESTMENT_PLANS.map((plan) => {
                const weeks = plan.durationOptionsWeeks[0] || 4;
                const sample = calculateInvestmentProjection(
                  plan.minInvestmentUSD,
                  plan.weeklyRate,
                  weeks
                );
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => handleSelectCard(plan)}
                    className="group text-left bg-white border border-slate-200/90 hover:border-[#FA6800] rounded-2xl p-6 flex flex-col justify-between transition-all hover:shadow-[0_10px_28px_rgba(26,29,38,0.06)] cursor-pointer min-w-0"
                  >
                    <div className="space-y-4 w-full">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#FA6800]">
                            {weeks} Weeks
                          </div>
                          <h2 className="text-base font-extrabold text-[#1A1D26] mt-1">
                            {plan.name}
                          </h2>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xl font-extrabold font-mono tabular-nums text-[#1A1D26] group-hover:text-[#FA6800] transition-colors">
                            {(plan.weeklyRate * 100).toFixed(2)}%
                          </div>
                          <div className="text-[11px] font-mono text-[#6B7280]">per week</div>
                        </div>
                      </div>

                      <p className="text-xs text-[#6B7280] leading-relaxed">{plan.description}</p>

                      <div className="border-t border-slate-100 pt-3.5 space-y-2 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-[#6B7280]">Amount Range</span>
                          <span className="font-mono font-bold tabular-nums text-[#1A1D26]">
                            {fmtUSD(plan.minInvestmentUSD)} – {fmtUSD(plan.maxInvestmentUSD)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#6B7280]">Redemption</span>
                          <span className="font-semibold text-[#1A1D26]">
                            {plan.earlyWithdrawalAllowed
                              ? `Early exit (${plan.earlyWithdrawalPenaltyPercent}% fee)`
                              : 'Held to maturity'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 pt-2 border-t border-slate-100">
                          <span className="text-[#6B7280]">
                            Illustrative at {fmtUSD(plan.minInvestmentUSD)}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-emerald-700">
                            +{fmtUSD(sample.totalProjectedEarningsUSD)}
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
            <p className="text-[11px] text-[#6B7280]">
              All calculations are illustrative estimates and are not guaranteed. Plan selection opens disclosures only; live investment commitments require account sign-in, verification, and separate confirmation inside your client portal.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <button
              type="button"
              onClick={() => setSelectedPlan(null)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-xs font-bold text-[#1A1D26] inline-flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-[#FA6800]" />
              <span>Back to Investment Plans</span>
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#FA6800]">
                      {selectedHorizon} Weeks Term
                    </div>
                    <h2 className="text-xl font-extrabold text-[#1A1D26] mt-1">
                      {selectedPlan.name}
                    </h2>
                    <p className="text-xs text-[#6B7280] mt-1">{selectedPlan.description}</p>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-[#FA6800]">
                      {(selectedPlan.weeklyRate * 100).toFixed(2)}%
                    </div>
                    <div className="text-[11px] font-mono text-[#6B7280]">Applicable Weekly Rate</div>
                  </div>
                </div>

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
                      {selectedHorizon} Weeks ({selectedHorizon * 7} Days)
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

                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1A1D26] flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#FA6800]" />
                    <span>Terms &amp; Conditions</span>
                  </h3>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Principal is committed for {selectedHorizon} weeks ({startDateDisplay} to{' '}
                    {maturityDateDisplay}) with weekly distribution cycles.{' '}
                    {selectedPlan.earlyWithdrawalAllowed
                      ? `Early redemption prior to maturity incurs a ${selectedPlan.earlyWithdrawalPenaltyPercent}% principal penalty.`
                      : 'Principal remains committed until maturity under this term.'}{' '}
                    Applying requires a verified client account and explicit confirmation inside the client portal.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-amber-50/75 border border-amber-200/80 space-y-1.5">
                  <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Applicable Risk Disclosures</span>
                  </div>
                  <p className="text-xs text-amber-900/90 leading-relaxed">
                    {selectedPlan.riskDisclosure}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
                <div>
                  <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#FA6800]">
                    Illustrative Return Calculator
                  </div>
                  <h3 className="text-base font-extrabold text-[#1A1D26] mt-0.5">
                    Non-Guaranteed Estimate
                  </h3>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#6B7280] block mb-2">
                    Simulated Principal:{' '}
                    <span className="text-[#FA6800] font-mono tabular-nums font-bold">
                      {fmtUSD(inputPrincipal)} USD
                    </span>
                  </label>
                  <input
                    type="range"
                    min={selectedPlan.minInvestmentUSD}
                    max={Math.min(100000, selectedPlan.maxInvestmentUSD)}
                    step="100"
                    value={inputPrincipal}
                    onChange={(e) => setInputPrincipal(parseInt(e.target.value, 10))}
                    className="w-full h-2 bg-[#F3F2F8] rounded-lg appearance-none cursor-pointer accent-[#FA6800]"
                  />
                </div>

                <div className="p-4 rounded-2xl bg-[#FFF6F0] border border-[#FCD9BD]/80 space-y-2 text-xs font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="font-sans text-[#6B7280]">Weekly Estimate</span>
                    <span className="font-bold text-[#1A1D26]">
                      +{fmtUSD(projection.weeklyEarningsUSD)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-[#6B7280]">Illustrative Term Return</span>
                    <span className="font-bold text-[#FA6800]">
                      +{fmtUSD(projection.totalProjectedEarningsUSD)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-[#FCD9BD]">
                    <span className="font-sans font-bold text-[#1A1D26]">
                      Illustrative Total Value
                    </span>
                    <span className="font-extrabold text-emerald-700">
                      {fmtUSD(projection.totalProjectedValueUSD)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate('client-dashboard')}
                  className="w-full min-h-[46px] py-3 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Proceed to Client Portal to Apply</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
