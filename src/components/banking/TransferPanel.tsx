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
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `trf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLookup = async () => {
    setError(null);
    setRecipient(null);
    setConfirmStep(false);
    const clean = identifier.trim();
    if (!clean) {
      setError('Enter a recipient Account ID (e.g. CLT-8922) or email address.');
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
      setError('Please verify the recipient account first.');
      return;
    }
    if (amount <= 0) {
      setError('Enter a transfer amount greater than $0.00 USD.');
      return;
    }
    if (amount > overview.availableBalanceUSD) {
      setError(`Insufficient available balance (${fmtUSD(overview.availableBalanceUSD)}).`);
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
      setError(err.message || 'Transfer could not be completed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5">
        <form
          onSubmit={handlePrepareConfirm}
          className="p-5 sm:p-6 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#0F2544]">Internal Ledger Transfer</h2>
              <p className="text-xs text-slate-600">
                Instant zero-fee settlement to another Aethelgard account
              </p>
            </div>
            <Send className="w-4 h-4 text-[#9A6B16]" />
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9] flex items-center justify-between text-xs">
            <span className="text-slate-600">Available Transfer Balance</span>
            <span className="font-mono font-extrabold text-emerald-700">
              {fmtUSD(overview.availableBalanceUSD)}
            </span>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Recipient Lookup */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Recipient Account ID or Email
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
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
              />
              <button
                type="button"
                disabled={lookingUp}
                onClick={handleLookup}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 hover:bg-slate-50 bg-white text-xs font-bold text-[#0F2544] flex items-center gap-1.5 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{lookingUp ? 'Checking...' : 'Verify'}</span>
              </button>
            </div>
          </div>

          {recipient && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Recipient Verified</span>
                </span>
                <span className="font-mono font-bold text-emerald-700">
                  {recipient.customerId}
                </span>
              </div>
              <div className="text-[#0F2544] font-semibold">{recipient.displayName}</div>
              <div className="text-[11px] font-mono text-slate-600">{recipient.email}</div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Amount (USD)
            </label>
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
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm font-bold text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Reference Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Invoice / settlement memo"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#0F2544] focus:outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          {!confirmStep ? (
            <button
              type="submit"
              disabled={!recipient || amount <= 0}
              className="w-full min-h-[44px] py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white font-bold text-xs uppercase tracking-wider cursor-pointer"
            >
              Review Transfer
            </button>
          ) : (
            <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9] space-y-3 text-xs">
              <div className="font-bold text-[#0F2544] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#9A6B16]" />
                <span>Confirm Immediate Ledger Settlement</span>
              </div>
              <div className="font-mono space-y-1 text-slate-700">
                <div>To: {recipient?.displayName} ({recipient?.customerId})</div>
                <div>Debit Amount: <strong className="text-[#0F2544]">{fmtUSD(amount)}</strong> (Fee: $0.00)</div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmStep(false)}
                  className="flex-1 min-h-[40px] rounded-xl border border-slate-300 bg-white text-[#0F2544] text-xs font-bold cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSendTransfer}
                  className="flex-1 min-h-[40px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                >
                  {submitting ? 'Sending...' : 'Confirm & Send'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* Transfer History */}
      <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl border border-slate-200 bg-white space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0F2544]">Transfer History</h3>
            <p className="text-xs text-slate-600">
              Sent and received internal account transfers
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500">{transfers.length} records</span>
        </div>

        {transfers.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">No internal transfers recorded yet.</div>
        ) : (
          <div className="space-y-2.5">
            {transfers.map((trf) => {
              const isOut = trf.senderCustomerId === user.customerId;
              return (
                <div
                  key={trf.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        isOut
                          ? 'bg-rose-50 text-rose-600 border border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      {isOut ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownLeft className="w-4 h-4" />}
                    </div>
                    <div className="space-y-0.5 text-xs">
                      <div className="font-bold text-[#0F2544]">
                        {isOut
                          ? `Sent to ${trf.recipientName} (${trf.recipientCustomerId})`
                          : `Received from ${trf.senderName} (${trf.senderCustomerId})`}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {trf.referenceNumber} · {new Date(trf.createdAt).toLocaleString()}
                      </div>
                      {trf.note && <div className="text-slate-600">Note: {trf.note}</div>}
                    </div>
                  </div>
                  <div className="text-left sm:text-right font-mono">
                    <div
                      className={`text-sm font-extrabold ${
                        isOut ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {isOut ? '-' : '+'}
                      {fmtUSD(trf.amountUSD)}
                    </div>
                    <div className="text-[10px] text-slate-500">{trf.status}</div>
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
