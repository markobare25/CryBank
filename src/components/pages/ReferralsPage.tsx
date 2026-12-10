import React, { useState } from 'react';
import { Copy, Check, Users, TrendingUp, Award, Search, Zap, Calculator } from 'lucide-react';
import {
  INITIAL_INVITED_FRIENDS,
  REFERRAL_TIERS,
  REFERRAL_INVESTMENT_COMMISSION_RATE,
  getReferralTierForCount,
  getNextReferralTier,
  type UserFintechState,
} from '../../lib/fintechData.ts';

interface ReferralsPageProps {
  fintechState: UserFintechState;
  onNavigate: (view: string) => void;
}

export const ReferralsPage: React.FC<ReferralsPageProps> = ({
  fintechState,
  onNavigate,
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'idle'>('all');
  const [sampleRefereeInvestStr, setSampleRefereeInvestStr] = useState<string>('5000');

  const referralCode = 'HSBC-9821';
  const referralLink = `https://hsbc-capital.io/join?ref=${referralCode}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(referralLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const currentReferrals = fintechState.referralsCount;
  const activeTier = getReferralTierForCount(currentReferrals);
  const nextTier = getNextReferralTier(currentReferrals);

  const totalCommissionEarned = INITIAL_INVITED_FRIENDS.reduce(
    (sum, f) => sum + f.commissionEarnedUSDT,
    0
  );

  const sampleInvestAmount = Math.max(0, parseFloat(sampleRefereeInvestStr) || 0);
  const sampleCommissionEarned = sampleInvestAmount * REFERRAL_INVESTMENT_COMMISSION_RATE;

  const filteredFriends = INITIAL_INVITED_FRIENDS.filter((friend) => {
    const matchesSearch =
      friend.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      friend.maskedEmail.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === 'active'
        ? friend.miningActive
        : !friend.miningActive;
    return matchesSearch && matchesStatus;
  });

  const formatTierThreshold = (minReferrals: number, maxReferrals: number | null) => {
    if (minReferrals === 0 && maxReferrals === 0) return '0–0 (Base)';
    if (maxReferrals === null) return `${minReferrals}+`;
    return `${minReferrals}–${maxReferrals}`;
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6 text-[#1A1D26]">
      <div className="aeth-gradient text-white rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
        <div>
          <div className="text-xs font-semibold text-white/85">1.5% Investment Commission</div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Referrals</h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('mining')}
          className="min-h-[42px] px-5 py-2 rounded-2xl bg-white/25 hover:bg-white/35 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Zap className="w-4 h-4" />
          <span>Mining ({activeTier.miningRatePercent}%)</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 min-w-0 aeth-card p-5 sm:p-6 space-y-4">
          <div>
            <div className="text-xs font-bold text-[#FA6800] uppercase tracking-wider mb-1">
              Referral Link
            </div>
            <h3 className="text-base font-bold text-[#1A1D26]">
              Share &amp; Earn 1.5% + Mining Boosts
            </h3>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex-1 min-w-0 min-h-[44px] flex items-center px-3.5 py-2 rounded-xl bg-[#F3F2F8] font-mono text-xs text-[#1A1D26] truncate select-all">
              <span className="truncate">{referralLink}</span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className={`min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer ${
                copied ? 'bg-emerald-600 text-white' : 'bg-[#FA6800] hover:bg-[#E05A00] text-white'
              }`}
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(`Join HSBC Capital: ${referralLink}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-semibold"
            >
              Twitter / X
            </a>
            <a
              href={`https://t.me/share/url?url=${encodeURIComponent(referralLink)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-semibold"
            >
              Telegram
            </a>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(referralLink)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] font-semibold"
            >
              WhatsApp
            </a>
          </div>
        </div>

        <div className="lg:col-span-5 grid grid-cols-2 gap-3.5">
          <div className="aeth-card p-4 sm:p-5 space-y-1">
            <div className="text-xs text-[#6B7280] flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#FA6800]" />
              <span>Referrals</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#1A1D26]">
              {currentReferrals}
            </div>
            <div className="text-[11px] text-[#FA6800] font-medium">
              {nextTier
                ? `${Math.max(0, nextTier.minReferrals - currentReferrals)} to ${nextTier.name.split(' ')[0]}`
                : 'Max Tier'}
            </div>
          </div>

          <div className="aeth-card p-4 sm:p-5 space-y-1">
            <div className="text-xs text-[#6B7280] flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              <span>Earned</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#1A1D26]">
              ${totalCommissionEarned.toFixed(2)}
            </div>
            <div className="text-[11px] text-emerald-600 font-medium">1.5% rate</div>
          </div>

          <div className="aeth-card p-4 sm:p-5 space-y-1">
            <div className="text-xs text-[#6B7280] flex items-center gap-1.5">
              <Award className="w-4 h-4 text-[#FA6800]" />
              <span>Tier</span>
            </div>
            <div className="text-2xl font-bold font-mono text-[#1A1D26]">
              {activeTier.name.split(' ')[0]}
            </div>
          </div>

          <div className="rounded-2xl bg-[#FFF0E5] p-4 sm:p-5 space-y-1 shadow-xs">
            <div className="text-xs text-[#6B7280] flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-[#FA6800]" />
              <span>Mining</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#FA6800]">
              {activeTier.miningRatePercent}%
            </div>
            <div className="text-[11px] text-[#6B7280]">${activeTier.dailyMiningCapUSDT}/day</div>
          </div>
        </div>
      </div>

      {/* Commission Calculator */}
      <div className="aeth-card p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-[#1A1D26] flex items-center gap-2">
          <Calculator className="w-4 h-4 text-[#FA6800]" />
          <span>1.5% Commission Calculator</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-6 space-y-2.5">
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-[#6B7280] text-sm">
                $
              </span>
              <input
                type="number"
                min="0"
                step="100"
                value={sampleRefereeInvestStr}
                onChange={(e) => setSampleRefereeInvestStr(e.target.value)}
                className="w-full min-h-[44px] pl-8 pr-16 py-2 rounded-xl bg-[#F3F2F8] font-mono tabular-nums font-bold text-sm text-[#1A1D26] focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-bold text-[#6B7280]">
                USDT
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[500, 1000, 5000, 10000].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSampleRefereeInvestStr(val.toString())}
                  className={`px-3 py-1 rounded-xl text-xs font-mono cursor-pointer transition-colors ${
                    sampleInvestAmount === val
                      ? 'bg-[#FA6800] text-white font-bold'
                      : 'bg-[#F3F2F8] text-[#1A1D26]'
                  }`}
                >
                  ${val.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-6 p-4 rounded-2xl bg-[#FFF0E5] flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[#1A1D26]">Estimated Commission</div>
              <div className="text-[11px] font-mono text-[#6B7280]">
                ${sampleInvestAmount.toLocaleString()} × 1.5%
              </div>
            </div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[#FA6800]">
              +${sampleCommissionEarned.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
        </div>
      </div>

      {/* Tiers Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {REFERRAL_TIERS.map((tier) => {
          const isCurrent = activeTier.level === tier.level;
          return (
            <div
              key={tier.level}
              className={`aeth-card p-4 flex flex-col justify-between space-y-3 ${
                isCurrent ? 'ring-2 ring-[#FA6800]' : ''
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#FA6800]">Tier {tier.level}</span>
                  {isCurrent && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FA6800] text-white text-[10px] font-bold">
                      Active
                    </span>
                  )}
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[#1A1D26]">{tier.name}</h4>
                  <p className="text-[11px] text-[#6B7280] font-mono">
                    {formatTierThreshold(tier.minReferrals, tier.maxReferrals)} referrals
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-100 space-y-1 font-mono text-xs tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Rate</span>
                    <span className="font-bold text-[#FA6800]">{tier.miningRatePercent}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Cap</span>
                    <span className="font-bold text-[#1A1D26]">${tier.dailyMiningCapUSDT}</span>
                  </div>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-100 text-[11px] text-[#6B7280]">
                {tier.perks[0]}
              </div>
            </div>
          );
        })}
      </div>

      {/* Members Table */}
      <div className="aeth-card overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h3 className="text-base font-bold text-[#1A1D26]">
            Referred Members ({INITIAL_INVITED_FRIENDS.length})
          </h3>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]" />
              <input
                type="text"
                placeholder="Search..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full sm:w-48 min-h-[40px] pl-9 pr-3 py-1.5 text-xs rounded-xl bg-[#F3F2F8] text-[#1A1D26] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F2F8] text-xs">
              {(['all', 'active', 'idle'] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setStatusFilter(filter)}
                  className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                    statusFilter === filter
                      ? 'bg-[#FA6800] text-white font-bold'
                      : 'text-[#6B7280]'
                  }`}
                >
                  {filter === 'all' ? 'All' : filter === 'active' ? 'Mining' : 'Idle'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F3F2F8] text-[#6B7280]">
              <tr>
                <th className="py-3 px-5">Name</th>
                <th className="py-3 px-5">Account</th>
                <th className="py-3 px-5">Joined</th>
                <th className="py-3 px-5">Invested</th>
                <th className="py-3 px-5">Mining</th>
                <th className="py-3 px-5 text-right">1.5% Comm.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFriends.map((f) => (
                <tr key={f.id}>
                  <td className="py-3 px-5 font-semibold text-[#1A1D26]">{f.name}</td>
                  <td className="py-3 px-5 font-mono text-[#6B7280]">{f.maskedEmail}</td>
                  <td className="py-3 px-5 font-mono text-[#6B7280]">{f.joinedDate}</td>
                  <td className="py-3 px-5 font-mono tabular-nums font-semibold text-[#1A1D26]">
                    ${f.investedAmountUSDT.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-3 px-5">
                    {f.miningActive ? (
                      <span className="text-emerald-600 font-semibold">Active</span>
                    ) : (
                      <span className="text-[#6B7280]">Idle</span>
                    )}
                  </td>
                  <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-[#FA6800]">
                    +${f.commissionEarnedUSDT.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
