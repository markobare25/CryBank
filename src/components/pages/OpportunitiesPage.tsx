import React, { useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { DEFAULT_INVESTMENT_PLANS, calculateInvestmentProjection } from '../../lib/fintechData.ts';

interface OpportunitiesPageProps {
  onNavigate: (view: string) => void;
}

export const OpportunitiesPage: React.FC<OpportunitiesPageProps> = ({ onNavigate }) => {
  const [selectedPlanIdx, setSelectedPlanIdx] = useState<number>(1);
  const activePlan = DEFAULT_INVESTMENT_PLANS[selectedPlanIdx] || DEFAULT_INVESTMENT_PLANS[0];
  const [selectedHorizon, setSelectedHorizon] = useState<number>(activePlan.durationOptionsWeeks[0]);
  const [inputPrincipal, setInputPrincipal] = useState<number>(5000);

  const projection = calculateInvestmentProjection(
    inputPrincipal,
    activePlan.weeklyRate,
    selectedHorizon
  );

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-8 lg:py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="aeth-gradient text-white rounded-3xl p-6 sm:p-10 shadow-md">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/85">
            Invest
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-1">
            Investment Plans
          </h1>
          <p className="text-xs sm:text-sm text-white/90 mt-2 max-w-xl">
            Compare terms and calculate projected yields before allocating funds.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {DEFAULT_INVESTMENT_PLANS.map((plan, idx) => {
            const isSelected = selectedPlanIdx === idx;
            return (
              <div
                key={plan.id}
                className={`aeth-card p-6 flex flex-col justify-between ${
                  isSelected ? 'ring-2 ring-[#FA6800]' : ''
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase text-[#FA6800]">
                      {plan.paymentFrequency}
                    </span>
                    <span className="text-[11px] font-mono text-[#6B7280]">
                      Min ${plan.minInvestmentUSD.toLocaleString()}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-[#1A1D26]">{plan.name}</h3>
                    <p className="text-xs text-[#6B7280] mt-1">{plan.description}</p>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#FFF0E5]">
                    <div className="text-xs text-[#6B7280] font-semibold">Projected Rate</div>
                    <div className="text-2xl font-extrabold text-[#FA6800] font-mono tabular-nums mt-0.5">
                      {(plan.weeklyRate * 100).toFixed(2)}% / wk
                    </div>
                    <div className="text-[11px] text-[#6B7280] mt-1 font-mono">
                      Terms: {plan.durationOptionsWeeks.join(', ')}w
                    </div>
                  </div>

                  <div className="space-y-2 text-xs text-[#6B7280]">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        {plan.earlyWithdrawalAllowed
                          ? `Early exit: ${plan.earlyWithdrawalPenaltyPercent}% penalty`
                          : 'Held to maturity'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-5 mt-5 border-t border-slate-100 space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPlanIdx(idx);
                      setSelectedHorizon(plan.durationOptionsWeeks[0]);
                      setInputPrincipal((prev) =>
                        Math.min(plan.maxInvestmentUSD, Math.max(plan.minInvestmentUSD, prev))
                      );
                    }}
                    className="w-full min-h-[40px] py-2 text-xs font-semibold rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] cursor-pointer"
                  >
                    Simulate
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('client-dashboard')}
                    className="w-full min-h-[44px] py-2.5 text-xs font-bold rounded-xl flex items-center justify-center gap-2 bg-[#FA6800] hover:bg-[#E05A00] text-white cursor-pointer"
                  >
                    <span>Invest Now</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="aeth-card p-6 sm:p-8 space-y-6">
          <div>
            <div className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">
              {activePlan.name}
            </div>
            <h2 className="text-xl font-bold text-[#1A1D26] mt-1">
              Return Calculator (Non-Guaranteed)
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="space-y-5">
              <div>
                <label className="text-xs font-medium text-[#6B7280] block mb-2">
                  Principal:{' '}
                  <span className="text-[#FA6800] font-mono tabular-nums font-bold">
                    ${inputPrincipal.toLocaleString()} USD
                  </span>
                </label>
                <input
                  type="range"
                  min={activePlan.minInvestmentUSD}
                  max={Math.min(100000, activePlan.maxInvestmentUSD)}
                  step="100"
                  value={inputPrincipal}
                  onChange={(e) => setInputPrincipal(parseInt(e.target.value, 10))}
                  className="w-full h-2 bg-[#F3F2F8] rounded-lg appearance-none cursor-pointer accent-[#FA6800]"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#6B7280] block mb-2">Duration</label>
                <div className="grid grid-cols-3 gap-2.5">
                  {activePlan.durationOptionsWeeks.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setSelectedHorizon(w)}
                      className={`min-h-[42px] py-2 px-3 text-xs font-mono font-bold rounded-xl cursor-pointer ${
                        selectedHorizon === w
                          ? 'bg-[#FA6800] text-white'
                          : 'bg-[#F3F2F8] text-[#1A1D26]'
                      }`}
                    >
                      {w}w
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 font-mono tabular-nums">
              <div className="p-4 rounded-2xl bg-[#F3F2F8]">
                <div className="text-[11px] text-[#6B7280] font-sans font-semibold">Weekly</div>
                <div className="text-xl font-bold text-[#FA6800] mt-1">
                  ${projection.weeklyEarningsUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-emerald-50">
                <div className="text-[11px] text-emerald-700 font-sans font-semibold">Term Yield</div>
                <div className="text-xl font-bold text-emerald-700 mt-1">
                  ${projection.totalProjectedEarningsUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
              </div>

              <div className="sm:col-span-2 p-4 rounded-2xl bg-[#FFF0E5] text-[#1A1D26] flex items-center justify-between gap-2">
                <span className="text-xs font-sans font-semibold text-[#6B7280]">Projected Total</span>
                <span className="text-xl font-extrabold">
                  ${projection.totalProjectedValueUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
