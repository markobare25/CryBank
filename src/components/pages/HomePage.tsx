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
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* 1. HERO SECTION */}
      <section className="relative overflow-hidden bg-[#0B132B] text-white border-b border-slate-800 pt-14 pb-18 lg:pt-20 lg:pb-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="text-xs font-mono font-bold uppercase tracking-widest text-amber-400">
              Aethelgard Capital · Digital Banking &amp; Treasury Portal
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.12]">
              Modern Digital Banking,{' '}
              <span className="text-amber-400">Treasury Yield,</span> &amp; Credit Infrastructure.
            </h1>

            <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
              Manage multi-asset accounts, execute instant internal transfers, allocate capital into structured treasury terms, access transparent lending facilities, and run 24-hour AETHEL mining from one auditable ledger.
            </p>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 sm:gap-4 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('client-dashboard')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-all shadow-lg flex items-center justify-center gap-2 group cursor-pointer"
              >
                <span>Open Banking Portal</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('opportunities')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3.5 rounded-xl border border-slate-700 bg-slate-900/70 hover:bg-slate-800 text-white font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <TrendingUp className="w-4 h-4 text-amber-400" />
                <span>Explore Investment Plans</span>
              </button>
            </div>

            <div className="pt-6 border-t border-slate-800 flex flex-wrap items-center gap-4 sm:gap-6 text-xs text-slate-300 font-mono">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Double-Entry Ledger Accounting</span>
              </div>
              <span className="hidden sm:inline text-slate-600">·</span>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>24-Hour AETHEL Mining (${TOKEN_PRICE_USDT.toFixed(3)})</span>
              </div>
              <span className="hidden sm:inline text-slate-600">·</span>
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Verified Custody &amp; Wire Rails</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 shadow-2xl">
              <img
                src="/src/assets/images/hero_fintech_wealth_1793984577656.jpg"
                alt="Aethelgard Capital Institutional Banking Architecture"
                className="w-full h-72 sm:h-80 object-cover"
              />
              <div className="p-5 bg-slate-900/95 border-t border-slate-800 grid grid-cols-3 gap-4 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-slate-400 text-[10px] uppercase">Treasury Terms</div>
                  <div className="text-white font-bold mt-0.5">4 – 52 Weeks</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[10px] uppercase">Credit Desk</div>
                  <div className="text-amber-400 font-bold mt-0.5">From 1.15%/mo</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[10px] uppercase">Transfers</div>
                  <div className="text-emerald-400 font-bold mt-0.5">Instant P2P</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. CORE BANKING & WEALTH SUITE */}
      <section className="py-18 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
          <div>
            <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
              Unified Financial Architecture
            </span>
            <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-1">
              Core Digital Banking Capabilities
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Every module reads and reconciles directly against your verified client ledger.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('client-dashboard')}
            className="min-h-[44px] text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 self-start md:self-auto cursor-pointer"
          >
            <span>Launch Client Portal</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
          <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B132B] dark:text-amber-400 w-fit">
                <Wallet className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Multi-Rail Funding</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Verified crypto custody (BTC, ETH, USDT) and compliance-reviewed bank wire deposit requests.
              </p>
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
              Admin Verified Credit
            </div>
          </div>

          <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B132B] dark:text-amber-400 w-fit">
                <TrendingUp className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Treasury Investments</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Browse configurable packages, model non-guaranteed projections, and track maturity &amp; earned yield.
              </p>
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
              Transparent Term Rules
            </div>
          </div>

          <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B132B] dark:text-amber-400 w-fit">
                <Landmark className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Credit &amp; Lending</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Calculate amortization schedules, apply for loans, submit underwriting info, and repay online.
              </p>
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
              Full Amortization Desk
            </div>
          </div>

          <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B132B] dark:text-amber-400 w-fit">
                <ArrowLeftRight className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Internal Transfers</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Look up recipient Account IDs (`CLT-XXXX`) or emails and settle zero-friction ledger transfers.
              </p>
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
              Atomic Idempotent Rail
            </div>
          </div>

          <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B132B] dark:text-amber-400 w-fit">
                <Zap className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">AETHEL Mining</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Run 24-hour computational validator cycles with referral-tiered daily caps up to $500 USDT.
              </p>
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
              ${TOKEN_PRICE_USDT.toFixed(3)} USDT Index
            </div>
          </div>
        </div>
      </section>

      {/* 3. HOW IT WORKS (5 steps) */}
      <section className="py-18 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800">
        <div className="text-center max-w-3xl mx-auto space-y-3 mb-14">
          <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Operational Process
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            How Aethelgard Operates
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Built for private wealth clients, digital treasury managers, and credit applicants.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            {
              num: '01',
              title: 'Open Account & Complete KYC',
              desc: 'Register your digital banking profile, receive a unique Client ID (CLT-XXXX), and enable two-factor security controls.',
            },
            {
              num: '02',
              title: 'Fund via Custody or Wire Rail',
              desc: 'Deposit via verified BTC, ETH, USDT custody addresses or submit a bank wire settlement request for compliance review.',
            },
            {
              num: '03',
              title: 'Allocate Treasury Investments',
              desc: 'Compare administrator-configured plans, inspect non-guaranteed projected yields, and monitor real earnings per term.',
            },
            {
              num: '04',
              title: 'Access Structured Credit Lines',
              desc: 'Simulate monthly repayments with our amortization calculator, submit applications, and manage disbursements & repayments.',
            },
            {
              num: '05',
              title: 'Transfer, Mine & Export Statements',
              desc: 'Send instant internal transfers, operate 24-hour AETHEL mining validators, and print verified ledger receipts anytime.',
            },
          ].map((s) => (
            <div
              key={s.num}
              className="p-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 shadow-xs"
            >
              <div className="w-11 h-11 rounded-xl bg-[#0B132B] dark:bg-amber-500 text-amber-400 dark:text-slate-950 font-mono text-lg font-bold flex items-center justify-center">
                {s.num}
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{s.title}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. MINING SPOTLIGHT */}
      <section className="py-18 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800">
        <div className="p-6 sm:p-12 rounded-3xl border border-slate-800 bg-[#0B132B] text-white flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-10">
          <div className="space-y-5 max-w-xl w-full">
            <div className="text-xs font-bold uppercase tracking-widest font-mono text-amber-400 flex items-center gap-2">
              <Zap className="w-4 h-4" />
              <span>Computational Protocol Mining</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
              AETHEL Mining at $0.056 USDT
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Operate your 24-hour AETHEL validator node directly alongside your banking accounts. Daily caps scale from $5 USDT up to $500 USDT across verified referral tiers.
            </p>
            <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:gap-4 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('mining')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Open Mining Operations</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('referrals')}
                className="w-full sm:w-auto min-h-[44px] px-6 py-3 rounded-xl border border-slate-700 text-slate-200 font-bold text-xs hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <span>View Referral Tiers</span>
              </button>
            </div>
          </div>

          <div className="w-full lg:w-96 rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden shadow-lg">
            <img
              src="/src/assets/images/fintech_mining_core_1794218673627.jpg"
              alt="AETHEL Validator Network"
              className="w-full h-44 object-cover"
            />
            <div className="p-5 space-y-2">
              <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-800">
                <span className="text-slate-400">Validator Reference</span>
                <span className="font-mono text-amber-400 font-bold">1.45 TH/s Base</span>
              </div>
              <div className="text-xs text-slate-400">
                24-Hour Cycle Governance: Automatically closes after 23:59:59 for manual cycle validation.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. REGULATORY CLARITY NOTICE */}
      <section className="py-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800">
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col sm:flex-row items-start sm:items-center gap-4">
          <Building2 className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0" />
          <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <strong className="text-slate-900 dark:text-white">Platform Regulatory Notice:</strong> Aethelgard Capital Management Ltd. is an institutional digital asset management, treasury, credit, and computational mining software platform—not a chartered or licensed depository bank. Projected investment figures are illustrative and non-guaranteed.
          </div>
        </div>
      </section>

      {/* 6. FAQ SECTION */}
      <section className="py-18 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center space-y-3 mb-12">
          <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Clear Guidance
          </span>
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Frequently Asked Questions
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Key details regarding account custody, treasury investments, loans, transfers, and AETHEL mining.
          </p>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full min-h-[44px] p-4 sm:p-5 text-left flex items-center justify-between gap-4 font-bold text-sm text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-amber-500' : ''}`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed border-t border-slate-100 dark:border-slate-800/60 pt-3">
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
