import React from 'react';
import { Download } from 'lucide-react';
import { usePWA } from '../../context/PWAContext.tsx';

interface FooterProps {
  onNavigate: (view: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  const { isInstalled, isInstallable, triggerInstall } = usePWA();

  return (
    <footer className="border-t border-slate-200 bg-[#FAF8F4] text-slate-600 text-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-14">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-10">
          {/* Col 1 */}
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white border border-[#D9C79E] flex items-center justify-center text-[#0F2544] text-xs font-extrabold">
                A
              </div>
              <span className="text-base font-bold text-[#0F2544] tracking-tight">
                Aethelgard Capital
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed text-xs">
              Digital asset custody, treasury investment portfolios, collateralized credit facilities, internal ledger settlements, and AETHEL computational mining.
            </p>
            <div className="text-[11px] text-slate-500 space-y-0.5 font-mono">
              <p>Platform Clearing: Double-Entry Ledger</p>
              <p>AETHEL Valuation: 0.056 USDT / AETHEL</p>
            </div>
          </div>

          {/* Col 2: Banking & Wealth */}
          <div>
            <p className="font-semibold text-[#0F2544] text-xs uppercase tracking-wider mb-3">
              Platform Services
            </p>
            <ul className="space-y-1.5">
              <li>
                <button
                  onClick={() => onNavigate('services')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Digital Account &amp; Custody
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('opportunities')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Treasury Investment Plans
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('loans')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Credit &amp; Loan Facilities
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('mining')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  AETHEL Mining Network
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('referrals')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Referral Program
                </button>
              </li>
              {!isInstalled && (
                <li className="pt-1">
                  <button
                    onClick={triggerInstall}
                    className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline text-left cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isInstallable ? 'Install Web App' : 'Mobile App (PWA)'}</span>
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Col 3: Company & Support */}
          <div>
            <p className="font-semibold text-[#0F2544] text-xs uppercase tracking-wider mb-3">
              Institution
            </p>
            <ul className="space-y-1.5">
              <li>
                <button
                  onClick={() => onNavigate('about')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  About Aethelgard
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('how-it-works')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  How It Works
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('faq')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  FAQ &amp; Guidance
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('contact')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Compliance &amp; Support
                </button>
              </li>
            </ul>
          </div>

          {/* Col 4: Legal */}
          <div>
            <p className="font-semibold text-[#0F2544] text-xs uppercase tracking-wider mb-3">
              Legal &amp; Disclosures
            </p>
            <ul className="space-y-1.5">
              <li>
                <button
                  onClick={() => onNavigate('legal-terms')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Terms of Service
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-privacy')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-risk')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Risk Disclosure
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-aml')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  AML &amp; KYC Governance
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-withdrawal')}
                  className="hover:text-blue-700 transition-colors text-left cursor-pointer"
                >
                  Withdrawal &amp; Settlement Policy
                </button>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Regulatory Disclosure */}
        <div className="pt-6 border-t border-[#E5DEC9] text-[11px] text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <p>
            © {new Date().getFullYear()} Aethelgard Capital Management Ltd. Digital asset, treasury &amp; mining platform — not a chartered depository bank. Projected investment yields are non-guaranteed.
          </p>
          <div className="flex items-center gap-3 font-mono shrink-0 text-[#8A5A10]">
            <span>Zero-Tolerance AML Oversight</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
