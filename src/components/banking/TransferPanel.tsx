import React, { useState } from 'react';
import { api } from '../../lib/api.ts';
import type {
  InternalTransfer,
  TransferRecipientPreview,
  ClientFinancialOverview,
  User,
} from '../../types/index.ts';
import {
  Send,
  Search,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldCheck,
} from 'lucide-react';

interface TransferPanelProps {
  user: User;
  overview: ClientFinancialOverview;
  transfers: InternalTransfer[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const TransferPanel: React.FC<TransferPanelProps> = ({
  user,
  overview,
  transfers,
  onRefresh,
  onNotify,
}) => {
  const [identifier, setIdentifier] = useState('');
  const [recipient, setRecipient] = useState<TransferRecipientPreview | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(
    () => `trf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLookup = async () => {
    setError(null);
    setRecipient(null);
    setConfirmStep(false);
    const clean = identifier.trim();
    if (!clean) {
      setError('Enter an Account ID or email.');
      return;
    }
    setLookingUp(true);
    try {
      const res = await api.lookupTransferRecipient(clean);
      setRecipient(res.recipient);
    } catch (err: any) {
      setError(err.message || 'Recipient verification failed.');
    } finally {
      setLookingUp(false);
    }
  };

  const amount = parseFloat(amountStr) || 0;

  const handlePrepareConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!recipient) {
      setError('Verify the recipient first.');
      return;
    }
    if (amount <= 0) {
      setError('Enter an amount greater than $0.00.');
      return;
    }
    if (amount > overview.availableBalanceUSD) {
      setError(`Insufficient balance (${fmtUSD(overview.availableBalanceUSD)}).`);
      return;
    }
    setConfirmStep(true);
  };

  const handleSendTransfer = async () => {
    if (!recipient) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.executeTransfer({
        recipientIdentifier: recipient.customerId || identifier.trim(),
        amountUSD: amount,
        note: note.trim(),
        idempotencyKey,
      });
      setConfirmStep(false);
      setRecipient(null);
      setIdentifier('');
      setAmountStr('');
      setNote('');
      setIdempotencyKey(`trf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      await onRefresh();
      onNotify(res.message);
    } catch (err: any) {
      setError(err.message || 'Transfer failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5">
        <form onSubmit={handlePrepareConfirm} className="aeth-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-[#1A1D26]">Transfer</h2>
              <p className="text-xs text-[#6B7280]">Instant zero-fee account transfer</p>
            </div>
            <div className="w-9 h-9 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center">
              <Send className="w-4 h-4" />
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

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#6B7280]">
              Recipient ID or Email
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  setRecipient(null);
                  setConfirmStep(false);
                }}
                placeholder="e.g. CLT-8922 or email"
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs font-mono text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
              />
              <button
                type="button"
                disabled={lookingUp}
                onClick={handleLookup}
                className="min-h-[44px] px-4 rounded-xl bg-[#FDECE0] hover:bg-[#FADBC5] text-xs font-bold text-[#1A1D26] flex items-center gap-1.5 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{lookingUp ? '...' : 'Verify'}</span>
              </button>
            </div>
          </div>

          {recipient && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Verified</span>
                </span>
                <span className="font-mono font-bold text-emerald-700">{recipient.customerId}</span>
              </div>
              <div className="text-[#1A1D26] font-semibold">{recipient.displayName}</div>
              <div className="text-[11px] font-mono text-[#6B7280]">{recipient.email}</div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1">Amount (USD)</label>
            <input
              type="number"
              min="1"
              step="0.01"
              max={overview.availableBalanceUSD}
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value);
                setConfirmStep(false);
              }}
              placeholder="250.00"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-sm font-bold text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1">Note (Optional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional memo"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
            />
          </div>

          {!confirmStep ? (
            <button
              type="submit"
              disabled={!recipient || amount <= 0}
              className="w-full min-h-[46px] py-3 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-40 text-white font-bold text-xs cursor-pointer shadow-xs"
            >
              Review Transfer
            </button>
          ) : (
            <div className="p-4 rounded-2xl bg-[#FFF0E5] space-y-3 text-xs">
              <div className="font-bold text-[#1A1D26] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#FA6800]" />
                <span>Confirm Transfer</span>
              </div>
              <div className="font-mono space-y-1 text-[#6B7280]">
                <div>
                  To: {recipient?.displayName} ({recipient?.customerId})
                </div>
                <div>
                  Amount: <strong className="text-[#1A1D26]">{fmtUSD(amount)}</strong> (Fee: $0.00)
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmStep(false)}
                  className="flex-1 min-h-[40px] rounded-xl bg-white text-[#1A1D26] text-xs font-bold cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSendTransfer}
                  className="flex-1 min-h-[40px] rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold cursor-pointer"
                >
                  {submitting ? 'Sending...' : 'Confirm'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      <div className="lg:col-span-7 aeth-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#1A1D26]">Transfers</h3>
            <p className="text-xs text-[#6B7280]">Sent and received activity</p>
          </div>
          <span className="font-mono text-xs text-[#6B7280]">{transfers.length}</span>
        </div>

        {transfers.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">No transfers yet.</div>
        ) : (
          <div className="space-y-2.5">
            {transfers.map((trf) => {
              const isOut = trf.senderCustomerId === user.customerId;
              return (
                <div
                  key={trf.id}
                  className="p-4 rounded-2xl bg-[#F3F2F8] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                        isOut ? 'bg-rose-100 text-rose-600' : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {isOut ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownLeft className="w-4 h-4" />}
                    </div>
                    <div className="space-y-0.5 text-xs">
                      <div className="font-bold text-[#1A1D26]">
                        {isOut
                          ? `To ${trf.recipientName} (${trf.recipientCustomerId})`
                          : `From ${trf.senderName} (${trf.senderCustomerId})`}
                      </div>
                      <div className="font-mono text-[11px] text-[#6B7280]">
                        {trf.referenceNumber} · {new Date(trf.createdAt).toLocaleString()}
                      </div>
                      {trf.note && <div className="text-[#6B7280]">Note: {trf.note}</div>}
                    </div>
                  </div>
                  <div className="text-left sm:text-right font-mono">
                    <div
                      className={`text-sm font-extrabold tabular-nums ${
                        isOut ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {isOut ? '-' : '+'}
                      {fmtUSD(trf.amountUSD)}
                    </div>
                    <div className="text-[10px] text-[#6B7280]">{trf.status}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
