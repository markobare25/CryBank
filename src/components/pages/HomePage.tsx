import React, { useState } from 'react';
import {
  ArrowRight,
  TrendingUp,
  Wallet,
  Zap,
  Landmark,
  ArrowLeftRight,
  ChevronDown,
  ShieldCheck,
} from 'lucide-react';
import { TOKEN_PRICE_USDT } from '../../lib/fintechData.ts';

interface HomePageProps {
  onNavigate: (view: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const faqs = [
    {
      q: 'What banking services does Aethelgard offer?',
      a: 'BTC, ETH, and USDT deposits and withdrawals, instant internal transfers, investment plans, crypto loans, and 24-hour AETHEL mining.',
    },
    {
      q: 'Is Aethelgard Capital a chartered bank?',
      a: 'No. Aethelgard Capital Management Ltd. is a crypto banking, investment, lending, and mining platform—not a chartered depository bank.',
    },
    {
      q: 'How do investments and loans work?',
      a: 'Preview projected yields or loan schedules before confirming. All actual earnings, disbursements, and repayments post to your ledger.',
    },
    {
      q: 'How does AETHEL mining work?',
      a: 'Run 24-hour mining cycles at $0.056 USDT per AETHEL. Referral tiers increase daily caps from $5.00 up to $500.00 USDT.',
    },
  ];

  const products = [
    {
      title: 'Accounts & Transfers',
      stat: 'BTC · ETH · USDT · Instant P2P',
      cta: 'Open Account',
      target: 'sign-up',
      icon: Wallet,
    },
    {
      title: 'Invest',
      stat: 'Terms: 4 – 52 Weeks',
      cta: 'Explore Plans',
      target: 'opportunities',
      icon: TrendingUp,
    },
    {
      title: 'Borrow',
      stat: 'Rates from 1.15% / mo',
      cta: 'View Loans',
      target: 'sign-in',
      icon: Landmark,
    },
    {
      title: 'Mining',
      stat: `AETHEL: $${TOKEN_PRICE_USDT.toFixed(3)} USDT`,
      cta: 'Open Mining',
      target: 'mining',
      icon: Zap,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] pb-14">
      <div className="max-w-6xl mx-auto sm:px-6 lg:px-8 sm:pt-6 space-y-6">
        {/* Magenta-to-Orange Rounded Gradient Hero Card */}
        <section className="aeth-gradient text-white rounded-b-[28px] sm:rounded-3xl px-5 pt-8 pb-9 sm:px-10 sm:py-12 relative overflow-hidden shadow-md">
          <svg
            aria-hidden="true"
            viewBox="0 0 360 220"
            className="pointer-events-none absolute -top-6 right-0 w-80 h-60 opacity-15"
            fill="none"
          >
            <path
              d="M95 -10 V105 C95 148 130 175 180 175 H250 C285 175 305 152 305 122 C305 92 285 70 250 70 H175 C150 70 135 86 135 108"
              stroke="white"
              strokeWidth="42"
              strokeLinecap="round"
            />
          </svg>

          <div className="relative z-10 max-w-3xl mx-auto text-center space-y-5">
            <div className="text-xs font-semibold uppercase tracking-widest text-white/90">
              Aethelgard Capital
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
              Simple Crypto Banking, Investments &amp; Mining
            </h1>
            <p className="text-sm sm:text-base text-white/90 max-w-xl mx-auto">
              Manage BTC, ETH, and USDT balances, invest, borrow, transfer, and mine AETHEL in one place.
            </p>

            {/* Primary Actions */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('sign-up')}
                className="min-h-[46px] px-7 py-3 rounded-2xl bg-white text-[#D81B60] hover:bg-white/95 font-bold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Open Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('sign-in')}
                className="min-h-[46px] px-7 py-3 rounded-2xl bg-white/20 hover:bg-white/30 text-white font-bold text-sm backdrop-blur-xs flex items-center justify-center cursor-pointer"
              >
                <span>Sign In</span>
              </button>
            </div>

            {/* Translucent Quick Icons Row */}
            <div className="pt-4 flex items-center justify-center gap-5 sm:gap-8">
              {[
                { label: 'Accounts', icon: Wallet, target: 'services' },
                { label: 'Invest', icon: TrendingUp, target: 'opportunities' },
                { label: 'Transfer', icon: ArrowLeftRight, target: 'how-it-works' },
                { label: 'Mining', icon: Zap, target: 'mining' },
              ].map((qa) => {
                const Icon = qa.icon;
                return (
                  <button
                    key={qa.label}
                    type="button"
                    onClick={() => onNavigate(qa.target)}
                    className="flex flex-col items-center gap-2 group cursor-pointer"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-white/25 group-hover:bg-white/35 flex items-center justify-center text-white transition-all">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-medium text-white">{qa.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <div className="px-4 sm:px-0 space-y-6">
          {/* Soft Peach Notice Banner */}
          <div className="rounded-2xl bg-[#FFF0E5] px-5 py-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(250,104,0,0.06)]">
            <div className="w-11 h-11 rounded-full bg-[#FA6800] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <p className="text-xs sm:text-sm font-medium text-[#1A1D26]">
              Multi-asset ledger · Instant internal transfers · 24-hour AETHEL mining at ${TOKEN_PRICE_USDT.toFixed(3)} USDT.
            </p>
          </div>

          {/* Product Cards Grid */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {products.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="aeth-card p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-[#1A1D26]">{item.title}</h2>
                    <button
                      type="button"
                      onClick={() => onNavigate(item.target)}
                      className="px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-semibold cursor-pointer"
                    >
                      View
                    </button>
                  </div>
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-full bg-[#F2F1F7] text-[#1A1D26] flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs text-[#6B7280] font-mono tabular-nums">{item.stat}</div>
                      <button
                        type="button"
                        onClick={() => onNavigate(item.target)}
                        className="text-xs font-semibold text-[#FA6800] hover:underline cursor-pointer"
                      >
                        {item.cta}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Concise Key Metrics Card */}
          <section className="aeth-card p-5 grid grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-[11px] text-[#6B7280]">Assets</div>
              <div className="text-sm sm:text-base font-extrabold font-mono text-[#1A1D26] mt-0.5">
                BTC · ETH · USDT
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">Loan Rates</div>
              <div className="text-sm sm:text-base font-extrabold font-mono text-[#FA6800] mt-0.5">
                From 1.15%/mo
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">Referral Comm.</div>
              <div className="text-sm sm:text-base font-extrabold font-mono text-emerald-600 mt-0.5">
                1.5%
              </div>
            </div>
          </section>

          {/* Concise FAQ */}
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-[#1A1D26] px-1">FAQ</h2>
            <div className="space-y-2.5">
              {faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={idx} className="aeth-card overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full min-h-[48px] p-4 sm:p-5 text-left flex items-center justify-between gap-4 font-bold text-xs sm:text-sm text-[#1A1D26] hover:bg-[#F3F2F8]/50 transition-colors cursor-pointer"
                    >
                      <span>{faq.q}</span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 text-[#6B7280] transition-transform ${
                          isOpen ? 'rotate-180 text-[#FA6800]' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-4 sm:px-5 pb-4 text-xs text-[#6B7280] leading-relaxed border-t border-slate-100 pt-3">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
