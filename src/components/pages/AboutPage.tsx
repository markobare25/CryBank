import React from 'react';
import { Shield, Landmark, Scale, CheckCircle2 } from 'lucide-react';
import leadershipImg from '../../assets/images/corporate_leadership_1793984578343.jpg';

interface AboutPageProps {
  onNavigate: (view: string) => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onNavigate }) => {
  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-6 sm:py-10">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Gradient Header Card */}
        <div className="aeth-gradient rounded-3xl p-6 sm:p-10 text-white shadow-[0_14px_34px_rgba(216,27,96,0.22)] relative overflow-hidden">
          <svg
            className="pointer-events-none absolute -top-12 -right-8 w-64 h-64 opacity-15"
            viewBox="0 0 200 200"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="120" cy="70" r="64" stroke="white" strokeWidth="18" />
            <path d="M20 140C65 95 135 165 180 110" stroke="white" strokeWidth="14" strokeLinecap="round" />
          </svg>
          <div className="relative max-w-2xl space-y-3">
            <div className="text-xs font-semibold text-white/85 uppercase tracking-wider">
              Aethelgard Capital
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Crypto Banking &amp; Asset Management
            </h1>
            <p className="text-white/90 text-sm sm:text-base leading-relaxed">
              Crypto custody, investment plans, credit lines, instant transfers, and AETHEL promotional mining across Geneva, London, and Singapore.
            </p>
          </div>
        </div>

        {/* Corporate Visual & Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-6">
            <div className="aeth-card overflow-hidden p-2">
              <img
                src={leadershipImg}
                alt="Aethelgard Capital Executive Boardroom"
                className="w-full h-72 sm:h-80 object-cover rounded-xl"
              />
            </div>
          </div>
          <div className="lg:col-span-6 aeth-card p-6 sm:p-8 space-y-4">
            <h2 className="text-xl sm:text-2xl font-bold text-[#1A1D26]">
              Double-Entry Ledger Discipline
            </h2>
            <p className="text-sm text-[#6B7280] leading-relaxed">
              Every balance, investment commitment, loan disbursement, and repayment is tracked inside an auditable double-entry ledger. Aethelgard Capital operates as a crypto banking, investment, lending, and promotional rewards platform—not a licensed depository bank.
            </p>
            <div className="space-y-2.5 pt-1 text-xs text-[#1A1D26] font-medium">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#FA6800] shrink-0" />
                <span>Registered entity (#AC-8921-EU) with verified compliance controls</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#FA6800] shrink-0" />
                <span>Double-entry ledger ensuring 100% transaction reconciliation</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#FA6800] shrink-0" />
                <span>Segregated multi-party computation (MPC) custody posture</span>
              </div>
            </div>
          </div>
        </div>

        {/* Operating Principles */}
        <div className="space-y-4">
          <h2 className="text-xl font-bold text-[#1A1D26] px-1">Operating Principles</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            <div className="aeth-card p-5 sm:p-6 space-y-3">
              <div className="w-10 h-10 rounded-full bg-[#F2F1F7] text-[#FA6800] flex items-center justify-center">
                <Scale className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-[#1A1D26]">Auditable Ledger Integrity</h3>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Deposits, transfers, payouts, and repayments carry unique ledger references, clearly separating projected estimates from realized earnings.
              </p>
            </div>

            <div className="aeth-card p-5 sm:p-6 space-y-3">
              <div className="w-10 h-10 rounded-full bg-[#F2F1F7] text-[#D81B60] flex items-center justify-center">
                <Shield className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-[#1A1D26]">Zero Auto-Credit Custody</h3>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Unverified deposit forms never alter client balances automatically. Every external inflow requires TX verification prior to settlement.
              </p>
            </div>

            <div className="aeth-card p-5 sm:p-6 space-y-3">
              <div className="w-10 h-10 rounded-full bg-[#F2F1F7] text-[#FA6800] flex items-center justify-center">
                <Landmark className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-[#1A1D26]">Transparent Credit &amp; Risk</h3>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Borrowers review full monthly amortization schedules prior to applying, supported by KYC/AML governance.
              </p>
            </div>
          </div>
        </div>

        {/* Leadership */}
        <div className="space-y-4">
          <h2 className="text-xl font-bold text-[#1A1D26] px-1">Leadership &amp; Oversight</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            <div className="aeth-card p-5 sm:p-6 space-y-1.5">
              <div className="text-base font-bold text-[#1A1D26]">Marcus Vance, CFA</div>
              <div className="text-xs font-semibold text-[#FA6800]">Chief Investment Officer (CIO)</div>
              <p className="text-xs text-[#6B7280] leading-relaxed pt-1.5">
                19 years in quantitative volatility arbitrage and institutional fixed-income liquidity.
              </p>
            </div>

            <div className="aeth-card p-5 sm:p-6 space-y-1.5">
              <div className="text-base font-bold text-[#1A1D26]">Dr. Aris Thorne</div>
              <div className="text-xs font-semibold text-[#FA6800]">Chief Risk Officer (CRO)</div>
              <p className="text-xs text-[#6B7280] leading-relaxed pt-1.5">
                Ph.D. in Computational Mathematics (ETH Zurich), specializing in credit modeling and custody stress-testing.
              </p>
            </div>

            <div className="aeth-card p-5 sm:p-6 space-y-1.5">
              <div className="text-base font-bold text-[#1A1D26]">Victoria Lindholm, LL.M.</div>
              <div className="text-xs font-semibold text-[#FA6800]">Head of Legal &amp; Compliance</div>
              <p className="text-xs text-[#6B7280] leading-relaxed pt-1.5">
                Specialist in European digital asset regulation (MiCA) and cross-border AML governance.
              </p>
            </div>
          </div>
        </div>

        {/* Soft Peach CTA Card */}
        <div className="rounded-3xl bg-[#FFF0E5] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-xl font-bold text-[#1A1D26]">Open Your Aethelgard Account</h3>
            <p className="text-xs sm:text-sm text-[#6B7280]">
              Access crypto custody, investments, credit facilities, and 24-hour AETHEL mining.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('sign-up')}
            className="w-full sm:w-auto min-h-[44px] px-6 py-3 text-xs font-bold text-white bg-[#FA6800] hover:bg-[#E05A00] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open an Account
          </button>
        </div>
      </div>
    </div>
  );
};
