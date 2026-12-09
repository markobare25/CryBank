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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-12 lg:py-16 transition-colors">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-12">
        {/* Header */}
        <div className="max-w-3xl space-y-3">
          <div className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Regulatory &amp; Compliance Framework
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Legal Documentation &amp; Disclosures
          </h1>
          <p className="text-slate-600 dark:text-slate-300 text-sm sm:text-base leading-relaxed">
            All client accounts, treasury allocations, credit applications, internal transfers, and digital asset custody operate under strict double-entry accounting and AML protocols.
          </p>
        </div>

        {/* Tab Strip */}
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 p-1.5 bg-slate-200/70 dark:bg-slate-900 border border-slate-300/60 dark:border-slate-800 rounded-xl overflow-x-auto max-w-full">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950 font-bold shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Legal Content Card */}
        <div className="p-5 sm:p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs text-slate-700 dark:text-slate-300 leading-relaxed text-sm space-y-8">
          {activeTab === 'terms' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">General Terms and Conditions of Service</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">Version 5.0 · Entity #AC-8921-EU</p>
              </div>

              <div className="space-y-5">
                <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">1. Scope of Agreement</h3>
                <p>
                  These Terms and Conditions govern the relationship between Aethelgard Capital Management Ltd. ("the Platform") and any individual or corporate entity registering a digital account ("the Client"). Accessing the Client Portal, funding an account, executing internal transfers, or applying for credit constitutes acceptance of these terms.
                </p>

                <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">2. Non-Bank Disclosure &amp; Regulatory Status</h3>
                <p>
                  Aethelgard Capital Management Ltd. operates a digital asset custody, treasury investment, credit, and computational mining software platform. <strong className="text-slate-900 dark:text-white font-semibold">The Company is not a chartered or licensed depository bank in the United States, United Kingdom, European Union, or Switzerland.</strong> Client balances are digital asset ledger records and are not insured by FDIC, FSCS, or FINMA statutory deposit guarantee funds.
                </p>

                <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">3. Account Eligibility &amp; Customer IDs</h3>
                <p>
                  Every registered user is assigned a distinct Customer ID (e.g., CLT-8921). Clients must submit accurate KYC information and safeguard access credentials.
                </p>

                <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">4. Financial Ledger Integrity</h3>
                <p>
                  Balances displayed on the Client Dashboard are computed directly from immutable double-entry ledger records across deposits, transfers, treasury allocations, loan disbursements/repayments, and withdrawals.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'agreement' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Master Investment &amp; Credit Facility Agreement</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">Form AC-INV-2026 · Configurable Terms</p>
              </div>

              <div className="space-y-5">
                <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">1. Capital Allocation &amp; Terms</h3>
                <p>
                  When committing funds from Available Balance into an active Investment Plan, principal is allocated under the administrator-configured rate, payment frequency, duration, and early withdrawal covenant displayed at commitment time.
                </p>

                <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">2. Non-Guaranteed Return Acknowledgment</h3>
                <p>
                  All pre-investment estimators display <strong className="text-slate-900 dark:text-white">Projected Returns (Non-Guaranteed)</strong>. Realized earnings are recorded in your ledger strictly when settlement batches execute, separate from projections.
                </p>

                <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">3. Credit &amp; Loan Repayment Covenants</h3>
                <p>
                  Approved loans disbursed to Available Balance carry the exact monthly rate, repayment schedule, and maturity obligation reviewed in the Loan Calculator prior to submission.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'risk' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Comprehensive Risk Disclosure Notice</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">Mandatory Disclosure for Platform Participants</p>
              </div>

              <div className="space-y-5">
                <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs sm:text-sm leading-relaxed">
                  <strong className="font-bold">WARNING:</strong> Digital asset allocations involve substantial risk of loss. Never commit capital you cannot afford to place at risk, and note that projections are not guaranteed.
                </div>
                <p>
                  Cryptocurrencies (BTC, ETH) and USD-pegged stablecoins carry market volatility, counterparty, and on-chain execution risks. Always confirm network compatibility (e.g., ERC-20 vs. TRC-20) before initiating external transfers.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Privacy and Data Protection Policy</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">Swiss FADP &amp; EU GDPR Alignment</p>
              </div>
              <p>
                We collect profile, KYC, ledger, and correspondence records exclusively for compliance, credit underwriting, custody operations, and client support. We never sell client financial records to third parties.
              </p>
            </div>
          )}

          {activeTab === 'aml' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Anti-Money Laundering (AML) &amp; KYC Policy</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">FATF Compliance &amp; Screening</p>
              </div>
              <p>
                Aethelgard Capital enforces KYC due diligence, sanctions screening, and source-of-funds verification across wire requests, digital asset deposits, and higher-tier credit facilities.
              </p>
            </div>
          )}

          {activeTab === 'withdrawal' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Withdrawal and Settlement Policy</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">Saved Beneficiaries &amp; Compliance Review</p>
              </div>
              <p>
                Withdrawals are permitted strictly up to your Available Balance. Approved withdrawals are settled to saved beneficiary wallets or bank destinations after compliance authorization and fee accounting.
              </p>
            </div>
          )}

          {activeTab === 'deposit' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Deposit &amp; Custody Policy</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">Zero Auto-Credit Policy</p>
              </div>
              <p>
                No client account is ever credited solely from unverified transaction hashes, wire proofs, or screenshots. Deposits remain pending until confirmed on-chain or reconciled by an authorized compliance administrator.
              </p>
            </div>
          )}

          {activeTab === 'cookies' && (
            <div className="space-y-6">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Cookie &amp; Session Storage Policy</h2>
                <p className="text-xs text-slate-400 font-mono mt-1">Essential Session Tokens Only</p>
              </div>
              <p>
                We store strictly functional authentication, theme preference, and AETHEL mining state tokens in browser storage without third-party behavioral advertising trackers.
              </p>
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate('client-dashboard')}
              className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
            >
              Return to Client Banking Portal
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
