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
    { id: 'all', label: 'All Inquiries' },
    { id: 'banking', label: 'Accounts & Transfers' },
    { id: 'investments', label: 'Treasury Investments' },
    { id: 'loans', label: 'Loans & Credit' },
    { id: 'mining', label: 'AETHEL Mining' },
    { id: 'referrals', label: 'Referral Tiers' },
  ];

  const allFaqs = [
    {
      cat: 'banking',
      q: 'Is Aethelgard Capital a chartered or licensed bank?',
      a: 'No. Aethelgard Capital Management Ltd. is an institutional digital asset custody, treasury investment, lending, and computational mining software platform. It does not operate as a licensed depository bank and accounts are not insured by FDIC, FSCS, or FINMA.',
    },
    {
      cat: 'banking',
      q: 'How are deposits verified and credited to my Available Balance?',
      a: 'Deposits—whether cryptocurrency (BTC, ETH, USDT) or Bank Wire Gateway requests—are never auto-credited upon submission. Every deposit undergoes compliance review and consensus verification before an administrator approves the ledger credit.',
    },
    {
      cat: 'banking',
      q: 'How do instant internal client-to-client transfers work?',
      a: 'In the Transfer tab, look up another active account using their Customer ID (e.g. CLT-8922) or registered email address, verify the recipient card, confirm the transfer amount, and execute. Transfers settle atomically with double-entry ledger receipts.',
    },
    {
      cat: 'investments',
      q: 'Are projected investment returns guaranteed?',
      a: 'No. All pre-allocation calculations display Projected Returns (Non-Guaranteed) based on administrator-configured plan parameters. Actual realized earnings credited by settlement batches are tracked separately in your dashboard.',
    },
    {
      cat: 'loans',
      q: 'How do loan applications, underwriting, and repayments work?',
      a: 'Use the interactive Loan Calculator in the Borrow / Loans tab to inspect monthly repayments, total interest payable, and the installment schedule before applying. Administrators may approve, request additional information, reject, or disburse approved principal directly into your Available Balance.',
    },
    {
      cat: 'mining',
      q: 'How does AETHEL Mining work and why does each session run for 24 hours?',
      a: 'Your AETHEL validator mines continuously in real time at $0.056 USDT per token index valuation and automatically stops at 23:59:59 (24 hours) so participants actively validate and restart new sessions.',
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
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors py-12 lg:py-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Header */}
        <div className="text-center space-y-3">
          <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Helpdesk &amp; Knowledge Base
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Frequently Asked Questions
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
            Guidance covering digital account custody, internal transfers, treasury investments, lending facilities, and AETHEL mining.
          </p>
        </div>

        {/* Search Bar */}
        <div className="relative max-w-xl mx-auto">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search questions or keywords..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full min-h-[44px] pl-10 pr-4 py-3 text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
          />
        </div>

        {/* Categories Bar */}
        <div className="flex items-center justify-center gap-2 flex-wrap text-xs">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCategory(c.id)}
              className={`min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                selectedCategory === c.id
                  ? 'bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950 shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* Accordion FAQ List */}
        <div className="space-y-3 pt-2">
          {filteredFaqs.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-slate-200 dark:border-slate-800 text-xs text-slate-400">
              No matching questions found for "{searchTerm}".
            </div>
          ) : (
            filteredFaqs.map((faq, idx) => {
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
                      className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-amber-500' : ''}`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed border-t border-slate-100 dark:border-slate-800/60 pt-3">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="text-center pt-4">
          <button
            type="button"
            onClick={() => onNavigate('contact')}
            className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
          >
            Need further assistance? Contact our Client Desk
          </button>
        </div>
      </div>
    </div>
  );
};
