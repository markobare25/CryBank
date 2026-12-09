import React, { useState } from 'react';
import { api } from '../../lib/api.ts';
import type {
  CryptoWallet,
  CryptoCurrency,
  DepositRequest,
  PlatformSettings,
} from '../../types/index.ts';
import {
  ArrowDownLeft,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  Coins,
} from 'lucide-react';

interface DepositsPanelProps {
  wallets: CryptoWallet[];
  deposits: DepositRequest[];
  settings: PlatformSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const DepositsPanel: React.FC<DepositsPanelProps> = ({
  wallets,
  deposits,
  settings,
  onRefresh,
  onNotify,
}) => {
  const activeWallets = wallets.filter((w) => w.isActive);
  const [selectedWalletId, setSelectedWalletId] = useState<string>(() => activeWallets[0]?.id || '');
  const currentWallet = activeWallets.find((w) => w.id === selectedWalletId) || activeWallets[0];

  const [amountStr, setAmountStr] = useState<string>('1000');
  const [txHash, setTxHash] = useState<string>('');
  const [proofRef, setProofRef] = useState<string>('');
  const [proofNote, setProofNote] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingTxById, setPendingTxById] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const minDeposit = Math.max(settings.minDepositUSD, currentWallet?.minDepositUSD || 100);

  const handleCopy = (val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amount = parseFloat(amountStr);
    if (!amount || amount < minDeposit) {
      setError(`Minimum deposit is ${fmtUSD(minDeposit)}.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitDeposit({
        method: 'CRYPTO',
        currency: (currentWallet?.currency || 'USDT') as CryptoCurrency,
        network: currentWallet?.network || 'Tron (USDT TRC-20)',
        walletAddress: currentWallet?.address || '',
        intendedAmountUSD: amount,
        cryptoAmount: `${amount.toFixed(2)} USD eq.`,
        txHash: txHash.trim() || undefined,
        proofFileName: proofRef.trim() || undefined,
        proofNote: proofNote.trim() || undefined,
      });
      setTxHash('');
      setProofRef('');
      setProofNote('');
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Unable to log deposit request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachTxHash = async (depositId: string) => {
    const hash = (pendingTxById[depositId] || '').trim();
    if (hash.length < 6) return;
    setUpdatingId(depositId);
    setError(null);
    try {
      const res = await api.updateDepositTxHash(depositId, { txHash: hash });
      setPendingTxById((prev) => ({ ...prev, [depositId]: '' }));
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Failed to attach TX hash.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5">
        <form onSubmit={handleSubmit} className="aeth-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-[#1A1D26]">Deposit Crypto</h2>
              <p className="text-xs text-[#6B7280]">BTC, ETH, or USDT</p>
            </div>
            <div className="w-9 h-9 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#FFF0E5] flex items-center gap-3 text-xs font-medium text-[#1A1D26]">
            <div className="w-8 h-8 rounded-full bg-[#FA6800] text-white flex items-center justify-center shrink-0">
              <Coins className="w-4 h-4" />
            </div>
            <span>Credits post after on-chain confirmation</span>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#6B7280]">Asset &amp; Network</label>
            <select
              value={currentWallet?.id || ''}
              onChange={(e) => setSelectedWalletId(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs font-semibold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
            >
              {activeWallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.currency} — {w.network}
                </option>
              ))}
            </select>
          </div>

          {currentWallet && (
            <div className="p-4 rounded-2xl bg-[#F3F2F8] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Custody Address</span>
                <span className="font-mono text-[11px] text-[#FA6800] font-bold">
                  {currentWallet.requiredConfirmations} conf.
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-white flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] break-all text-[#1A1D26]">
                  {currentWallet.address}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(currentWallet.address)}
                  className="px-3 py-1.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-[11px] font-bold shrink-0 flex items-center gap-1 cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              {currentWallet.qrCodeNote && (
                <p className="text-[11px] text-[#6B7280]">{currentWallet.qrCodeNote}</p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1">Amount (USD)</label>
            <input
              type="number"
              min={minDeposit}
              step="10"
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1">
              Transaction Hash (Optional)
            </label>
            <input
              type="text"
              value={txHash}
              onChange={(e) => setTxHash(e.target.value)}
              placeholder="0x... or BTC txid"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#6B7280] mb-1">Receipt Ref</label>
              <input
                type="text"
                value={proofRef}
                onChange={(e) => setProofRef(e.target.value)}
                placeholder="Optional"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#6B7280] mb-1">Note</label>
              <input
                type="text"
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value)}
                placeholder="Optional"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] py-3 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs cursor-pointer shadow-xs"
          >
            {submitting ? 'Submitting...' : 'Submit Deposit'}
          </button>
        </form>
      </div>

      <div className="lg:col-span-7 aeth-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#1A1D26]">Deposits</h3>
            <p className="text-xs text-[#6B7280]">Recent deposit submissions</p>
          </div>
          <span className="font-mono text-xs text-[#6B7280]">{deposits.length}</span>
        </div>

        {deposits.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">No deposits yet.</div>
        ) : (
          <div className="space-y-3">
            {deposits.map((dep) => (
              <div key={dep.id} className="p-4 rounded-2xl bg-[#F3F2F8] space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#1A1D26]">
                      {dep.referenceNumber || dep.id.slice(0, 12)}
                    </span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-white text-[#1A1D26] font-semibold">
                      {dep.currency}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-sm text-[#1A1D26] tabular-nums">
                      {fmtUSD(dep.intendedAmountUSD)}
                    </span>
                    <span
                      className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full font-bold ${
                        dep.status === 'CONFIRMED'
                          ? 'bg-emerald-100 text-emerald-700'
                          : dep.status === 'REJECTED'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-[#FFF0E5] text-[#FA6800]'
                      }`}
                    >
                      {dep.status}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#6B7280]">
                  <span>{new Date(dep.createdAt).toLocaleString()}</span>
                  {dep.txHash && <span className="truncate max-w-xs">TX: {dep.txHash}</span>}
                </div>

                {dep.rejectionReason && (
                  <div className="text-rose-600">Reason: {dep.rejectionReason}</div>
                )}

                {dep.status === 'AWAITING_PAYMENT' && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={pendingTxById[dep.id] || ''}
                      onChange={(e) => setPendingTxById((p) => ({ ...p, [dep.id]: e.target.value }))}
                      placeholder="Paste TX hash..."
                      className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-white font-mono text-xs text-[#1A1D26]"
                    />
                    <button
                      type="button"
                      disabled={updatingId === dep.id}
                      onClick={() => handleAttachTxHash(dep.id)}
                      className="min-h-[40px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{updatingId === dep.id ? 'Saving...' : 'Submit TX'}</span>
                    </button>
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
