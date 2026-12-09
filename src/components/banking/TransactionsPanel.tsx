import React, { useState, useMemo } from 'react';
import type { LedgerEntry, LedgerTransactionType } from '../../types/index.ts';
import { Download, Search, Printer, X, FileText } from 'lucide-react';

interface TransactionsPanelProps {
  ledger: LedgerEntry[];
  customerName: string;
  customerId: string;
}

const fmtUSD = (v: number) =>
  `$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const TYPE_LABELS: Record<string, string> = {
  ALL: 'All Activity',
  DEPOSIT_CONFIRMED: 'Deposits',
  WITHDRAWAL_LOCK: 'Withdrawals Requested',
  WITHDRAWAL_PROCESSED: 'Withdrawals Settled',
  WITHDRAWAL_REFUND: 'Withdrawal Refunds',
  INVESTMENT_COMMITTED: 'Investment Allocations',
  INVESTMENT_EARNINGS: 'Interest Earnings',
  INVESTMENT_PRINCIPAL_RELEASE: 'Matured Principal Release',
  INVESTMENT_EARLY_EXIT: 'Early Exit Release',
  LOAN_DISBURSED: 'Loan Disbursements',
  LOAN_REPAYMENT: 'Loan Repayments',
  TRANSFER_OUT: 'Transfers Sent',
  TRANSFER_IN: 'Transfers Received',
  MINING_CLAIM: 'Mining Claims',
  FEE_CHARGED: 'Fees',
};

export const TransactionsPanel: React.FC<TransactionsPanelProps> = ({
  ledger,
  customerName,
  customerId,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [selectedEntry, setSelectedEntry] = useState<LedgerEntry | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.filter((entry) => {
      const matchType = typeFilter === 'ALL' ? true : entry.type === (typeFilter as LedgerTransactionType);
      const matchSearch =
        !q ||
        entry.description.toLowerCase().includes(q) ||
        entry.referenceId.toLowerCase().includes(q) ||
        entry.type.toLowerCase().includes(q);
      return matchType && matchSearch;
    });
  }, [ledger, search, typeFilter]);

  const handleExportCsv = () => {
    const header = ['Timestamp', 'Reference', 'Type', 'Description', 'AmountUSD', 'BalanceAfterUSD'];
    const rows = filtered.map((e) => [
      new Date(e.timestamp).toISOString(),
      e.referenceId,
      e.type,
      `"${e.description.replace(/"/g, '""')}"`,
      e.amountUSD.toFixed(2),
      e.balanceAfterUSD.toFixed(2),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aethelgard-statement-${customerId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Consolidated Ledger &amp; Statements
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Double-entry financial records for account {customerId}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 disabled:opacity-40 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Statement</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative md:col-span-2">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by reference ID, description, or type..."
            className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
        >
          {Object.entries(TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400">No matching ledger transactions.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-2 text-left">Date</th>
                <th className="py-3 px-2 text-left">Type</th>
                <th className="py-3 px-2 text-left">Description</th>
                <th className="py-3 px-2 text-right">Amount</th>
                <th className="py-3 px-2 text-right">Balance After</th>
                <th className="py-3 px-2 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((entry) => {
                const isPositive = entry.amountUSD >= 0;
                return (
                  <tr
                    key={entry.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-2 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {TYPE_LABELS[entry.type] || entry.type}
                    </td>
                    <td className="py-3 px-2 text-slate-800 dark:text-slate-200 max-w-xs truncate">
                      {entry.description}
                    </td>
                    <td
                      className={`py-3 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isPositive ? '+' : '-'}
                      {fmtUSD(entry.amountUSD)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {fmtUSD(entry.balanceAfterUSD)}
                    </td>
                    <td className="py-3 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry(entry)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 text-[11px] cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Printable Receipt Detail Modal */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Ledger Transaction Receipt</h3>
                <p className="text-[11px] font-mono text-slate-400">Aethelgard Capital Clearing</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-400">Account Holder</span>
                <span className="font-bold text-slate-900 dark:text-white">{customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Account ID</span>
                <span className="font-bold text-slate-900 dark:text-white">{customerId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Entry ID</span>
                <span>{selectedEntry.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Reference</span>
                <span>{selectedEntry.referenceId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Timestamp</span>
                <span>{new Date(selectedEntry.timestamp).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Category</span>
                <span>{TYPE_LABELS[selectedEntry.type] || selectedEntry.type}</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-sans">
                {selectedEntry.description}
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-sm">
                <span className="font-bold">Net Impact</span>
                <span
                  className={`font-extrabold ${
                    selectedEntry.amountUSD >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {selectedEntry.amountUSD >= 0 ? '+' : '-'}
                  {fmtUSD(selectedEntry.amountUSD)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Available Balance After</span>
                <span className="font-bold">{fmtUSD(selectedEntry.balanceAfterUSD)}</span>
              </div>
            </div>
            <div className="flex gap-2 pt-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Receipt</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
