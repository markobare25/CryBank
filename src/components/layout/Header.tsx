import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePWA } from '../../context/PWAContext.tsx';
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
  LayoutDashboard,
  ArrowDownLeft,
  ArrowUpRight,
  Send,
  TrendingUp,
  Landmark,
  Bell,
  CheckCircle2,
  AlertCircle,
  Home,
  Compass,
  Building2,
  HelpCircle,
} from 'lucide-react';
import { isUserVerified } from '../../lib/countries.ts';

interface HeaderProps {
  currentView: string;
  onNavigate: (view: string) => void;
  unreadNotificationsCount?: number;
  hideOnMobile?: boolean;
}

const PUBLIC_NAV_ITEMS = [
  { id: 'website-home', label: 'Home', icon: Home },
  { id: 'services', label: 'Services', icon: Wallet },
  { id: 'how-it-works', label: 'How It Works', icon: Compass },
  { id: 'opportunities', label: 'Invest', icon: TrendingUp },
  { id: 'mining', label: 'Mining', icon: Zap },
  { id: 'referrals', label: 'Referrals', icon: Users },
  { id: 'about', label: 'About', icon: Building2 },
  { id: 'faq', label: 'FAQ', icon: HelpCircle },
  { id: 'contact', label: 'Support', icon: LifeBuoy },
];

