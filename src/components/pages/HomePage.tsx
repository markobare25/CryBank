import React, { useState } from 'react';
import {
  ArrowRight,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Zap,
  Clock,
  Landmark,
  ArrowLeftRight,
  ChevronDown,
  Lock,
  Building2,
} from 'lucide-react';
import { TOKEN_PRICE_USDT } from '../../lib/fintechData.ts';
import heroWealthImg from '../../assets/images/hero_fintech_wealth_1793984577656.jpg';
import miningCoreImg from '../../assets/images/fintech_mining_core_1794218673627.jpg';

interface HomePageProps {
  onNavigate: (view: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const faqs = [
    {
      q: 'What digital banking and treasury services does Aethelgard provide?',
      a: 'Aethelgard Capital provides an integrated client portal for multi-asset digital custody (USDT, BTC, ETH), bank wire deposit routing, instant internal account transfers, configurable treasury investment terms, structured credit facilities, and 24-hour AETHEL computational mining.',
    },
    {
      q: 'Is Aethelgard Capital a chartered or licensed depository bank?',
      a: 'No. Aethelgard Capital Management Ltd. is an institutional digital asset management, treasury, credit, and computational mining software platform—not a chartered depository bank, and client accounts are not insured by FDIC, FSCS, or FINMA deposit guarantee schemes.',
    },
    {
      q: 'How are investment returns structured and reported?',
      a: 'Available investment plans display configurable rates, durations, payment frequencies, and early withdrawal policies. All pre-investment estimates are strictly non-guaranteed projections, while your dashboard ledger tracks actual credited earnings separately.',
    },
    {
      q: 'How do client credit facilities and loan applications work?',
      a: 'Eligible clients can model loan amounts, durations, and full amortization schedules using the Loan Calculator before submitting an application. Approved applications are disbursed directly to your available account balance, with full repayment tracking.',
    },
    {
      q: 'How does AETHEL Mining work alongside digital banking?',
      a: 'Your 24-hour AETHEL validator runs independently inside the Mining hub at an index reference of $0.056 USDT per AETHEL token. Referral tiers expand daily caps from $5.00 USDT up to $500.00 USDT/day alongside 1.5% referral investment commissions.',
    },
  ];

  return (
    <div className="min-h-screen bg-white text-[#0F2544]">
      {/* 1. LIGHT INSTITUTIONAL HERO SECTION */}
      <section className="border-b border-slate-200 bg-gradient-to-b from-[#FAF8F4] to-white pt-12 pb-16 lg:pt-18 lg:pb-22">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="text-xs font-mono font-bold uppercase tracking-widest text-[#9A6B16]">
              Aethelgard Capital · Digital Banking &amp; Treasury Portal
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold text-[#0F2544] tracking-tight leading-[1.12]">
              Modern Digital Banking,{' '}
              <span className="text-[#9A6B16]">Treasury Yield,</span> &amp; Credit Infrastructure.
            </h1>

            <p className="text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed">
              Manage multi-asset accounts, execute instant internal transfers, allocate capital into structured treasury terms, access transparent lending facilities, and operate 24-hour AETHEL mining from one auditable ledger.
            </p>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 sm:gap-4 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('client-dashboard')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm transition-colors shadow-sm flex items-center justify-center gap-2 group cursor-pointer"
              >
                <span>Open Banking Portal</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('opportunities')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#0F2544] font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <TrendingUp className="w-4 h-4 text-[#9A6B16]" />
                <span>Explore Investment Plans</span>
              </button>
            </div>

            <div className="pt-6 border-t border-[#E5DEC9] flex flex-wrap items-center gap-4 sm:gap-6 text-xs text-slate-600 font-mono">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#9A6B16] shrink-0" />
                <span>Double-Entry Ledger Accounting</span>
              </div>
              <span className="hidden sm:inline text-slate-300">·</span>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#9A6B16] shrink-0" />
                <span>24-Hour AETHEL Mining (${TOKEN_PRICE_USDT.toFixed(3)})</span>
              </div>
              <span className="hidden sm:inline text-slate-300">·</span>
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#9A6B16] shrink-0" />
                <span>Verified Custody &amp; Wire Rails</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-lg">
              <img
                src={heroWealthImg}
                alt="Aethelgard Capital Institutional Banking Architecture"
                className="w-full h-72 sm:h-80 object-cover"
              />
              <div className="p-5 bg-[#FAF8F4] border-t border-slate-200 grid grid-cols-3 gap-4 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-slate-500 text-[10px] uppercase">Treasury Terms</div>
                  <div className="text-[#0F2544] font-bold mt-0.5">4 – 52 Weeks</div>
                </div>
                <div>
                  <div className="text-slate-500 text-[10px] uppercase">Credit Desk</div>
                  <div className="text-[#9A6B16] font-bold mt-0.5">From 1.15%/mo</div>
                </div>
                <div>
                  <div className="text-slate-500 text-[10px] uppercase">Transfers</div>
                  <div className="text-emerald-700 font-bold mt-0.5">Instant P2P</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. CORE BANKING & WEALTH SUITE (Asymmetric Institutional Grid) */}
      <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-b border-slate-200">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <span className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider">
              Unified Financial Architecture
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F2544] tracking-tight mt-1">
              Core Digital Banking Capabilities
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Every module reconciles directly against your double-entry client ledger.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('services')}
            className="min-h-[44px] text-xs font-bold text-blue-700 hover:underline flex items-center gap-1 self-start md:self-auto cursor-pointer"
          >
            <span>Explore Full Capabilities</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              icon: Wallet,
              title: 'Multi-Rail Funding',
              desc: 'Verified crypto custody (BTC, ETH, USDT) and compliance-reviewed bank wire deposit requests with zero auto-credit risk.',
              tag: 'Admin Verified Credit',
            },
            {
              icon: TrendingUp,
              title: 'Treasury Investments',
              desc: 'Compare configurable packages, model non-guaranteed projections, and monitor actual credited interest per term.',
              tag: 'Transparent Term Rules',
            },
            {
              icon: Landmark,
              title: 'Credit & Lending Desk',
              desc: 'Calculate monthly amortization schedules, apply for credit lines, submit underwriting details, and repay online.',
              tag: 'Full Amortization Desk',
            },
            {
              icon: ArrowLeftRight,
              title: 'Internal Ledger Transfers',
              desc: 'Verify recipient Client IDs or emails and settle zero-fee account transfers with printable statement receipts.',
              tag: 'Atomic Settlement Rail',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="p-6 rounded-2xl border border-slate-200 bg-white flex flex-col justify-between space-y-5 hover:border-blue-300 transition-colors"
              >
                <div className="space-y-3">
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#E5DEC9] text-[#0F2544] w-fit">
                    <Icon className="w-5 h-5 text-[#9A6B16]" />
                  </div>
                  <h3 className="font-bold text-base text-[#0F2544]">{item.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
                <div className="pt-3 border-t border-slate-100 font-mono text-[11px] font-bold text-[#9A6B16]">
                  {item.tag}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. AETHEL MINING & ONBOARDING SPOTLIGHT (Soft Ivory Surface) */}
      <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-b border-slate-200">
        <div className="p-6 sm:p-10 rounded-3xl border border-[#E5DEC9] bg-[#FAF8F4] flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-10">
          <div className="space-y-5 max-w-xl w-full">
            <div className="text-xs font-bold uppercase tracking-widest font-mono text-[#9A6B16] flex items-center gap-2">
              <Zap className="w-4 h-4" />
              <span>Computational Protocol Mining</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F2544] tracking-tight">
              AETHEL Mining at ${TOKEN_PRICE_USDT.toFixed(3)} USDT
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Operate your 24-hour AETHEL validator node directly alongside your banking accounts. Daily caps scale from $5.00 USDT up to $500.00 USDT across verified referral tiers.
            </p>
            <div className="flex flex-col sm:flex-row flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('mining')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Open Mining Operations</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('referrals')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3 rounded-xl border border-slate-300 bg-white text-[#0F2544] font-bold text-xs hover:bg-slate-50 flex items-center justify-center cursor-pointer"
              >
                <span>View Referral Tiers</span>
              </button>
            </div>
          </div>

          <div className="w-full lg:w-96 rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
            <img
              src={miningCoreImg}
              alt="AETHEL Validator Network"
              className="w-full h-44 object-cover"
            />
            <div className="p-5 space-y-2">
              <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-100">
                <span className="text-slate-500">Validator Reference</span>
                <span className="font-mono text-[#9A6B16] font-bold">1.45 TH/s Base</span>
              </div>
              <div className="text-xs text-slate-600">
                24-Hour Cycle Governance: Automatically closes after 23:59:59 for manual cycle validation.
              </div>
            </div>
          </div>
        </div>

        {/* Concise Regulatory Clarity Strip */}
        <div className="mt-8 p-5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-start sm:items-center gap-4">
          <Building2 className="w-5 h-5 text-[#9A6B16] shrink-0" />
          <div className="text-xs text-slate-600 leading-relaxed">
            <strong className="text-[#0F2544]">Platform Regulatory Notice:</strong> Aethelgard Capital Management Ltd. is an institutional digital asset management, treasury, credit, and computational mining software platform—not a chartered or licensed depository bank. Projected investment figures are illustrative and non-guaranteed.
          </div>
        </div>
      </section>

      {/* 4. FAQ SECTION */}
      <section className="py-16 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center space-y-2 mb-10">
          <span className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider">
            Clear Guidance
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F2544] tracking-tight">
            Frequently Asked Questions
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Key details regarding account custody, treasury investments, loans, transfers, and AETHEL mining.
          </p>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full min-h-[44px] p-4 sm:p-5 text-left flex items-center justify-between gap-4 font-bold text-sm text-[#0F2544] hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                      isOpen ? 'rotate-180 text-blue-700' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
