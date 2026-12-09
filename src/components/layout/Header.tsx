import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePWA } from '../../context/PWAContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import {
  ArrowRight,
  Zap,
  Menu,
  X,
  LogOut,
  ShieldCheck,
  Download,
  Smartphone,
  Wallet,
  History,
  LifeBuoy,
  Settings,
  Users,
  Sun,
  Moon,
  LayoutDashboard,
  ArrowDownLeft,
  ArrowUpRight,
  Send,
  TrendingUp,
  Landmark,
  Bell,
} from 'lucide-react';

interface HeaderProps {
  currentView: string;
  onNavigate: (view: string) => void;
  unreadNotificationsCount?: number;
}

const CLIENT_MENU_ITEMS = [
  { id: 'client-dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'deposit', label: 'Deposit', icon: ArrowDownLeft },
  { id: 'withdraw', label: 'Withdraw', icon: ArrowUpRight },
  { id: 'transfer', label: 'Transfer', icon: Send },
  { id: 'investments', label: 'Investments', icon: TrendingUp },
  { id: 'loans', label: 'Borrow / Loans', icon: Landmark },
  { id: 'mining', label: 'Mining', icon: Zap },
  { id: 'transactions', label: 'Transactions', icon: History },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Profile & Settings', icon: Settings },
  { id: 'support', label: 'Help & Support', icon: LifeBuoy },
];

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onNavigate,
  unreadNotificationsCount = 0,
}) => {
  const { user, logout } = useAuth();
  const { isInstalled, triggerInstall } = usePWA();
  const { theme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLinkClick = (view: string) => {
    onNavigate(view);
    setMenuOpen(false);
  };

  const homeTarget = user
    ? user.role === 'ADMIN'
      ? 'admin-dashboard'
      : 'client-dashboard'
    : 'home';

  return (
    <header className="sticky top-0 z-50 w-full border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B132B]/95 backdrop-blur-md transition-colors">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8 gap-3">
        {/* Brand */}
        <button
          onClick={() => handleLinkClick(homeTarget)}
          className="text-left font-bold tracking-tight text-slate-900 dark:text-white text-lg sm:text-xl whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity flex items-center gap-2.5 cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-[#0B132B] dark:bg-amber-500 flex items-center justify-center text-amber-400 dark:text-[#0B132B] text-xs font-black border border-amber-500/40">
            A
          </div>
          <div className="flex flex-col leading-none">
            <span>Aethelgard</span>
            <span className="text-[10px] font-mono font-medium text-slate-500 dark:text-slate-400 tracking-wider uppercase">
              Capital Digital
            </span>
          </div>
        </button>

        {/* Public Desktop Nav */}
        {!user && (
          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <button onClick={() => handleLinkClick('services')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Services
            </button>
            <button onClick={() => handleLinkClick('opportunities')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Investments &amp; Credit
            </button>
            <button onClick={() => handleLinkClick('how-it-works')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              How It Works
            </button>
            <button onClick={() => handleLinkClick('faq')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              FAQ
            </button>
          </nav>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          {user && (
            <>
              <span className="hidden sm:inline-block font-mono text-[11px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold">
                {user.customerId}
              </span>
              <button
                type="button"
                onClick={() => handleLinkClick('notifications')}
                className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4.5 h-4.5" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-sm bg-amber-500 text-slate-950 text-[10px] font-mono font-bold flex items-center justify-center">
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="min-w-[40px] min-h-[40px] hidden sm:flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          {!user && (
            <div className="hidden sm:flex items-center gap-2">
              <button
                onClick={() => handleLinkClick('sign-in')}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Sign In
              </button>
              <button
                onClick={() => handleLinkClick('sign-up')}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold hover:opacity-90 cursor-pointer"
              >
                Open Account
              </button>
            </div>
          )}

          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Responsive Menu Drawer */}
      {menuOpen && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] px-4 pt-3 pb-6 space-y-2 shadow-lg max-h-[calc(100vh-4rem)] overflow-y-auto">
          <div className="mx-auto max-w-7xl space-y-1.5">
            {user && (
              <div className="px-3.5 py-2.5 mb-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{user.fullName}</div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    {user.customerId} · {user.email}
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono font-bold shrink-0">
                  {user.role}
                </span>
              </div>
            )}

            {user ? (
              <>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 py-1">
                  Digital Banking Menu
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  {CLIENT_MENU_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = currentView === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => handleLinkClick(item.id)}
                        className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all text-left cursor-pointer ${
                          active
                            ? 'bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        {item.id === 'notifications' && unreadNotificationsCount > 0 ? (
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500 text-slate-950">
                            {unreadNotificationsCount}
                          </span>
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    onClick={() => handleLinkClick('referrals')}
                    className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-amber-500" />
                      <span>Referral Network</span>
                    </span>
                    <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400 font-bold">1.5% Comm.</span>
                  </button>

                  {user.role === 'ADMIN' && (
                    <button
                      onClick={() => handleLinkClick('admin-dashboard')}
                      className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Administrator Portal</span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                {[
                  { id: 'home', label: 'Home' },
                  { id: 'services', label: 'Banking & Asset Services' },
                  { id: 'opportunities', label: 'Investments & Credit' },
                  { id: 'mining', label: 'AETHEL Mining Network' },
                  { id: 'how-it-works', label: 'How It Works' },
                  { id: 'about', label: 'About Aethelgard' },
                  { id: 'contact', label: 'Contact & Compliance' },
                  { id: 'faq', label: 'FAQ' },
                ].map((link) => (
                  <button
                    key={link.id}
                    onClick={() => handleLinkClick(link.id)}
                    className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2 rounded-xl text-xs font-semibold text-left cursor-pointer ${
                      currentView === link.id
                        ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{link.label}</span>
                    <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              {!isInstalled && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    triggerInstall();
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-800 dark:text-amber-300 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-amber-500" />
                    <span>Install Mobile App (PWA)</span>
                  </span>
                  <Download className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleTheme}
                className="w-full min-h-[44px] sm:hidden flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                  <span>{theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                </span>
              </button>

              {user ? (
                <button
                  onClick={async () => {
                    await logout();
                    handleLinkClick('home');
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-left cursor-pointer"
                >
                  <span>Sign Out</span>
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              ) : (
                <div className="pt-2 flex flex-col gap-2 sm:hidden">
                  <button
                    onClick={() => handleLinkClick('sign-in')}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 text-center cursor-pointer"
                  >
                    Sign In
                  </button>
                  <button
                    onClick={() => handleLinkClick('sign-up')}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold text-center cursor-pointer"
                  >
                    Open Digital Account
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
