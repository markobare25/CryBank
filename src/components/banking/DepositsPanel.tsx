import React, { useState, useEffect } from 'react';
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
  Copy,
  Check,
  AlertTriangle,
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
  onNotify,
  collateralPrefill,
  onClearCollateralPrefill,
  onReturnToBorrow,
}) => {
  const [selectedChannel, setSelectedChannel] = useState<CryptoChannelConfig | null>(null);
  const [copied, setCopied] = useState(false);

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
  }, [collateralPrefill]);

  const verifiedWallet = selectedChannel
    ? resolveWalletForChannel(selectedChannel, wallets)
    : undefined;

  const minDeposit = Math.max(
    settings.minDepositUSD || 100,
    verifiedWallet?.minDepositUSD || 100
  );

  const handleSelectChannel = (channel: CryptoChannelConfig) => {
    setSelectedChannel(channel);
    setCopied(false);
  };

  const handleBackToMethods = () => {
    setSelectedChannel(null);
    setCopied(false);
  };

  const handleCopy = (val: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopied(true);
    onNotify('Deposit address copied to clipboard.');
    setTimeout(() => setCopied(false), 1800);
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
                </strong>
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
              </div>

              <CryptoCurrencyCardList
                channels={CRYPTO_NETWORK_CHANNELS}
                onSelect={handleSelectChannel}
                getSubtitle={(ch) => ch.networkLabel}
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
                  <span>Back</span>
                </button>
              </div>

              {/* Cryptocurrency Name */}
              <div className="flex items-center gap-3">
                <CryptoAssetLogo channelId={selectedChannel.id} />
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-[#1A1D26] truncate">
                    {selectedChannel.title}
                  </h2>
                </div>
              </div>

              {verifiedWallet ? (
                <div className="space-y-4">
                  {/* Deposit Wallet Address + Copy Wallet Button */}
                  <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                      Deposit Wallet Address
                    </div>
                    <div className="font-mono text-xs sm:text-[13px] text-[#1A1D26] break-all leading-relaxed select-all">
                      {verifiedWallet.address}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(verifiedWallet.address)}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copied ? 'Wallet Copied' : 'Copy Wallet'}</span>
                    </button>
                  </div>

                  {/* Minimum Deposit Amount */}
                  <div className="flex items-center justify-between rounded-xl bg-[#F3F2F8] px-4 py-3 text-xs">
                    <span className="font-medium text-[#6B7280]">Minimum Deposit</span>
                    <span className="font-mono font-bold text-[#1A1D26] tabular-nums">
                      {fmtUSD(minDeposit)}
                    </span>
                  </div>

                  {/* Network Warning / Alert */}
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Please ensure you send via the correct network (
                      <strong className="font-semibold">{selectedChannel.warningNetworkName}</strong>
                      ) to avoid losing funds. Transactions on incorrect networks cannot be
                      recovered.
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2 text-xs text-amber-900">
                  <div className="flex items-center gap-2 font-bold">
                    <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Wallet Unavailable</span>
                  </div>
                  <p className="leading-relaxed">
                    No active deposit wallet is currently configured for{' '}
                    <strong>{selectedChannel.title}</strong>.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Deposit History & Verification Status */}
        <div className="lg:col-span-6 aeth-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-[#1A1D26]">Deposit Activity</h3>
              <p className="text-xs text-[#6B7280]">Recorded deposits and verification status</p>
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
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
