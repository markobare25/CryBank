import React, { useState, useEffect, useCallback } from 'react';
import {
  Copy,
  Check,
  Users,
  TrendingUp,
  Share2,
  CheckCircle2,
  ArrowLeft,
  UserCheck,
  Link2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { api } from '../../lib/api.ts';
import { REFERRAL_INVESTMENT_COMMISSION_RATE, type UserFintechState } from '../../lib/fintechData.ts';
import type { ReferralRecord, ReferralSummary } from '../../types/index.ts';

interface ReferralsPageProps {
  fintechState?: UserFintechState;
  onNavigate: (view: string) => void;
}

function formatUSD(value: number): string {
  return `$${(Number(value) || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatRegistrationDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function renderInvestmentStatus(status: ReferralRecord['investmentStatus']) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
        Active Investment
      </span>
    );
  }
  if (status === 'MATURED') {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-[#1A1D26] text-[11px] font-semibold">
        Completed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#F3F2F8] text-[#6B7280] text-[11px] font-medium">
      No Investment
    </span>
  );
}

export const ReferralsPage: React.FC<ReferralsPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(user));
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const loadReferrals = useCallback(async () => {
    if (!user) {
      setSummary(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.getReferrals();
      setSummary(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load referral records.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals]);

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://aethelgard-capital.io';

  const referralCode = summary?.referralCode || user?.ownReferralCode || '';
  const referralLink = referralCode ? `${origin}/join?ref=${referralCode}` : '';

  const totalVerifiedReferrals = summary?.verifiedReferralsCount ?? 0;
  const totalReferralEarningsUSD = summary?.totalReferralEarningsUSD ?? 0;
  const referrals = summary?.referrals ?? [];
  const commissionPercentLabel = `${((summary?.commissionRate ?? REFERRAL_INVESTMENT_COMMISSION_RATE) * 100).toFixed(1)}%`;

  const handleCopy = async () => {
    if (!referralLink) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(referralLink);
      } else {
        const input = document.createElement('input');
        input.value = referralLink;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const shareText = `Open your Aethelgard Capital account with my referral link: ${referralLink}`;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6 text-[#1A1D26]">
      {user && (
        <button
          type="button"
          onClick={() => onNavigate('client-dashboard')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B7280] hover:text-[#1A1D26] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Dashboard</span>
        </button>
      )}

      {/* Clean Pink-to-Orange Header */}
      <div className="aeth-gradient text-white rounded-3xl p-6 sm:p-8 shadow-md space-y-1.5">
        <div className="text-xs font-semibold text-white/90">
          {commissionPercentLabel} Commission on Verified Investment Profits
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Referrals</h1>
        <p className="text-xs sm:text-sm text-white/90 max-w-2xl">
          Earn {commissionPercentLabel} on the investment profits earned by verified clients who register using your unique referral link.
        </p>
      </div>

      {!user ? (
        <div className="aeth-card p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center mx-auto">
            <Link2 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#1A1D26]">Sign In to Access Your Referral Link</h2>
            <p className="text-xs text-[#6B7280] max-w-md mx-auto">
              Sign in or register an Aethelgard Capital account to view your unique referral link, verified referrals, and earned investment profit commissions.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('sign-in')}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sign-up')}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] text-xs font-bold transition-colors cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadReferrals()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Stats Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="aeth-card p-5 sm:p-6 space-y-1.5">
              <div className="text-xs font-medium text-[#6B7280] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FA6800]" />
                <span>Total Verified Referrals</span>
              </div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-[#1A1D26]">
                {loading ? '—' : totalVerifiedReferrals}
              </div>
              <div className="text-[11px] text-[#6B7280]">
                Counted only after registration &amp; account verification
              </div>
            </div>

            <div className="aeth-card p-5 sm:p-6 space-y-1.5">
              <div className="text-xs font-medium text-[#6B7280] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                <span>Total Referral Earnings</span>
              </div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-[#1A1D26]">
                {loading ? '—' : formatUSD(totalReferralEarningsUSD)}
              </div>
              <div className="text-[11px] text-emerald-600 font-medium">
                {commissionPercentLabel} of referred users&apos; earned investment profits
              </div>
            </div>
          </div>

          {/* Referral Link & Share Options */}
          <div className="aeth-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#FA6800] uppercase tracking-wider mb-0.5">
                  Referral Link
                </div>
                <h2 className="text-base font-bold text-[#1A1D26]">
                  Invite New Clients
                </h2>
              </div>
              {referralCode && (
                <div className="text-xs text-[#6B7280] font-mono">
                  Code: <span className="font-bold text-[#1A1D26] select-all">{referralCode}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="flex-1 min-w-0 min-h-[46px] flex items-center px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26] select-all overflow-hidden">
                <span className="truncate">{referralLink || 'Loading your referral link...'}</span>
              </div>
              <button
                type="button"
                disabled={!referralLink}
                onClick={() => void handleCopy()}
                className={`min-h-[46px] px-5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer disabled:opacity-50 ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#FA6800] hover:bg-[#E05A00] text-white'
                }`}
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="pt-1 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs font-semibold text-[#6B7280] flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5 text-[#FA6800]" />
                <span>Share Referral Link</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-semibold transition-colors"
                >
                  WhatsApp
                </a>
                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(referralLink)}&text=${encodeURIComponent('Join Aethelgard Capital')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-semibold transition-colors"
                >
                  Telegram
                </a>
                <a
                  href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-semibold transition-colors"
                >
                  X
                </a>
              </div>
            </div>
          </div>

          {/* My Referrals List */}
          <div className="aeth-card overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#1A1D26]">
                  My Referrals ({totalVerifiedReferrals})
                </h2>
                <p className="text-xs text-[#6B7280]">
                  Verified clients who registered through your link and their earned 1.5% profit commissions
                </p>
              </div>
            </div>

            {loading ? (
              <div className="p-10 text-center space-y-2">
                <div className="w-6 h-6 rounded-full border-2 border-[#FA6800] border-t-transparent animate-spin mx-auto" />
                <div className="text-xs text-[#6B7280]">Loading verified referrals...</div>
              </div>
            ) : referrals.length === 0 ? (
              <div className="p-8 sm:p-10 text-center space-y-2.5">
                <div className="w-11 h-11 rounded-2xl bg-[#F3F2F8] text-[#6B7280] flex items-center justify-center mx-auto">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div className="text-sm font-bold text-[#1A1D26]">No verified referrals yet</div>
                <p className="text-xs text-[#6B7280] max-w-md mx-auto leading-relaxed">
                  Referrals appear here once a new client registers with your referral link and completes account verification. Commissions of {commissionPercentLabel} are credited when they earn investment profits.
                </p>
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F3F2F8] text-[#6B7280]">
                    <tr>
                      <th className="py-3 px-5 font-semibold">Referral</th>
                      <th className="py-3 px-5 font-semibold">Registered</th>
                      <th className="py-3 px-5 font-semibold">Verification</th>
                      <th className="py-3 px-5 font-semibold">Investment Status</th>
                      <th className="py-3 px-5 font-semibold text-right">Commission Earned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {referrals.map((ref) => (
                      <tr key={ref.id} className="hover:bg-[#F3F2F8]/50 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="font-bold text-[#1A1D26]">{ref.refereeName}</div>
                          <div className="text-[11px] font-mono text-[#6B7280]">
                            {ref.refereeIdentifier}
                          </div>
                        </td>
                        <td className="py-3.5 px-5 font-mono text-[#6B7280] whitespace-nowrap">
                          {formatRegistrationDate(ref.registeredAt)}
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Verified</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          {renderInvestmentStatus(ref.investmentStatus)}
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono tabular-nums font-bold text-[#FA6800] whitespace-nowrap">
                          {formatUSD(ref.commissionEarnedUSD)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
