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
      title: 'Account & KYC',
      icon: Wallet,
      summary: 'Create your crypto banking account with Client ID assignment and 2FA security.',
      details: [
        'Register in under 60 seconds and receive your Client ID (e.g., CLT-8921).',
        'Submit KYC verification in your Accounts tab for higher loan limits.',
        'Protect access and withdrawals with two-factor authentication.',
      ],
    },
    {
      num: '02',
      title: 'Deposit & Transfer',
      icon: ArrowLeftRight,
      summary: 'Fund your balance via BTC, ETH, or USDT custody and send instant internal transfers.',
      details: [
        'Send BTC, ETH, or USDT to a custody wallet and submit your TX hash.',
        'Withdraw anytime up to your available balance to a saved crypto wallet.',
        'Transfer funds instantly to other Aethelgard clients by Client ID or email.',
      ],
    },
    {
      num: '03',
      title: 'Invest',
      icon: TrendingUp,
      summary: 'Select investment plans and track projected vs. realized earnings.',
      details: [
        'Review plan limits, durations, payout frequencies, and early redemption rules.',
        'Monitor accrued earnings and maturity schedules in your portfolio.',
        'Projected returns are clearly separated from realized ledger credits.',
      ],
    },
    {
      num: '04',
      title: 'Borrow',
      icon: Landmark,
      summary: 'Model monthly repayments with the Loan Calculator and apply for direct disbursement.',
      details: [
        'Select a loan facility, choose amount and term, and review the schedule.',
        'Reply directly if underwriters request additional details.',
        'Disbursed principal credits directly to Available Balance.',
      ],
    },
    {
      num: '05',
      title: 'Mining & Referrals',
      icon: Users,
      summary: 'Run 24-hour validator mining cycles alongside referral tier boosts and 1.5% commissions.',
      details: [
        'Start 24-hour mining cycles inside your dashboard or Mining tab.',
        'Earn 1.5% commission on referred investments and scale daily caps up to $500 USDT.',
        'Export CSV statements or print transaction receipts anytime.',
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-6 sm:py-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Gradient Header */}
        <div className="aeth-gradient rounded-3xl p-6 sm:p-10 text-white shadow-[0_14px_34px_rgba(216,27,96,0.22)] relative overflow-hidden">
          <div className="max-w-2xl space-y-2.5">
            <span className="text-xs font-semibold text-white/85 uppercase tracking-wider">
              How It Works
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Five Simple Steps
            </h1>
            <p className="text-sm sm:text-base text-white/90">
              Crypto deposits, withdrawals, investments, loans, transfers, and AETHEL promotional mining in one place.
            </p>
          </div>
        </div>

        {/* 5 Step Interactive Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            const isSelected = activeStep === idx;
            return (
              <button
                key={step.num}
                type="button"
                onClick={() => setActiveStep(idx)}
                className={`aeth-card text-left p-5 sm:p-6 transition-all cursor-pointer flex flex-col justify-between space-y-5 border-2 ${
                  isSelected
                    ? 'border-[#FA6800] ring-2 ring-[#FA6800]/15'
                    : 'border-transparent hover:border-[#FADBC5]'
                }`}
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-2xl font-black font-mono text-[#FA6800]">
                      {step.num}
                    </span>
                    <div className="w-10 h-10 rounded-full bg-[#F2F1F7] text-[#1A1D26] flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>

                  <h2 className="text-lg font-bold text-[#1A1D26]">
                    {step.title}
                  </h2>

                  <p className="text-xs text-[#6B7280] leading-relaxed font-medium">
                    {step.summary}
                  </p>

                  <ul className="space-y-2 pt-2 border-t border-slate-100 text-xs text-[#6B7280]">
                    {step.details.map((detail, dIdx) => (
                      <li key={dIdx} className="flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#FA6800] shrink-0 mt-1.5" />
                        <span>{detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="text-[11px] font-bold text-[#FA6800] uppercase tracking-wider">
                  Step {idx + 1} of 5
                </div>
              </button>
            );
          })}
        </div>

        {/* Action Callout */}
        <div className="rounded-3xl bg-[#FFF0E5] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-[#1A1D26]">
              Ready to Start?
            </h2>
            <p className="text-xs sm:text-sm text-[#6B7280]">
              Open your dashboard for accounts, investments, loans, transfers, and mining.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('client-dashboard')}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <span>Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('mining')}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white text-[#1A1D26] font-bold text-xs hover:bg-white/90 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-[#FA6800]" />
              <span>Mining</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
