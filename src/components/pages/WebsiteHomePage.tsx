import React from 'react';
import {
  ArrowRight,
  Wallet,
  TrendingUp,
  Landmark,
  Zap,
  ShieldCheck,
  Users,
  Scale,
  CheckCircle2,
  Smartphone,
  HelpCircle,
  LifeBuoy,
  Lock,
} from 'lucide-react';
import miningCoreImg from '../../assets/images/fintech_mining_core_1794218673627.jpg';
import { DEFAULT_INVESTMENT_PLANS, TOKEN_PRICE_USDT } from '../../lib/fintechData.ts';

interface WebsiteHomePageProps {
  onNavigate: (view: string) => void;
}

export const WebsiteHomePage: React.FC<WebsiteHomePageProps> = ({ onNavigate }) => {
  const coreServices = [
    {
      title: 'Accounts & Transfers',
      description:
        'Multi-asset crypto custody across BTC, ETH, USDT (ERC-20 & TRC-20), SOL, and BNB with instant zero-fee internal client transfers.',
      icon: Wallet,
      target: 'services',
      actionLabel: 'Explore Accounts',
    },
    {
      title: 'Investment Plans',
      description:
        'Fixed-term allocation plans with transparent weekly rates, maturity terms, and non-guaranteed yield projection calculators.',
      icon: TrendingUp,
      target: 'opportunities',
      actionLabel: 'Compare Plans',
    },
    {
      title: 'Crypto Credit & Loans',
      description:
        'Collateralized lending facilities with full monthly repayment schedules reviewed prior to submission and direct balance disbursement.',
      icon: Landmark,
      target: 'how-it-works',
      actionLabel: 'How Credit Works',
    },
    {
      title: '24-Hour HSBC Mining',
      description: `Server-synchronized 24-hour validator cycles valued at $${TOKEN_PRICE_USDT.toFixed(3)} USDT per HSBC with referral tier daily cap boosts.`,
      icon: Zap,
      target: 'mining',
      actionLabel: 'Open Mining',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-6 sm:py-10">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Branded Hero Section */}
        <section className="aeth-gradient rounded-3xl p-6 sm:p-10 text-white shadow-[0_14px_34px_rgba(216,27,96,0.22)] relative overflow-hidden">
          <svg
            aria-hidden="true"
            viewBox="0 0 320 220"
            className="pointer-events-none absolute -right-10 -top-10 w-72 h-72 opacity-15"
            fill="none"
          >
            <circle cx="190" cy="95" r="76" stroke="white" strokeWidth="22" />
            <path d="M40 185C105 115 205 120 285 165" stroke="white" strokeWidth="18" strokeLinecap="round" />
          </svg>

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-8 space-y-4">
              <div className="inline-flex items-center gap-2.5 bg-white/15 backdrop-blur-xs rounded-2xl px-3.5 py-2 border border-white/25">
                <img
                  src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                  alt="HSBC Capital"
                  className="w-7 h-7 rounded-lg object-contain bg-white"
                />
                <span className="text-xs font-bold tracking-wide uppercase">
                  HSBC Capital Management Ltd.
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-tight">
                Crypto Banking, Investments, Credit &amp; HSBC Mining
              </h1>

              <p className="text-sm sm:text-base text-white/90 max-w-2xl leading-relaxed">
                Manage BTC, ETH, USDT, SOL, and BNB custody, simulate fixed-term investment plans, apply for structured loans, transfer internally, and run 24-hour HSBC validator cycles from one verified account.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('sign-up')}
                  className="min-h-[46px] px-6 py-3 rounded-2xl bg-white text-[#1A1D26] hover:bg-[#FFF0E5] text-xs sm:text-sm font-extrabold shadow-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Open Account</span>
                  <ArrowRight className="w-4 h-4 text-[#FA6800]" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('sign-in')}
                  className="min-h-[46px] px-6 py-3 rounded-2xl bg-black/20 hover:bg-black/30 border border-white/30 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Sign In</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('app-listing')}
                  className="min-h-[46px] px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>Mobile App</span>
                </button>
              </div>
            </div>

            {/* Platform Asset Snapshot Card */}
            <div className="lg:col-span-4 rounded-2xl bg-white/12 backdrop-blur-xs border border-white/20 p-5 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-white/85">
                Platform Snapshot
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-white/15">
                  <span className="text-white/80">Supported Networks</span>
                  <span className="font-mono font-bold">BTC · ETH · USDT · SOL · BNB</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-white/15">
                  <span className="text-white/80">HSBC Valuation</span>
                  <span className="font-mono font-bold">${TOKEN_PRICE_USDT.toFixed(3)} USDT</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-white/15">
                  <span className="text-white/80">Referral Commission</span>
                  <span className="font-mono font-bold">1.5% on Profits</span>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-white/80">Ledger Architecture</span>
                  <span className="font-bold">Double-Entry Audited</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Platform Services */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 px-1">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#FA6800]">
                Platform Services
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#1A1D26] mt-0.5">
                Complete Crypto Banking Suite
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('services')}
              className="text-xs font-bold text-[#D81B60] hover:underline inline-flex items-center gap-1 self-start sm:self-auto cursor-pointer"
            >
              <span>View all services</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {coreServices.map((srv) => {
              const Icon = srv.icon;
              return (
                <div key={srv.title} className="aeth-card p-6 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </div>
                        <h3 className="text-base font-bold text-[#1A1D26]">{srv.title}</h3>
                      </div>
                    </div>
                    <p className="text-xs text-[#6B7280] leading-relaxed">{srv.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(srv.target)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FA6800] hover:underline self-start cursor-pointer"
                  >
                    <span>{srv.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Investment Plans Overview & HSBC Mining Spotlight */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Investment Plans Summary */}
          <div className="lg:col-span-7 aeth-card p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#D81B60]">
                    Investments
                  </span>
                  <h2 className="text-lg sm:text-xl font-bold text-[#1A1D26] mt-0.5">
                    Fixed-Term Plans (Non-Guaranteed Projections)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('opportunities')}
                  className="px-3.5 py-1.5 rounded-full bg-[#FFF0E5] text-[#D95800] text-xs font-bold hover:bg-[#FADBC5] cursor-pointer shrink-0"
                >
                  Open Calculator
                </button>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-100 rounded-2xl overflow-hidden">
                {DEFAULT_INVESTMENT_PLANS.map((plan) => (
                  <div
                    key={plan.id}
                    className="p-4 bg-[#F8F7FC]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-bold text-[#1A1D26]">{plan.name}</div>
                      <div className="text-[11px] text-[#6B7280]">
                        Min ${plan.minInvestmentUSD.toLocaleString()} · Terms:{' '}
                        {plan.durationOptionsWeeks.join(', ')} weeks
                      </div>
                    </div>
                    <div className="font-mono text-sm font-extrabold text-[#FA6800] shrink-0">
                      {(plan.weeklyRate * 100).toFixed(2)}% / wk
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-[#6B7280]">
              Projected return figures are illustrative plan estimates and are not guaranteed. Realized credits are settled separately in your account ledger.
            </p>
          </div>

          {/* Mining & Referrals Card */}
          <div className="lg:col-span-5 aeth-card p-6 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="rounded-2xl overflow-hidden h-40 bg-[#0F172A] relative">
                <img
                  src={miningCoreImg}
                  alt="HSBC Mining Validator Core"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex items-end p-4">
                  <div>
                    <div className="text-[11px] font-mono font-bold text-[#FA6800] uppercase">
                      24h Validator Cycles
                    </div>
                    <div className="text-base font-extrabold text-white">
                      HSBC Mining &amp; Tier Boosts
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-xs text-[#6B7280] leading-relaxed">
                Activate 24-hour server-tracked mining cycles and grow your daily tier cap from Starter ($5/day) up to Platinum ($500/day) with verified referrals.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('mining')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Mining</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('referrals')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-[#D81B60]" />
                <span>Referrals</span>
              </button>
            </div>
          </div>
        </section>

        {/* Custody, Ledger & Governance Highlights */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="aeth-card p-5 space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-[#F2F1F7] text-[#FA6800] flex items-center justify-center">
              <Scale className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-[#1A1D26]">Double-Entry Ledger</h3>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              Every deposit, transfer, investment, loan disbursement, and withdrawal is recorded with full audit references.
            </p>
          </div>

          <div className="aeth-card p-5 space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-[#F2F1F7] text-[#D81B60] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-[#1A1D26]">TX-Verified Deposits</h3>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              Zero auto-credit posture: external crypto inflows undergo blockchain transaction hash verification prior to settlement.
            </p>
          </div>

          <div className="aeth-card p-5 space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-[#F2F1F7] text-[#FA6800] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-[#1A1D26]">Compliance &amp; Account Controls</h3>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              Protected by Firebase Authentication, KYC identity screening, and AML governance (Entity #AC-8921-EU).
            </p>
          </div>
        </section>

        {/* Quick Navigation Band */}
        <section className="rounded-3xl bg-[#FFF0E5] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#D95800]">
              <CheckCircle2 className="w-4 h-4" />
              <span>Ready to explore or sign in?</span>
            </div>
            <h2 className="text-xl font-bold text-[#1A1D26]">
              Start with HSBC Capital Today
            </h2>
            <p className="text-xs sm:text-sm text-[#6B7280]">
              Review our step-by-step onboarding guide, read answers in our FAQ, or contact our client support desk.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('how-it-works')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-[#1A1D26] text-xs font-bold cursor-pointer"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => onNavigate('faq')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-[#1A1D26] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#FA6800]" />
              <span>FAQ</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('contact')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-[#1A1D26] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LifeBuoy className="w-3.5 h-3.5 text-[#D81B60]" />
              <span>Support</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sign-up')}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold cursor-pointer"
            >
              Open Account
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
