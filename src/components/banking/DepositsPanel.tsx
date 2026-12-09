import React, { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../lib/api.ts';
import {
  CRYPTO_NETWORK_CHANNELS,
  resolveWalletForChannel,
  type CryptoChannelConfig,
} from '../../lib/cryptoChannels.ts';
import type {
  CryptoWallet,
  DepositRequest,
  PlatformSettings,
  CollateralDepositPrefill,
} from '../../types/index.ts';
import {
  ChevronLeft,
  X,
  Copy,
  Check,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import { CryptoAssetLogo, CryptoCurrencyCardList } from './CryptoCurrencyCardList.tsx';

interface DepositsPanelProps {
  wallets: CryptoWallet[];
  deposits: DepositRequest[];
  settings: PlatformSettings;
  isVerified?: boolean;
  onOpenVerification?: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
  collateralPrefill?: CollateralDepositPrefill | null;
  onClearCollateralPrefill?: () => void;
  onReturnToBorrow?: () => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const DepositsPanel: React.FC<DepositsPanelProps> = ({
  wallets,
  deposits,
  settings,
  isVerified = true,
  onOpenVerification,
  onRefresh,
  onNotify,
  collateralPrefill,
  onClearCollateralPrefill,
  onReturnToBorrow,
}) => {
  const [selectedChannel, setSelectedChannel] = useState<CryptoChannelConfig | null>(null);
  const [amountStr, setAmountStr] = useState<string>('1000');
  const [txHash, setTxHash] = useState<string>('');
  const [proofRef, setProofRef] = useState<string>('');
  const [proofNote, setProofNote] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingTxById, setPendingTxById] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    if (!collateralPrefill) return;
    const netLower = (collateralPrefill.network || '').toLowerCase();
    const matchedChannel =
      CRYPTO_NETWORK_CHANNELS.find(
        (ch) =>
          ch.currency === collateralPrefill.currency &&
          (ch.canonicalNetwork.toLowerCase() === netLower ||
            ch.networkAliases.some((a) => a.toLowerCase() === netLower || netLower.includes(a.toLowerCase())))
      ) ||
      CRYPTO_NETWORK_CHANNELS.find((ch) => ch.currency === collateralPrefill.currency) ||
      CRYPTO_NETWORK_CHANNELS[0];

    if (matchedChannel) {
      setSelectedChannel(matchedChannel);
    }
    if (collateralPrefill.amountUSD > 0) {
      setAmountStr(String(Math.round(collateralPrefill.amountUSD * 100) / 100));
    }
    setError(null);
  }, [collateralPrefill]);

  const verifiedWallet = selectedChannel
    ? resolveWalletForChannel(selectedChannel, wallets)
    : undefined;

  const minDeposit = Math.max(
    settings.minDepositUSD || 100,
    verifiedWallet?.minDepositUSD || 100
  );
  const requiredConfirmations =
    verifiedWallet?.requiredConfirmations ||
    selectedChannel?.defaultConfirmations ||
    12;

  const handleSelectChannel = (channel: CryptoChannelConfig) => {
    setSelectedChannel(channel);
    setError(null);
    setCopied(false);
  };

  const handleBackToMethods = () => {
    setSelectedChannel(null);
    setError(null);
    setCopied(false);
  };

  const handleCopy = (val: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopied(true);
    onNotify('Deposit address copied to clipboard.');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChannel) return;
    setError(null);

    if (!isVerified) {
      setError('Complete Identity Verification to unlock deposits.');
      onOpenVerification?.();
      return;
    }

    if (!verifiedWallet || !verifiedWallet.address) {
      setError(
        `No verified platform custody wallet is currently active for ${selectedChannel.title}. Please select another method.`
      );
      return;
    }

    const amount = parseFloat(amountStr);
    if (!amount || amount < minDeposit) {
      setError(`Minimum deposit is ${fmtUSD(minDeposit)}.`);
      return;
    }
    if (collateralPrefill && amount < collateralPrefill.amountUSD) {
      setError(
        `Collateral deposit must be at least ${fmtUSD(collateralPrefill.amountUSD)} for ${collateralPrefill.loanReferenceNumber}.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitDeposit({
        method: 'CRYPTO',
        currency: selectedChannel.currency,
        network: verifiedWallet.network || selectedChannel.canonicalNetwork,
        walletAddress: verifiedWallet.address,
        intendedAmountUSD: amount,
        cryptoAmount: `${amount.toFixed(2)} USD eq.`,
        txHash: txHash.trim() || undefined,
        proofFileName: proofRef.trim() || undefined,
        proofNote: proofNote.trim() || undefined,
        purpose: collateralPrefill ? 'LOAN_COLLATERAL' : 'GENERAL',
        loanId: collateralPrefill?.loanId,
        loanReferenceNumber: collateralPrefill?.loanReferenceNumber,
      });
      setTxHash('');
      setProofRef('');
      setProofNote('');
      if (collateralPrefill) {
        onClearCollateralPrefill?.();
      }
      await onRefresh();
      onNotify(res.message, 'info');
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
      onNotify(res.message, 'info');
    } catch (err: any) {
      setError(err.message || 'Failed to attach TX hash.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {!isVerified && (
        <div className="rounded-2xl bg-white border-2 border-[#9B1C31]/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#9B1C31]/10 text-[#9B1C31] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <div className="text-sm font-extrabold text-[#1A1D26]">
                Deposits Locked — Identity Verification Required
              </div>
              <p className="text-xs text-[#6B7280]">
                Complete your Identity Verification to unlock crypto deposits and custody funding.
              </p>
            </div>
          </div>
          {onOpenVerification && (
            <button
              type="button"
              onClick={onOpenVerification}
              className="px-4 py-2.5 rounded-xl bg-[#9B1C31] hover:bg-[#801628] text-white text-xs font-bold shrink-0 cursor-pointer transition-colors"
            >
              Verify Identity →
            </button>
          )}
        </div>
      )}

      {collateralPrefill && (
        <div className="rounded-2xl bg-[#FFF0E5] border border-[#FADBC5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <Lock className="w-4 h-4 text-[#D95800] shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-[#1A1D26]">
                Loan Collateral Deposit · {collateralPrefill.loanReferenceNumber}
              </div>
              <div className="text-[#6B7280] mt-0.5">
                Required amount:{' '}
                <strong className="font-mono text-[#D95800]">
                  {fmtUSD(collateralPrefill.amountUSD)}
                </strong>{' '}
                · Status: <strong className="text-[#D95800]">Awaiting Payment</strong>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onReturnToBorrow && (
              <button
                type="button"
                onClick={onReturnToBorrow}
                className="px-3 py-1.5 rounded-xl bg-white border border-[#FADBC5] text-[#1A1D26] text-xs font-bold cursor-pointer"
              >
                Back to Borrow
              </button>
            )}
            {onClearCollateralPrefill && (
              <button
                type="button"
                onClick={onClearCollateralPrefill}
                className="px-3 py-1.5 rounded-xl text-[#D95800] text-xs font-semibold hover:bg-white/60 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6">
        {!selectedChannel ? (
          <div className="aeth-card p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between pb-3.5 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-bold text-[#1A1D26] tracking-tight">Crypto Deposit</h2>
                <p className="text-xs sm:text-sm text-[#6B7280] mt-0.5">
                  Choose payment method to deposit funds
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#D95800] text-[11px] font-bold">
                Verified Custody
              </span>
            </div>

            <CryptoCurrencyCardList
              channels={CRYPTO_NETWORK_CHANNELS}
              onSelect={handleSelectChannel}
              getSubtitle={(ch) => {
                const w = resolveWalletForChannel(ch, wallets);
                if (w) {
                  return `${ch.networkLabel} · ${w.requiredConfirmations} confs`;
                }
                return `${ch.networkLabel} · Pending setup`;
              }}
            />
          </div>
        ) : (
          <div className="aeth-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <button
                type="button"
                onClick={handleBackToMethods}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1A1D26] hover:text-[#FA6800] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Back to Payment Methods</span>
              </button>
              <button
                type="button"
                onClick={handleBackToMethods}
                aria-label="Close deposit method details"
                className="p-1.5 rounded-lg text-slate-400 hover:text-[#1A1D26] hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Selected Asset Summary Card */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(26,29,38,0.03)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CryptoAssetLogo channelId={selectedChannel.id} />
                <div className="min-w-0">
                  <div className="text-[15px] font-bold text-[#1A1D26] truncate">
                    {selectedChannel.title}
                  </div>
                  <div className="text-xs text-[#6B7280] truncate">
                    Network: {selectedChannel.networkLabel}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleBackToMethods}
                className="text-xs font-bold text-[#FA6800] hover:text-[#D95800] shrink-0 px-2.5 py-1.5 rounded-lg hover:bg-[#FFF0E5] transition-colors cursor-pointer"
              >
                Change
              </button>
            </div>

            {/* Wallet Address & QR Card */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(26,29,38,0.03)] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1A1D26]">
                  Your {selectedChannel.title} Address
                </h3>
                {verifiedWallet ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                    Active
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                    Not Configured
                  </span>
                )}
              </div>

              {verifiedWallet ? (
                <>
                  {/* Verified Wallet Address + One-Click Copy */}
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                    <div className="font-mono text-xs sm:text-[13px] text-[#1A1D26] break-all leading-relaxed select-all">
                      {verifiedWallet.address}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(verifiedWallet.address)}
                      className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Address Copied' : 'Copy Address'}</span>
                    </button>
                  </div>

                  {/* Scannable QR Code + Requirements */}
                  <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 rounded-xl bg-[#F3F2F8]/70 border border-slate-200/70">
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs shrink-0">
                      <QRCodeSVG
                        value={verifiedWallet.address}
                        size={128}
                        level="M"
                        bgColor="#FFFFFF"
                        fgColor="#1A1D26"
                      />
                    </div>
                    <div className="w-full space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/70">
                        <span className="text-[#6B7280]">Network</span>
                        <span className="font-semibold text-[#1A1D26]">
                          {selectedChannel.networkLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/70">
                        <span className="text-[#6B7280]">Minimum Deposit</span>
                        <span className="font-mono font-bold text-[#1A1D26]">
                          {fmtUSD(minDeposit)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1">
                        <span className="text-[#6B7280]">Confirmations Required</span>
                        <span className="font-mono font-bold text-[#FA6800]">
                          {requiredConfirmations} blocks
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Network Warning Box */}
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Please ensure you send via the correct network (
                      <strong className="font-semibold">{selectedChannel.warningNetworkName}</strong>
                      ) to avoid losing funds. Transactions on incorrect networks cannot be
                      recovered.
                    </span>
                  </div>

                  {/* Connected Deposit Record Form */}
                  <form onSubmit={handleSubmit} className="pt-2 border-t border-slate-100 space-y-3">
                    {error && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                          Deposit Amount (USD)
                        </label>
                        <input
                          type="number"
                          min={minDeposit}
                          step="1"
                          required
                          value={amountStr}
                          onChange={(e) => setAmountStr(e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                          TX Hash (Optional)
                        </label>
                        <input
                          type="text"
                          value={txHash}
                          onChange={(e) => setTxHash(e.target.value)}
                          placeholder="Paste blockchain hash"
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                          Receipt Ref (Optional)
                        </label>
                        <input
                          type="text"
                          value={proofRef}
                          onChange={(e) => setProofRef(e.target.value)}
                          placeholder="Exchange or wallet ref"
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                          Note (Optional)
                        </label>
                        <input
                          type="text"
                          value={proofNote}
                          onChange={(e) => setProofNote(e.target.value)}
                          placeholder="Transfer note"
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || !isVerified}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-gradient-to-r from-[#D81B60] via-[#E53935] to-[#FA6800] hover:opacity-95 disabled:opacity-40 text-white font-bold text-xs cursor-pointer shadow-xs transition-opacity"
                    >
                      {!isVerified
                        ? 'Verify Identity to Deposit'
                        : submitting
                        ? 'Recording Deposit...'
                        : 'Record Deposit & Verify TX'}
                    </button>
                  </form>
                </>
              ) : (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2 text-xs text-amber-900">
                  <div className="flex items-center gap-2 font-bold">
                    <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Verified Custody Address Required</span>
                  </div>
                  <p className="leading-relaxed">
                    No verified platform custody wallet is currently configured for{' '}
                    <strong>{selectedChannel.title}</strong> on{' '}
                    <strong>{selectedChannel.networkLabel}</strong>. Please choose another
                    payment method or contact platform administration to activate this custody
                    channel.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleBackToMethods}
              className="w-full min-h-[44px] py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#1A1D26] transition-colors cursor-pointer"
            >
              Choose Another Payment Method
            </button>
          </div>
        )}
      </div>

      {/* Deposit History & Blockchain Transaction References */}
      <div className="lg:col-span-6 aeth-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-[#1A1D26]">Deposit Activity</h3>
            <p className="text-xs text-[#6B7280]">Status and blockchain verification references</p>
          </div>
          <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-[#F3F2F8] text-[#1A1D26] font-bold">
            {deposits.length}
          </span>
        </div>

        {deposits.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">No deposits recorded yet.</div>
        ) : (
          <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
            {deposits.map((dep) => (
              <div
                key={dep.id}
                className="p-4 rounded-2xl bg-[#F3F2F8] border border-slate-200/60 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-[#1A1D26]">
                      {dep.referenceNumber || dep.id.slice(0, 12)}
                    </span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-white text-[#1A1D26] font-semibold">
                      {dep.currency} · {dep.network}
                    </span>
                    {(dep.purpose === 'LOAN_COLLATERAL' || dep.loanReferenceNumber) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FFF0E5] text-[#D95800] border border-[#FADBC5]">
                        Collateral · {dep.loanReferenceNumber || 'Loan'}
                      </span>
                    )}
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
                          : 'bg-[#FFF0E5] text-[#D95800]'
                      }`}
                    >
                      {dep.status === 'CONFIRMED'
                        ? dep.purpose === 'LOAN_COLLATERAL'
                          ? 'Collateral Received'
                          : 'CONFIRMED'
                        : dep.status === 'REJECTED'
                        ? 'Payment Failed'
                        : 'Awaiting Payment'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#6B7280]">
                  <span>{new Date(dep.createdAt).toLocaleString()}</span>
                  <span>
                    {dep.confirmations}/{dep.requiredConfirmations} confs
                  </span>
                </div>

                {dep.txHash && (
                  <div className="p-2 rounded-xl bg-white font-mono text-[11px] text-[#1A1D26] break-all">
                    TX Ref: {dep.txHash}
                    {dep.blockchainVerification?.blockNumber && (
                      <span className="text-emerald-700 ml-2">
                        (Block #{dep.blockchainVerification.blockNumber})
                      </span>
                    )}
                  </div>
                )}

                {dep.rejectionReason && (
                  <div className="text-rose-600 font-medium">Reason: {dep.rejectionReason}</div>
                )}

                {(dep.status === 'AWAITING_PAYMENT' ||
                  (dep.status === 'PENDING_CONFIRMATION' && !dep.txHash)) && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={pendingTxById[dep.id] || ''}
                      onChange={(e) => setPendingTxById((p) => ({ ...p, [dep.id]: e.target.value }))}
                      placeholder="Paste blockchain TX hash..."
                      className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-white font-mono text-xs text-[#1A1D26]"
                    />
                    <button
                      type="button"
                      disabled={updatingId === dep.id}
                      onClick={() => handleAttachTxHash(dep.id)}
                      className="min-h-[40px] px-4 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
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
    </div>
  );
};
