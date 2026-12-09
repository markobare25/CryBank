import React, { useState } from 'react';
import { api } from '../../lib/api.ts';
import type { ClientFinancialOverview, PlatformSettings } from '../../types/index.ts';
import { X, TrendingUp, AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';

interface InvestModalProps {
  overview: ClientFinancialOverview;
  settings: PlatformSettings;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const InvestModal: React.FC<InvestModalProps> = ({
  overview,
  settings,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [amount, setAmount] = useState<string>('1000');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const numericAmount = parseFloat(amount) || 0;
  const weeklyRate = settings.weeklyReturnRate; // 0.02
  const weeklyEarnings = numericAmount * weeklyRate;
  const durationWeeks = settings.defaultTermDurationWeeks || 12;
  const totalTermEarnings = weeklyEarnings * durationWeeks;

  const hasSufficientBalance = overview.availableBalanceUSD >= numericAmount && numericAmount >= 100;

  const handleInvest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (numericAmount < 100) {
      setError('Minimum investment principal is $100.00 USD.');
      return;
    }

    if (numericAmount > overview.availableBalanceUSD) {
      setError(`Insufficient available balance ($${overview.availableBalanceUSD.toLocaleString()} USD available).`);
      return;
    }

    if (!termsAccepted) {
      setError('You must review and agree to the Aethelgard Investment Agreement.');
      return;
    }

    setLoading(true);
    try {
      await api.activateInvestment({
        principalAmountUSD: numericAmount,
        termsAccepted: true,
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Investment activation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl p-5 sm:p-8 space-y-6 text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Activate Capital Investment</h3>
              <p className="text-[11px] text-slate-500 font-medium">Configurable Term Allocation</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleInvest} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs">
            <span className="text-slate-600 dark:text-slate-300 font-medium">Available Balance:</span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
              ${overview.availableBalanceUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Investment Principal (USD)
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">$</span>
              <input
                type="number"
                min="100"
                step="50"
                max={overview.availableBalanceUSD}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="1000"
                className="w-full min-h-[44px] pl-8 pr-16 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-base sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                onClick={() => setAmount(overview.availableBalanceUSD.toString())}
                className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1.5 text-[10px] font-mono font-bold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
              >
                MAX
              </button>
            </div>
            <div className="flex justify-between text-[11px] text-slate-500 mt-1 font-mono">
              <span>Min: $100.00</span>
              <span>Rate: {(weeklyRate * 100).toFixed(2)}% / week</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex flex-wrap justify-between gap-1">
              <span className="text-slate-600 dark:text-slate-300 font-medium">Projected Weekly Return:</span>
              <span className="text-amber-600 dark:text-amber-400 font-mono font-bold">
                +${weeklyEarnings.toFixed(2)} USD / week
              </span>
            </div>
            <div className="flex flex-wrap justify-between gap-1">
              <span className="text-slate-600 dark:text-slate-300 font-medium">Term Horizon:</span>
              <span className="font-mono">{durationWeeks} Weeks</span>
            </div>
            <div className="flex flex-wrap justify-between gap-1 border-t border-slate-200 dark:border-slate-700 pt-2">
              <span className="font-semibold">Projected Term Total (Non-Guaranteed):</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-mono font-bold">
                +${totalTermEarnings.toFixed(2)} USD
              </span>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-0 shrink-0"
            />
            <span className="leading-relaxed">
              I accept the Aethelgard Investment Agreement and understand that projected yields are indicative and non-guaranteed.
            </span>
          </label>

          <button
            type="submit"
            disabled={loading || !hasSufficientBalance || !termsAccepted}
            className="w-full min-h-[44px] py-3 text-xs font-bold text-white dark:text-slate-950 bg-slate-900 dark:bg-amber-500 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{loading ? 'Allocating...' : `Invest $${numericAmount.toLocaleString()} USD`}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
