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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-12 lg:py-16 transition-colors">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Header */}
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Treasury Investment Facilities
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Institutional Investment Packages.
          </h1>
          <p className="text-slate-600 dark:text-slate-300 text-base sm:text-lg leading-relaxed">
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
                className={`p-6 sm:p-8 rounded-2xl border flex flex-col justify-between relative bg-white dark:bg-slate-900 ${
                  isSelected
                    ? 'border-amber-500 shadow-xl ring-1 ring-amber-500'
                    : 'border-slate-200 dark:border-slate-800 shadow-xs'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase text-amber-600 dark:text-amber-400">
                      {plan.paymentFrequency} PAYOUT
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      Min ${plan.minInvestmentUSD.toLocaleString()}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{plan.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{plan.description}</p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                      Configured Target Rate (Projected)
                    </div>
                    <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 font-mono tabular-nums mt-0.5">
                      {(plan.weeklyRate * 100).toFixed(2)}% Weekly
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                      Terms: {plan.durationOptionsWeeks.join(', ')} Weeks · Max ${plan.maxInvestmentUSD.toLocaleString()}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 text-xs text-slate-700 dark:text-slate-300">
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

                <div className="pt-6 mt-6 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPlanIdx(idx);
                      setSelectedHorizon(plan.durationOptionsWeeks[0]);
                      setInputPrincipal((prev) =>
                        Math.min(plan.maxInvestmentUSD, Math.max(plan.minInvestmentUSD, prev))
                      );
                    }}
                    className="w-full min-h-[40px] py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Model in Simulator
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('client-dashboard')}
                    className="w-full min-h-[44px] py-3 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2 bg-[#0B132B] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 cursor-pointer"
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
        <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl space-y-8">
          <div className="max-w-2xl">
            <div className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider mb-1">
              Pre-Allocation Modeling · {activePlan.name}
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              Projected Return Calculator (Non-Guaranteed)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Model hypothetical payouts under the selected administrator-configured rate before committing funds from Available Balance.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
            <div className="space-y-6">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-2">
                  Investment Principal:{' '}
                  <span className="text-amber-600 dark:text-amber-400 font-mono tabular-nums font-bold">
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
                  className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                />
                <div className="flex justify-between text-[11px] text-slate-400 font-mono mt-1">
                  <span>${activePlan.minInvestmentUSD.toLocaleString()} Min</span>
                  <span>${Math.min(100000, activePlan.maxInvestmentUSD).toLocaleString()} Scale</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-2">
                  Select Investment Duration:
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {activePlan.durationOptionsWeeks.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setSelectedHorizon(w)}
                      className={`min-h-[44px] py-2 px-3 text-xs font-mono font-semibold rounded-lg border transition-all cursor-pointer ${
                        selectedHorizon === w
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-bold'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400'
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
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-sans font-semibold uppercase">
                  Projected Weekly Yield
                </div>
                <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
                  ${projection.weeklyEarningsUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 font-sans">Non-guaranteed estimate</div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <div className="text-[11px] text-emerald-800 dark:text-emerald-300 font-sans font-semibold uppercase">
                  Projected Term Yield
                </div>
                <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                  ${projection.totalProjectedEarningsUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-1 font-sans">
                  Over {selectedHorizon} weeks
                </div>
              </div>

              <div className="sm:col-span-2 p-4 rounded-xl bg-[#0B132B] text-white">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs font-sans text-slate-300">
                    Projected Total at Maturity (Principal + Projected Yield)
                  </div>
                  <div className="text-2xl font-extrabold text-amber-400">
                    ${projection.totalProjectedValueUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Regulatory Disclosure */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed shadow-xs">
          <p className="font-semibold text-slate-900 dark:text-white mb-1">Risk &amp; Non-Guarantee Disclosure:</p>
          <p>
            Projected investment figures reflect current administrator-configured parameters and are not guaranteed financial returns. Actual earnings accrued to your account are recorded separately on the platform ledger. Aethelgard Capital is not a licensed or chartered depository bank.
          </p>
        </div>
      </div>
    </div>
  );
};
