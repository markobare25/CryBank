import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Play, Square, AlertCircle, ArrowUpRight, Info, Clock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  AETHEL_PER_SECOND,
  BASE_HASH_RATE_TH,
  CYCLE_DURATION_SECONDS,
  type UserFintechState,
} from '../../lib/fintechData.ts';
import { api } from '../../lib/api.ts';
import type { PersistentMiningStatus, MiningActivityRecord } from '../../types/index.ts';

interface MiningPageProps {
  fintechState: UserFintechState;
  onUpdateFintechState?: (updater: (prev: UserFintechState) => UserFintechState) => void;
  onNavigate: (view: string) => void;
  persistentMining?: PersistentMiningStatus | null;
  miningReceivedAtMs?: number;
  onMiningStatusChange?: (mining: PersistentMiningStatus, receivedAtMs: number) => void;
  onMiningSynced?: () => void;
  embedded?: boolean;
}

const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;

export const MiningPage: React.FC<MiningPageProps> = ({
  fintechState,
  onNavigate,
  persistentMining: externalMining,
  miningReceivedAtMs: externalReceivedAtMs,
  onMiningStatusChange,
  onMiningSynced,
  embedded = false,
}) => {
  const { user } = useAuth();
  const [localMining, setLocalMining] = useState<PersistentMiningStatus | null>(
    externalMining ?? null
  );
  const [localReceivedAtMs, setLocalReceivedAtMs] = useState<number>(
    externalReceivedAtMs ?? Date.now()
  );
  const [loading, setLoading] = useState<boolean>(Boolean(user && !externalMining));
  const [toggling, setToggling] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [miningLogs, setMiningLogs] = useState<MiningActivityRecord[]>([]);
  const [nowClientMs, setNowClientMs] = useState<number>(() => Date.now());
  const expirySyncTriggeredRef = useRef<boolean>(false);

  const useExternal = Boolean(
    externalMining &&
      (!localMining || (externalReceivedAtMs ?? 0) >= localReceivedAtMs)
  );
  const miningStatus = useExternal ? externalMining! : localMining;
  const receivedAtMs = useExternal
    ? externalReceivedAtMs ?? localReceivedAtMs
    : localReceivedAtMs;

  const commitStatus = useCallback(
    (status: PersistentMiningStatus) => {
      const received = Date.now();
      setLocalMining(status);
      setLocalReceivedAtMs(received);
      onMiningStatusChange?.(status, received);
    },
    [onMiningStatusChange]
  );

  const fetchLatestMiningData = useCallback(async () => {
    if (!user) return;
    try {
      const [stateRes, logsRes] = await Promise.all([
        api.getMiningState(),
        api.getMiningLogs().catch(() => ({ logs: [] as MiningActivityRecord[] })),
      ]);
      if (stateRes?.mining) {
        commitStatus(stateRes.mining);
        setError(null);
      }
      if (Array.isArray(logsRes?.logs)) {
        setMiningLogs(logsRes.logs);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load mining balance.');
    }
  }, [user, commitStatus]);

  // Always hydrate persistent database mining state on mount/user change and keep synced
  useEffect(() => {
    if (!user) {
      setLoading(false);
      setLocalMining(null);
      return;
    }
    let active = true;
    if (!miningStatus) setLoading(true);

    fetchLatestMiningData().finally(() => {
      if (active) setLoading(false);
    });

    const interval = setInterval(() => {
      if (active) void fetchLatestMiningData();
    }, 10000);
    const onFocus = () => {
      if (active) void fetchLatestMiningData();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [user?.id, fetchLatestMiningData]);

  useEffect(() => {
    if (externalMining) {
      setLocalMining(externalMining);
      if (externalReceivedAtMs) {
        setLocalReceivedAtMs(externalReceivedAtMs);
      }
      expirySyncTriggeredRef.current = false;
    }
  }, [externalMining, externalReceivedAtMs]);

  const isActive = Boolean(user && miningStatus?.miningActive);

  // Smooth visual ticker only while mining is active
  useEffect(() => {
    if (!isActive) return;
    setNowClientMs(Date.now());
    const ticker = setInterval(() => {
      setNowClientMs(Date.now());
    }, 250);
    return () => clearInterval(ticker);
  }, [isActive]);

  const ratePerSecond = miningStatus?.ratePerSecond ?? AETHEL_PER_SECOND;
  const hashRateTH =
    miningStatus?.hashRateTH ?? Number(BASE_HASH_RATE_TH.toFixed(2));

  const dbBalance = user
    ? miningStatus?.aethelBalance ?? fintechState.aethelBalance ?? 0
    : 0;

  let displayCoins = dbBalance;
  if (
    isActive &&
    miningStatus?.miningStartedAt &&
    typeof miningStatus.serverNowMs === 'number'
  ) {
    const clockOffsetMs = miningStatus.serverNowMs - receivedAtMs;
    const approxServerNowMs = nowClientMs + clockOffsetMs;
    const checkpointMs =
      miningStatus.miningLastCheckpointAt ?? miningStatus.miningStartedAt;
    const cycleEndMs =
      miningStatus.miningStartedAt + CYCLE_DURATION_SECONDS * 1000;
    const effectiveNowMs = Math.min(approxServerNowMs, cycleEndMs);
    const deltaSeconds = Math.max(0, (effectiveNowMs - checkpointMs) / 1000);
    displayCoins = round4(dbBalance + deltaSeconds * ratePerSecond);

    if (approxServerNowMs >= cycleEndMs && !expirySyncTriggeredRef.current) {
      expirySyncTriggeredRef.current = true;
      api
        .syncMining()
        .then((res) => {
          if (res?.mining) {
            commitStatus(res.mining);
            void fetchLatestMiningData();
            onMiningSynced?.();
          }
        })
        .catch(() => {});
    }
  }

  const handleCircleToggle = async () => {
    if (!user) {
      onNavigate('sign-in');
      return;
    }
    if (toggling || loading) return;
    setToggling(true);
    setError(null);

    try {
      if (isActive) {
        const res = await api.stopMining();
        if (res?.mining) {
          commitStatus(res.mining);
          void fetchLatestMiningData();
          onMiningSynced?.();
        }
      } else {
        expirySyncTriggeredRef.current = false;
        const res = await api.startMining(miningStatus?.miningPackageId);
        if (res?.mining) {
          commitStatus(res.mining);
          void fetchLatestMiningData();
          onMiningSynced?.();
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to update mining state.');
    } finally {
      setToggling(false);
    }
  };

  return (
    <div
      className={`w-full ${
        embedded ? 'py-2' : 'max-w-xl mx-auto px-4 py-10'
      } text-[#1A1D26] flex flex-col items-center space-y-5`}
    >
      <div className="w-full max-w-md aeth-card p-6 sm:p-8 flex flex-col items-center text-center space-y-6">
        {/* Mining Status */}
        <div
          data-testid="mining-status-badge"
          className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold ${
            isActive
              ? 'bg-emerald-50 text-emerald-700'
              : 'bg-[#F3F2F8] text-[#6B7280]'
          }`}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isActive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
            }`}
          />
          <span>{isActive ? 'Mining Active' : 'Mining Stopped'}</span>
        </div>

        {error && (
          <div className="w-full p-3 rounded-xl bg-rose-50 text-rose-700 text-xs flex items-center justify-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Interactive Mining Circle */}
        {(() => {
          const formattedCoins = loading
            ? '...'
            : displayCoins.toLocaleString(undefined, {
                minimumFractionDigits: 4,
                maximumFractionDigits: 4,
              });
          const len = formattedCoins.length;
          const coinSizeClass =
            len <= 9
              ? 'text-3xl sm:text-4xl'
              : len <= 12
              ? 'text-2xl sm:text-3xl'
              : len <= 15
              ? 'text-[17px] sm:text-[21px]'
              : len <= 18
              ? 'text-[14px] sm:text-[17px]'
              : 'text-[12px] sm:text-[14px]';

          return (
            <div className="relative flex items-center justify-center">
              {isActive && (
                <span
                  aria-hidden="true"
                  className="mining-blue-halo pointer-events-none absolute -inset-2.5 rounded-full bg-blue-500/25 ring-4 ring-blue-500/45"
                />
              )}
              <button
                type="button"
                onClick={handleCircleToggle}
                disabled={toggling || loading}
                aria-pressed={isActive}
                aria-label={isActive ? 'STOP' : 'START'}
                data-testid="mining-circle-button"
                className={`group relative w-64 h-64 sm:w-72 sm:h-72 rounded-full p-[8px] transition-transform duration-200 active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/40 cursor-pointer disabled:opacity-75 ${
                  isActive
                    ? 'bg-[#1D4ED8] shadow-[0_0_32px_rgba(37,99,235,0.45)]'
                    : 'bg-gradient-to-br from-[#D81B60]/80 via-[#E53935]/80 to-[#FA6800]/80 hover:from-[#D81B60] hover:to-[#FA6800] shadow-md'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="mining-blue-ring pointer-events-none absolute inset-0 rounded-full bg-gradient-to-br from-sky-400 via-blue-500 to-blue-700"
                  />
                )}
                <div className="relative z-10 w-full h-full rounded-full bg-white flex flex-col items-center justify-center px-4 gap-2.5">
                  <div
                    data-testid="mined-coins-value"
                    className={`${coinSizeClass} font-extrabold font-mono tabular-nums tracking-tight text-[#1A1D26] leading-tight whitespace-nowrap max-w-full`}
                  >
                    {formattedCoins}
                  </div>

                  <span className="text-xs font-extrabold tracking-wider text-[#FA6800]">
                    AETHEL
                  </span>

                  <span
                    className={`mt-0.5 inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-extrabold tracking-wider uppercase transition-colors ${
                      isActive
                        ? 'bg-blue-50 text-blue-700 group-hover:bg-blue-100'
                        : 'bg-[#FFF0E5] text-[#FA6800] group-hover:bg-[#FFE3CF]'
                    }`}
                  >
                    {isActive ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>STOP</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>START</span>
                      </>
                    )}
                  </span>
                </div>
              </button>
            </div>
          );
        })()}

        {/* Mining Rate */}
        <div className="w-full pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="font-semibold text-[#6B7280]">Mining Rate</span>
          <span
            data-testid="mining-rate-value"
            className="font-mono font-bold tabular-nums text-[#FA6800]"
          >
            {ratePerSecond.toFixed(4)} AETHEL/s · {hashRateTH.toFixed(2)} TH/s
          </span>
        </div>

        <button
          type="button"
          disabled
          aria-disabled="true"
          data-testid="mining-withdraw-coming-soon"
          className="w-full min-h-[44px] py-2.5 px-4 rounded-2xl bg-[#FFF0E5] text-[#D95800] opacity-75 text-xs font-bold flex items-center justify-center gap-1.5 cursor-not-allowed"
        >
          <ArrowUpRight className="w-4 h-4 shrink-0" />
          <span>Withdraw (coming soon)</span>
        </button>

        <div className="w-full p-3 rounded-xl bg-amber-50/75 border border-amber-200/70 text-[11px] text-amber-900 text-left flex items-start gap-2 leading-relaxed">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            <strong>Simulated Promotional Points:</strong> AETHEL rewards are simulated platform loyalty points tracked on our servers—not independently mined cryptocurrency, bank deposits, or guaranteed financial returns.
          </span>
        </div>
      </div>

      {user && (
        <div className="w-full max-w-md aeth-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1A1D26] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#FA6800]" />
              <span>Persisted Mining History</span>
            </h3>
            <span className="text-[11px] font-mono text-[#6B7280]">
              {miningLogs.length} {miningLogs.length === 1 ? 'record' : 'records'}
            </span>
          </div>

          {miningLogs.length === 0 ? (
            <p className="text-xs text-[#6B7280] py-3 text-center">
              Start and stop a mining cycle to record server-verified reward entries.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {miningLogs.slice(0, 12).map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#1A1D26] truncate">
                      {log.description || log.packageName || 'Mining Cycle'}
                    </div>
                    <div className="text-[10px] font-mono text-[#6B7280]">
                      {new Date(log.completedAt).toLocaleString()}
                      {log.durationSeconds > 0 ? ` · ${log.durationSeconds}s` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <div className="font-bold text-[#FA6800]">
                      +{Number(log.aethelEarned || 0).toFixed(4)} AETHEL
                    </div>
                    <div className="text-[10px] text-[#6B7280]">
                      Sim. ${Number(log.usdtEquivalent || 0).toFixed(2)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

