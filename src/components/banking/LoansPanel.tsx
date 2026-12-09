import React, { useState, useMemo, useEffect } from 'react';
import { api } from '../../lib/api.ts';
import {
  calculateLoanQuote,
  calculateRequiredCollateral,
  evaluateLoanEligibility,
  LOAN_ELIGIBILITY_ERROR,
  DEFAULT_MIN_LOAN_USD,
  DEFAULT_MAX_LOAN_USD,
} from '../../lib/fintechData.ts';
import type {
  LoanOffer,
  LoanApplication,
  LoanRepayment,
  ClientFinancialOverview,
  User,
  LedgerEntry,
  CryptoWallet,
  PlatformSettings,
  CollateralMethod,
  CollateralAsset,
} from '../../types/index.ts';
import {
  Landmark,
  Calculator,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  DollarSign,
  ShieldCheck,
  Lock,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Wallet,
} from 'lucide-react';

interface LoansPanelProps {
  user: User;
  offers: LoanOffer[];
  loans: LoanApplication[];
  repayments: LoanRepayment[];
  overview: ClientFinancialOverview;
  ledger: LedgerEntry[];
  wallets: CryptoWallet[];
  settings: PlatformSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const PRESET_AMOUNTS = [500, 2500, 5000, 25000, 100000, 500000, 5000000];

const COLLATERAL_STATUS_LABELS: Record<string, { label: string; style: string }> = {
  NOT_REQUIRED: { label: 'No Collateral Required', style: 'bg-slate-100 text-[#6B7280]' },
  AWAITING_PAYMENT: { label: 'Collateral Required', style: 'bg-[#FFF0E5] text-[#D95800]' },
  PENDING_VERIFICATION: { label: 'Pending Verification', style: 'bg-amber-50 text-amber-700' },
  VERIFIED: { label: 'Verified in Custody', style: 'bg-emerald-50 text-emerald-700' },
  REJECTED: { label: 'Proof Rejected', style: 'bg-rose-50 text-rose-700' },
  RELEASED: { label: 'Collateral Released', style: 'bg-emerald-50 text-emerald-700' },
};

function amountToSliderValue(amount: number, min: number, max: number): number {
  if (max <= min) return 0;
  const clamped = Math.max(min, Math.min(max, amount));
  const ratio = Math.log(clamped / min) / Math.log(max / min);
  return Math.round(ratio * 1000);
}

function sliderValueToAmount(sliderVal: number, min: number, max: number): number {
  if (max <= min) return min;
  const ratio = Math.max(0, Math.min(1, sliderVal / 1000));
  const raw = min * Math.pow(max / min, ratio);
  const step = raw >= 100000 ? 5000 : raw >= 10000 ? 500 : 50;
  const rounded = Math.round(raw / step) * step;
  return Math.max(min, Math.min(max, rounded));
}

export const LoansPanel: React.FC<LoansPanelProps> = ({
  user,
  offers,
  loans,
  repayments,
  overview,
  ledger,
  wallets,
  settings,
  onRefresh,
  onNotify,
}) => {
  const activeOffers = offers.filter((o) => o.status === 'ACTIVE');
  const [selectedOfferId, setSelectedOfferId] = useState<string>(() => activeOffers[0]?.id || '');
  const currentOffer = activeOffers.find((o) => o.id === selectedOfferId) || activeOffers[0];

  const minAllowed = currentOffer
    ? Math.max(currentOffer.minLoanUSD, settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD)
    : DEFAULT_MIN_LOAN_USD;
  const maxAllowed = currentOffer
    ? Math.max(
        minAllowed,
        Math.min(currentOffer.maxLoanUSD, settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD)
      )
    : DEFAULT_MAX_LOAN_USD;

  const [amountStr, setAmountStr] = useState<string>(() => String(minAllowed));
  const [durationMonths, setDurationMonths] = useState<number>(
    () => currentOffer?.durationOptionsMonths[0] || 6
  );
  const [purpose, setPurpose] = useState<string>('Working capital');
  const [showSchedule, setShowSchedule] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [repayAmountByLoan, setRepayAmountByLoan] = useState<Record<string, string>>({});
  const [infoReplyByLoan, setInfoReplyByLoan] = useState<Record<string, string>>({});
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Per-loan collateral submission state
  const activeWallets = useMemo(() => wallets.filter((w) => w.isActive), [wallets]);
  const [collateralMethodByLoan, setCollateralMethodByLoan] = useState<Record<string, CollateralMethod>>({});
  const [collateralWalletByLoan, setCollateralWalletByLoan] = useState<Record<string, string>>({});
  const [collateralTxHashByLoan, setCollateralTxHashByLoan] = useState<Record<string, string>>({});
  const [collateralNoteByLoan, setCollateralNoteByLoan] = useState<Record<string, string>>({});
  const [copiedWalletId, setCopiedWalletId] = useState<string | null>(null);

  useEffect(() => {
    if (!currentOffer) return;
    setDurationMonths((prev) =>
      currentOffer.durationOptionsMonths.includes(prev)
        ? prev
        : currentOffer.durationOptionsMonths[0] || 6
    );
    const num = parseFloat(amountStr) || 0;
    if (num < minAllowed || num > maxAllowed) {
      setAmountStr(String(minAllowed));
    }
  }, [currentOffer?.id, minAllowed, maxAllowed]);

  const handleSelectOffer = (offer: LoanOffer) => {
    setSelectedOfferId(offer.id);
    setDurationMonths(offer.durationOptionsMonths[0] || 6);
    const nextMin = Math.max(offer.minLoanUSD, settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD);
    const nextMax = Math.max(
      nextMin,
      Math.min(offer.maxLoanUSD, settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD)
    );
    const num = parseFloat(amountStr) || 0;
    if (num < nextMin || num > nextMax) {
      setAmountStr(String(nextMin));
    }
    setError(null);
  };

  const principal = Math.max(0, parseFloat(amountStr) || 0);
  const sliderVal = useMemo(
    () => amountToSliderValue(principal || minAllowed, minAllowed, maxAllowed),
    [principal, minAllowed, maxAllowed]
  );

  const quote = useMemo(() => {
    if (!currentOffer) return null;
    return calculateLoanQuote(
      principal,
      currentOffer.monthlyInterestRatePercent,
      durationMonths,
      currentOffer.repaymentFrequency
    );
  }, [currentOffer, principal, durationMonths]);

  const collateralPreview = useMemo(() => {
    if (!currentOffer) return null;
    return calculateRequiredCollateral(principal, currentOffer, settings);
  }, [principal, currentOffer, settings]);

  const eligibility = useMemo(() => {
    return evaluateLoanEligibility({
      user,
      offer: currentOffer,
      settings,
      ledger,
    });
  }, [user, currentOffer, settings, ledger]);

  const handleSubmitLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOffer) return;
    setError(null);

