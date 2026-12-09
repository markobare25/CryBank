import React from 'react';
import { ArrowRight } from 'lucide-react';

interface ServicesPageProps {
  onNavigate: (view: string) => void;
}

export const ServicesPage: React.FC<ServicesPageProps> = ({ onNavigate }) => {
  const services = [
    {
      num: '01',
      title: 'Digital Account & Multi-Asset Custody',
      desc: 'Dedicated multi-currency account ledger supporting audited BTC, ETH, USDT, and wire-settled USD balances with saved beneficiary rails and instant internal transfers.',
      features: ['Double-entry ledger reconciliation', 'Client-to-client instant transfers', 'Printable receipts & CSV statements'],
    },
    {
      num: '02',
      title: 'Treasury Investment Facilities',
      desc: 'Configurable investment plans spanning short-term liquidity reserves to long-horizon institutional notes, with transparent term lengths, payout schedules, and non-guaranteed projections.',
      features: ['Administrator-governed rates', 'Clear maturity & exit disclosures', 'Automated settlement batch accounting'],
    },
    {
      num: '03',
      title: 'Structured Credit & Loan Desk',
      desc: 'Flexible liquidity lines with interactive amortization calculators, transparent monthly interest quotes, structured underwriting review, and direct balance disbursement.',
      features: ['Full installment schedule preview', 'Underwriting & compliance workflow', 'Real-time repayment ledger history'],
    },
    {
      num: '04',
      title: 'AETHEL Validator & Custody Infrastructure',
      desc: 'Enterprise multi-party computation (MPC) custody paired with 24-hour AETHEL computational mining validators and tiered partner referral incentives.',
      features: ['FIPS 140-2 Level 3 security posture', '24-hour active validator governance', '1.5% partner investment commissions'],
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-12 lg:py-16 transition-colors">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Header */}
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Platform Financial Architecture
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Digital Banking, Treasury &amp; Credit Solutions.
          </h1>
          <p className="text-slate-600 dark:text-slate-300 text-base sm:text-lg leading-relaxed">
            Unified infrastructure connecting multi-rail custody, configurable treasury terms, structured credit facilities, and AETHEL validator mining.
          </p>
        </div>

        {/* Services Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {services.map((srv) => (
            <div
              key={srv.num}
              className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs hover:border-amber-400 transition-colors space-y-6"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">SERVICE {srv.num}</span>
                <span className="text-[11px] font-mono text-slate-400">Institutional Client Tier</span>
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">{srv.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{srv.desc}</p>

              <div className="space-y-2.5 pt-2">
                {srv.features.map((f, i) => (
                  <div key={i} className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                    <span>{f}</span>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => onNavigate('client-dashboard')}
                  className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline transition-colors cursor-pointer"
                >
                  <span>Access in Banking Portal</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Advisory Consultation */}
        <div className="p-6 sm:p-8 rounded-2xl border border-slate-800 bg-[#0B132B] text-white flex flex-col md:flex-row items-stretch md:items-center justify-between gap-6 shadow-md">
          <div className="space-y-2 max-w-xl">
            <h3 className="text-xl font-bold text-white">Need Bespoke Treasury or Credit Structuring?</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Connect with our relationship officers to review allocation terms, multi-signatory custody controls, or custom credit lines.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('contact')}
            className="w-full md:w-auto min-h-[44px] px-6 py-3 text-xs font-bold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-lg shadow-sm transition-all whitespace-nowrap cursor-pointer text-center"
          >
            Contact Client Desk
          </button>
        </div>
      </div>
    </div>
  );
};
