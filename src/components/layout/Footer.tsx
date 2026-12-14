import React from 'react';
import { Download } from 'lucide-react';
import { usePWA } from '../../context/PWAContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';

interface FooterProps {
  onNavigate: (view: string) => void;
  hideOnMobilePortal?: boolean;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate, hideOnMobilePortal = false }) => {
  const { isInstalled, isInstallable, triggerInstall } = usePWA();
  const { user } = useAuth();

  return (
    <footer
      className={`${hideOnMobilePortal ? 'hidden lg:block' : ''} border-t border-slate-200/70 bg-white text-[#6B7280] text-xs`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-8">
          <div className="col-span-2 md:col-span-1 space-y-2.5">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                alt="Aethelgard Capital"
                className="w-8 h-8 rounded-lg object-contain shrink-0"
              />
              <span className="text-base font-bold text-[#1A1D26] tracking-tight">
                Aethelgard Capital
              </span>
            </div>
            <p className="text-[#6B7280] leading-relaxed text-xs">
              Crypto banking, investments, credit, transfers, and simulated AETHEL mining points.
            </p>
            <div className="text-[11px] text-[#6B7280] space-y-0.5 font-mono">
              <p>BTC · ETH · USDT</p>
              <p>AETHEL (Sim.): 0.056 USDT</p>
            </div>
          </div>

          <div>
            <p className="font-bold text-[#1A1D26] text-xs mb-3">
              {user ? 'Banking' : 'Platform'}
            </p>
            {user ? (
              <ul className="space-y-1.5">
                <li>
                  <button
                    onClick={() => onNavigate('accounts')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Accounts
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('investments')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Invest
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('loans')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Borrow
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('mining')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Mining
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('referrals')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Referrals
                  </button>
                </li>
                {!isInstalled && (
                  <li className="pt-1">
                    <button
                      onClick={triggerInstall}
                      className="inline-flex items-center gap-1.5 font-semibold text-[#FA6800] hover:underline text-left cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isInstallable ? 'Install App' : 'Mobile App'}</span>
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <ul className="space-y-1.5">
                <li>
                  <button
                    onClick={() => onNavigate('website-home')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Website Home
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('services')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Services
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('opportunities')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Invest
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('mining')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Mining
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('referrals')}
                    className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                  >
                    Referrals
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => onNavigate('app-listing')}
                    className="hover:text-[#0B57D0] transition-colors text-left cursor-pointer font-semibold text-[#0B57D0]"
                  >
                    App Listing
                  </button>
                </li>
                {!isInstalled && (
                  <li className="pt-1">
                    <button
                      onClick={triggerInstall}
                      className="inline-flex items-center gap-1.5 font-semibold text-[#FA6800] hover:underline text-left cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isInstallable ? 'Install App' : 'Download App'}</span>
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>

          <div>
            <p className="font-bold text-[#1A1D26] text-xs mb-3">Company</p>
            <ul className="space-y-1.5">
              <li>
                <button
                  onClick={() => onNavigate('about')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  About
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('how-it-works')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  How It Works
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('faq')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  FAQ
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('contact')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  Support
                </button>
              </li>
              {!user && (
                <>
                  <li>
                    <button
                      onClick={() => onNavigate('sign-in')}
                      className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                    >
                      Sign In
                    </button>
                  </li>
                  <li>
                    <button
                      onClick={() => onNavigate('sign-up')}
                      className="hover:text-[#FA6800] transition-colors text-left cursor-pointer font-semibold text-[#FA6800]"
                    >
                      Open Account
                    </button>
                  </li>
                </>
              )}
            </ul>
          </div>

          <div>
            <p className="font-bold text-[#1A1D26] text-xs mb-3">Legal</p>
            <ul className="space-y-1.5">
              <li>
                <button
                  onClick={() => onNavigate('legal-terms')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  Terms
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-privacy')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  Privacy
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-risk')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  Risk Disclosure
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-aml')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  AML &amp; KYC
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigate('legal-withdrawal')}
                  className="hover:text-[#FA6800] transition-colors text-left cursor-pointer"
                >
                  Withdrawals
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-100 text-[11px] text-[#6B7280] flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
          <p>
            © {new Date().getFullYear()} Aethelgard Capital Management Ltd. Not a chartered depository bank. Returns are non-guaranteed.
          </p>
          <span className="font-mono text-[#FA6800] font-semibold shrink-0">AML &amp; KYC Monitored</span>
        </div>
      </div>
    </footer>
  );
};