    if (!eligibility.hasRequiredHistory) {
      setError(LOAN_ELIGIBILITY_ERROR);
      return;
    }
    if (!eligibility.kycOk) {
      setError('Verified KYC status required for this loan.');
      return;
    }
    if (principal < minAllowed || principal > maxAllowed) {
      setError(`Amount must be between ${fmtUSD(minAllowed)} and ${fmtUSD(maxAllowed)}.`);
      return;
    }
    if (!purpose.trim()) {
      setError('Enter the loan purpose.');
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

  const handleSubmitCollateral = async (loan: LoanApplication) => {
    const method: CollateralMethod = collateralMethodByLoan[loan.id] || 'CRYPTO_ESCROW';
    const selectedWallet =
      activeWallets.find((w) => w.id === collateralWalletByLoan[loan.id]) || activeWallets[0];
    const txHash = (collateralTxHashByLoan[loan.id] || '').trim();
    const proofNote = (collateralNoteByLoan[loan.id] || '').trim();

    setError(null);
    if (method === 'CRYPTO_ESCROW') {
      if (!selectedWallet) {
        setError('No active custody wallet is available right now. Use Balance Pledge or contact support.');
        return;
      }
      if (txHash.length < 10) {
        setError('Please enter a valid blockchain transaction hash (minimum 10 characters).');
        return;
      }
    } else if (overview.availableBalanceUSD < (loan.collateralRequiredUSD || 0)) {
      setError(
        `Insufficient available balance (${fmtUSD(overview.availableBalanceUSD)}) to pledge ${fmtUSD(
          loan.collateralRequiredUSD || 0
        )} collateral.`
      );
      return;
    }

    setActionLoadingId(loan.id);
    try {
      const assetMap: Record<string, CollateralAsset> = {
        BTC: 'BTC',
        ETH: 'ETH',
        USDT: 'USDT',
      };
      const res = await api.submitLoanCollateral(loan.id, {
        method,
        walletId: method === 'CRYPTO_ESCROW' ? selectedWallet?.id : undefined,
        asset:
          method === 'CRYPTO_ESCROW'
            ? assetMap[selectedWallet?.currency || 'USDT'] || 'USDT'
            : 'USD_BALANCE',
        network: method === 'CRYPTO_ESCROW' ? selectedWallet?.network : 'Aethelgard Custody Reserve',
        walletAddress: method === 'CRYPTO_ESCROW' ? selectedWallet?.address : undefined,
        txHash: method === 'CRYPTO_ESCROW' ? txHash : undefined,
        proofNote: proofNote || undefined,
      });
      setCollateralTxHashByLoan((prev) => ({ ...prev, [loan.id]: '' }));
      setCollateralNoteByLoan((prev) => ({ ...prev, [loan.id]: '' }));
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Collateral submission failed.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCopyWallet = (walletId: string, address: string) => {
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopiedWalletId(walletId);
    setTimeout(() => setCopiedWalletId(null), 1800);
  };

  const handleRepay = async (loan: LoanApplication) => {
    const raw = parseFloat(
      repayAmountByLoan[loan.id] ||
        String(Math.min(loan.monthlyRepaymentUSD, loan.outstandingBalanceUSD))
    );
    if (!raw || raw <= 0) return;
    setActionLoadingId(loan.id);
    setError(null);
    try {
      const res = await api.repayLoan(loan.id, raw, 'Client portal repayment');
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
      setError(err.message || 'Failed to submit details.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const visiblePresets = PRESET_AMOUNTS.filter((amt) => amt >= minAllowed && amt <= maxAllowed);
  const thresholdDisplay =
    currentOffer?.collateralThresholdUSD ?? settings.collateralThresholdUSD ?? 5000;
  const smallPctDisplay =
    currentOffer?.collateralSmallPercent ?? settings.defaultCollateralSmallPercent ?? 50;
  const largePctDisplay =
    currentOffer?.collateralLargePercent ?? settings.defaultCollateralLargePercent ?? 25;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="aeth-card p-5">
          <div className="text-xs text-[#6B7280]">Outstanding</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#1A1D26] mt-1">
            {fmtUSD(overview.outstandingLoanBalanceUSD)}
          </div>
        </div>
        <div className="aeth-card p-5">
          <div className="text-xs text-[#6B7280]">Available</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-600 mt-1">
            {fmtUSD(overview.availableBalanceUSD)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#FFF0E5] p-5 shadow-xs">
          <div className="text-xs text-[#6B7280]">Total Repaid</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#FA6800] mt-1">
            {fmtUSD(repayments.reduce((s, r) => s + r.amountUSD, 0))}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">{repayments.length} payments</div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Loan Eligibility & Collateral Tier Summary */}
      {currentOffer && (
        <div className="aeth-card p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                eligibility.eligible
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-[#FFF0E5] text-[#FA6800]'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-bold text-[#1A1D26]">Loan Eligibility Requirements</h3>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    eligibility.eligible
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-[#FFF0E5] text-[#D95800]'
                  }`}
                >
                  {eligibility.eligible ? 'Eligible' : 'Requirements Incomplete'}
                </span>
              </div>
              <p className="text-[11px] text-[#6B7280] leading-relaxed">
                Verified Transactions:{' '}
                <strong className="font-mono text-[#1A1D26]">
                  {eligibility.completedTransactions} / {eligibility.requiredTransactions}
                </strong>
                {eligibility.requiredVolumeUSD > 0 && (
                  <>
                    {' · '}Volume:{' '}
                    <strong className="font-mono text-[#1A1D26]">
                      {fmtUSD(eligibility.completedVolumeUSD)} / {fmtUSD(eligibility.requiredVolumeUSD)}
                    </strong>
                  </>
                )}
                {currentOffer.requiresKycVerified && (
                  <>
                    {' · '}KYC:{' '}
                    <strong className={eligibility.kycOk ? 'text-emerald-600' : 'text-[#D95800]'}>
                      {eligibility.kycOk ? 'Verified' : 'Required'}
                    </strong>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#FFF0E5] px-3.5 py-2.5 text-[11px] text-[#1A1D26] shrink-0">
            <div className="font-bold text-[#D95800]">Collateral Policy</div>
            {currentOffer.requiresCollateral !== false ? (
              <div className="font-mono mt-0.5">
                $500–{fmtUSD(thresholdDisplay)}: <strong>{smallPctDisplay}%</strong> · &gt;
                {fmtUSD(thresholdDisplay)}: <strong>{largePctDisplay}%</strong>
              </div>
            ) : (
              <div className="font-mono mt-0.5">Unsecured credit facility</div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-3">
          <div>
            <h2 className="text-base font-bold text-[#1A1D26]">Loan Offers</h2>
            <p className="text-xs text-[#6B7280]">Select a credit facility ($500 – $5,000,000)</p>
          </div>

          <div className="space-y-3">
            {activeOffers.map((offer) => {
              const selected = currentOffer?.id === offer.id;
              const offerMin = Math.max(
                offer.minLoanUSD,
                settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD
              );
              const offerMax = Math.max(
                offerMin,
                Math.min(offer.maxLoanUSD, settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD)
              );
              return (
                <button
                  key={offer.id}
                  type="button"
                  onClick={() => handleSelectOffer(offer)}
                  className={`w-full text-left p-5 rounded-2xl bg-white shadow-[0_2px_14px_rgba(26,29,38,0.045)] transition-all cursor-pointer space-y-3 ${
                    selected ? 'ring-2 ring-[#FA6800]' : 'hover:shadow-md'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#1A1D26]">{offer.name}</h3>
                      <p className="text-xs text-[#6B7280] mt-0.5">{offer.description}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-extrabold font-mono text-[#FA6800]">
                        {offer.monthlyInterestRatePercent}% / mo
                      </div>
                      <div className="text-[11px] font-mono text-[#6B7280]">
                        {offer.repaymentFrequency}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <span className="text-[11px] text-[#6B7280] block">Range</span>
                      <span className="font-mono font-semibold text-[#1A1D26]">
                        {fmtUSD(offerMin)} – {fmtUSD(offerMax)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#6B7280] block">Terms</span>
                      <span className="font-mono font-semibold text-[#1A1D26]">
                        {offer.durationOptionsMonths.join(', ')} mo
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#6B7280] block">Collateral</span>
                      <span className="font-mono font-semibold text-[#1A1D26]">
                        {offer.requiresCollateral !== false
                          ? `${offer.collateralLargePercent ?? 25}–${offer.collateralSmallPercent ?? 50}%`
                          : 'None'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7">
          {currentOffer && quote && collateralPreview && (
            <form onSubmit={handleSubmitLoan} className="aeth-card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center">
                    <Calculator className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-bold text-[#1A1D26]">Loan Calculator &amp; Application</h3>
                </div>
                <span className="text-[11px] font-mono text-[#6B7280]">{currentOffer.name}</span>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-[#6B7280]">
                        Loan Amount (USD)
                      </label>
                      <span className="text-[11px] font-mono text-[#6B7280]">
                        {fmtUSD(minAllowed)} – {fmtUSD(maxAllowed)}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={minAllowed}
                      max={maxAllowed}
                      step="50"
                      value={amountStr}
                      onChange={(e) => setAmountStr(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                      Repayment Period
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {currentOffer.durationOptionsMonths.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDurationMonths(m)}
                          className={`flex-1 min-h-[44px] px-2.5 rounded-xl text-xs font-mono font-bold cursor-pointer ${
                            durationMonths === m
                              ? 'bg-[#FA6800] text-white'
                              : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
                          }`}
                        >
                          {m}m
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Smooth Logarithmic Range Slider covering $500 - $5,000,000 */}
                <div className="space-y-2 pt-1">
                  <input
                    type="range"
                    min={0}
                    max={1000}
                    value={sliderVal}
                    aria-label="Loan Amount Range Selector"
                    onChange={(e) => {
                      const nextAmount = sliderValueToAmount(
                        Number(e.target.value),
                        minAllowed,
                        maxAllowed
                      );
                      setAmountStr(String(nextAmount));
                    }}
                    className="w-full accent-[#FA6800] cursor-pointer"
                  />
                  {visiblePresets.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {visiblePresets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAmountStr(String(preset))}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                            Math.round(principal) === preset
                              ? 'bg-[#FA6800] text-white'
                              : 'bg-[#F3F2F8] text-[#6B7280] hover:text-[#1A1D26]'
                          }`}
                        >
                          ${preset >= 1000000 ? `${preset / 1000000}M` : preset >= 1000 ? `${preset / 1000}K` : preset}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Repayment Breakdown */}
              <div className="p-4 rounded-2xl bg-[#FFF0E5] space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Monthly Payment</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">
                    {fmtUSD(quote.monthlyRepaymentUSD)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Interest Rate</span>
                  <span className="font-mono font-semibold text-[#FA6800]">
                    {quote.monthlyInterestRatePercent}% / mo
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Total Interest</span>
                  <span className="font-mono font-semibold text-[#1A1D26]">
                    {fmtUSD(quote.totalInterestPayableUSD)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#FCD9BD]">
                  <span className="font-bold text-[#1A1D26]">Total Repayment</span>
                  <span className="font-mono font-extrabold text-[#1A1D26]">
                    {fmtUSD(quote.totalRepaymentUSD)}
                  </span>
                </div>
              </div>

              {/* Required Collateral Terms & Custody Disclosure */}
              {collateralPreview.collateralRequired && (
                <div className="p-4 rounded-2xl bg-[#F3F2F8] border border-slate-200/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-[#1A1D26]">
                      <Lock className="w-3.5 h-3.5 text-[#FA6800]" />
                      <span>Required Refundable Collateral ({collateralPreview.collateralPercent}%)</span>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-[#FA6800]">
                      {fmtUSD(collateralPreview.collateralRequiredUSD)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6B7280] leading-relaxed">
                    Held strictly as a segregated custody reserve (via on-chain crypto escrow or
                    verified available balance pledge) — never a processing fee or advance payment.
                    Collateral is verified by an administrator before approval and{' '}
                    <strong className="text-[#1A1D26]">
                      released in full upon full repayment or if the application is declined
                    </strong>
                    .
                  </p>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowSchedule((prev) => !prev)}
                  className="text-xs font-semibold text-[#FA6800] flex items-center gap-1 cursor-pointer"
                >
                  {showSchedule ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {showSchedule ? 'Hide' : 'View'} Schedule ({quote.schedule.length})
                  </span>
                </button>
                {showSchedule && (
                  <div className="mt-2 max-h-48 overflow-y-auto rounded-2xl bg-[#F3F2F8]">
                    <table className="w-full text-[11px] font-mono">
                      <thead className="bg-white/70 text-[#6B7280]">
                        <tr>
                          <th className="p-2 text-left">#</th>
                          <th className="p-2 text-left">Due</th>
                          <th className="p-2 text-right">Principal</th>
                          <th className="p-2 text-right">Interest</th>
                          <th className="p-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60 text-[#1A1D26]">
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
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Purpose</label>
                <input
                  type="text"
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Purpose of loan"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] py-3 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                <Landmark className="w-4 h-4" />
                <span>{submitting ? 'Submitting...' : 'Apply for Loan'}</span>
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Applications & Active Loans */}
      <div className="aeth-card p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-[#1A1D26]">Loans ({loans.length})</h3>
        {loans.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#6B7280]">No loan applications yet.</div>
        ) : (
          <div className="space-y-4">
            {loans.map((loan) => {
              const isActive = loan.status === 'ACTIVE' || loan.status === 'DISBURSED';
              const collateralStatus =
                loan.collateralStatus ||
                (loan.collateralRequired ? 'AWAITING_PAYMENT' : 'NOT_REQUIRED');
              const collateralBadge =
                COLLATERAL_STATUS_LABELS[collateralStatus] ||
                COLLATERAL_STATUS_LABELS.AWAITING_PAYMENT;
              const canSubmitCollateral =
                Boolean(loan.collateralRequired) &&
                (collateralStatus === 'AWAITING_PAYMENT' || collateralStatus === 'REJECTED') &&
                !['ACTIVE', 'DISBURSED', 'REPAID', 'REJECTED'].includes(loan.status);

              const selectedMethod: CollateralMethod =
                collateralMethodByLoan[loan.id] || 'CRYPTO_ESCROW';
              const chosenWallet =
                activeWallets.find((w) => w.id === collateralWalletByLoan[loan.id]) ||
                activeWallets[0];

              return (
                <div key={loan.id} className="p-4 sm:p-5 rounded-2xl bg-[#F3F2F8] space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#6B7280]">
                          {loan.referenceNumber}
                        </span>
                        <span className="text-sm font-bold text-[#1A1D26]">{loan.offerName}</span>
                        <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white font-bold text-[#FA6800]">
                          {loan.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B7280] mt-0.5">{loan.purpose}</p>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-xs text-[#6B7280]">Balance / Total</div>
                      <div className="text-sm font-extrabold text-[#1A1D26] tabular-nums">
                        {fmtUSD(loan.outstandingBalanceUSD)}{' '}
                        <span className="text-xs font-normal text-[#6B7280]">
                          / {fmtUSD(loan.totalRepaymentUSD)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Collateral Custody & Verification Block */}
                  {loan.collateralRequired && (
                    <div className="p-4 rounded-2xl bg-white space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Lock className="w-3.5 h-3.5 text-[#FA6800]" />
                          <span className="font-bold text-[#1A1D26]">
                            Collateral Reserve: {fmtUSD(loan.collateralRequiredUSD || 0)} (
                            {loan.collateralPercent || 0}%)
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${collateralBadge.style}`}
                        >
                          {collateralBadge.label}
                        </span>
                      </div>

                      <p className="text-[11px] text-[#6B7280] leading-relaxed">
                        Refundable security deposit held in segregated Aethelgard custody until full
                        repayment or application decline. Never treated as a fee.
                      </p>

                      {loan.collateralTxHash && (
                        <div className="text-[11px] font-mono text-[#1A1D26] bg-[#F3F2F8] px-3 py-2 rounded-xl break-all">
                          Proof TX ({loan.collateralAsset} · {loan.collateralNetwork}):{' '}
                          {loan.collateralTxHash}
                        </div>
                      )}

                      {loan.collateralMethod === 'BALANCE_PLEDGE' && loan.collateralBalanceLocked && (
                        <div className="text-[11px] text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {fmtUSD(loan.collateralRequiredUSD || 0)} pledged from Available Balance
                            into segregated custody reserve.
                          </span>
                        </div>
                      )}

                      {collateralStatus === 'PENDING_VERIFICATION' && (
                        <div className="text-[11px] text-amber-800 bg-amber-50 px-3 py-2 rounded-xl flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Collateral proof received and queued for administrator verification. Not
                            marked verified until review completes.
                          </span>
                        </div>
                      )}

                      {collateralStatus === 'VERIFIED' && (
                        <div className="text-[11px] text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Collateral verified and secured in custody. Eligible for underwriting approval
                            &amp; disbursement.
                          </span>
                        </div>
                      )}

                      {collateralStatus === 'REJECTED' && loan.collateralRejectionReason && (
                        <div className="text-[11px] text-rose-700 bg-rose-50 px-3 py-2 rounded-xl">
                          Collateral rejected: {loan.collateralRejectionReason}. Please submit updated
                          proof below.
                        </div>
                      )}

                      {canSubmitCollateral && (
                        <div className="pt-2 border-t border-slate-100 space-y-3">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setCollateralMethodByLoan((prev) => ({
                                  ...prev,
                                  [loan.id]: 'CRYPTO_ESCROW',
                                }))
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                selectedMethod === 'CRYPTO_ESCROW'
                                  ? 'bg-[#FA6800] text-white'
                                  : 'bg-[#F3F2F8] text-[#1A1D26]'
                              }`}
                            >
                              Crypto Escrow Deposit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setCollateralMethodByLoan((prev) => ({
                                  ...prev,
                                  [loan.id]: 'BALANCE_PLEDGE',
                                }))
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                selectedMethod === 'BALANCE_PLEDGE'
                                  ? 'bg-[#FA6800] text-white'
                                  : 'bg-[#F3F2F8] text-[#1A1D26]'
                              }`}
                            >
                              Pledge Available Balance
                            </button>
                          </div>

                          {selectedMethod === 'CRYPTO_ESCROW' ? (
                            <div className="space-y-2.5">
                              {activeWallets.length > 0 ? (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <select
                                      value={chosenWallet?.id || ''}
                                      onChange={(e) =>
                                        setCollateralWalletByLoan((prev) => ({
                                          ...prev,
                                          [loan.id]: e.target.value,
                                        }))
                                      }
                                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs font-semibold text-[#1A1D26]"
                                    >
                                      {activeWallets.map((w) => (
                                        <option key={w.id} value={w.id}>
                                          {w.currency} — {w.network}
                                        </option>
                                      ))}
                                    </select>
                                    <div className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FFF0E5] flex items-center justify-between gap-2">
                                      <span className="font-mono text-[11px] text-[#1A1D26] truncate">
                                        {chosenWallet?.address}
                                      </span>
                                      {chosenWallet && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleCopyWallet(chosenWallet.id, chosenWallet.address)
                                          }
                                          className="text-[#FA6800] shrink-0 cursor-pointer"
                                          title="Copy custody wallet address"
                                        >
                                          {copiedWalletId === chosenWallet.id ? (
                                            <Check className="w-3.5 h-3.5" />
                                          ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <input
                                      type="text"
                                      value={collateralTxHashByLoan[loan.id] || ''}
                                      onChange={(e) =>
                                        setCollateralTxHashByLoan((prev) => ({
                                          ...prev,
                                          [loan.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Enter escrow TX hash..."
                                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26]"
                                    />
                                    <input
                                      type="text"
                                      value={collateralNoteByLoan[loan.id] || ''}
                                      onChange={(e) =>
                                        setCollateralNoteByLoan((prev) => ({
                                          ...prev,
                                          [loan.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Optional custody note"
                                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26]"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === loan.id}
                                    onClick={() => handleSubmitCollateral(loan)}
                                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs cursor-pointer"
                                  >
                                    {actionLoadingId === loan.id
                                      ? 'Submitting...'
                                      : 'Submit Collateral Proof'}
                                  </button>
                                </>
                              ) : (
                                <p className="text-[11px] text-[#6B7280]">
                                  No active escrow wallets configured. Please use Balance Pledge.
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#FFF0E5] px-3 py-2 rounded-xl">
                                <span className="text-[#6B7280]">Available Balance:</span>
                                <span className="font-mono font-bold text-[#1A1D26]">
                                  {fmtUSD(overview.availableBalanceUSD)} (Required:{' '}
                                  {fmtUSD(loan.collateralRequiredUSD || 0)})
                                </span>
                              </div>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  value={collateralNoteByLoan[loan.id] || ''}
                                  onChange={(e) =>
                                    setCollateralNoteByLoan((prev) => ({
                                      ...prev,
                                      [loan.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Optional pledge reference note"
                                  className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26]"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    actionLoadingId === loan.id ||
                                    overview.availableBalanceUSD < (loan.collateralRequiredUSD || 0)
                                  }
                                  onClick={() => handleSubmitCollateral(loan)}
                                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs cursor-pointer"
                                >
                                  {actionLoadingId === loan.id
                                    ? 'Locking...'
                                    : `Pledge ${fmtUSD(loan.collateralRequiredUSD || 0)}`}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {loan.status === 'INFO_REQUESTED' && loan.additionalInfoRequested && (
                    <div className="p-3 rounded-2xl bg-[#FFF0E5] space-y-2 text-xs">
                      <div className="font-bold text-[#D95800] flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Info Requested: {loan.additionalInfoRequested}</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={infoReplyByLoan[loan.id] || ''}
                          onChange={(e) =>
                            setInfoReplyByLoan((prev) => ({ ...prev, [loan.id]: e.target.value }))
                          }
                          placeholder="Enter response..."
                          className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-white text-xs text-[#1A1D26]"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleReplyInfo(loan.id)}
                          className="min-h-[40px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs cursor-pointer"
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  )}

                  {loan.status === 'REJECTED' && loan.rejectionReason && (
                    <div className="text-xs text-rose-600">Reason: {loan.rejectionReason}</div>
                  )}

                  {isActive && loan.outstandingBalanceUSD > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
                      <div className="text-xs font-mono text-[#6B7280]">
                        Payment:{' '}
                        <strong className="text-[#1A1D26]">{fmtUSD(loan.monthlyRepaymentUSD)}</strong>{' '}
                        · Paid: {fmtUSD(loan.totalPaidUSD)}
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
                          className="w-32 min-h-[40px] px-3 py-1.5 rounded-xl bg-white font-mono text-xs font-bold text-[#1A1D26]"
                        />
                        <button
                          type="button"
                          disabled={actionLoadingId === loan.id}
                          onClick={() => handleRepay(loan)}
                          className="min-h-[40px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <DollarSign className="w-3.5 h-3.5" />
                          <span>{actionLoadingId === loan.id ? 'Paying...' : 'Repay'}</span>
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

      {/* Repayment History */}
      <div className="aeth-card p-5 sm:p-6 space-y-3">
        <h3 className="text-base font-bold text-[#1A1D26]">Repayment History</h3>
        {repayments.length === 0 ? (
          <p className="text-xs text-[#6B7280]">No repayments yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-100 text-[#6B7280]">
                <tr>
                  <th className="py-2.5 px-3 text-left">Ref</th>
                  <th className="py-2.5 px-3 text-left">Date</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[#1A1D26]">
                {repayments.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-3 font-semibold">{r.referenceNumber}</td>
                    <td className="py-2.5 px-3 text-[#6B7280]">
                      {new Date(r.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-600 font-bold">
                      {fmtUSD(r.amountUSD)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {fmtUSD(r.remainingBalanceAfterUSD)}
                    </td>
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
