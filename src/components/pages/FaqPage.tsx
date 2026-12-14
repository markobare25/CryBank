import React, { useState } from 'react';
import { Search, ChevronDown } from 'lucide-react';

interface FaqPageProps {
  onNavigate: (view: string) => void;
}

export const FaqPage: React.FC<FaqPageProps> = ({ onNavigate }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const categories = [
    { id: 'all', label: 'All' },
    { id: 'banking', label: 'Accounts' },
    { id: 'investments', label: 'Invest' },
    { id: 'loans', label: 'Borrow' },
    { id: 'mining', label: 'Mining' },
    { id: 'referrals', label: 'Referrals' },
  ];

  const allFaqs = [
    {
      cat: 'banking',
      q: 'Is Aethelgard Capital a licensed depository bank?',
      a: 'No. Aethelgard Capital Management Ltd. is a crypto banking, investment, lending, and promotional rewards platform—not a licensed depository bank, and accounts are not insured by FDIC, FSCS, or FINMA.',
    },
    {
      cat: 'banking',
      q: 'How do crypto deposits and withdrawals work?',
      a: 'All deposits and withdrawals run on crypto (BTC, ETH, USDT). Deposits undergo blockchain TX verification before crediting your available balance, and withdrawals settle to your destination crypto wallet after review.',
    },
    {
      cat: 'banking',
      q: 'How do internal client-to-client transfers work?',
      a: 'In the Transfer tab, look up another account by Client ID (e.g. CLT-8922) or email, confirm the recipient, and send. Transfers settle instantly on the double-entry ledger.',
    },
    {
      cat: 'investments',
      q: 'Are projected investment returns guaranteed?',
      a: 'No. All pre-allocation calculations display Projected Returns (Non-Guaranteed) based on administrator-configured plan parameters. Actual realized earnings credited by settlement batches are tracked separately in your dashboard.',
    },
    {
      cat: 'loans',
      q: 'How do loan applications, underwriting, and repayments work?',
      a: 'Use the interactive Loan Calculator in the Borrow tab to inspect monthly repayments, total interest payable, and the installment schedule before applying. Administrators may approve, request additional information, reject, or disburse approved principal directly into your Available Balance.',
    },
    {
      cat: 'mining',
      q: 'How does AETHEL Mining work and why does each session run for 24 hours?',
      a: 'Your AETHEL session accrues simulated promotional points in real time indexed at $0.056 USDT per point and automatically stops at 23:59:59 (24 hours). AETHEL points are platform loyalty rewards, not independently verified cryptocurrency or guaranteed returns.',
    },
    {
      cat: 'referrals',
      q: 'How do referral tiers increase daily mining caps and commissions?',
      a: 'Starter Tier begins at a 100% rate ($5.00 USDT/day cap). Referrals unlock Bronze (10+), Silver (100+), Gold (250+), and Platinum (500+, up to $500 USDT/day cap), plus a 1.5% commission on referee investments.',
    },
  ];

  const filteredFaqs = allFaqs.filter((f) => {
    const matchesCat = selectedCategory === 'all' || f.cat === selectedCategory;
    const matchesSearch =
      f.q.toLowerCase().includes(searchTerm.toLowerCase()) ||
      f.a.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesCat && matchesSearch;
  });

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-6 sm:py-10">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Gradient Header */}
        <div className="aeth-gradient rounded-3xl p-6 sm:p-8 text-white shadow-[0_14px_34px_rgba(216,27,96,0.22)] text-center space-y-2 relative overflow-hidden">
          <span className="text-xs font-semibold text-white/85 uppercase tracking-wider">
            Help Center
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Frequently Asked Questions
          </h1>
          <p className="text-xs sm:text-sm text-white/90 max-w-lg mx-auto">
            Answers for crypto accounts, transfers, investments, loans, and AETHEL promotional mining.
          </p>
        </div>

        {/* Search & Categories Card */}
        <div className="aeth-card p-4 sm:p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search questions or keywords..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-base sm:text-xs rounded-xl border border-slate-200 bg-[#F3F2F8] text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#FA6800] focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap text-xs">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCategory(c.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-full font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  selectedCategory === c.id
                    ? 'bg-[#FA6800] text-white shadow-xs'
                    : 'bg-[#FFF0E5] text-[#D95800] hover:bg-[#FADBC5]'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        {/* Accordion FAQ List */}
        <div className="space-y-3">
          {filteredFaqs.length === 0 ? (
            <div className="aeth-card p-8 text-center text-xs text-[#6B7280]">
              No matching questions found for "{searchTerm}".
            </div>
          ) : (
            filteredFaqs.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={idx}
                  className="aeth-card overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full min-h-[48px] p-4 sm:p-5 text-left flex items-center justify-between gap-4 font-bold text-sm text-[#1A1D26] hover:bg-[#F3F2F8]/50 transition-colors cursor-pointer"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-[#FA6800]' : ''}`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 text-xs text-[#6B7280] leading-relaxed border-t border-slate-100 pt-3 bg-[#FFF0E5]/40">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="text-center pt-2">
          <button
            type="button"
            onClick={() => onNavigate('contact')}
            className="min-h-[40px] px-5 py-2 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-xs font-bold text-[#D95800] cursor-pointer"
          >
            Need help? Contact Support
          </button>
        </div>
      </div>
    </div>
  );
};
