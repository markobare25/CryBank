import React, { useState } from 'react';
import { api } from '../../lib/api.ts';
import type {
  WithdrawalMethod,
  WithdrawalRequest,
  ClientFinancialOverview,
  PlatformSettings,
  CryptoCurrency,
} from '../../types/index.ts';
import { ArrowUpRight, Trash2, AlertCircle, BookmarkCheck } from 'lucide-react';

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
      onNotify('Saved wallet removed.');
    } catch (err: any) {
      setError(err.message || 'Could not remove wallet.');
    }
  };

  const handleCurrencyChange = (c: CryptoCurrency) => {
    setCurrency(c);
    if (c === 'USDT') setNetwork('Tron (USDT TRC-20)');
    if (c === 'BTC') setNetwork('Bitcoin Mainnet (SegWit)');
    if (c === 'ETH') setNetwork('Ethereum (ERC-20)');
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
      setError('Enter a valid destination wallet address.');
      return;
    }

    setSubmitting(true);
    try {
      if (saveAsMethod) {
        await api.saveWithdrawalMethod({
          label: beneficiaryLabel.trim() || `${currency} Wallet`,
          type: 'CRYPTO',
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 space-y-5">
        <form onSubmit={handleSubmit} className="aeth-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-[#1A1D26]">Withdraw Crypto</h2>
              <p className="text-xs text-[#6B7280]">BTC, ETH, or USDT payout</p>
            </div>
            <div className="w-9 h-9 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#FFF0E5] flex items-center justify-between text-xs">
            <span className="text-[#6B7280]">Available</span>
            <span className="font-mono font-extrabold text-[#1A1D26] tabular-nums">
              {fmtUSD(overview.availableBalanceUSD)}
            </span>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">Asset</label>
            <div className="grid grid-cols-3 gap-2">
              {(['USDT', 'BTC', 'ETH'] as CryptoCurrency[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleCurrencyChange(c)}
                  className={`min-h-[40px] rounded-xl text-xs font-mono font-bold cursor-pointer transition-colors ${
                    currency === c
                      ? 'bg-[#FA6800] text-white'
                      : 'bg-[#F3F2F8] text-[#1A1D26] hover:bg-slate-200'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {currency === 'USDT' && (
            <div>
              <label className="block text-xs font-semibold text-[#6B7280] mb-1">Network</label>
              <select
                value={network}
                onChange={(e) => setNetwork(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
              >
                <option value="Tron (USDT TRC-20)">Tron (USDT TRC-20)</option>
                <option value="Ethereum (USDT ERC-20)">Ethereum (USDT ERC-20)</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1">Wallet Label</label>
            <input
              type="text"
              value={beneficiaryLabel}
              onChange={(e) => setBeneficiaryLabel(e.target.value)}
              placeholder="e.g. Hardware Wallet"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1">
              Destination Address
            </label>
            <input
              type="text"
              required
              value={destinationAddress}
              onChange={(e) => setDestinationAddress(e.target.value)}
              placeholder={`Paste ${currency} address`}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <label className="font-semibold text-[#6B7280]">Amount (USD)</label>
              <span className="font-mono text-[#6B7280]">Min {fmtUSD(minWth)}</span>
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
                className="w-full min-h-[44px] px-3.5 pr-16 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
              />
              <button
                type="button"
                onClick={() => setAmountStr(String(overview.availableBalanceUSD))}
                className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-[#FDECE0] hover:bg-[#FADBC5] text-[#D95800] text-[10px] font-mono font-bold cursor-pointer"
              >
                MAX
              </button>
            </div>
          </div>

          {numericAmount > 0 && (
            <div className="p-3.5 rounded-2xl bg-[#F3F2F8] space-y-1 text-xs font-mono text-[#1A1D26]">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Fee ({(feeRate * 100).toFixed(2)}%)</span>
                <span>{fmtUSD(estFee)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>Net Payout</span>
                <span className="text-emerald-600">{fmtUSD(estNet)}</span>
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-[#6B7280] cursor-pointer">
            <input
              type="checkbox"
              checked={saveAsMethod}
              onChange={(e) => setSaveAsMethod(e.target.checked)}
              className="w-4 h-4 accent-[#FA6800]"
            />
            <span>Save wallet address</span>
          </label>

          <button
            type="submit"
            disabled={submitting || overview.availableBalanceUSD < minWth}
            className="w-full min-h-[46px] py-3 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs cursor-pointer shadow-xs"
          >
            {submitting ? 'Submitting...' : 'Request Withdrawal'}
          </button>
        </form>

        <div className="aeth-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1A1D26] flex items-center gap-1.5">
              <BookmarkCheck className="w-4 h-4 text-[#FA6800]" />
              <span>Saved Wallets</span>
            </h3>
            <span className="font-mono text-[11px] text-[#6B7280]">{methods.length}</span>
          </div>
          {methods.length === 0 ? (
            <p className="text-xs text-[#6B7280]">No saved wallets yet.</p>
          ) : (
            <div className="space-y-2">
              {methods.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-2xl bg-[#F3F2F8] flex items-center justify-between gap-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectSavedMethod(m)}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="font-bold text-[#1A1D26] truncate">{m.label}</div>
                    <div className="font-mono text-[11px] text-[#6B7280] truncate">
                      {m.currency} · {m.destinationAddress}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMethod(m.id)}
                    className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-600 cursor-pointer"
                    aria-label="Remove wallet"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-7 aeth-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#1A1D26]">Withdrawals</h3>
            <p className="text-xs text-[#6B7280]">Payout status and references</p>
          </div>
          <span className="font-mono text-xs text-[#6B7280]">{withdrawals.length}</span>
        </div>

        {withdrawals.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">No withdrawals yet.</div>
        ) : (
          <div className="space-y-3">
            {withdrawals.map((w) => (
              <div key={w.id} className="p-4 rounded-2xl bg-[#F3F2F8] space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-[#1A1D26] mr-2">
                      {w.referenceNumber || w.id.slice(0, 12)}
                    </span>
                    <span className="font-mono text-[11px] text-[#6B7280]">{w.currency}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-sm text-[#1A1D26] tabular-nums">
                      {fmtUSD(w.amountUSD)}
                    </span>
                    <span
                      className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full font-bold ${
                        w.status === 'COMPLETED'
                          ? 'bg-emerald-100 text-emerald-700'
                          : w.status === 'REJECTED'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-[#FFF0E5] text-[#FA6800]'
                      }`}
                    >
                      {w.status}
                    </span>
                  </div>
                </div>
                <div className="font-mono text-[11px] text-[#6B7280] break-all">
                  To: {w.destinationAddress} · Net {fmtUSD(w.netAmountUSD)}
                </div>
                <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-[#6B7280]">
                  <span>{new Date(w.submittedAt).toLocaleString()}</span>
                  {w.blockchainTxRef && <span className="text-emerald-600">TX: {w.blockchainTxRef}</span>}
                </div>
                {w.rejectionReason && (
                  <div className="text-rose-600">Rejected &amp; Refunded: {w.rejectionReason}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
