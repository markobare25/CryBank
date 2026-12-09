import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Landmark,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Calculator,
} from 'lucide-react';
import { api } from '../../lib/api.ts';
import { calculateLoanQuote, DEFAULT_LOAN_OFFERS } from '../../lib/fintechData.ts';
import type { LoanOffer } from '../../types/index.ts';

interface BorrowModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  onContinueTransacting?: () => void;
}

export const BorrowModal: React.FC<BorrowModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [offers, setOffers] = useState<LoanOffer[]>(DEFAULT_LOAN_OFFERS);
  const [offerId, setOfferId] = useState<string>(DEFAULT_LOAN_OFFERS[0].id);
  const [amountStr, setAmountStr] = useState<string>('1000');
  const [durationMonths, setDurationMonths] = useState<number>(6);
  const [purpose, setPurpose] = useState<string>('Liquidity & portfolio bridge');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setSubmittedRef(null);
      api
        .getLoanOffers()
        .then((res) => {
          const active = res.offers.filter((o) => o.status === 'ACTIVE');
          if (active.length > 0) {
            setOffers(active);
            setOfferId(active[0].id);
            setDurationMonths(active[0].durationOptionsMonths[0] || 6);
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  const currentOffer = offers.find((o) => o.id === offerId) || offers[0];
  const numericAmount = parseFloat(amountStr) || 0;

  const quote = useMemo(
    () =>
      calculateLoanQuote(
        numericAmount,
        currentOffer?.monthlyInterestRatePercent || 1.5,
        durationMonths,
        currentOffer?.repaymentFrequency || 'MONTHLY'
      ),
    [numericAmount, currentOffer, durationMonths]
  );

  if (!isOpen) return null;

  const handleBorrowSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!currentOffer) return;
    if (numericAmount < currentOffer.minLoanUSD || numericAmount > currentOffer.maxLoanUSD) {
      setErrorMsg(
        `Amount must be between $${currentOffer.minLoanUSD.toLocaleString()} and $${currentOffer.maxLoanUSD.toLocaleString()} USD.`
      );
      return;
    }

    setLoading(true);
    try {
      const res = await api.applyForLoan({
        offerId: currentOffer.id,
        principalAmountUSD: numericAmount,
        durationMonths,
        purpose: purpose.trim() || 'Working capital liquidity',
      });
      setSubmittedRef(res.loan.referenceNumber);
      onSuccess?.();
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to submit loan application.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md">
      <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Apply for Credit Facility
              </h2>
              <p className="text-[11px] font-mono text-slate-500">
                {currentOffer?.monthlyInterestRatePercent || 1.5}% monthly underwriting rate
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {submittedRef ? (
            <div className="py-4 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold">Application Submitted</h3>
              <p className="text-xs text-slate-500">
                Reference <span className="font-mono font-bold text-slate-800 dark:text-white">{submittedRef}</span> has been queued for administrator credit underwriting. Once approved and disbursed, funds credit directly to your available balance.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-bold text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleBorrowSubmit} className="space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Credit Facility</label>
                <select
                  value={offerId}
                  onChange={(e) => {
                    const next = offers.find((o) => o.id === e.target.value);
                    setOfferId(e.target.value);
                    if (next) setDurationMonths(next.durationOptionsMonths[0] || 6);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
                >
                  {offers.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.monthlyInterestRatePercent}%/mo)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount (USD)</label>
                  <input
                    type="number"
                    min={currentOffer?.minLoanUSD || 250}
                    max={currentOffer?.maxLoanUSD || 50000}
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Term (Months)</label>
                  <select
                    value={durationMonths}
                    onChange={(e) => setDurationMonths(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono text-xs font-bold"
                  >
                    {(currentOffer?.durationOptionsMonths || [3, 6, 12]).map((m) => (
                      <option key={m} value={m}>
                        {m} Months
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Loan Purpose</label>
                <input
                  type="text"
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs font-mono space-y-1.5">
                <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold mb-1">
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Repayment Estimate</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Monthly Repayment</span>
                  <span className="font-bold">${quote.monthlyRepaymentUSD.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Interest</span>
                  <span className="font-bold">${quote.totalInterestPayableUSD.toFixed(2)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700">
                  <span className="font-bold">Total Repayment</span>
                  <span className="font-extrabold">${quote.totalRepaymentUSD.toFixed(2)}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || numericAmount <= 0}
                className="w-full min-h-[44px] py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{loading ? 'Submitting...' : 'Submit Loan Application'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
