import React from 'react';
import { ArrowRight, Wallet, TrendingUp, Landmark, Zap } from 'lucide-react';

interface ServicesPageProps {
  onNavigate: (view: string) => void;
}

export const ServicesPage: React.FC<ServicesPageProps> = ({ onNavigate }) => {
  const services = [
    {
      title: 'Accounts & Transfers',
      desc: 'BTC, ETH, and USDT deposits and withdrawals with instant zero-fee internal transfers.',
      icon: Wallet,
      target: 'client-dashboard',
      cta: 'Open Accounts',
    },
    {
      title: 'Invest',
      desc: 'Configurable crypto investment plans with clear durations and payout schedules.',
      icon: TrendingUp,
      target: 'opportunities',
      cta: 'Explore Plans',
    },
    {
      title: 'Borrow',
      desc: 'Crypto credit lines with transparent repayment calculators and direct disbursement.',
      icon: Landmark,
      target: 'client-dashboard',
      cta: 'Apply Now',
    },
    {
      title: 'Mining',
      desc: '24-hour simulated AETHEL mining cycles with referral tier boosts up to $500 USDT/day.',
      icon: Zap,
      target: 'mining',
      cta: 'Start Mining',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-8 lg:py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="aeth-gradient text-white rounded-3xl p-6 sm:p-10 shadow-md">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/85">
            Services
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-1">
            Crypto Banking Suite
          </h1>
          <p className="text-xs sm:text-sm text-white/90 mt-2 max-w-xl">
            Deposits, withdrawals, transfers, investments, loans, and AETHEL promotional mining.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {services.map((srv) => {
            const Icon = srv.icon;
            return (
              <div key={srv.title} className="aeth-card p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-[#F2F1F7] text-[#1A1D26] flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h2 className="text-base font-bold text-[#1A1D26]">{srv.title}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(srv.target)}
                    className="px-4 py-1.5 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-[#1A1D26] text-xs font-semibold cursor-pointer"
                  >
                    View
                  </button>
                </div>
                <p className="text-xs text-[#6B7280] leading-relaxed">{srv.desc}</p>
                <button
                  type="button"
                  onClick={() => onNavigate(srv.target)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#FA6800] hover:underline cursor-pointer"
                >
                  <span>{srv.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl bg-[#FFF0E5] p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-[#1A1D26]">Need Support?</h3>
            <p className="text-xs text-[#6B7280]">Connect with our client desk anytime.</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('contact')}
            className="min-h-[42px] px-6 py-2.5 text-xs font-bold text-white bg-[#FA6800] hover:bg-[#E05A00] rounded-2xl cursor-pointer"
          >
            Contact Support
          </button>
        </div>
      </div>
    </div>
  );
};
