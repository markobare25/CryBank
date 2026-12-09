import React, { useState } from 'react';
import { api } from '../../lib/api.ts';
import type {
  WithdrawalMethod,
  WithdrawalRequest,
  ClientFinancialOverview,
  PlatformSettings,
  CryptoCurrency,
} from '../../types/index.ts';
import { ArrowUpRight, Plus, Trash2, AlertCircle, BookmarkCheck } from 'lucide-react';

interface WithdrawalsPanelProps {
  overview: ClientFinancialOverview;
  settings: PlatformSettings;
  methods: WithdrawalMethod[];
  withdrawals: WithdrawalRequest[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const WithdrawalsPanel: React.FC<WithdrawalsPanelProps> = ({
  overview,
  settings,
  methods,
  withdrawals,
  onRefresh,
  onNotify,
}) => {
  const [currency, setCurrency] = useState<CryptoCurrency>('USDT');
  const [network, setNetwork] = useState<string>('Tron (USDT TRC-20)');
  const [destinationAddress, setDestinationAddress] = useState<string>('');
  const [beneficiaryLabel, setBeneficiaryLabel] = useState<string>('');
  const [amountStr, setAmountStr] = useState<string>('');
  const [saveAsMethod, setSaveAsMethod] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const feeRate = settings.withdrawalFeePercentage ?? 0.01;
  const minWth = settings.minWithdrawalUSD ?? 50;
  const numericAmount = parseFloat(amountStr) || 0;
  const estFee = Math.round(numericAmount * feeRate * 100) / 100;
  const estNet = Math.max(0, Math.round((numericAmount - estFee) * 100) / 100);

  const handleSelectSavedMethod = (m: WithdrawalMethod) => {
    setCurrency(m.currency);
    setNetwork(m.network);
    setDestinationAddress(m.destinationAddress);
    setBeneficiaryLabel(m.label);
    setError(null);
  };

  const handleDeleteMethod = async (id: string) => {
    try {
      await api.deleteWithdrawalMethod(id);
      await onRefresh();
      onNotify('Saved beneficiary removed.');
    } catch (err: any) {
      setError(err.message || 'Could not delete withdrawal method.');
    }
  };

  const handleCurrencyChange = (c: CryptoCurrency) => {
    setCurrency(c);
    if (c === 'USDT') setNetwork('Tron (USDT TRC-20)');
    if (c === 'BTC') setNetwork('Bitcoin Mainnet (SegWit)');
    if (c === 'ETH') setNetwork('Ethereum (ERC-20)');
    if (c === 'USD_WIRE') setNetwork('SWIFT / IBAN Beneficiary Wire');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (numericAmount < minWth) {
      setError(`Minimum withdrawal is ${fmtUSD(minWth)}.`);
      return;
    }
    if (numericAmount > overview.availableBalanceUSD) {
      setError(`Amount exceeds available balance (${fmtUSD(overview.availableBalanceUSD)}).`);
      return;
    }
    if (destinationAddress.trim().length < 10) {
      setError('Enter a valid destination wallet address or IBAN/account reference.');
      return;
    }

    setSubmitting(true);
    try {
      if (saveAsMethod) {
        await api.saveWithdrawalMethod({
          label: beneficiaryLabel.trim() || `${currency} Beneficiary`,
          type: currency === 'USD_WIRE' ? 'BANK' : 'CRYPTO',
          currency,
          network,
          destinationAddress: destinationAddress.trim(),
          isDefault: methods.length === 0,
        });
      }

      const res = await api.submitWithdrawal({
        currency,
        network,
        destinationAddress: destinationAddress.trim(),
        beneficiaryLabel: beneficiaryLabel.trim() || undefined,
        amountUSD: numericAmount,
      });
      setAmountStr('');
      setSaveAsMethod(false);
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Withdrawal request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Withdrawal Form & Saved Beneficiaries */}
      <div className="lg:col-span-5 space-y-5">
        <form
          onSubmit={handleSubmit}
          className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Withdraw Funds</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Available liquidity withdrawals subject to compliance sign-off
              </p>
            </div>
            <ArrowUpRight className="w-4 h-4 text-amber-500" />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Available Withdrawal Balance</span>
            <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
              {fmtUSD(overview.availableBalanceUSD)}
            </span>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Settlement Rail
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['USDT', 'BTC', 'ETH', 'USD_WIRE'] as CryptoCurrency[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleCurrencyChange(c)}
                  className={`min-h-[40px] rounded-xl border text-[11px] font-mono font-bold cursor-pointer ${
                    currency === c
                      ? 'border-amber-500 bg-amber-500 text-slate-950'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {c === 'USD_WIRE' ? 'WIRE' : c}
                </button>
              ))}
            </div>
          </div>

          {currency === 'USDT' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                USDT Network
              </label>
              <select
                value={network}
                onChange={(e) => setNetwork(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
              >
                <option value="Tron (USDT TRC-20)">Tron (USDT TRC-20)</option>
                <option value="Ethereum (USDT ERC-20)">Ethereum (USDT ERC-20)</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Beneficiary Label
            </label>
            <input
              type="text"
              value={beneficiaryLabel}
              onChange={(e) => setBeneficiaryLabel(e.target.value)}
              placeholder="e.g. Primary Ledger Vault / Corporate IBAN"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Destination Address / IBAN Reference
            </label>
            <input
              type="text"
              required
              value={destinationAddress}
              onChange={(e) => setDestinationAddress(e.target.value)}
              placeholder="Paste wallet address or SWIFT/IBAN"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono text-xs"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <label className="font-semibold text-slate-700 dark:text-slate-300">Amount (USD)</label>
              <span className="font-mono text-slate-400">Min {fmtUSD(minWth)}</span>
            </div>
            <div className="relative">
              <input
                type="number"
                min={minWth}
                max={overview.availableBalanceUSD}
                step="10"
                required
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder={String(minWth)}
                className="w-full min-h-[44px] px-3.5 pr-16 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono text-sm font-bold"
              />
              <button
                type="button"
                onClick={() => setAmountStr(String(overview.availableBalanceUSD))}
                className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-[10px] font-mono font-bold cursor-pointer"
              >
                MAX
              </button>
            </div>
          </div>

          {numericAmount > 0 && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-1 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-500">Settlement Fee ({(feeRate * 100).toFixed(2)}%)</span>
                <span>{fmtUSD(estFee)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>Net Payout</span>
                <span className="text-emerald-600 dark:text-emerald-400">{fmtUSD(estNet)}</span>
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={saveAsMethod}
              onChange={(e) => setSaveAsMethod(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-amber-600"
            />
            <span>Save destination to my beneficiary directory</span>
          </label>

          <button
            type="submit"
            disabled={submitting || overview.availableBalanceUSD < minWth}
            className="w-full min-h-[44px] py-3 rounded-xl bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 disabled:opacity-40 text-white dark:text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer"
          >
            {submitting ? 'Submitting Withdrawal...' : 'Submit Withdrawal Request'}
          </button>
        </form>

        {/* Saved Beneficiaries */}
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <BookmarkCheck className="w-4 h-4 text-amber-500" />
              <span>Saved Withdrawal Beneficiaries</span>
            </h3>
            <span className="font-mono text-[11px] text-slate-400">{methods.length}</span>
          </div>
          {methods.length === 0 ? (
            <p className="text-xs text-slate-400">
              No saved payout destinations yet. Check "Save destination" above to store one.
            </p>
          ) : (
            <div className="space-y-2">
              {methods.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectSavedMethod(m)}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="font-bold text-slate-900 dark:text-white truncate">{m.label}</div>
                    <div className="font-mono text-[11px] text-slate-500 truncate">
                      {m.currency} · {m.destinationAddress}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMethod(m.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                    aria-label="Remove beneficiary"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Withdrawal History */}
      <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Withdrawal History</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Audit trail of submitted, approved, and completed disbursements
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400">{withdrawals.length} records</span>
        </div>

        {withdrawals.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">No withdrawal requests recorded yet.</div>
        ) : (
          <div className="space-y-3">
            {withdrawals.map((w) => (
              <div
                key={w.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-slate-900 dark:text-white mr-2">
                      {w.referenceNumber || w.id.slice(0, 12)}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {w.currency} · {w.network}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                      {fmtUSD(w.amountUSD)}
                    </span>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-md font-bold ${
                        w.status === 'COMPLETED'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : w.status === 'REJECTED'
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {w.status}
                    </span>
                  </div>
                </div>
                <div className="font-mono text-[11px] text-slate-500 break-all">
                  Destination: {w.destinationAddress} (Net {fmtUSD(w.netAmountUSD)} · Fee {fmtUSD(w.feeUSD)})
                </div>
                <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-slate-400">
                  <span>{new Date(w.submittedAt).toLocaleString()}</span>
                  {w.blockchainTxRef && <span className="text-emerald-600 dark:text-emerald-400">TX Ref: {w.blockchainTxRef}</span>}
                </div>
                {w.rejectionReason && (
                  <div className="text-rose-600 dark:text-rose-400">
                    Rejected &amp; Refunded: {w.rejectionReason}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
