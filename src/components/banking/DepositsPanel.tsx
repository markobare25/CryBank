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
  Building2,
  Coins,
  ShieldAlert,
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
  const [channelType, setChannelType] = useState<'CRYPTO' | 'BANK_WIRE'>('CRYPTO');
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

  // Quick update TX proof for awaiting deposits
  const [pendingTxById, setPendingTxById] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const minDeposit =
    channelType === 'CRYPTO'
      ? Math.max(settings.minDepositUSD, currentWallet?.minDepositUSD || 100)
      : Math.max(settings.minDepositUSD, 250);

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
      setError(`Minimum deposit for this channel is ${fmtUSD(minDeposit)}.`);
      return;
    }

    setSubmitting(true);
    try {
      const payload =
        channelType === 'BANK_WIRE'
          ? {
              method: 'BANK_WIRE' as const,
              currency: 'USD_WIRE' as CryptoCurrency,
              network: 'SWIFT / SEPA Wire Settlement Desk',
              walletAddress: 'AETHEL-WIRE-ESCROW-CH',
              intendedAmountUSD: amount,
              txHash: txHash.trim() || undefined,
              proofFileName: proofRef.trim() || undefined,
              proofNote: proofNote.trim() || 'Wire settlement initiation submitted for compliance verification',
            }
          : {
              method: 'CRYPTO' as const,
              currency: (currentWallet?.currency || 'USDT') as CryptoCurrency,
              network: currentWallet?.network || 'Tron (USDT TRC-20)',
              walletAddress: currentWallet?.address || '',
              intendedAmountUSD: amount,
              cryptoAmount: `${amount.toFixed(2)} USD eq.`,
              txHash: txHash.trim() || undefined,
              proofFileName: proofRef.trim() || undefined,
              proofNote: proofNote.trim() || undefined,
            };

      const res = await api.submitDeposit(payload);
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
      setError(err.message || 'Failed to attach settlement proof.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Deposit Initiation */}
      <div className="lg:col-span-5">
        <form
          onSubmit={handleSubmit}
          className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#0F2544]">Fund Account</h2>
              <p className="text-xs text-slate-600">
                All deposits undergo custody &amp; blockchain verification before balance credit
              </p>
            </div>
            <ArrowDownLeft className="w-4 h-4 text-[#9A6B16]" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setChannelType('CRYPTO')}
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                channelType === 'CRYPTO'
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-[#0F2544] hover:bg-slate-100'
              }`}
            >
              <Coins className="w-3.5 h-3.5" />
              <span>Digital Asset</span>
            </button>
            <button
              type="button"
              onClick={() => setChannelType('BANK_WIRE')}
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                channelType === 'BANK_WIRE'
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-[#0F2544] hover:bg-slate-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Bank / Wire Request</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {channelType === 'CRYPTO' ? (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Select Custody Wallet Channel
                </label>
                <select
                  value={currentWallet?.id || ''}
                  onChange={(e) => setSelectedWalletId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
                >
                  {activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.currency} — {w.network}
                    </option>
                  ))}
                </select>
              </div>

              {currentWallet && (
                <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9] space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Official Custody Address</span>
                    <span className="font-mono text-[11px] text-[#9A6B16] font-bold">
                      {currentWallet.requiredConfirmations} conf.
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] break-all text-[#0F2544]">
                      {currentWallet.address}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(currentWallet.address)}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold shrink-0 flex items-center gap-1 cursor-pointer"
                    >
                      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  {currentWallet.qrCodeNote && (
                    <p className="text-[11px] text-slate-500">{currentWallet.qrCodeNote}</p>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9] space-y-2 text-xs">
              <div className="font-bold text-[#9A6B16] flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Wire Settlement Gateway Disclosure</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                Aethelgard Capital is a digital asset &amp; treasury platform, not a chartered depository bank. Bank wire settlement requests are queued for compliance desk verification and escrow reconciliation before available balance credit.
              </p>
              <div className="p-2.5 rounded-lg bg-white border border-slate-200 font-mono text-[11px] space-y-1 text-[#0F2544]">
                <div>Beneficiary: Aethelgard Capital Escrow Ltd.</div>
                <div>Correspondent Routing: SWIFT / SEPA Desk CH-ZRH</div>
                <div>Minimum Wire: $250.00 USD</div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Amount (USD)
            </label>
            <input
              type="number"
              min={minDeposit}
              step="10"
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm font-bold text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {channelType === 'CRYPTO' ? 'Blockchain TX Hash (Optional if sending after)' : 'Wire Reference / UTR Number'}
            </label>
            <input
              type="text"
              value={txHash}
              onChange={(e) => setTxHash(e.target.value)}
              placeholder={channelType === 'CRYPTO' ? '0x... or txid' : 'SWIFT/Fedwire trace reference'}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-xs text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Receipt / Proof Reference
              </label>
              <input
                type="text"
                value={proofRef}
                onChange={(e) => setProofRef(e.target.value)}
                placeholder="e.g. receipt-nov.pdf"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Sender Note
              </label>
              <input
                type="text"
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value)}
                placeholder="Funding memo"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white font-bold text-xs uppercase tracking-wider cursor-pointer"
          >
            {submitting ? 'Recording Request...' : 'Log Deposit Request'}
          </button>
        </form>
      </div>

      {/* Right: Deposit History */}
      <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl border border-slate-200 bg-white space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0F2544]">Deposit Requests &amp; Settlement Queue</h3>
            <p className="text-xs text-slate-600">
              Balances are credited only after compliance confirmation
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500">{deposits.length} entries</span>
        </div>

        {deposits.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">No deposit records yet.</div>
        ) : (
          <div className="space-y-3">
            {deposits.map((dep) => (
              <div
                key={dep.id}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#0F2544]">
                      {dep.referenceNumber || dep.id.slice(0, 12)}
                    </span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[#0F2544] font-semibold">
                      {dep.currency} · {dep.network}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-sm text-[#0F2544]">
                      {fmtUSD(dep.intendedAmountUSD)}
                    </span>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-md font-bold border ${
                        dep.status === 'CONFIRMED'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : dep.status === 'REJECTED'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {dep.status}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-500">
                  <span>{new Date(dep.createdAt).toLocaleString()}</span>
                  {dep.txHash && <span className="truncate max-w-xs">Ref/TX: {dep.txHash}</span>}
                </div>

                {dep.rejectionReason && (
                  <div className="text-rose-700">Rejection Reason: {dep.rejectionReason}</div>
                )}

                {dep.status === 'AWAITING_PAYMENT' && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={pendingTxById[dep.id] || ''}
                      onChange={(e) => setPendingTxById((p) => ({ ...p, [dep.id]: e.target.value }))}
                      placeholder="Paste TX hash or wire trace to confirm submission..."
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-[#0F2544]"
                    />
                    <button
                      type="button"
                      disabled={updatingId === dep.id}
                      onClick={() => handleAttachTxHash(dep.id)}
                      className="min-h-[38px] px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{updatingId === dep.id ? 'Saving...' : 'Submit Proof'}</span>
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
