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
      // Non-blocking fallback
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
  const effectiveDailyCap = Math.max(
    activeTier.dailyMiningCapUSDT,
    selectedPackage?.dailyCapUSDT || 5.0
  );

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
      setClaimToast('Wait for the current 24-hour cycle to finish before switching packages.');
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
    setClaimToast(`Selected ${pkg.name}.`);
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
        ? '24H Mining Cycle restarted.'
        : '24H Mining Cycle started.'
    );
    setTimeout(() => setClaimToast(null), 3500);
  };

  const cycleProgressPercent = Math.min(100, (displayElapsed / MAX_MINING_SECONDS) * 100);
  const usdtEquivalent = (minedAethel * TOKEN_PRICE_USDT).toFixed(2);
  const sessionUsdtEquivalent = (sessionMined * TOKEN_PRICE_USDT).toFixed(2);

  return (
    <div
      className={`w-full ${
        embedded ? 'space-y-5' : 'max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6'
      } text-[#1A1D26]`}
    >
      {/* Header Strip */}
      {!embedded && (
        <div className="aeth-gradient text-white rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
          <div>
            <div className="text-xs font-semibold text-white/85">24-Hour Session</div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">AETHEL Mining</h1>
          </div>
          <div className="text-xs font-mono bg-white/20 px-4 py-2 rounded-2xl backdrop-blur-xs">
            1 AETHEL = <strong>${TOKEN_PRICE_USDT.toFixed(3)} USDT</strong>
          </div>
        </div>
      )}

      {claimToast && (
        <div className="p-3.5 rounded-2xl bg-[#FFF0E5] text-[#D95800] text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#FA6800]" />
          <span>{claimToast}</span>
        </div>
      )}

      {/* Main Mining Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 min-w-0 aeth-card p-5 sm:p-7 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-5 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block w-2.5 h-2.5 rounded-full ${
                  isMining ? 'bg-emerald-500' : isCycleClosed ? 'bg-[#FA6800]' : 'bg-slate-400'
                }`}
              />
              <span className="font-bold text-[#1A1D26]">
                {isMining ? 'Mining Active' : isCycleClosed ? 'Cycle Complete' : 'Ready'}
              </span>
            </div>
            <div className="font-mono text-[#6B7280]">
              Rate:{' '}
              <span className="font-bold text-[#FA6800] tabular-nums">
                {effectiveHashRate.toFixed(2)} TH/s ({Math.round(combinedMultiplier * 100)}%)
              </span>
            </div>
          </div>

          <div className="relative py-4 flex flex-col items-center justify-center text-center">
            <div className="relative w-48 h-48 sm:w-56 sm:h-56 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
                <defs>
                  <linearGradient id="miningRingGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#D81B60" />
                    <stop offset="100%" stopColor="#FA6800" />
                  </linearGradient>
                </defs>
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  stroke="#F3F2F8"
                  strokeWidth="7"
                  fill="transparent"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  stroke="url(#miningRingGrad)"
                  strokeWidth="7"
                  strokeDasharray={2 * Math.PI * 52}
                  strokeDashoffset={2 * Math.PI * 52 * (1 - cycleProgressPercent / 100)}
                  strokeLinecap="round"
                  fill="transparent"
                  className="transition-all duration-700 ease-out"
                />
              </svg>

              <div className="absolute inset-7 rounded-full bg-[#FFF0E5] flex flex-col items-center justify-center px-3 text-center">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#FA6800] mb-1">
                  Mined
                </span>
                <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-[#1A1D26] leading-none max-w-full truncate">
                  {minedAethel.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <span className="text-[11px] font-bold text-[#6B7280] mt-1">AETHEL</span>
                <span className="text-[11px] font-mono tabular-nums text-emerald-600 mt-1 font-semibold">
                  ≈ ${usdtEquivalent}
                </span>
              </div>
            </div>

            <div className="mt-5 space-y-1">
              <div className="text-xs text-[#6B7280] flex items-center justify-center gap-1.5 font-medium">
                <Clock className="w-3.5 h-3.5 text-[#FA6800]" />
                <span>24H Timer (00:00:01 – 23:59:59)</span>
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#1A1D26]">
                {timerDisplay}
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-100">
            {isCycleClosed ? (
              <button
                type="button"
                onClick={startOrRestartMining}
                className="w-full min-h-[46px] py-3 px-6 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart 24H Mining</span>
              </button>
            ) : isMining ? (
              <div className="w-full min-h-[46px] py-3 px-6 rounded-2xl bg-emerald-50 text-emerald-700 font-bold text-sm flex items-center justify-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span>Mining Active</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={startOrRestartMining}
                className="w-full min-h-[46px] py-3 px-6 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Mining (24H)</span>
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 min-w-0 space-y-5 flex flex-col justify-between">
          <div className="aeth-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <span className="text-xs font-semibold text-[#6B7280]">Mining Balance</span>
              <span className="text-[11px] font-mono text-[#6B7280]">{selectedPackage?.name}</span>
            </div>

            <div className="space-y-1">
              <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#1A1D26] break-words">
                {minedAethel.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                <span className="text-sm font-semibold text-[#FA6800] ml-2">AETHEL</span>
              </div>
              <div className="text-sm font-mono tabular-nums text-emerald-600 font-semibold">
                ≈ ${usdtEquivalent} USDT
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setWithdrawNotice(true)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Withdraw to Balance</span>
              </button>
              {withdrawNotice && (
                <div className="p-3 rounded-2xl bg-[#FFF0E5] text-[#D95800] text-xs font-bold flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Awaiting KYC settlement release</span>
                </div>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-[#F3F2F8] font-mono text-xs space-y-2 tabular-nums">
              <div className="flex justify-between text-[#6B7280]">
                <span>Current Cycle:</span>
                <span className="font-bold text-[#FA6800]">+{sessionMined.toFixed(2)} AETHEL</span>
              </div>
              <div className="flex justify-between text-[#6B7280]">
                <span>Session Value:</span>
                <span className="font-bold text-[#1A1D26]">+${sessionUsdtEquivalent} USDT</span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#FFF0E5] p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#FA6800] text-white flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#1A1D26]">
                    {activeTier.name} ({fintechState.referralsCount})
                  </div>
                  <div className="text-[11px] text-[#FA6800] font-mono font-semibold">
                    {activeTier.miningRatePercent}% · Cap ${effectiveDailyCap}/day
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('referrals')}
                className="min-h-[38px] text-xs font-bold px-4 py-2 rounded-full bg-[#FA6800] hover:bg-[#E05A00] text-white cursor-pointer"
              >
                Upgrade
              </button>
            </div>
            <p className="text-xs text-[#6B7280]">
              Referrals boost mining speed up to 500% and earn 1.5% commission on investments.
            </p>
          </div>
        </div>
      </div>

      {/* Validator Packages */}
      {packages.length > 0 && (
        <div className="aeth-card p-5 sm:p-6 space-y-4">
          <h3 className="text-base font-bold text-[#1A1D26] flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#FA6800]" />
            <span>Mining Nodes</span>
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {packages.map((pkg) => {
              const isSelected = selectedPackage?.id === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => selectPackage(pkg)}
                  className={`p-4 rounded-2xl text-left transition-all space-y-2 cursor-pointer ${
                    isSelected
                      ? 'bg-[#FFF0E5] ring-2 ring-[#FA6800]'
                      : 'bg-[#F3F2F8] hover:bg-slate-200/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#1A1D26]">{pkg.name}</span>
                    <span className="text-xs font-mono font-bold text-[#FA6800]">
                      {pkg.multiplier}x
                    </span>
                  </div>
                  <p className="text-xs text-[#6B7280]">{pkg.description}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-black/5 text-[11px] font-mono text-[#6B7280]">
                    <span>{pkg.hashRateTH} TH/s</span>
                    <span>Cap ${pkg.dailyCapUSDT}/day</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Tier Matrix */}
      <div className="aeth-card overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#1A1D26]">Referral Mining Tiers</h3>
            <p className="text-xs text-[#6B7280]">Daily mining caps scale with referrals</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('referrals')}
            className="text-xs font-bold text-[#FA6800] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Referrals</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F3F2F8] text-[#6B7280] font-semibold">
              <tr>
                <th className="py-3 px-5">Tier</th>
                <th className="py-3 px-5">Referrals</th>
                <th className="py-3 px-5">Rate</th>
                <th className="py-3 px-5">Daily Cap</th>
                <th className="py-3 px-5">Comm.</th>
                <th className="py-3 px-5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {REFERRAL_TIERS.map((tier) => {
                const isCurrent = activeTier.level === tier.level;
                return (
                  <tr key={tier.level} className={isCurrent ? 'bg-[#FFF0E5]/60 font-semibold' : ''}>
                    <td className="py-3.5 px-5 font-semibold text-[#1A1D26]">{tier.name}</td>
                    <td className="py-3.5 px-5 text-[#6B7280] font-mono">
                      {tier.maxReferrals === null
                        ? `${tier.minReferrals}+`
                        : `${tier.minReferrals}–${tier.maxReferrals}`}
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-emerald-600 font-bold">
                      {tier.miningRatePercent}%
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-[#FA6800] font-bold">
                      ${tier.dailyMiningCapUSDT.toFixed(2)}
                    </td>
                    <td className="py-3.5 px-5 font-mono text-[#6B7280]">
                      {(tier.commissionRate * 100).toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      {isCurrent ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FA6800]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Active</span>
                        </span>
                      ) : activeTier.level > tier.level ? (
                        <span className="text-[11px] text-[#6B7280]">Unlocked</span>
                      ) : (
                        <span className="text-[11px] text-[#6B7280]/60">Locked</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Logs */}
      {logs.length > 0 && (
        <div className="aeth-card overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center gap-2">
            <History className="w-4 h-4 text-[#FA6800]" />
            <h3 className="text-base font-bold text-[#1A1D26]">Mining Logs</h3>
          </div>
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-[#F3F2F8] text-[#6B7280]">
                <tr>
                  <th className="py-3 px-5">Time</th>
                  <th className="py-3 px-5">Node</th>
                  <th className="py-3 px-5">Rate</th>
                  <th className="py-3 px-5">AETHEL</th>
                  <th className="py-3 px-5 text-right">USD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.slice(0, 10).map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-5 text-[#6B7280]">
                      {new Date(log.completedAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-5 font-sans font-semibold text-[#1A1D26]">
                      {log.packageName}
                    </td>
                    <td className="py-3 px-5 text-[#6B7280]">{log.hashRateTH} TH/s</td>
                    <td className="py-3 px-5 text-[#FA6800] font-bold">
                      +{log.aethelEarned.toFixed(4)}
                    </td>
                    <td className="py-3 px-5 text-right text-emerald-600 font-bold">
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
