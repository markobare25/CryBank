import React, { useState } from 'react';
import { api } from '../../lib/api.ts';
import {
  CRYPTO_NETWORK_CHANNELS,
  validateCryptoAddress,
  type CryptoChannelConfig,
} from '../../lib/cryptoChannels.ts';
import type {
  WithdrawalMethod,
  WithdrawalRequest,
  ClientFinancialOverview,
  PlatformSettings,
} from '../../types/index.ts';
import {
  ChevronLeft,
  X,
  Trash2,
  AlertCircle,
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  ClipboardPaste,
  Lock,
} from 'lucide-react';
import { CryptoAssetLogo, CryptoCurrencyCardList } from './CryptoCurrencyCardList.tsx';

interface WithdrawalsPanelProps {
  overview: ClientFinancialOverview;
  settings: PlatformSettings;
  methods: WithdrawalMethod[];
  withdrawals: WithdrawalRequest[];
  isVerified?: boolean;
  onOpenVerification?: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function findChannelForMethod(m: WithdrawalMethod): CryptoChannelConfig {
  const net = (m.network || '').toLowerCase();
  return (
    CRYPTO_NETWORK_CHANNELS.find(
      (ch) =>
        ch.currency === m.currency &&
        (ch.canonicalNetwork.toLowerCase() === net ||
          ch.networkLabel.toLowerCase() === net ||
          ch.networkAliases.some((a) => net.includes(a)))
    ) ||
    CRYPTO_NETWORK_CHANNELS.find((ch) => ch.currency === m.currency) ||
    CRYPTO_NETWORK_CHANNELS[0]
  );
}

export const WithdrawalsPanel: React.FC<WithdrawalsPanelProps> = ({
  overview,
  settings,
  methods,
  withdrawals,
  isVerified = true,
  onOpenVerification,
  onRefresh,
  onNotify,
}) => {
  const [selectedChannel, setSelectedChannel] = useState<CryptoChannelConfig | null>(null);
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

  const addressValidation = selectedChannel
    ? validateCryptoAddress(
        selectedChannel.currency,
        selectedChannel.canonicalNetwork,
        destinationAddress
      )
    : { valid: false };

  const handleSelectChannel = (channel: CryptoChannelConfig) => {
    setSelectedChannel(channel);
    setDestinationAddress('');
    setBeneficiaryLabel('');
    setError(null);
  };

  const handleBackToMethods = () => {
    setSelectedChannel(null);
    setError(null);
  };

  const handleSelectSavedMethod = (m: WithdrawalMethod) => {
    const channel = findChannelForMethod(m);
    setSelectedChannel(channel);
    setDestinationAddress(m.destinationAddress);
    setBeneficiaryLabel(m.label);
    setError(null);
  };

  const handlePasteAddress = async () => {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setDestinationAddress(text.trim());
      } else {
        setError('Clipboard is empty. Paste your external wallet address directly.');
      }
    } catch {
      setError('Clipboard read permission unavailable — paste directly into the address field.');
    }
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChannel) return;
    setError(null);

    if (!isVerified) {
      setError('Complete Identity Verification to unlock withdrawals.');
      onOpenVerification?.();
      return;
    }

    const check = validateCryptoAddress(
      selectedChannel.currency,
      selectedChannel.canonicalNetwork,
      destinationAddress
    );
    if (!check.valid) {
      setError(check.reason || 'Enter a valid wallet address for the selected network.');
      return;
    }

    if (numericAmount < minWth) {
      setError(`Minimum withdrawal is ${fmtUSD(minWth)}.`);
      return;
    }
    if (numericAmount > overview.availableBalanceUSD) {
      setError(`Amount exceeds available balance (${fmtUSD(overview.availableBalanceUSD)}).`);
      return;
    }

    setSubmitting(true);
    try {
      const cleanAddress = destinationAddress.trim();
      if (saveAsMethod) {
        await api.saveWithdrawalMethod({
          label: beneficiaryLabel.trim() || `${selectedChannel.title} Wallet`,
          type: 'CRYPTO',
          currency: selectedChannel.currency,
          network: selectedChannel.canonicalNetwork,
          destinationAddress: cleanAddress,
          isDefault: methods.length === 0,
        });
      }

      const res = await api.submitWithdrawal({
        currency: selectedChannel.currency,
        network: selectedChannel.canonicalNetwork,
        destinationAddress: cleanAddress,
        beneficiaryLabel: beneficiaryLabel.trim() || undefined,
        amountUSD: numericAmount,
      });
      setAmountStr('');
      setDestinationAddress('');
      setBeneficiaryLabel('');
      setSaveAsMethod(false);
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Withdrawal request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const matchingSavedMethods = selectedChannel
    ? methods.filter((m) => findChannelForMethod(m).id === selectedChannel.id)
    : [];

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
                Withdrawals Locked — Identity Verification Required
              </div>
              <p className="text-xs text-[#6B7280]">
                Complete your Identity Verification to unlock external wallet withdrawals and payouts.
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6 space-y-5">
        {!selectedChannel ? (
          <div className="aeth-card p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between pb-3.5 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-bold text-[#1A1D26] tracking-tight">
                  Withdraw Crypto
                </h2>
                <p className="text-xs sm:text-sm text-[#6B7280] mt-0.5">
                  Select cryptocurrency and network for payout
                </p>
              </div>
              <div className="text-right">
                <div className="text-[11px] font-semibold text-[#6B7280]">Available</div>
                <div className="font-mono text-sm font-extrabold text-[#1A1D26] tabular-nums">
                  {fmtUSD(overview.availableBalanceUSD)}
                </div>
              </div>
            </div>

            <CryptoCurrencyCardList
              channels={CRYPTO_NETWORK_CHANNELS}
              onSelect={handleSelectChannel}
              getSubtitle={(ch) =>
                `${ch.networkLabel} · Fee ${(feeRate * 100).toFixed(2)}%`
              }
            />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="aeth-card p-5 sm:p-6 space-y-4">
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
                aria-label="Close withdrawal form"
                className="p-1.5 rounded-lg text-slate-400 hover:text-[#1A1D26] hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Selected Crypto Summary Card */}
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

            {/* Available Balance Strip */}
            <div className="p-3.5 rounded-2xl bg-[#FFF0E5] border border-[#FADBC5] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#6B7280]">Available Balance</span>
              <span className="font-mono font-extrabold text-sm text-[#1A1D26] tabular-nums">
                {fmtUSD(overview.availableBalanceUSD)}
              </span>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Locked Network */}
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#6B7280]">Network</span>
              <span className="font-bold text-[#1A1D26]">{selectedChannel.networkLabel}</span>
            </div>

            {/* Destination Wallet Address + Paste */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#6B7280]">
                  Destination Wallet Address
                </label>
                <button
                  type="button"
                  onClick={handlePasteAddress}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FA6800] hover:text-[#D95800] cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Paste Address</span>
                </button>
              </div>
              <input
                type="text"
                required
                value={destinationAddress}
                onChange={(e) => {
                  setDestinationAddress(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={selectedChannel.addressPlaceholder}
                className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26] focus:outline-none focus:ring-2 ${
                  destinationAddress.trim().length > 0 && !addressValidation.valid
                    ? 'ring-2 ring-rose-400/70 focus:ring-rose-400'
                    : 'focus:ring-[#FA6800]/30'
                }`}
              />
              {destinationAddress.trim().length > 0 && (
                <div
                  className={`flex items-start gap-1.5 text-[11px] font-medium ${
                    addressValidation.valid ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {addressValidation.valid ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Valid {selectedChannel.title} address for {selectedChannel.networkLabel}.
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{addressValidation.reason}</span>
                    </>
                  )}
                </div>
              )}

              {matchingSavedMethods.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {matchingSavedMethods.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectSavedMethod(m)}
                      className="text-[11px] px-2.5 py-1 rounded-full bg-white border border-slate-200 hover:border-[#FA6800] text-[#1A1D26] font-medium cursor-pointer"
                    >
                      Use saved: {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Amount to Withdraw */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label className="font-semibold text-[#6B7280]">Amount to Withdraw (USD)</label>
                <span className="font-mono text-[#6B7280]">Min {fmtUSD(minWth)}</span>
              </div>
              <div className="relative">
                <input
                  type="number"
                  min={minWth}
                  max={overview.availableBalanceUSD}
                  step="any"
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

            {/* Fee & Expected Amount Received Summary */}
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Selected Asset</span>
                <span className="font-semibold text-[#1A1D26]">{selectedChannel.title}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Network</span>
                <span className="font-semibold text-[#1A1D26]">{selectedChannel.networkLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">
                  Withdrawal Fee ({(feeRate * 100).toFixed(2)}%)
                </span>
                <span className="font-mono font-semibold text-[#1A1D26]">{fmtUSD(estFee)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-sm">
                <span className="text-[#1A1D26]">Expected Amount Received</span>
                <span className="font-mono text-emerald-700">{fmtUSD(estNet)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                Wallet Label (Optional)
              </label>
              <input
                type="text"
                value={beneficiaryLabel}
                onChange={(e) => setBeneficiaryLabel(e.target.value)}
                placeholder="e.g. Personal Hardware Wallet"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#6B7280] cursor-pointer">
              <input
                type="checkbox"
                checked={saveAsMethod}
                onChange={(e) => setSaveAsMethod(e.target.checked)}
                className="w-4 h-4 accent-[#FA6800]"
              />
              <span>Save this external wallet address</span>
            </label>

            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2 text-[11px] text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Verify your destination address matches{' '}
                <strong className="font-semibold">{selectedChannel.networkLabel}</strong>. Transfers
                sent to incompatible networks cannot be recovered.
              </span>
            </div>

            <button
              type="submit"
              disabled={
                !isVerified ||
                submitting ||
                overview.availableBalanceUSD < minWth ||
                !addressValidation.valid ||
                numericAmount < minWth
              }
              className="w-full min-h-[46px] py-3 rounded-xl bg-gradient-to-r from-[#D81B60] via-[#E53935] to-[#FA6800] hover:opacity-95 disabled:opacity-40 text-white font-bold text-xs cursor-pointer shadow-xs transition-opacity"
            >
              {!isVerified
                ? 'Verify Identity to Withdraw'
                : submitting
                ? 'Submitting Withdrawal...'
                : 'Confirm Withdrawal'}
            </button>

            <button
              type="button"
              onClick={handleBackToMethods}
              className="w-full min-h-[42px] py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#1A1D26] transition-colors cursor-pointer"
            >
              Choose Another Payment Method
            </button>
          </form>
        )}

        {/* Saved External Wallets */}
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
                      {m.currency} ({m.network}) · {m.destinationAddress}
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

      {/* Withdrawals History & Blockchain References */}
      <div className="lg:col-span-6 aeth-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-[#1A1D26]">Withdrawal Activity</h3>
            <p className="text-xs text-[#6B7280]">Transaction status and blockchain payout references</p>
          </div>
          <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-[#F3F2F8] text-[#1A1D26] font-bold">
            {withdrawals.length}
          </span>
        </div>

        {withdrawals.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">No withdrawals yet.</div>
        ) : (
          <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
            {withdrawals.map((w) => (
              <div
                key={w.id}
                className="p-4 rounded-2xl bg-[#F3F2F8] border border-slate-200/60 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-[#1A1D26]">
                      {w.referenceNumber || w.id.slice(0, 12)}
                    </span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-white text-[#1A1D26] font-semibold">
                      {w.currency} · {w.network}
                    </span>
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
                  To: {w.destinationAddress}
                </div>
                <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-[#6B7280]">
                  <span>
                    Fee {fmtUSD(w.feeUSD)} · Net Payout {fmtUSD(w.netAmountUSD)}
                  </span>
                  <span>{new Date(w.submittedAt).toLocaleString()}</span>
                </div>
                {w.blockchainTxRef && (
                  <div className="p-2 rounded-xl bg-white font-mono text-[11px] text-emerald-700 break-all">
                    Blockchain TX Ref: {w.blockchainTxRef}
                  </div>
                )}
                {w.rejectionReason && (
                  <div className="text-rose-600 font-medium">
                    Rejected &amp; Refunded: {w.rejectionReason}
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
