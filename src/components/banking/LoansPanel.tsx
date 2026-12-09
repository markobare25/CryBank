import React, { useState, useMemo } from 'react';
import { api } from '../../lib/api.ts';
import { calculateLoanQuote } from '../../lib/fintechData.ts';
import type {
  LoanOffer,
  LoanApplication,
  LoanRepayment,
  ClientFinancialOverview,
  User,
} from '../../types/index.ts';
import {
  Landmark,
  Calculator,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  DollarSign,
} from 'lucide-react';

interface LoansPanelProps {
  user: User;
  offers: LoanOffer[];
  loans: LoanApplication[];
  repayments: LoanRepayment[];
  overview: ClientFinancialOverview;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const LoansPanel: React.FC<LoansPanelProps> = ({
  user,
  offers,
  loans,
  repayments,
  overview,
  onRefresh,
  onNotify,
}) => {
  const activeOffers = offers.filter((o) => o.status === 'ACTIVE');
  const [selectedOfferId, setSelectedOfferId] = useState<string>(() => activeOffers[0]?.id || '');
  const currentOffer = activeOffers.find((o) => o.id === selectedOfferId) || activeOffers[0];

  const [amountStr, setAmountStr] = useState<string>(() => String(currentOffer?.minLoanUSD || 500));
  const [durationMonths, setDurationMonths] = useState<number>(
    () => currentOffer?.durationOptionsMonths[0] || 6
  );
  const [purpose, setPurpose] = useState<string>('Working capital & liquidity bridge');
  const [showSchedule, setShowSchedule] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [repayAmountByLoan, setRepayAmountByLoan] = useState<Record<string, string>>({});
  const [infoReplyByLoan, setInfoReplyByLoan] = useState<Record<string, string>>({});
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const handleSelectOffer = (offer: LoanOffer) => {
    setSelectedOfferId(offer.id);
    setDurationMonths(offer.durationOptionsMonths[0] || 6);
    const num = parseFloat(amountStr) || 0;
    if (num < offer.minLoanUSD || num > offer.maxLoanUSD) {
      setAmountStr(String(offer.minLoanUSD));
    }
    setError(null);
  };

  const principal = parseFloat(amountStr) || 0;
  const quote = useMemo(() => {
    if (!currentOffer) return null;
    return calculateLoanQuote(
      principal,
      currentOffer.monthlyInterestRatePercent,
      durationMonths,
      currentOffer.repaymentFrequency
    );
  }, [currentOffer, principal, durationMonths]);

  const handleSubmitLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOffer) return;
    setError(null);
    if (principal < currentOffer.minLoanUSD || principal > currentOffer.maxLoanUSD) {
      setError(
        `Requested amount must be between ${fmtUSD(currentOffer.minLoanUSD)} and ${fmtUSD(
          currentOffer.maxLoanUSD
        )}.`
      );
      return;
    }
    if (currentOffer.requiresKycVerified && user.kycStatus !== 'VERIFIED') {
      setError('This credit facility requires verified KYC status before submitting.');
      return;
    }
    if (!purpose.trim()) {
      setError('Please state the loan purpose.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.applyForLoan({
        offerId: currentOffer.id,
        principalAmountUSD: principal,
        durationMonths,
        purpose: purpose.trim(),
      });
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Loan application failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRepay = async (loan: LoanApplication) => {
    const raw = parseFloat(repayAmountByLoan[loan.id] || String(Math.min(loan.monthlyRepaymentUSD, loan.outstandingBalanceUSD)));
    if (!raw || raw <= 0) return;
    setActionLoadingId(loan.id);
    setError(null);
    try {
      const res = await api.repayLoan(loan.id, raw, 'Client portal installment repayment');
      setRepayAmountByLoan((prev) => ({ ...prev, [loan.id]: '' }));
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Repayment failed.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReplyInfo = async (loanId: string) => {
    const reply = (infoReplyByLoan[loanId] || '').trim();
    if (!reply) return;
    setActionLoadingId(loanId);
    setError(null);
    try {
      const res = await api.respondLoanInfo(loanId, reply);
      setInfoReplyByLoan((prev) => ({ ...prev, [loanId]: '' }));
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Failed to submit additional information.');
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Credit Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Outstanding Loan Balance</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {fmtUSD(overview.outstandingLoanBalanceUSD)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Across active disbursed loans</div>
        </div>
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Available Repayment Liquidity</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {fmtUSD(overview.availableBalanceUSD)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Available balance for repayments</div>
        </div>
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Repayments Made</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {fmtUSD(repayments.reduce((s, r) => s + r.amountUSD, 0))}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{repayments.length} posted repayment entry(s)</div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loan Offers + Calculator & Application */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Credit &amp; Loan Facilities</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select a loan facility to calculate amortization repayments and apply for underwriting review.
            </p>
          </div>

          <div className="space-y-3">
            {activeOffers.map((offer) => {
              const selected = currentOffer?.id === offer.id;
              return (
                <button
                  key={offer.id}
                  type="button"
                  onClick={() => handleSelectOffer(offer)}
                  className={`w-full text-left p-5 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                    selected
                      ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{offer.name}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{offer.description}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-extrabold font-mono text-amber-600 dark:text-amber-400">
                        {offer.monthlyInterestRatePercent}% / mo
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">{offer.repaymentFrequency}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-400 block">Min / Max</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {fmtUSD(offer.minLoanUSD)} – {fmtUSD(offer.maxLoanUSD)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">Durations</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {offer.durationOptionsMonths.join(', ')} mo
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">KYC Rule</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {offer.requiresKycVerified ? 'Verified KYC' : 'Standard'}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{offer.eligibilityNote}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Loan Calculator + Application Form */}
        <div className="lg:col-span-6">
          {currentOffer && quote && (
            <form
              onSubmit={handleSubmitLoan}
              className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-amber-500" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Loan Calculator &amp; Application
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-400">{currentOffer.name}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Loan Amount (USD)
                  </label>
                  <input
                    type="number"
                    min={currentOffer.minLoanUSD}
                    max={currentOffer.maxLoanUSD}
                    step="50"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Repayment Period
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {currentOffer.durationOptionsMonths.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDurationMonths(m)}
                        className={`flex-1 min-h-[44px] px-2.5 rounded-xl border text-xs font-mono font-bold cursor-pointer ${
                          durationMonths === m
                            ? 'border-amber-500 bg-amber-500 text-slate-950'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Amortization Summary */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Monthly Repayment</span>
                  <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                    {fmtUSD(quote.monthlyRepaymentUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Interest Rate</span>
                  <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                    {quote.monthlyInterestRatePercent}% / month ({quote.frequency})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Total Interest Payable</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {fmtUSD(quote.totalInterestPayableUSD)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                  <span className="font-bold text-slate-700 dark:text-slate-200">Total Repayment Amount</span>
                  <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                    {fmtUSD(quote.totalRepaymentUSD)}
                  </span>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowSchedule((prev) => !prev)}
                  className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1 cursor-pointer"
                >
                  {showSchedule ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>{showSchedule ? 'Hide' : 'Review'} Repayment Schedule ({quote.schedule.length} installments)</span>
                </button>
                {showSchedule && (
                  <div className="mt-2 max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                    <table className="w-full text-[11px] font-mono">
                      <thead className="bg-slate-100 dark:bg-slate-800 text-slate-500">
                        <tr>
                          <th className="p-2 text-left">#</th>
                          <th className="p-2 text-left">Due</th>
                          <th className="p-2 text-right">Principal</th>
                          <th className="p-2 text-right">Interest</th>
                          <th className="p-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {quote.schedule.map((row) => (
                          <tr key={row.installmentNumber}>
                            <td className="p-2">{row.installmentNumber}</td>
                            <td className="p-2">{new Date(row.dueDate).toLocaleDateString()}</td>
                            <td className="p-2 text-right">{fmtUSD(row.principalComponentUSD)}</td>
                            <td className="p-2 text-right">{fmtUSD(row.interestComponentUSD)}</td>
                            <td className="p-2 text-right font-bold">{fmtUSD(row.totalPaymentUSD)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Purpose of Credit
                </label>
                <input
                  type="text"
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Describe intended capital use..."
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] py-3 rounded-xl bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 disabled:opacity-40 text-white dark:text-slate-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
              >
                <Landmark className="w-4 h-4" />
                <span>{submitting ? 'Submitting Application...' : 'Submit Loan Application'}</span>
              </button>
            </form>
          )}
        </div>
      </div>

      {/* My Loan Applications & Active Loans */}
      <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Loan Applications &amp; Active Facilities ({loans.length})
        </h3>
        {loans.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">No loan applications submitted yet.</div>
        ) : (
          <div className="space-y-4">
            {loans.map((loan) => {
              const isActive = loan.status === 'ACTIVE' || loan.status === 'DISBURSED';
              return (
                <div
                  key={loan.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-500">{loan.referenceNumber}</span>
                        <span className="text-sm font-bold text-slate-900 dark:text-white">{loan.offerName}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200">
                          {loan.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{loan.purpose}</p>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-xs text-slate-400">Outstanding / Total</div>
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {fmtUSD(loan.outstandingBalanceUSD)}{' '}
                        <span className="text-xs font-normal text-slate-400">/ {fmtUSD(loan.totalRepaymentUSD)}</span>
                      </div>
                    </div>
                  </div>

                  {loan.status === 'INFO_REQUESTED' && loan.additionalInfoRequested && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-2 text-xs">
                      <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Credit Underwriting Request: {loan.additionalInfoRequested}</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={infoReplyByLoan[loan.id] || ''}
                          onChange={(e) =>
                            setInfoReplyByLoan((prev) => ({ ...prev, [loan.id]: e.target.value }))
                          }
                          placeholder="Provide supporting details for review..."
                          className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-xs"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleReplyInfo(loan.id)}
                          className="min-h-[40px] px-4 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          Submit Response
                        </button>
                      </div>
                    </div>
                  )}

                  {loan.status === 'REJECTED' && loan.rejectionReason && (
                    <div className="text-xs text-rose-600 dark:text-rose-400">
                      Reason: {loan.rejectionReason}
                    </div>
                  )}

                  {isActive && loan.outstandingBalanceUSD > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                      <div className="text-xs font-mono text-slate-500">
                        Scheduled Payment: <strong className="text-slate-900 dark:text-white">{fmtUSD(loan.monthlyRepaymentUSD)}</strong> · Paid so far: {fmtUSD(loan.totalPaidUSD)}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max={Math.min(loan.outstandingBalanceUSD, overview.availableBalanceUSD)}
                          step="0.01"
                          value={
                            repayAmountByLoan[loan.id] ??
                            String(Math.min(loan.monthlyRepaymentUSD, loan.outstandingBalanceUSD))
                          }
                          onChange={(e) =>
                            setRepayAmountByLoan((prev) => ({ ...prev, [loan.id]: e.target.value }))
                          }
                          className="w-32 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs font-bold"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleRepay(loan)}
                          className="min-h-[40px] px-4 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <DollarSign className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === loan.id ? 'Paying...' : 'Make Repayment'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Repayment History Table */}
      <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">Loan Repayment History</h3>
        {repayments.length === 0 ? (
          <p className="text-xs text-slate-400">No repayments recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 text-left">Reference</th>
                  <th className="py-2 text-left">Date</th>
                  <th className="py-2 text-right">Amount Paid</th>
                  <th className="py-2 text-right">Remaining Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {repayments.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 font-semibold">{r.referenceNumber}</td>
                    <td className="py-2.5 text-slate-500">{new Date(r.createdAt).toLocaleString()}</td>
                    <td className="py-2.5 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                      {fmtUSD(r.amountUSD)}
                    </td>
                    <td className="py-2.5 text-right">{fmtUSD(r.remainingBalanceAfterUSD)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
