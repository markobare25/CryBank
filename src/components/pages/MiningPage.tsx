import React, { useState, useEffect, useCallback } from 'react';
import {
  Play,
  RotateCcw,
  Users,
  CheckCircle2,
  ArrowRight,
  ArrowUpRight,
  Clock,
  Lock,
  Cpu,
  History,
} from 'lucide-react';
import {
  REFERRAL_TIERS,
  TOKEN_PRICE_USDT,
  MAX_MINING_SECONDS,
  CYCLE_DURATION_SECONDS,
  AETHEL_PER_SECOND,
  BASE_HASH_RATE_TH,
  DEFAULT_MINING_PACKAGES,
  formatMiningTimer,
  getReferralTierForCount,
  type UserFintechState,
} from '../../lib/fintechData.ts';
import { api } from '../../lib/api.ts';
import type { MiningPackage, MiningActivityRecord } from '../../types/index.ts';

interface MiningPageProps {
  fintechState: UserFintechState;
  onUpdateFintechState: (updater: (prev: UserFintechState) => UserFintechState) => void;
  onNavigate: (view: string) => void;
  embedded?: boolean;
}

export const MiningPage: React.FC<MiningPageProps> = ({
  fintechState,
  onUpdateFintechState,
  onNavigate,
  embedded = false,
}) => {
  const [claimToast, setClaimToast] = useState<string | null>(null);
  const [withdrawNotice, setWithdrawNotice] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [packages, setPackages] = useState<MiningPackage[]>(DEFAULT_MINING_PACKAGES);
  const [logs, setLogs] = useState<MiningActivityRecord[]>([]);

  const loadMiningMetadata = useCallback(async () => {
    try {
      const [pkgRes, logRes] = await Promise.allSettled([
        api.getMiningPackages(),
        api.getMiningLogs(),
      ]);
      if (pkgRes.status === 'fulfilled' && pkgRes.value.packages.length > 0) {
        setPackages(pkgRes.value.packages);
      }
      if (logRes.status === 'fulfilled') {
        setLogs(logRes.value.logs);
      }
    } catch {
      // Non-blocking fallback to defaults
    }
  }, []);

  useEffect(() => {
    loadMiningMetadata();
  }, [loadMiningMetadata]);

  const { isMining, sessionStartedAt, sessionClosed, activePackageId } = fintechState.mining;
  const selectedPackage =
    packages.find((p) => p.id === activePackageId) || packages[0] || DEFAULT_MINING_PACKAGES[0];

  const currentReferrals = fintechState.referralsCount;
  const activeTier = getReferralTierForCount(currentReferrals);
  const pkgMultiplier = selectedPackage?.multiplier || 1.0;
  const combinedMultiplier = activeTier.miningRateMultiplier * pkgMultiplier;
  const effectiveAethelPerSecond = AETHEL_PER_SECOND * combinedMultiplier;
  const effectiveHashRate = Number((BASE_HASH_RATE_TH * combinedMultiplier).toFixed(2));
  const effectiveDailyCap = Math.max(activeTier.dailyMiningCapUSDT, selectedPackage?.dailyCapUSDT || 5.0);

  // Real-time wall-clock tick every second when mining is active
  useEffect(() => {
    if (!isMining || !sessionStartedAt) return;

    const syncTick = () => {
      const current = Date.now();
      setNowMs(current);
      const rawElapsed = Math.max(1, Math.floor((current - sessionStartedAt) / 1000));

      if (rawElapsed >= CYCLE_DURATION_SECONDS) {
        const finalSessionMined = MAX_MINING_SECONDS * effectiveAethelPerSecond;
        onUpdateFintechState((prev) => {
          if (prev.mining.sessionClosed) return prev;
          const base = prev.mining.sessionBaseAethel ?? prev.aethelBalance;
          const finalTotal = base + finalSessionMined;
          return {
            ...prev,
            aethelBalance: finalTotal,
            mining: {
              ...prev.mining,
              isMining: false,
              sessionClosed: true,
              sessionElapsedSeconds: MAX_MINING_SECONDS,
              sessionMinedAethel: finalSessionMined,
              totalMinedAethel: finalTotal,
              hashRate: effectiveHashRate,
              dailyCapUSDT: effectiveDailyCap,
            },
          };
        });
        api
          .recordMiningLog({
            packageId: selectedPackage?.id,
            packageName: selectedPackage?.name || 'Standard Validator Node',
            durationSeconds: MAX_MINING_SECONDS,
            aethelEarned: finalSessionMined,
            hashRateTH: effectiveHashRate,
            startedAt: new Date(sessionStartedAt).toISOString(),
          })
          .then(() => loadMiningMetadata())
          .catch(() => {});
      } else {
        onUpdateFintechState((prev) => {
          if (!prev.mining.isMining) return prev;
          const base = prev.mining.sessionBaseAethel ?? prev.aethelBalance;
          const sessionMined = rawElapsed * effectiveAethelPerSecond;
          const total = base + sessionMined;
          return {
            ...prev,
            aethelBalance: total,
            mining: {
              ...prev.mining,
              sessionElapsedSeconds: rawElapsed,
              sessionMinedAethel: sessionMined,
              totalMinedAethel: total,
              hashRate: effectiveHashRate,
              dailyCapUSDT: effectiveDailyCap,
            },
          };
        });
      }
    };

    syncTick();
    const interval = setInterval(syncTick, 1000);
    return () => clearInterval(interval);
  }, [
    isMining,
    sessionStartedAt,
    effectiveAethelPerSecond,
    effectiveHashRate,
    effectiveDailyCap,
    selectedPackage?.id,
    selectedPackage?.name,
    onUpdateFintechState,
    loadMiningMetadata,
  ]);

  const rawElapsed =
    isMining && sessionStartedAt
      ? Math.max(1, Math.floor((nowMs - sessionStartedAt) / 1000))
      : fintechState.mining.sessionElapsedSeconds;

  const isCycleClosed = Boolean(sessionClosed) || rawElapsed >= CYCLE_DURATION_SECONDS;
  const displayElapsed = isCycleClosed
    ? MAX_MINING_SECONDS
    : isMining
    ? Math.min(MAX_MINING_SECONDS, Math.max(1, rawElapsed))
    : 0;

  const timerDisplay = formatMiningTimer(displayElapsed);
  const minedAethel = fintechState.aethelBalance;
  const sessionMined = fintechState.mining.sessionMinedAethel;

  const selectPackage = (pkg: MiningPackage) => {
    if (isMining) {
      setClaimToast('Complete or wait for the current 24-hour cycle before switching validator packages.');
      setTimeout(() => setClaimToast(null), 3500);
      return;
    }
    onUpdateFintechState((prev) => ({
      ...prev,
      mining: {
        ...prev.mining,
        activePackageId: pkg.id,
        hashRate: Number((BASE_HASH_RATE_TH * activeTier.miningRateMultiplier * pkg.multiplier).toFixed(2)),
        dailyCapUSDT: Math.max(activeTier.dailyMiningCapUSDT, pkg.dailyCapUSDT),
      },
    }));
    setClaimToast(`Selected ${pkg.name} (${pkg.hashRateTH} TH/s base).`);
    setTimeout(() => setClaimToast(null), 3000);
  };

  const startOrRestartMining = () => {
    const startedAt = Date.now() - 1000;
    setNowMs(Date.now());
    onUpdateFintechState((prev) => ({
      ...prev,
      mining: {
        ...prev.mining,
        isMining: true,
        sessionClosed: false,
        sessionStartedAt: startedAt,
        sessionElapsedSeconds: 1,
        sessionBaseAethel: prev.aethelBalance,
        sessionMinedAethel: effectiveAethelPerSecond,
        hashRate: effectiveHashRate,
        dailyCapUSDT: effectiveDailyCap,
        activePackageId: selectedPackage?.id || 'mp-standard',
      },
    }));

    api
      .recordMiningLog({
        packageId: selectedPackage?.id,
        packageName: selectedPackage?.name || 'Standard Validator Node',
        durationSeconds: 1,
        aethelEarned: Number(effectiveAethelPerSecond.toFixed(4)),
        hashRateTH: effectiveHashRate,
        startedAt: new Date(startedAt).toISOString(),
      })
      .then(() => loadMiningMetadata())
      .catch(() => {});

    setClaimToast(
      isCycleClosed
        ? '24-Hour Mining Cycle restarted at 00:00:01! Mining balance remains locked pending KYC.'
        : '24-Hour Mining Cycle started at 00:00:01! Mining runs live until 23:59:59.'
    );
    setTimeout(() => setClaimToast(null), 4000);
  };

  const cycleProgressPercent = Math.min(100, (displayElapsed / MAX_MINING_SECONDS) * 100);
  const usdtEquivalent = (minedAethel * TOKEN_PRICE_USDT).toFixed(2);
  const sessionUsdtEquivalent = (sessionMined * TOKEN_PRICE_USDT).toFixed(2);

  return (
    <div
      className={`w-full ${
        embedded ? 'space-y-6' : 'max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8'
      } animate-fade-in text-slate-900 dark:text-slate-100`}
    >
      {/* Title & Token Valuation */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
              Autonomous Computational Network
            </span>
            <span className="text-slate-400 hidden sm:inline">·</span>
            <span className="text-xs text-slate-500 font-mono">24-Hour Real-Time Session</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            AETHEL Mining Operations
          </h1>
        </div>
        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
          Index Valuation: <strong className="text-slate-900 dark:text-white">${TOKEN_PRICE_USDT.toFixed(3)} USDT / AETHEL</strong>
        </div>
      </div>

      {claimToast && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-medium flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{claimToast}</span>
        </div>
      )}

      {/* Main Mining Cockpit: 2 Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Visual Validator Core (7 cols) */}
        <div className="lg:col-span-7 min-w-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-8 flex flex-col justify-between shadow-sm relative overflow-hidden">
          {/* Top Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block w-2.5 h-2.5 rounded-full ${
                  isMining ? 'bg-emerald-500' : isCycleClosed ? 'bg-amber-500' : 'bg-slate-400'
                }`}
              />
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {isMining
                  ? 'Mining Active (00:00:01 → 23:59:59)'
                  : isCycleClosed
                  ? 'Session Closed (24H Complete)'
                  : 'Ready to Start'}
              </span>
            </div>
            <div className="font-mono text-slate-500 dark:text-slate-400">
              Hashrate:{' '}
              <span className="font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {effectiveHashRate.toFixed(2)} TH/s ({Math.round(combinedMultiplier * 100)}%)
              </span>
            </div>
          </div>

          {/* Center Progress Ring & Live Balance */}
          <div className="relative py-4 flex flex-col items-center justify-center text-center">
            <div className="relative w-48 h-48 sm:w-60 sm:h-60 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  className="stroke-slate-100 dark:stroke-slate-800"
                  strokeWidth="6"
                  fill="transparent"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  className="stroke-amber-500 transition-all duration-700 ease-out"
                  strokeWidth="6"
                  strokeDasharray={2 * Math.PI * 52}
                  strokeDashoffset={2 * Math.PI * 52 * (1 - cycleProgressPercent / 100)}
                  strokeLinecap="round"
                  fill="transparent"
                />
              </svg>

              {/* Centered Inner Balance & Status */}
              <div className="absolute inset-7 rounded-full bg-slate-50/95 dark:bg-slate-950/90 border border-slate-100 dark:border-slate-800/80 flex flex-col items-center justify-center px-3 text-center">
                <span className="text-[10px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400 mb-1">
                  Mining Balance
                </span>
                <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white tracking-tight leading-none max-w-full truncate">
                  {minedAethel.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tracking-wider mt-1">
                  AETHEL
                </span>
                <span className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                  ≈ ${usdtEquivalent}
                </span>
              </div>
            </div>

            {/* Real-Time Count-Up Timer */}
            <div className="mt-6 space-y-1.5">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5 font-medium">
                <Clock className="w-3.5 h-3.5 text-amber-500" />
                <span>Real-Time Session Counter (00:00:01 – 23:59:59)</span>
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                {timerDisplay}
              </div>
            </div>
          </div>

          {/* Action Control Button */}
          <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
            {isCycleClosed ? (
              <button
                type="button"
                onClick={startOrRestartMining}
                className="w-full min-h-[44px] py-3.5 px-6 rounded-xl bg-[#0B132B] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart 24H Mining Cycle</span>
              </button>
            ) : isMining ? (
              <div className="w-full min-h-[44px] py-3.5 px-6 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold text-sm flex items-center justify-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span>Mining Active — Closes After 23:59:59</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={startOrRestartMining}
                className="w-full min-h-[44px] py-3.5 px-6 rounded-xl bg-[#0B132B] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Mining (24H Cycle)</span>
              </button>
            )}
          </div>
        </div>

        {/* Right Column: Live Yield Counters & Referral Tier */}
        <div className="lg:col-span-5 min-w-0 space-y-6 flex flex-col justify-between">
          <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Accumulated Mining Balance
              </span>
              <span className="text-[11px] font-mono text-slate-400">{selectedPackage?.name}</span>
            </div>

            {/* Total Balance */}
            <div className="space-y-1">
              <div className="text-2xl sm:text-4xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white tracking-tight break-words">
                {minedAethel.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className="text-sm font-semibold text-amber-600 dark:text-amber-400 ml-2">AETHEL</span>
              </div>
              <div className="text-sm font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold pt-0.5">
                ≈ ${usdtEquivalent} USDT
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setWithdrawNotice(true)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#0B132B] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Withdraw to Balance</span>
              </button>
              {withdrawNotice && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Awaiting KYC settlement release (coming soon)</span>
                </div>
              )}
            </div>

            {/* Current Session Yield */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 font-mono text-xs space-y-2 tabular-nums">
              <div className="flex flex-wrap justify-between gap-1 text-slate-500 dark:text-slate-400">
                <span>Current Session (24h):</span>
                <span className="font-bold text-amber-600 dark:text-amber-400">
                  +{sessionMined.toFixed(2)} AETHEL
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-1 text-slate-500 dark:text-slate-400">
                <span>Session USDT Value:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  +${sessionUsdtEquivalent} USDT
                </span>
              </div>
            </div>

            <div className="text-[11px] text-slate-400">
              *Sessions run 24 hours from 00:00:01 to 23:59:59 before closing.
            </div>
          </div>

          {/* Referral Tier Multiplier Banner */}
          <div className="p-5 sm:p-6 rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-gradient-to-br from-amber-500/10 via-white dark:via-slate-900 to-slate-900/5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-1.5 rounded-lg bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950 shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {activeTier.name} ({fintechState.referralsCount} Referrals)
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-400 font-mono">
                    Tier Rate: {activeTier.miningRatePercent}% · Cap: ${effectiveDailyCap} USDT / Day
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('referrals')}
                className="min-h-[44px] sm:min-h-0 text-xs font-semibold px-3.5 py-2 rounded-lg bg-[#0B132B] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 transition-colors shrink-0 cursor-pointer"
              >
                Upgrade Tier
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Referrals unlock higher mining speed rates (150% Bronze at 10, 225% Silver at 100, 350% Gold at 250, 500% Platinum at 500) plus 1.5% commission on referee investments.
            </p>
          </div>
        </div>
      </div>

      {/* Validator Packages */}
      {packages.length > 0 && (
        <div className="p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-amber-500" />
                <span>Configured Mining Validator Packages</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select an administrator-approved computational node allocation for your next 24-hour cycle.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {packages.map((pkg) => {
              const isSelected = selectedPackage?.id === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => selectPackage(pkg)}
                  className={`p-4 rounded-xl border text-left transition-all space-y-2 cursor-pointer ${
                    isSelected
                      ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-500/10'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{pkg.name}</span>
                    <span className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400">
                      {pkg.multiplier}x Rate
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{pkg.description}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    <span>{pkg.hashRateTH} TH/s Base</span>
                    <span>Cap: ${pkg.dailyCapUSDT} USDT/day</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Referral Tier Table */}
      <div className="w-full max-w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Referral Tier &amp; Daily Mining Cap Matrix
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Computational mining capacities scale with verified active network referrals.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('referrals')}
            className="min-h-[44px] sm:min-h-0 text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            <span>View Referral Dashboard</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-6">Tier Level</th>
                <th className="py-3 px-6">Referral Unlock</th>
                <th className="py-3 px-6">Mining Rate</th>
                <th className="py-3 px-6">Daily Mining Cap (USDT)</th>
                <th className="py-3 px-6">Investment Comm.</th>
                <th className="py-3 px-6 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {REFERRAL_TIERS.map((tier) => {
                const isCurrent = activeTier.level === tier.level;

                return (
                  <tr
                    key={tier.level}
                    className={`transition-colors ${
                      isCurrent
                        ? 'bg-amber-50/50 dark:bg-amber-950/20 font-medium'
                        : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <td className="py-3.5 px-6 font-semibold text-slate-900 dark:text-white">
                      {tier.name}
                    </td>
                    <td className="py-3.5 px-6 text-slate-600 dark:text-slate-300 font-mono">
                      {tier.maxReferrals === null
                        ? `${tier.minReferrals}+ referrals`
                        : tier.minReferrals === tier.maxReferrals
                        ? `${tier.minReferrals}–${tier.maxReferrals} (Normal)`
                        : `${tier.minReferrals} – ${tier.maxReferrals} referrals`}
                    </td>
                    <td className="py-3.5 px-6 font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-bold">
                      {tier.miningRatePercent}% {tier.level === 0 ? '(Normal)' : `(${tier.miningRateMultiplier}x)`}
                    </td>
                    <td className="py-3.5 px-6 font-mono tabular-nums text-amber-600 dark:text-amber-400 font-bold">
                      ${tier.dailyMiningCapUSDT.toFixed(2)} USDT / day
                    </td>
                    <td className="py-3.5 px-6 font-mono text-slate-600 dark:text-slate-300">
                      {(tier.commissionRate * 100).toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {isCurrent ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950 px-2.5 py-0.5 rounded-md">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Active Tier</span>
                        </span>
                      ) : activeTier.level > tier.level ? (
                        <span className="text-[11px] text-slate-400">Unlocked</span>
                      ) : (
                        <span className="text-[11px] text-slate-400">Locked</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mining Activity Logs */}
      {logs.length > 0 && (
        <div className="w-full max-w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <History className="w-4 h-4 text-amber-500" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Recent Mining Activity Log
            </h3>
          </div>
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-6">Session Time</th>
                  <th className="py-3 px-6">Validator Package</th>
                  <th className="py-3 px-6">Hashrate</th>
                  <th className="py-3 px-6">AETHEL Logged</th>
                  <th className="py-3 px-6 text-right">USDT Est.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.slice(0, 10).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-6 text-slate-500 dark:text-slate-400">
                      {new Date(log.completedAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-6 font-sans font-semibold text-slate-900 dark:text-white">
                      {log.packageName}
                    </td>
                    <td className="py-3 px-6 text-slate-600 dark:text-slate-300">{log.hashRateTH} TH/s</td>
                    <td className="py-3 px-6 text-amber-600 dark:text-amber-400 font-bold">
                      +{log.aethelEarned.toFixed(4)} AETHEL
                    </td>
                    <td className="py-3 px-6 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                      +${log.usdtEquivalent.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
