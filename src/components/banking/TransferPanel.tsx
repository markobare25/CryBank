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
          className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Internal Ledger Transfer</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Instant zero-fee settlement to another Aethelgard account
              </p>
            </div>
            <Send className="w-4 h-4 text-amber-500" />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Available Transfer Balance</span>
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

          {/* Recipient Lookup */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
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
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                disabled={lookingUp}
                onClick={handleLookup}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{lookingUp ? 'Checking...' : 'Verify'}</span>
              </button>
            </div>
          </div>

          {recipient && (
            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Recipient Verified</span>
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {recipient.customerId}
                </span>
              </div>
              <div className="text-slate-700 dark:text-slate-200 font-semibold">{recipient.displayName}</div>
              <div className="text-[11px] font-mono text-slate-500">{recipient.email}</div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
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
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Reference Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Invoice / settlement memo"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>

          {!confirmStep ? (
            <button
              type="submit"
              disabled={!recipient || amount <= 0}
              className="w-full min-h-[44px] py-3 rounded-xl bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 disabled:opacity-40 text-white dark:text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer"
            >
              Review Transfer
            </button>
          ) : (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-3 text-xs">
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-amber-500" />
                <span>Confirm Immediate Ledger Settlement</span>
              </div>
              <div className="font-mono space-y-1 text-slate-700 dark:text-slate-200">
                <div>To: {recipient?.displayName} ({recipient?.customerId})</div>
                <div>Debit Amount: <strong>{fmtUSD(amount)}</strong> (Fee: $0.00)</div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmStep(false)}
                  className="flex-1 min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSendTransfer}
                  className="flex-1 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  {submitting ? 'Sending...' : 'Confirm & Send'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* Transfer History */}
      <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Transfer History</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sent and received internal account transfers
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400">{transfers.length} records</span>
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
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        isOut
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {isOut ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownLeft className="w-4 h-4" />}
                    </div>
                    <div className="space-y-0.5 text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {isOut
                          ? `Sent to ${trf.recipientName} (${trf.recipientCustomerId})`
                          : `Received from ${trf.senderName} (${trf.senderCustomerId})`}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {trf.referenceNumber} · {new Date(trf.createdAt).toLocaleString()}
                      </div>
                      {trf.note && <div className="text-slate-500 dark:text-slate-400">Note: {trf.note}</div>}
                    </div>
                  </div>
                  <div className="text-left sm:text-right font-mono">
                    <div
                      className={`text-sm font-extrabold ${
                        isOut ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {isOut ? '-' : '+'}
                      {fmtUSD(trf.amountUSD)}
                    </div>
                    <div className="text-[10px] text-slate-400">{trf.status}</div>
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
