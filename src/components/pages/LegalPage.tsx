import React, { useState, useEffect } from 'react';

interface LegalPageProps {
  initialTab?: string;
  onNavigate: (view: string) => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({ initialTab = 'terms', onNavigate }) => {
  const [activeTab, setActiveTab] = useState<string>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const tabs = [
    { id: 'terms', label: 'Terms & Conditions' },
    { id: 'agreement', label: 'Investment Agreement' },
    { id: 'risk', label: 'Risk Disclosure' },
    { id: 'privacy', label: 'Privacy Policy' },
    { id: 'aml', label: 'AML & KYC Policy' },
    { id: 'withdrawal', label: 'Withdrawal Policy' },
    { id: 'deposit', label: 'Deposit Policy' },
    { id: 'cookies', label: 'Cookie Policy' },
  ];

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-6 sm:py-10">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Gradient Header */}
        <div className="aeth-gradient rounded-3xl p-6 sm:p-8 text-white shadow-[0_14px_34px_rgba(216,27,96,0.22)]">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-semibold text-white/85 uppercase tracking-wider">
              Legal &amp; Disclosures
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Terms, Risk &amp; Policies
            </h1>
            <p className="text-white/90 text-xs sm:text-sm">
              Compliance, custody, investment, credit, and AML rules for Aethelgard Capital accounts.
            </p>
          </div>
        </div>

        {/* Tab Strip */}
        <div className="aeth-card p-2 flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto max-w-full">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#FA6800] text-white shadow-xs'
                  : 'text-[#6B7280] hover:text-[#1A1D26] hover:bg-[#F3F2F8]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Legal Content Card */}
        <div className="aeth-card p-5 sm:p-8 text-[#6B7280] leading-relaxed text-sm space-y-6">
          {activeTab === 'terms' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">General Terms and Conditions of Service</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">Version 5.0 · Entity #AC-8921-EU</p>
              </div>

              <div className="space-y-4">
                <h3 className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">1. Scope of Agreement</h3>
                <p>
                  These Terms and Conditions govern the relationship between Aethelgard Capital Management Ltd. (&quot;the Platform&quot;) and any individual or corporate entity registering a digital account (&quot;the Client&quot;). Accessing the Client Portal, funding an account, executing internal transfers, or applying for credit constitutes acceptance of these terms.
                </p>

                <h3 className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">2. Non-Bank Disclosure &amp; Regulatory Status</h3>
                <p>
                  Aethelgard Capital Management Ltd. operates a crypto banking, investment, credit, and promotional AETHEL mining points platform. <strong className="text-[#1A1D26] font-semibold">The Company is not a chartered or licensed depository bank in the United States, United Kingdom, European Union, or Switzerland.</strong> Client balances are digital asset ledger records and are not insured by FDIC, FSCS, or FINMA statutory deposit guarantee funds. AETHEL rewards accrued through 24-hour mining cycles are promotional platform loyalty points tracked on our servers (indexed at $0.056 USDT per point) — not independently mined cryptocurrency, bank deposits, or guaranteed financial returns.
                </p>

                <h3 className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">3. Account Eligibility &amp; Customer IDs</h3>
                <p>
                  Every registered user is assigned a distinct Customer ID (e.g., CLT-8921). Clients must submit accurate KYC information and safeguard access credentials.
                </p>

                <h3 className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">4. Financial Ledger Integrity</h3>
                <p>
                  Balances displayed on the Client Dashboard are computed directly from immutable double-entry ledger records across deposits, transfers, treasury allocations, loan disbursements/repayments, and withdrawals.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'agreement' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">Master Investment &amp; Credit Facility Agreement</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">Form AC-INV-2026 · Configurable Terms</p>
              </div>

              <div className="space-y-4">
                <h3 className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">1. Capital Allocation &amp; Terms</h3>
                <p>
                  When committing funds from Available Balance into an active Investment Plan, principal is allocated under the administrator-configured rate, payment frequency, duration, and early withdrawal covenant displayed at commitment time.
                </p>

                <h3 className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">2. Non-Guaranteed Return Acknowledgment</h3>
                <p>
                  All pre-investment estimators display <strong className="text-[#1A1D26]">Projected Returns (Non-Guaranteed)</strong>. Realized earnings are recorded in your ledger strictly when settlement batches execute, separate from projections.
                </p>

                <h3 className="text-xs font-bold text-[#FA6800] uppercase tracking-wider">3. Credit &amp; Loan Repayment Covenants</h3>
                <p>
                  Approved loans disbursed to Available Balance carry the exact monthly rate, repayment schedule, and maturity obligation reviewed in the Loan Calculator prior to submission.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'risk' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">Comprehensive Risk Disclosure Notice</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">Mandatory Disclosure for Platform Participants</p>
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm leading-relaxed">
                  <strong className="font-bold">WARNING:</strong> Digital asset allocations involve substantial risk of loss. Never commit capital you cannot afford to place at risk, and note that projections are not guaranteed.
                </div>
                <p>
                  Cryptocurrencies (BTC, ETH) and USD-pegged stablecoins carry market volatility, counterparty, and on-chain execution risks. Always confirm network compatibility (e.g., ERC-20 vs. TRC-20) before initiating external transfers.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">Privacy and Data Protection Policy</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">Swiss FADP &amp; EU GDPR Alignment</p>
              </div>
              <p>
                We collect profile, KYC, ledger, and correspondence records exclusively for compliance, credit underwriting, custody operations, and client support. We never sell client financial records to third parties.
              </p>
            </div>
          )}

          {activeTab === 'aml' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">Anti-Money Laundering (AML) &amp; KYC Policy</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">FATF Compliance &amp; Screening</p>
              </div>
              <p>
                Aethelgard Capital enforces KYC due diligence, sanctions screening, and source-of-funds verification across crypto deposits, withdrawals, and credit facilities.
              </p>
            </div>
          )}

          {activeTab === 'withdrawal' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">Withdrawal and Settlement Policy</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">Saved Crypto Wallets &amp; Compliance Review</p>
              </div>
              <p>
                Withdrawals are permitted strictly up to your Available Balance. Approved crypto withdrawals settle to your designated BTC, ETH, or USDT wallet after review and network fee accounting.
              </p>
            </div>
          )}

          {activeTab === 'deposit' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">Crypto Deposit &amp; Custody Policy</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">Zero Auto-Credit Policy</p>
              </div>
              <p>
                No client account is ever credited from unverified transaction hashes or screenshots. Crypto deposits remain pending until confirmed on-chain and approved by an administrator.
              </p>
            </div>
          )}

          {activeTab === 'cookies' && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-xl font-bold text-[#1A1D26]">Cookie &amp; Session Storage Policy</h2>
                <p className="text-xs text-[#6B7280] font-mono mt-1">Essential Session Tokens Only</p>
              </div>
              <p>
                We store strictly functional authentication, session preference, and AETHEL mining state tokens in browser storage without third-party behavioral advertising trackers.
              </p>
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate('client-dashboard')}
              className="min-h-[40px] px-4 py-2 rounded-full bg-[#FDECE0] hover:bg-[#FADBC5] text-xs font-bold text-[#D95800] cursor-pointer"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
