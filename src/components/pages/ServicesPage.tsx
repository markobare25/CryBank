import React from 'react';
import { ArrowRight } from 'lucide-react';

interface ServicesPageProps {
  onNavigate: (view: string) => void;
}

export const ServicesPage: React.FC<ServicesPageProps> = ({ onNavigate }) => {
  const services = [
    {
      num: '01',
      title: 'Crypto Accounts & Custody',
      desc: 'Multi-asset account ledger supporting BTC, ETH, and USDT deposits, saved withdrawal wallets, and instant internal transfers.',
      features: ['Double-entry ledger reconciliation', 'Zero-fee internal transfers', 'CSV statements & receipts'],
    },
    {
      num: '02',
      title: 'Crypto Investment Plans',
      desc: 'Configurable investment plans across short and extended durations with transparent payout schedules and non-guaranteed projections.',
      features: ['Admin-governed rates', 'Clear maturity & early-exit terms', 'Credited interest tracking'],
    },
    {
      num: '03',
      title: 'Crypto Loans & Credit',
      desc: 'Flexible liquidity lines with interactive amortization calculators, transparent monthly interest quotes, and direct balance disbursement.',
      features: ['Full installment schedule preview', 'Underwriting review workflow', 'Real-time repayment history'],
    },
    {
      num: '04',
      title: 'AETHEL Mining & Security',
      desc: 'MPC custody paired with 24-hour AETHEL mining and tiered partner referral rewards.',
      features: ['FIPS 140-2 Level 3 custody', '24-hour active mining cycles', '1.5% referral commissions'],
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-[#0F2544] py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-14">
        {/* Header */}
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold text-[#9A6B16] uppercase tracking-wider">
            Crypto Banking Suite
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold text-[#0F2544] tracking-tight">
            Crypto Banking, Investments &amp; Credit.
          </h1>
          <p className="text-slate-600 text-base sm:text-lg leading-relaxed">
            Unified infrastructure for BTC, ETH, and USDT deposits and withdrawals, investment plans, lending, and AETHEL mining.
          </p>
        </div>

        {/* Services Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {services.map((srv) => (
            <div
              key={srv.num}
              className="p-8 rounded-2xl border border-slate-200 bg-white hover:border-blue-300 transition-colors space-y-6"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <span className="font-mono text-xs font-bold text-[#9A6B16]">SERVICE {srv.num}</span>
                <span className="text-[11px] font-mono text-slate-400">Institutional Client Tier</span>
              </div>
              <h3 className="text-xl font-bold text-[#0F2544]">{srv.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{srv.desc}</p>

              <div className="space-y-2.5 pt-2">
                {srv.features.map((f, i) => (
                  <div key={i} className="flex items-center gap-2.5 text-xs text-slate-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#B4822B] shrink-0" />
                    <span>{f}</span>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => onNavigate('client-dashboard')}
                  className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:underline transition-colors cursor-pointer"
                >
                  <span>Access in Banking Portal</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Advisory Consultation */}
        <div className="p-6 sm:p-8 rounded-2xl border border-[#E5DEC9] bg-[#FAF8F4] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h3 className="text-xl font-bold text-[#0F2544]">Need Bespoke Treasury or Credit Structuring?</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Connect with our relationship officers to review allocation terms, multi-signatory custody controls, or custom credit lines.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('contact')}
            className="w-full md:w-auto min-h-[44px] px-6 py-3 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl shadow-xs transition-colors whitespace-nowrap cursor-pointer text-center"
          >
            Contact Client Desk
          </button>
        </div>
      </div>
    </div>
  );
};
