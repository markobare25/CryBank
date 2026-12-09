import React, { useState } from 'react';
import {
  Wallet,
  ArrowLeftRight,
  Zap,
  ArrowRight,
  TrendingUp,
  Users,
  Landmark,
} from 'lucide-react';

interface HowItWorksPageProps {
  onNavigate: (view: string) => void;
}

export const HowItWorksPage: React.FC<HowItWorksPageProps> = ({ onNavigate }) => {
  const [activeStep, setActiveStep] = useState<number>(0);

  const steps = [
    {
      num: '01',
      title: 'Digital Account Opening & KYC',
      icon: Wallet,
      summary: 'Create your institutional banking profile with Client ID assignment and 2FA security.',
      details: [
        'Register in under 60 seconds and receive your dedicated Client ID (e.g., CLT-8921).',
        'Submit identity verification (KYC) directly from your Accounts tab for elevated credit limits.',
        'Protect access and withdrawals with two-factor security preferences.',
      ],
    },
    {
      num: '02',
      title: 'Verified Deposits & Internal Transfers',
      icon: ArrowLeftRight,
      summary: 'Fund your available balance via audited crypto custody or compliance-reviewed bank wire.',
      details: [
        'Submit BTC, ETH, or USDT deposits with blockchain transaction hashes for consensus review.',
        'Initiate bank/wire gateway requests with proof notes—never auto-credited prior to compliance sign-off.',
        'Transfer funds instantaneously to other verified Aethelgard clients by Client ID or email.',
      ],
    },
    {
      num: '03',
      title: 'Treasury Investment Allocation',
      icon: TrendingUp,
      summary: 'Select administrator-configured investment plans and track projected vs. actual earnings.',
      details: [
        'Review minimum/maximum limits, durations, payout frequencies, and early redemption conditions.',
        'Monitor accrued earnings and maturity schedules directly inside your Investments portfolio.',
        'All projected returns are explicitly labeled non-guaranteed and reconciled against your ledger.',
      ],
    },
    {
      num: '04',
      title: 'Credit Facilities & Loan Amortization',
      icon: Landmark,
      summary: 'Model monthly repayments with the Loan Calculator and apply for direct account disbursement.',
      details: [
        'Select a loan facility, choose your amount and repayment duration, and inspect full schedules.',
        'Respond seamlessly if underwriters request additional information prior to approval.',
        'Disbursed principal credits directly to Available Balance, with real-time repayment history.',
      ],
    },
    {
      num: '05',
      title: 'AETHEL Mining & Partner Network',
      icon: Users,
      summary: 'Operate 24-hour validator mining cycles alongside referral tier boosts and 1.5% commissions.',
      details: [
        'Start 24-hour mining cycles inside your dashboard or dedicated Mining operations view.',
        'Earn 1.5% commission on referred client investments and scale mining caps up to $500 USDT/day.',
        'Download CSV statements or print official transaction receipts at any time.',
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors py-12 lg:py-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        {/* Page Header */}
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Operational Blueprint
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            How Aethelgard Digital Banking Works
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            A structured five-step workflow connecting multi-rail deposits, treasury investments, lending, transfers, and AETHEL mining.
          </p>
        </div>

        {/* 5 Step Interactive Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            const isSelected = activeStep === idx;
            return (
              <div
                key={step.num}
                onClick={() => setActiveStep(idx)}
                className={`p-6 sm:p-8 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between space-y-6 ${
                  isSelected
                    ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 shadow-md ring-2 ring-amber-500/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-2xl font-black font-mono text-[#0B132B] dark:text-amber-400">
                      {step.num}
                    </span>
                    <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B132B] dark:text-amber-400">
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>

                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {step.title}
                  </h3>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                    {step.summary}
                  </p>

                  <ul className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    {step.details.map((detail, dIdx) => (
                      <li key={dIdx} className="flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0 mt-1.5" />
                        <span>{detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-2 text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider flex items-center gap-1">
                  <span>Stage {idx + 1} of 5</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Callout */}
        <div className="p-8 sm:p-10 rounded-3xl border border-slate-800 bg-[#0B132B] text-white text-center space-y-4">
          <h2 className="text-2xl font-bold text-white">
            Ready to Access the Banking Portal?
          </h2>
          <p className="text-xs text-slate-300 max-w-md mx-auto">
            Open your client dashboard for accounts, investments, credit calculators, transfers, or AETHEL mining.
          </p>
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3 sm:gap-4 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('client-dashboard')}
              className="w-full sm:w-auto min-h-[44px] px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Open Banking Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('mining')}
              className="w-full sm:w-auto min-h-[44px] px-6 py-3 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 font-bold text-xs hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>AETHEL Mining Operations</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
