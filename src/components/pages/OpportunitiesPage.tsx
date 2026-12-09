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
    <div className="min-h-screen bg-slate-50 text-[#0F2544] py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-14">
        {/* Header */}
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider">
            Treasury Investment Facilities
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold text-[#0F2544] tracking-tight">
            Institutional Investment Packages.
          </h1>
          <p className="text-slate-600 text-base sm:text-lg leading-relaxed">
            Compare configurable investment horizons, minimum thresholds, payout frequencies, and early withdrawal conditions. All modeled returns are non-guaranteed projections.
          </p>
        </div>

        {/* Plans Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {DEFAULT_INVESTMENT_PLANS.map((plan, idx) => {
            const isSelected = selectedPlanIdx === idx;
            return (
              <div
                key={plan.id}
                className={`p-6 sm:p-8 rounded-2xl border flex flex-col justify-between relative bg-white ${
                  isSelected
                    ? 'border-blue-600 shadow-md ring-1 ring-blue-600'
                    : 'border-slate-200'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase text-[#9A6B16]">
                      {plan.paymentFrequency} PAYOUT
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      Min ${plan.minInvestmentUSD.toLocaleString()}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-lg font-bold text-[#0F2544]">{plan.name}</h3>
                    <p className="text-xs text-slate-600 mt-1">{plan.description}</p>
                  </div>

                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9]">
                    <div className="text-xs text-slate-600 font-semibold">
                      Configured Target Rate (Projected)
                    </div>
                    <div className="text-2xl font-extrabold text-[#9A6B16] font-mono tabular-nums mt-0.5">
                      {(plan.weeklyRate * 100).toFixed(2)}% Weekly
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">
                      Terms: {plan.durationOptionsWeeks.join(', ')} Weeks · Max ${plan.maxInvestmentUSD.toLocaleString()}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 text-xs text-slate-700">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        Early Exit:{' '}
                        {plan.earlyWithdrawalAllowed
                          ? `Permitted (${plan.earlyWithdrawalPenaltyPercent}% penalty on principal)`
                          : 'Held until scheduled maturity'}
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{plan.riskDisclosure}</span>
                    </div>
                  </div>
                </div>

                <div className="pt-6 mt-6 border-t border-slate-100 space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPlanIdx(idx);
                      setSelectedHorizon(plan.durationOptionsWeeks[0]);
                      setInputPrincipal((prev) =>
                        Math.min(plan.maxInvestmentUSD, Math.max(plan.minInvestmentUSD, prev))
                      );
                    }}
                    className="w-full min-h-[40px] py-2 text-xs font-semibold rounded-xl border border-slate-300 text-[#0F2544] hover:bg-slate-50 cursor-pointer"
                  >
                    Model in Simulator
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('client-dashboard')}
                    className="w-full min-h-[44px] py-3 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-2 bg-blue-700 hover:bg-blue-800 text-white cursor-pointer"
                  >
                    <span>Invest from Account</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Dynamic Scenario Simulator */}
        <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 bg-white shadow-sm space-y-8">
          <div className="max-w-2xl">
            <div className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider mb-1">
              Pre-Allocation Modeling · {activePlan.name}
            </div>
            <h2 className="text-2xl font-bold text-[#0F2544]">
              Projected Return Calculator (Non-Guaranteed)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Model hypothetical payouts under the selected administrator-configured rate before committing funds from Available Balance.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
            <div className="space-y-6">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-2">
                  Investment Principal:{' '}
                  <span className="text-[#9A6B16] font-mono tabular-nums font-bold">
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
                  className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-700"
                />
                <div className="flex justify-between text-[11px] text-slate-500 font-mono mt-1">
                  <span>${activePlan.minInvestmentUSD.toLocaleString()} Min</span>
                  <span>${Math.min(100000, activePlan.maxInvestmentUSD).toLocaleString()} Scale</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 block mb-2">
                  Select Investment Duration:
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {activePlan.durationOptionsWeeks.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setSelectedHorizon(w)}
                      className={`min-h-[44px] py-2 px-3 text-xs font-mono font-semibold rounded-xl border transition-all cursor-pointer ${
                        selectedHorizon === w
                          ? 'border-blue-700 bg-blue-700 text-white font-bold'
                          : 'border-slate-200 bg-slate-50 text-[#0F2544] hover:border-slate-300'
                      }`}
                    >
                      {w} Weeks
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Projection Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 font-mono tabular-nums">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-600 font-sans font-semibold uppercase">
                  Projected Weekly Yield
                </div>
                <div className="text-2xl font-bold text-[#9A6B16] mt-1">
                  ${projection.weeklyEarningsUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-slate-500 mt-1 font-sans">Non-guaranteed estimate</div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[11px] text-emerald-800 font-sans font-semibold uppercase">
                  Projected Term Yield
                </div>
                <div className="text-2xl font-bold text-emerald-700 mt-1">
                  ${projection.totalProjectedEarningsUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-emerald-700 mt-1 font-sans">
                  Over {selectedHorizon} weeks
                </div>
              </div>

              <div className="sm:col-span-2 p-4 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9] text-[#0F2544]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs font-sans font-semibold text-slate-600">
                    Projected Total at Maturity (Principal + Projected Yield)
                  </div>
                  <div className="text-2xl font-extrabold text-[#0F2544]">
                    ${projection.totalProjectedValueUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Regulatory Disclosure */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200 text-xs text-slate-600 leading-relaxed">
          <p className="font-semibold text-[#0F2544] mb-1">Risk &amp; Non-Guarantee Disclosure:</p>
          <p>
            Projected investment figures reflect current administrator-configured parameters and are not guaranteed financial returns. Actual earnings accrued to your account are recorded separately on the platform ledger. Aethelgard Capital is not a licensed or chartered depository bank.
          </p>
        </div>
      </div>
    </div>
  );
};