const CLIENT_MENU_ITEMS = [
  { id: 'client-dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'deposit', label: 'Deposit', icon: ArrowDownLeft },
  { id: 'withdraw', label: 'Withdraw', icon: ArrowUpRight },
  { id: 'transfer', label: 'Transfer', icon: Send },
  { id: 'investments', label: 'Invest', icon: TrendingUp },
  { id: 'loans', label: 'Borrow', icon: Landmark },
  { id: 'mining', label: 'Mining', icon: Zap },
  { id: 'transactions', label: 'History', icon: History },
  { id: 'notifications', label: 'Alerts', icon: Bell },
  { id: 'settings', label: 'Profile', icon: Settings },
  { id: 'support', label: 'Support', icon: LifeBuoy },
];

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onNavigate,
  unreadNotificationsCount = 0,
  hideOnMobile = false,
}) => {
  const { user, logout } = useAuth();
  const { isInstalled, triggerInstall } = usePWA();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLinkClick = (view: string) => {
    onNavigate(view);
    setMenuOpen(false);
  };

  const homeTarget = user
    ? user.role === 'ADMIN'
      ? 'admin-dashboard'
      : 'client-dashboard'
    : currentView === 'home'
    ? 'home'
    : 'website-home';

  return (
    <header
      className={`${hideOnMobile ? 'hidden lg:block' : ''} sticky top-0 z-50 w-full border-b border-slate-200/70 bg-white/95 backdrop-blur-md`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8 gap-3">
        {/* Clean Brand Wordmark */}
        <button
          onClick={() => handleLinkClick(homeTarget)}
          className="text-left font-bold tracking-tight text-[#1A1D26] text-lg sm:text-xl whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity flex items-center gap-2.5 cursor-pointer"
        >
          <img
            src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
            alt="Aethelgard Capital"
            className="w-9 h-9 rounded-xl object-contain shrink-0 shadow-xs"
          />
          <span>AETHELGARD CAPITAL</span>
        </button>

        {/* Public Desktop Nav */}
        {!user && (
          <nav className="hidden lg:flex items-center gap-4 xl:gap-6 text-xs font-semibold text-[#6B7280]">
            {[
              { id: 'website-home', label: 'Home' },
              { id: 'services', label: 'Services' },
              { id: 'how-it-works', label: 'How It Works' },
              { id: 'opportunities', label: 'Invest' },
              { id: 'mining', label: 'Mining' },
              { id: 'referrals', label: 'Referrals' },
              { id: 'about', label: 'About' },
              { id: 'contact', label: 'Support' },
              { id: 'app-listing', label: 'App' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => handleLinkClick(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  (item.id === 'app-listing' ? currentView === 'home' : currentView === item.id)
                    ? 'text-[#D81B60] font-bold'
                    : 'hover:text-[#1A1D26]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {user && (
            <>
              <span
                className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  isUserVerified(user)
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-[#9B1C31]/10 text-[#9B1C31]'
                }`}
              >
                {isUserVerified(user) ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertCircle className="w-3 h-3" />
                )}
                <span>{isUserVerified(user) ? 'Verified' : 'Unverified'}</span>
              </span>
              <span className="hidden sm:inline-block font-mono text-[11px] px-2.5 py-1 rounded-lg bg-[#FFF0E5] text-[#D95800] font-semibold">
                {user.customerId}
              </span>
              <button
                type="button"
                onClick={() => handleLinkClick('notifications')}
                className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#1A1D26] hover:bg-[#F3F2F8] transition-colors cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4.5 h-4.5" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FA6800] text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
            </>
          )}

          {!user && (
            <div className="hidden sm:flex items-center gap-2">
              <button
                onClick={() => handleLinkClick('sign-in')}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#1A1D26] hover:bg-[#F3F2F8] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
              <button
                onClick={() => handleLinkClick('sign-up')}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer shadow-xs"
              >
                Open Account
              </button>
            </div>
          )}

          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#1A1D26] hover:bg-[#F3F2F8] transition-colors cursor-pointer"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Responsive Menu Drawer */}
      {menuOpen && (
        <div className="border-t border-slate-100 bg-white px-4 pt-3 pb-6 space-y-2 shadow-xl max-h-[calc(100vh-4rem)] overflow-y-auto">
          <div className="mx-auto max-w-7xl space-y-1.5">
            {user && (
              <div className="px-4 py-3 mb-2 rounded-2xl bg-[#FFF0E5] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#1A1D26] truncate">{user.fullName}</div>
                  <div className="text-[11px] font-mono text-[#6B7280] truncate">
                    {user.customerId} · {user.email}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-full font-bold ${
                      isUserVerified(user)
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-[#9B1C31] text-white'
                    }`}
                  >
                    {isUserVerified(user) ? 'Verified' : 'Unverified'}
                  </span>
                  <span className="text-[10px] px-2.5 py-1 rounded-full bg-white text-[#D95800] font-mono font-bold">
                    {user.role}
                  </span>
                </div>
              </div>
            )}

            {user ? (
              <>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] px-3 py-1">
                  Menu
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
                            ? 'bg-[#FA6800] text-white'
                            : 'text-[#1A1D26] hover:bg-[#F3F2F8]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        {item.id === 'notifications' && unreadNotificationsCount > 0 ? (
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                              active ? 'bg-white text-[#FA6800]' : 'bg-[#FA6800] text-white'
                            }`}
                          >
                            {unreadNotificationsCount}
                          </span>
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    onClick={() => handleLinkClick('referrals')}
                    className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#1A1D26] hover:bg-[#F3F2F8] text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#FA6800]" />
                      <span>Referrals</span>
                    </span>
                    <span className="text-[10px] font-mono text-[#FA6800] font-bold">1.5% Comm.</span>
                  </button>

                  {user.role === 'ADMIN' && (
                    <button
                      onClick={() => handleLinkClick('admin-dashboard')}
                      className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#D95800] bg-[#FFF0E5] hover:bg-[#FFE4D1] text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Admin Portal</span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] px-3 py-1">
                  Aethelgard Capital Platform
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  {PUBLIC_NAV_ITEMS.map((link) => {
                    const Icon = link.icon;
                    const active = currentView === link.id;
                    return (
                      <button
                        key={link.id}
                        onClick={() => handleLinkClick(link.id)}
                        className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all text-left cursor-pointer ${
                          active
                            ? 'bg-[#FA6800] text-white'
                            : 'text-[#1A1D26] hover:bg-[#F3F2F8]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{link.label}</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                      </button>
                    );
                  })}
                </div>

                {currentView !== 'home' && (
                  <button
                    onClick={() => handleLinkClick('app-listing')}
                    className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#0B57D0] bg-[#E8F0FE]/60 hover:bg-[#E8F0FE] text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Smartphone className="w-4 h-4 shrink-0" />
                      <span>Mobile App Listing</span>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              {!isInstalled && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    triggerInstall();
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#1A1D26] bg-[#F3F2F8] text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-[#FA6800]" />
                    <span>Install Mobile App</span>
                  </span>
                  <Download className="w-3.5 h-3.5" />
                </button>
              )}

              {user ? (
                <button
                  onClick={async () => {
                    await logout();
                    const inBrowserMode =
                      typeof window !== 'undefined' &&
                      (window.location.pathname.startsWith('/web') ||
                        sessionStorage.getItem('hsbc_browser_mode') === '1');
                    handleLinkClick(inBrowserMode ? 'sign-in' : 'home');
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 text-left cursor-pointer"
                >
                  <span>Sign Out</span>
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              ) : (
                <div className="pt-2 flex flex-col gap-2 sm:hidden">
                  <button
                    onClick={() => handleLinkClick('sign-in')}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#1A1D26] text-center cursor-pointer"
                  >
                    Sign In
                  </button>
                  <button
                    onClick={() => handleLinkClick('sign-up')}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold text-center cursor-pointer"
                  >
                    Open Account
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
