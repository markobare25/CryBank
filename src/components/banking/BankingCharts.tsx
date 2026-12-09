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
  const height = 190;
  const padL = 14;
  const padR = 14;
  const padT = 18;
  const padB = 28;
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
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
            <span className="w-2.5 h-0.5 bg-amber-500 inline-block" /> Total Balance
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
            <span className="w-2.5 h-0.5 bg-slate-900 dark:bg-sky-400 inline-block" /> Available Cash
          </span>
        </div>
        {activePoint && (
          <div className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
            <span className="text-slate-400 mr-2">{activePoint.date}:</span>
            <span className="font-bold text-amber-600 dark:text-amber-400 mr-2">
              {fmtUSD(activePoint.totalBalanceUSD)}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              (Avail {fmtUSD(activePoint.availableBalanceUSD)})
            </span>
          </div>
        )}
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-48 overflow-visible">
        <defs>
          <linearGradient id="totalBalGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d97706" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#d97706" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padT + innerH * (1 - ratio);
          return (
            <g key={ratio}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            </g>
          );
        })}

        <path d={totalArea} fill="url(#totalBalGrad)" />
        <path d={totalPath} fill="none" stroke="#d97706" strokeWidth="2.5" strokeLinejoin="round" />
        <path
          d={availPath}
          fill="none"
          stroke="currentColor"
          className="text-slate-900 dark:text-sky-400"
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
                fill="#d97706"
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
                  className="fill-slate-400 text-[10px] font-mono"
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
      <div className="h-48 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
        No monthly cash-flow entries recorded yet.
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
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 bg-slate-900 dark:bg-sky-500 rounded-xs inline-block" /> Inflows
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 bg-amber-500 rounded-xs inline-block" /> Interest
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 bg-rose-500 rounded-xs inline-block" /> Outflows
          </span>
        </div>
        {active && (
          <div className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
            <span className="font-bold mr-1.5">{active.month}:</span>
            <span className="text-emerald-600 dark:text-emerald-400 mr-2">+{fmtUSD(active.depositsUSD)}</span>
            <span className="text-amber-600 dark:text-amber-400 mr-2">Yield {fmtUSD(active.earningsUSD)}</span>
            <span className="text-rose-600 dark:text-rose-400">-{fmtUSD(active.withdrawalsUSD)}</span>
          </div>
        )}
      </div>

      <div className="h-44 flex items-end justify-between gap-2 pt-4 pb-1 px-2 border-b border-slate-200 dark:border-slate-800">
        {data.map((pt, idx) => {
          const depH = Math.max(4, Math.round((pt.depositsUSD / maxVal) * 130));
          const earnH = Math.max(pt.earningsUSD > 0 ? 4 : 0, Math.round((pt.earningsUSD / maxVal) * 130));
          const wthH = Math.max(pt.withdrawalsUSD > 0 ? 4 : 0, Math.round((pt.withdrawalsUSD / maxVal) * 130));
          return (
            <div
              key={`${pt.month}-${idx}`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="flex-1 flex flex-col items-center gap-1.5 cursor-pointer group"
            >
              <div className="w-full flex items-end justify-center gap-1 h-[135px]">
                <div
                  style={{ height: `${depH}px` }}
                  className="w-2.5 sm:w-3.5 rounded-t-xs bg-slate-900 dark:bg-sky-500 group-hover:opacity-80 transition-all"
                  title={`Inflows: ${fmtUSD(pt.depositsUSD)}`}
                />
                <div
                  style={{ height: `${earnH}px` }}
                  className="w-2.5 sm:w-3.5 rounded-t-xs bg-amber-500 group-hover:opacity-80 transition-all"
                  title={`Interest Earned: ${fmtUSD(pt.earningsUSD)}`}
                />
                <div
                  style={{ height: `${wthH}px` }}
                  className="w-2.5 sm:w-3.5 rounded-t-xs bg-rose-500 group-hover:opacity-80 transition-all"
                  title={`Withdrawals: ${fmtUSD(pt.withdrawalsUSD)}`}
                />
              </div>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">{pt.month}</span>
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
      <div className="h-40 flex flex-col items-center justify-center text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <p className="font-medium text-slate-500 dark:text-slate-300">No yield distributions credited yet</p>
        <p className="text-[11px] mt-1">
          Actual interest earnings appear here as investment cycles settle into your ledger.
        </p>
      </div>
    );
  }

  const maxEarn = Math.max(10, ...points.map((p) => p.cumulativeEarningsUSD));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-500 dark:text-slate-400">
          Active Principal: <strong className="font-mono text-slate-900 dark:text-white">{fmtUSD(activeInvestedUSD)}</strong>
        </span>
        <span className="text-emerald-600 dark:text-emerald-400 font-mono font-bold">
          Cumulative Actual Earned: +{fmtUSD(totalEarningsUSD)}
        </span>
      </div>
      <div className="h-36 flex items-end gap-1.5 pt-3 border-b border-slate-200 dark:border-slate-800 px-1">
        {points.map((pt, idx) => {
          const h = Math.max(8, Math.round((pt.cumulativeEarningsUSD / maxEarn) * 105));
          return (
            <div key={`${pt.date}-${idx}`} className="flex-1 flex flex-col items-center gap-1 min-w-0">
              <div
                style={{ height: `${h}px` }}
                className="w-full max-w-[34px] rounded-t-sm bg-emerald-600 dark:bg-emerald-500 transition-all"
                title={`${pt.date}: +${fmtUSD(pt.cumulativeEarningsUSD)} actual earnings`}
              />
              <span className="text-[10px] font-mono text-slate-400 truncate max-w-full">{pt.date}</span>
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
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Account Balance History</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ledger-derived total balance vs available liquidity
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">USD Ledger</span>
        </div>
        <AccountBalanceChart
          points={resolvedBalance}
          currentAvailableUSD={currentAvailableUSD}
          currentTotalUSD={currentTotalUSD}
        />
      </div>

      <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Monthly Financial Activity</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Confirmed inflows, interest distributions, and processed withdrawals
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">6-Mo Window</span>
        </div>
        <MonthlyActivityChart data={resolvedMonthly} />
      </div>

      <div className="lg:col-span-2 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Investment Performance &amp; Actual Interest History
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verified yield credits posted to your ledger (actual realized earnings only)
            </p>
          </div>
          <span className="text-[11px] font-mono px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            Audited Ledger Feed
          </span>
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
