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
  ALL: 'All History',
  DEPOSIT_CONFIRMED: 'Deposits',
  WITHDRAWAL_LOCK: 'Withdrawals Requested',
  WITHDRAWAL_PROCESSED: 'Withdrawals Settled',
  WITHDRAWAL_REFUND: 'Withdrawal Refunds',
  INVESTMENT_COMMITTED: 'Invest Allocations',
  INVESTMENT_EARNINGS: 'Interest Earned',
  INVESTMENT_PRINCIPAL_RELEASE: 'Matured Principal',
  INVESTMENT_EARLY_EXIT: 'Early Exit',
  LOAN_DISBURSED: 'Loan Disbursed',
  LOAN_REPAYMENT: 'Loan Repayment',
  LOAN_COLLATERAL_LOCK: 'Collateral Locked',
  LOAN_COLLATERAL_RELEASE: 'Collateral Released',
  TRANSFER_OUT: 'Transfer Sent',
  TRANSFER_IN: 'Transfer Received',
  MINING_CLAIM: 'Mining Claim',
  REFERRAL_COMMISSION: 'Referral Commission',
  ADMIN_BALANCE_ADJUSTMENT: 'Balance Credit',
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
    <div className="aeth-card p-5 sm:p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#1A1D26]">History</h2>
          <p className="text-xs text-[#6B7280]">Account {customerId} statements</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 disabled:opacity-40 text-xs font-bold text-[#1A1D26] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative md:col-span-2">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference or description..."
            className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3F2F8] text-xs text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
        >
          {Object.entries(TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#6B7280]">No transactions found.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-100 text-[#6B7280]">
              <tr>
                <th className="py-3 px-2 text-left">Date</th>
                <th className="py-3 px-2 text-left">Type</th>
                <th className="py-3 px-2 text-left">Description</th>
                <th className="py-3 px-2 text-right">Amount</th>
                <th className="py-3 px-2 text-right">Balance</th>
                <th className="py-3 px-2 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((entry) => {
                const isPositive = entry.amountUSD >= 0;
                return (
                  <tr key={entry.id} className="hover:bg-[#F3F2F8]/60 transition-colors">
                    <td className="py-3 px-2 font-mono text-[11px] text-[#6B7280] whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-2 font-mono text-[11px] font-semibold text-[#1A1D26] whitespace-nowrap">
                      {TYPE_LABELS[entry.type] || entry.type}
                    </td>
                    <td className="py-3 px-2 text-[#1A1D26] max-w-xs truncate">
                      {entry.description}
                    </td>
                    <td
                      className={`py-3 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        isPositive ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {isPositive ? '+' : '-'}
                      {fmtUSD(entry.amountUSD)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-[#1A1D26] whitespace-nowrap">
                      {fmtUSD(entry.balanceAfterUSD)}
                    </td>
                    <td className="py-3 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry(entry)}
                        className="px-3 py-1 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                      >
                        <FileText className="w-3 h-3" />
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

      {selectedEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-500/25 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1A1D26]">Receipt</h3>
                <p className="text-[11px] font-mono text-[#FA6800]">Aethelgard Capital</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="p-2 rounded-full text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs font-mono text-[#1A1D26]">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Account</span>
                <span className="font-bold">{customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Account ID</span>
                <span className="font-bold">{customerId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Reference</span>
                <span>{selectedEntry.referenceId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Date</span>
                <span>{new Date(selectedEntry.timestamp).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Type</span>
                <span>{TYPE_LABELS[selectedEntry.type] || selectedEntry.type}</span>
              </div>
              <div className="p-3 rounded-2xl bg-[#F3F2F8] text-[#1A1D26] font-sans">
                {selectedEntry.description}
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-100 text-sm">
                <span className="font-bold">Amount</span>
                <span
                  className={`font-extrabold ${
                    selectedEntry.amountUSD >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {selectedEntry.amountUSD >= 0 ? '+' : '-'}
                  {fmtUSD(selectedEntry.amountUSD)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Balance After</span>
                <span className="font-bold">{fmtUSD(selectedEntry.balanceAfterUSD)}</span>
              </div>
            </div>
            <div className="flex gap-2 pt-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 min-h-[44px] rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="flex-1 min-h-[44px] rounded-2xl bg-[#F3F2F8] text-[#1A1D26] text-xs font-bold cursor-pointer"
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
