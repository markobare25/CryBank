import React, { useState, useMemo } from 'react';
import type {
  BalanceHistoryPoint,
  InvestmentPerformancePoint,
  MonthlyActivityPoint,
  LedgerEntry,
  Investment,
} from '../../types/index.ts';

const fmtUSD = (v: number) =>
  `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function deriveMonthlyFromLedger(ledger: LedgerEntry[]): MonthlyActivityPoint[] {
  const map = new Map<string, MonthlyActivityPoint>();
  const sorted = [...ledger].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  for (const item of sorted) {
    const dt = new Date(item.timestamp);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const existing = map.get(key) || {
      month: dt.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
      depositsUSD: 0,
      withdrawalsUSD: 0,
      earningsUSD: 0,
      transfersNetUSD: 0,
    };
    if (item.type === 'DEPOSIT_CONFIRMED' || item.type === 'LOAN_DISBURSED') {
      existing.depositsUSD += Math.abs(item.amountUSD);
    } else if (item.type === 'WITHDRAWAL_PROCESSED' || item.type === 'WITHDRAWAL_LOCK') {
      existing.withdrawalsUSD += Math.abs(item.amountUSD);
    } else if (item.type === 'INVESTMENT_EARNINGS') {
      existing.earningsUSD += Math.max(0, item.amountUSD);
    } else if (item.type === 'TRANSFER_IN' || item.type === 'TRANSFER_OUT') {
      existing.transfersNetUSD += item.amountUSD;
    }
    map.set(key, existing);
  }
  return Array.from(map.values()).slice(-6);
}

function deriveBalanceHistoryFromLedger(ledger: LedgerEntry[]): BalanceHistoryPoint[] {
  const sorted = [...ledger].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  let activeInvested = 0;
  return sorted.slice(-14).map((entry) => {
    if (entry.type === 'INVESTMENT_COMMITTED') activeInvested += Math.abs(entry.amountUSD);
    if (entry.type === 'INVESTMENT_PRINCIPAL_RELEASE' || entry.type === 'INVESTMENT_EARLY_EXIT') {
      activeInvested = Math.max(0, activeInvested - Math.abs(entry.amountUSD));
    }
    return {
      date: new Date(entry.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      availableBalanceUSD: Math.max(0, entry.balanceAfterUSD),
      totalBalanceUSD: Math.max(0, entry.balanceAfterUSD + activeInvested),
    };
  });
}

function deriveInvPerfFromData(
  investments: Investment[],
  ledger: LedgerEntry[]
): InvestmentPerformancePoint[] {
  const points: InvestmentPerformancePoint[] = [];
  const totalInv = investments
    .filter((i) => i.status === 'ACTIVE')
    .reduce((sum, i) => sum + i.principalAmountUSD, 0);
  const earningsLedger = [...ledger]
    .filter((l) => l.type === 'INVESTMENT_EARNINGS')
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  let cum = 0;
  for (const item of earningsLedger.slice(-10)) {
    cum += item.amountUSD;
    points.push({
      date: new Date(item.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      investedUSD: totalInv,
      cumulativeEarningsUSD: Math.round(cum * 100) / 100,
    });
  }
  if (points.length === 0 && investments.length > 0) {
    for (const inv of investments.slice(0, 6)) {
      points.push({
        date: new Date(inv.startDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        investedUSD: inv.principalAmountUSD,
        cumulativeEarningsUSD: inv.accumulatedEarningsUSD,
      });
    }
  }
  return points;
}

interface ChartsProps {
  balanceHistory?: BalanceHistoryPoint[];
  monthlyActivity?: MonthlyActivityPoint[];
  investmentPerformance?: InvestmentPerformancePoint[];
  ledger: LedgerEntry[];
  investments: Investment[];
  currentAvailableUSD: number;
  currentTotalUSD: number;
}

export const AccountBalanceChart: React.FC<{
  points: BalanceHistoryPoint[];
  currentAvailableUSD: number;
  currentTotalUSD: number;
}> = ({ points, currentAvailableUSD, currentTotalUSD }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const series = useMemo(() => {
    if (points.length >= 2) return points;
    if (points.length === 1) {
      return [
        { date: 'Opening', availableBalanceUSD: 0, totalBalanceUSD: 0 },
        points[0],
      ];
    }
    return [
      { date: 'Opening', availableBalanceUSD: currentAvailableUSD, totalBalanceUSD: currentTotalUSD },
      { date: 'Current', availableBalanceUSD: currentAvailableUSD, totalBalanceUSD: currentTotalUSD },
    ];
  }, [points, currentAvailableUSD, currentTotalUSD]);

  const width = 560;
  const height = 180;
  const padL = 14;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVal = Math.max(100, ...series.map((s) => Math.max(s.totalBalanceUSD, s.availableBalanceUSD)));
  const xFor = (idx: number) =>
    series.length === 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
  const yFor = (val: number) => padT + innerH - (val / maxVal) * innerH;

  const totalPath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.totalBalanceUSD).toFixed(1)}`)
    .join(' ');
  const totalArea = `${totalPath} L ${xFor(series.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const availPath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.availableBalanceUSD).toFixed(1)}`)
    .join(' ');

  const activePoint = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#6B7280] font-medium">
            <span className="w-2.5 h-0.5 bg-[#FA6800] inline-block" /> Total
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#6B7280] font-medium">
            <span className="w-2.5 h-0.5 bg-[#D81B60] inline-block" /> Available
          </span>
        </div>
        {activePoint && (
          <div className="font-mono text-[11px] tabular-nums text-[#1A1D26]">
            <span className="text-[#6B7280] mr-2">{activePoint.date}:</span>
            <span className="font-bold text-[#FA6800] mr-2">
              {fmtUSD(activePoint.totalBalanceUSD)}
            </span>
            <span className="text-[#6B7280]">
              (Avail {fmtUSD(activePoint.availableBalanceUSD)})
            </span>
          </div>
        )}
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id="totalBalGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FA6800" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FA6800" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padT + innerH * (1 - ratio);
          return (
            <line
              key={ratio}
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="#ECEAF4"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          );
        })}

        <path d={totalArea} fill="url(#totalBalGrad)" />
        <path d={totalPath} fill="none" stroke="#FA6800" strokeWidth="2.5" strokeLinejoin="round" />
        <path
          d={availPath}
          fill="none"
          stroke="#D81B60"
          strokeWidth="2"
          strokeDasharray="4 3"
        />

        {series.map((pt, idx) => {
          const cx = xFor(idx);
          const cy = yFor(pt.totalBalanceUSD);
          return (
            <g key={`${pt.date}-${idx}`}>
              <circle
                cx={cx}
                cy={cy}
                r={hoverIdx === idx ? 5 : 3}
                fill="#FA6800"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <rect
                x={cx - 16}
                y={padT}
                width={32}
                height={innerH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
              />
              {(idx === 0 || idx === series.length - 1 || idx === Math.floor(series.length / 2)) && (
                <text
                  x={cx}
                  y={height - 6}
                  textAnchor={idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'}
                  className="fill-[#6B7280] text-[10px] font-mono"
                >
                  {pt.date}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const MonthlyActivityChart: React.FC<{ data: MonthlyActivityPoint[] }> = ({ data }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] bg-[#F3F2F8] rounded-2xl">
        No monthly activity yet.
      </div>
    );
  }

  const maxVal = Math.max(
    100,
    ...data.map((d) => Math.max(d.depositsUSD, d.withdrawalsUSD, d.earningsUSD))
  );

  const active = hoverIdx !== null ? data[hoverIdx] : data[data.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-[#6B7280]">
            <span className="w-2.5 h-2.5 bg-[#FA6800] rounded-xs inline-block" /> Inflows
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#6B7280]">
            <span className="w-2.5 h-2.5 bg-[#D81B60] rounded-xs inline-block" /> Yield
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#6B7280]">
            <span className="w-2.5 h-2.5 bg-rose-400 rounded-xs inline-block" /> Outflows
          </span>
        </div>
        {active && (
          <div className="font-mono text-[11px] tabular-nums text-[#1A1D26]">
            <span className="font-bold mr-1.5">{active.month}:</span>
            <span className="text-emerald-600 mr-2">+{fmtUSD(active.depositsUSD)}</span>
            <span className="text-[#FA6800] mr-2">+{fmtUSD(active.earningsUSD)}</span>
            <span className="text-rose-600">-{fmtUSD(active.withdrawalsUSD)}</span>
          </div>
        )}
      </div>

      <div className="h-40 flex items-end justify-between gap-2 pt-3 pb-1 px-2 border-b border-slate-100">
        {data.map((pt, idx) => {
          const depH = Math.max(4, Math.round((pt.depositsUSD / maxVal) * 120));
          const earnH = Math.max(pt.earningsUSD > 0 ? 4 : 0, Math.round((pt.earningsUSD / maxVal) * 120));
          const wthH = Math.max(pt.withdrawalsUSD > 0 ? 4 : 0, Math.round((pt.withdrawalsUSD / maxVal) * 120));
          return (
            <div
              key={`${pt.month}-${idx}`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="flex-1 flex flex-col items-center gap-1.5 cursor-pointer group"
            >
              <div className="w-full flex items-end justify-center gap-1 h-[125px]">
                <div
                  style={{ height: `${depH}px` }}
                  className="w-2.5 sm:w-3.5 rounded-t-sm bg-[#FA6800] group-hover:opacity-80 transition-all"
                  title={`Inflows: ${fmtUSD(pt.depositsUSD)}`}
                />
                <div
                  style={{ height: `${earnH}px` }}
                  className="w-2.5 sm:w-3.5 rounded-t-sm bg-[#D81B60] group-hover:opacity-80 transition-all"
                  title={`Yield: ${fmtUSD(pt.earningsUSD)}`}
                />
                <div
                  style={{ height: `${wthH}px` }}
                  className="w-2.5 sm:w-3.5 rounded-t-sm bg-rose-400 group-hover:opacity-80 transition-all"
                  title={`Outflows: ${fmtUSD(pt.withdrawalsUSD)}`}
                />
              </div>
              <span className="text-[10px] font-mono text-[#6B7280]">{pt.month}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const InvestmentEarningsChart: React.FC<{
  points: InvestmentPerformancePoint[];
  totalEarningsUSD: number;
  activeInvestedUSD: number;
}> = ({ points, totalEarningsUSD, activeInvestedUSD }) => {
  if (points.length === 0) {
    return (
      <div className="h-36 flex flex-col items-center justify-center text-center text-xs text-[#6B7280] bg-[#F3F2F8] rounded-2xl p-4">
        <p className="font-semibold text-[#1A1D26]">No interest payouts yet</p>
        <p className="text-[11px] mt-1">Credited returns appear here after cycle settlement.</p>
      </div>
    );
  }

  const maxEarn = Math.max(10, ...points.map((p) => p.cumulativeEarningsUSD));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[#6B7280]">
          Active: <strong className="font-mono text-[#1A1D26]">{fmtUSD(activeInvestedUSD)}</strong>
        </span>
        <span className="text-emerald-600 font-mono font-bold">
          Earned: +{fmtUSD(totalEarningsUSD)}
        </span>
      </div>
      <div className="h-32 flex items-end gap-1.5 pt-2 border-b border-slate-100 px-1">
        {points.map((pt, idx) => {
          const h = Math.max(8, Math.round((pt.cumulativeEarningsUSD / maxEarn) * 95));
          return (
            <div key={`${pt.date}-${idx}`} className="flex-1 flex flex-col items-center gap-1 min-w-0">
              <div
                style={{ height: `${h}px` }}
                className="w-full max-w-[34px] rounded-t-md bg-gradient-to-t from-[#FA6800] to-[#D81B60] transition-all"
                title={`${pt.date}: +${fmtUSD(pt.cumulativeEarningsUSD)}`}
              />
              <span className="text-[10px] font-mono text-[#6B7280] truncate max-w-full">{pt.date}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const FinancialOverviewCharts: React.FC<ChartsProps> = ({
  balanceHistory,
  monthlyActivity,
  investmentPerformance,
  ledger,
  investments,
  currentAvailableUSD,
  currentTotalUSD,
}) => {
  const resolvedMonthly = useMemo(
    () => (monthlyActivity && monthlyActivity.length > 0 ? monthlyActivity : deriveMonthlyFromLedger(ledger)),
    [monthlyActivity, ledger]
  );

  const resolvedBalance = useMemo(
    () => (balanceHistory && balanceHistory.length > 0 ? balanceHistory : deriveBalanceHistoryFromLedger(ledger)),
    [balanceHistory, ledger]
  );

  const resolvedPerf = useMemo(
    () =>
      investmentPerformance && investmentPerformance.length > 0
        ? investmentPerformance
        : deriveInvPerfFromData(investments, ledger),
    [investmentPerformance, investments, ledger]
  );

  const totalEarned = investments.reduce((s, i) => s + (i.accumulatedEarningsUSD || 0), 0);
  const activeInv = investments
    .filter((i) => i.status === 'ACTIVE')
    .reduce((s, i) => s + i.principalAmountUSD, 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="aeth-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1A1D26]">Balance History</h3>
          <span className="text-[11px] font-mono text-[#6B7280]">USD</span>
        </div>
        <AccountBalanceChart
          points={resolvedBalance}
          currentAvailableUSD={currentAvailableUSD}
          currentTotalUSD={currentTotalUSD}
        />
      </div>

      <div className="aeth-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1A1D26]">Monthly Activity</h3>
          <span className="text-[11px] font-mono text-[#6B7280]">6 Months</span>
        </div>
        <MonthlyActivityChart data={resolvedMonthly} />
      </div>

      <div className="lg:col-span-2 aeth-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1A1D26]">Investment Yield</h3>
          <span className="text-[11px] font-mono text-[#FA6800] font-semibold">Ledger</span>
        </div>
        <InvestmentEarningsChart
          points={resolvedPerf}
          totalEarningsUSD={totalEarned}
          activeInvestedUSD={activeInv}
        />
      </div>
    </div>
  );
};
