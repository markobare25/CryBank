import React from 'react';
import { Shield, Landmark, Scale, CheckCircle2 } from 'lucide-react';
import leadershipImg from '../../assets/images/corporate_leadership_1793984578343.jpg';

interface AboutPageProps {
  onNavigate: (view: string) => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onNavigate }) => {
  return (
    <div className="min-h-screen bg-slate-50 text-[#0F2544] py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Page Header */}
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider">
            About Aethelgard Capital
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold text-[#0F2544] tracking-tight">
            Institutional Digital Wealth &amp; Credit Architecture.
          </h1>
          <p className="text-slate-600 text-base sm:text-lg leading-relaxed">
            Founded in Geneva with regional desks in London and Singapore, Aethelgard Capital delivers disciplined treasury allocations, structured credit lines, instant ledger transfers, and verified digital asset custody.
          </p>
        </div>

        {/* Corporate Visual & Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7">
            <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-md bg-white">
              <img
                src={leadershipImg}
                alt="Aethelgard Capital Executive Boardroom"
                className="w-full h-80 sm:h-96 object-cover"
              />
            </div>
          </div>
          <div className="lg:col-span-5 space-y-6">
            <h3 className="text-2xl font-bold text-[#0F2544] tracking-tight">
              Fiduciary Discipline in Digital Finance
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every client balance, treasury commitment, loan disbursement, and repayment is tracked inside an auditable double-entry ledger. We operate strictly as a digital asset wealth, credit, and computational mining software platform—not a licensed depository bank.
            </p>
            <div className="space-y-3 pt-2 text-xs text-slate-700">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Registered entity (#AC-8921-EU) with verified compliance controls</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Double-entry ledger ensuring 100% transaction reconciliation</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Segregated multi-party computation (MPC) custody posture</span>
              </div>
            </div>
          </div>
        </div>

        {/* Core Institutional Pillars */}
        <div className="space-y-8">
          <div className="max-w-2xl">
            <div className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider mb-1">
              Foundational Values
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0F2544]">Our Operating Principles</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-3">
              <Scale className="w-6 h-6 text-[#9A6B16]" />
              <h4 className="text-base font-semibold text-[#0F2544]">Auditable Ledger Integrity</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Every deposit, internal transfer, treasury payout, and loan repayment is written to an immutable ledger with distinct transaction references. We clearly separate projected figures from actual realized earnings.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-3">
              <Shield className="w-6 h-6 text-blue-700" />
              <h4 className="text-base font-semibold text-[#0F2544]">Zero Auto-Credit Custody</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Unverified screenshots or pending deposit forms never alter client balances automatically. Every external inflow requires consensus or administrator verification prior to settlement.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-3">
              <Landmark className="w-6 h-6 text-[#9A6B16]" />
              <h4 className="text-base font-semibold text-[#0F2544]">Transparent Credit &amp; Risk</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Borrowers inspect complete monthly amortization schedules prior to submitting credit requests, backed by strict KYC/AML compliance governance.
              </p>
            </div>
          </div>
        </div>

        {/* Leadership & Executive Board */}
        <div className="space-y-8 border-t border-slate-200 pt-14">
          <div className="max-w-2xl">
            <div className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider mb-1">
              Executive Committee
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0F2544]">Leadership &amp; Oversight</h2>
            <p className="text-slate-600 text-sm mt-2">
              Seasoned professionals spanning quantitative finance, risk engineering, and compliance law.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-2">
              <div className="text-base font-bold text-[#0F2544]">Marcus Vance, CFA</div>
              <div className="text-xs font-mono text-[#9A6B16] font-semibold">Chief Investment Officer (CIO)</div>
              <p className="text-xs text-slate-600 leading-relaxed pt-2">
                Former Head of Quantitative Trading at Credit Suisse Asset Management. 19 years specializing in volatility arbitrage and institutional fixed-income liquidity.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-2">
              <div className="text-base font-bold text-[#0F2544]">Dr. Aris Thorne</div>
              <div className="text-xs font-mono text-[#9A6B16] font-semibold">Chief Risk Officer (CRO)</div>
              <p className="text-xs text-slate-600 leading-relaxed pt-2">
                Ph.D. in Computational Mathematics from ETH Zurich. Specialist in cryptographic verification, credit risk modeling, and liquidity stress-testing.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-2">
              <div className="text-base font-bold text-[#0F2544]">Victoria Lindholm, LL.M.</div>
              <div className="text-xs font-mono text-[#9A6B16] font-semibold">Head of Legal &amp; Compliance</div>
              <p className="text-xs text-slate-600 leading-relaxed pt-2">
                Specialist in European digital asset regulations (MiCA), cross-border securities compliance, and anti-money laundering governance.
              </p>
            </div>
          </div>
        </div>

        {/* CTA */}
        <div className="p-8 rounded-2xl border border-[#E5DEC9] bg-[#FAF8F4] text-center space-y-4">
          <h3 className="text-2xl font-bold text-[#0F2544]">Open Your Aethelgard Account</h3>
          <p className="text-sm text-slate-600 max-w-xl mx-auto">
            Access institutional digital asset custody, treasury allocations, credit modeling, and 24-hour AETHEL mining.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onNavigate('sign-up')}
              className="w-full sm:w-auto min-h-[44px] px-6 py-3 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
            >
              Open an Account Today
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
