/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { PWAProvider, detectStandalone } from './context/PWAContext.tsx';
import { Header } from './components/layout/Header.tsx';
import { Footer } from './components/layout/Footer.tsx';
import { AppDownloadBanner, InstallAppModal, OfflineIndicator } from './components/layout/PWAComponents.tsx';
import { HomePage } from './components/pages/HomePage.tsx';
import { WebsiteHomePage } from './components/pages/WebsiteHomePage.tsx';
import { HowItWorksPage } from './components/pages/HowItWorksPage.tsx';
import { FaqPage } from './components/pages/FaqPage.tsx';
import { LegalPage } from './components/pages/LegalPage.tsx';
import { AuthPages } from './components/pages/AuthPages.tsx';
import { ReferralsPage } from './components/pages/ReferralsPage.tsx';
import { OpportunitiesPage } from './components/pages/OpportunitiesPage.tsx';
import { ServicesPage } from './components/pages/ServicesPage.tsx';
import { MiningPage } from './components/pages/MiningPage.tsx';
import { AboutPage } from './components/pages/AboutPage.tsx';
import { ContactPage } from './components/pages/ContactPage.tsx';
import { ClientDashboard } from './components/dashboard/ClientDashboard.tsx';
import { AdminDashboard } from './components/admin/AdminDashboard.tsx';
import { AdminLoginPage } from './components/admin/AdminLoginPage.tsx';
import {
  getDefaultFintechState,
  type UserFintechState,
} from './lib/fintechData.ts';
import { api, authStorage } from './lib/api.ts';
import type { PersistentMiningStatus } from './types/index.ts';

const CLIENT_DASHBOARD_VIEWS = [
  'client-dashboard',
  'dashboard',
  'accounts',
  'deposit',
  'withdraw',
  'transfer',
  'investments',
  'loans',
  'transactions',
  'notifications',
  'settings',
  'support',
  'wallet',
  'invest',
  'history',
];

const PROTECTED_FEATURE_VIEWS = [...CLIENT_DASHBOARD_VIEWS];

const BROWSER_MODE_STORAGE_KEY = 'hsbc_browser_mode';

const isAdminPath = () =>
  typeof window !== 'undefined' &&
  (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/'));

const isAppEntryPath = () =>
  typeof window !== 'undefined' &&
  (window.location.pathname === '/app' || window.location.pathname.startsWith('/app/'));

const isWebBrowserPath = () =>
  typeof window !== 'undefined' &&
  (window.location.pathname === '/web' || window.location.pathname.startsWith('/web/'));

const isSignInPath = () =>
  typeof window !== 'undefined' &&
  (window.location.pathname === '/login' || window.location.pathname === '/signin');

const isSignUpPath = () =>
  typeof window !== 'undefined' &&
  (window.location.pathname === '/register' || window.location.pathname === '/signup');

const isResetPasswordPath = () =>
  typeof window !== 'undefined' &&
  (window.location.pathname === '/reset-password' || window.location.pathname === '/forgot-password');

const readBrowserMode = () => {
  if (typeof window === 'undefined') return false;
  if (isWebBrowserPath() || isAppEntryPath()) return true;
  if (window.location.pathname === '/' || window.location.pathname === '') return false;
  try {
    return sessionStorage.getItem(BROWSER_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

const isReferralJoinLocation = () => {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref && ref.trim()) {
      const normalized = ref.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
      if (normalized) {
        sessionStorage.setItem('hsbc_pending_ref_code', normalized);
      }
      return true;
    }
    return window.location.pathname === '/join' || window.location.pathname.startsWith('/join/');
  } catch {
    return false;
  }
};

function getInitialRouteView(): string {
  if (isAdminPath()) return 'admin-dashboard';
  if (isReferralJoinLocation() || isSignUpPath()) return 'sign-up';
  if (isSignInPath()) return 'sign-in';
  if (isResetPasswordPath()) return 'forgot-password';
  if (isAppEntryPath() || detectStandalone() || isWebBrowserPath()) return 'website-home';
  return 'home';
}

function MainApp() {
  const { user, isLoading, adminUser, isAdminAuthenticated, isAdminLoading, blockedNotice } = useAuth();
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isAdminPath());
  const [browserMode, setBrowserMode] = useState<boolean>(() => readBrowserMode());
  const [currentView, setCurrentView] = useState<string>(() => getInitialRouteView());
  const [fintechState, setFintechState] = useState<UserFintechState>(() => getDefaultFintechState());
  const [persistentMining, setPersistentMining] = useState<PersistentMiningStatus | null>(null);
  const [miningReceivedAtMs, setMiningReceivedAtMs] = useState<number>(() => Date.now());
  const [cloudLoaded, setCloudLoaded] = useState<boolean>(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);

  useEffect(() => {
    const onPopState = () => {
      const admin = isAdminPath();
      setIsAdminRoute(admin);
      if (admin) {
        setCurrentView('admin-dashboard');
      } else if (isReferralJoinLocation() || isSignUpPath()) {
        setCurrentView('sign-up');
      } else if (isSignInPath()) {
        setCurrentView('sign-in');
      } else if (isResetPasswordPath()) {
        setCurrentView('forgot-password');
      } else if (isAppEntryPath() || detectStandalone() || isWebBrowserPath()) {
        setBrowserMode(true);
        setCurrentView('website-home');
      } else {
        setBrowserMode(false);
        setCurrentView('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const applyMiningStatus = useCallback((mining: PersistentMiningStatus, receivedAtMs = Date.now()) => {
    setPersistentMining(mining);
    setMiningReceivedAtMs(receivedAtMs);
    setFintechState((prev) => ({
      ...prev,
      aethelBalance: mining.aethelBalance,
      referralsCount: mining.referralsCount,
      mining: {
        ...prev.mining,
        isMining: mining.miningActive,
        sessionStartedAt: mining.miningStartedAt,
        sessionClosed: false,
        sessionBaseAethel: mining.aethelBalance,
        totalMinedAethel: mining.aethelBalance,
        hashRate: mining.hashRateTH,
        activePackageId: mining.miningPackageId || prev.mining.activePackageId || 'mp-standard',
      },
    }));
  }, []);

  useEffect(() => {
    let active = true;
    setCloudLoaded(false);
    if (!user) {
      setPersistentMining(null);
      setFintechState(getDefaultFintechState());
      setUnreadNotificationsCount(0);
      return;
    }

    Promise.allSettled([
      api.getUserFintechStateFromCloud(),
      api.getMiningState(),
    ])
      .then(([cloudRes, miningRes]) => {
        if (!active) return;
        const cloudState = cloudRes.status === 'fulfilled' ? cloudRes.value : null;
        if (cloudState) {
          setFintechState((prev) => ({
            ...getDefaultFintechState(),
            ...prev,
            ...cloudState,
          }));
        }
        if (miningRes.status === 'fulfilled' && miningRes.value?.mining) {
          applyMiningStatus(miningRes.value.mining, Date.now());
        }
        setCloudLoaded(true);
      })
      .catch((err) => {
        console.error(err);
        if (active) setCloudLoaded(true);
      });

    api
      .getNotifications()
      .then((res) => {
        if (active) {
          setUnreadNotificationsCount(res.notifications.filter((n) => !n.read).length);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [user?.id, applyMiningStatus]);

  useEffect(() => {
    if (!user || !persistentMining?.miningActive) return;
    let cancelled = false;

    const performSync = () => {
      api
        .syncMining()
        .then((res) => {
          if (!cancelled && res?.mining) {
            applyMiningStatus(res.mining, Date.now());
          }
        })
        .catch(() => {});
    };

    const interval = setInterval(performSync, 15000);
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' || document.visibilityState === 'visible') {
        performSync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user?.id, persistentMining?.miningActive, applyMiningStatus]);

  useEffect(() => {
    if (isAdminRoute) return;
    if (
      !isLoading &&
      user &&
      (currentView === 'home' ||
        currentView === 'website-home' ||
        currentView === 'sign-in' ||
        currentView === 'sign-up' ||
        currentView === 'forgot-password')
    ) {
      setCurrentView(user.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard');
    }
  }, [isLoading, user, currentView, isAdminRoute]);

  useEffect(() => {
    if (!isAdminRoute && !isLoading && !user && blockedNotice) {
      setCurrentView('sign-in');
    }
  }, [isAdminRoute, isLoading, user, blockedNotice]);

  useEffect(() => {
    if (typeof window === 'undefined' || !isAdminRoute || isAdminLoading) return;
    if (isAdminAuthenticated && adminUser?.role === 'ADMIN') {
      if (window.location.pathname !== '/admin/dashboard') {
        window.history.replaceState({}, '', '/admin/dashboard');
      }
    } else if (window.location.pathname === '/admin/dashboard') {
      window.history.replaceState({}, '', '/admin');
    }
  }, [isAdminRoute, isAdminLoading, isAdminAuthenticated, adminUser?.role]);

  const exitAdminRoute = useCallback(() => {
    if (typeof window !== 'undefined' && isAdminPath()) {
      window.history.pushState({}, '', '/');
    }
    setIsAdminRoute(false);
    setCurrentView(user?.role === 'CLIENT' ? 'client-dashboard' : browserMode ? 'website-home' : 'home');
  }, [user?.role, browserMode]);

  const handleContinueWithBrowser = useCallback(() => {
    try {
      sessionStorage.setItem(BROWSER_MODE_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    setBrowserMode(true);
    if (typeof window !== 'undefined' && !isAdminPath()) {
      window.history.pushState({}, '', '/web');
    }
    setCurrentView(
      user ? (user.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard') : 'website-home'
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [user]);

  const handleNavigate = (view: string) => {
    if (view === 'admin-dashboard') {
      if (typeof window !== 'undefined') {
        const targetAdminPath =
          isAdminAuthenticated && adminUser?.role === 'ADMIN' ? '/admin/dashboard' : '/admin';
        if (window.location.pathname !== targetAdminPath) {
          window.history.pushState({}, '', targetAdminPath);
        }
      }
      setIsAdminRoute(true);
      setCurrentView('admin-dashboard');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (view === 'app-listing') {
      try {
        sessionStorage.removeItem(BROWSER_MODE_STORAGE_KEY);
      } catch {
        // ignore
      }
      setBrowserMode(false);
      setIsAdminRoute(false);
      if (typeof window !== 'undefined' && (isAdminPath() || isAppEntryPath() || isWebBrowserPath())) {
        window.history.pushState({}, '', '/');
      }
      setCurrentView('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (view === 'website-home') {
      try {
        sessionStorage.setItem(BROWSER_MODE_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
      setBrowserMode(true);
      setIsAdminRoute(false);
      if (typeof window !== 'undefined' && window.location.pathname === '/') {
        window.history.pushState({}, '', '/web');
      }
      setCurrentView(
        user ? (user.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard') : 'website-home'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (isAdminRoute && typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
      setIsAdminRoute(false);
    }
    if (view === 'home') {
      if (isAppEntryPath() || detectStandalone() || browserMode || isWebBrowserPath()) {
        setCurrentView(user ? 'client-dashboard' : 'website-home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    setCurrentView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const effectiveView =
    !isLoading &&
    user &&
    (currentView === 'home' ||
      currentView === 'website-home' ||
      currentView === 'sign-in' ||
      currentView === 'sign-up' ||
      currentView === 'forgot-password')
      ? user.role === 'ADMIN'
        ? 'admin-dashboard'
        : 'client-dashboard'
      : currentView;

  const isClientDashboardView =
    CLIENT_DASHBOARD_VIEWS.includes(effectiveView) || (Boolean(user) && effectiveView === 'mining');

  const isProtectedPublicGate = !user && PROTECTED_FEATURE_VIEWS.includes(effectiveView);

  const isAuthOrProtectedView =
    effectiveView === 'sign-in' ||
    effectiveView === 'sign-up' ||
    effectiveView === 'forgot-password' ||
    isClientDashboardView ||
    isProtectedPublicGate ||
    effectiveView === 'admin-dashboard';

  const hasPersistedClientSession =
    authStorage.getMode() === 'backend' || authStorage.hasSessionHint();
  const showAuthLoadingGate = isLoading && (isAuthOrProtectedView || (!user && hasPersistedClientSession));

  const hideMobileChromeForPortal = Boolean(!isLoading && user && isClientDashboardView);

  const knownViews = new Set([
    'home',
    'website-home',
    'services',
    'about',
    'contact',
    'how-it-works',
    'opportunities',
    'faq',
    'mining',
    'referrals',
    'sign-in',
    'sign-up',
    'forgot-password',
    'legal-terms',
    'legal-privacy',
    'legal-agreement',
    'legal-risk',
    'legal-aml',
    'legal-withdrawal',
    'legal-deposit',
    'legal-cookies',
    'admin-dashboard',
    ...CLIENT_DASHBOARD_VIEWS,
  ]);
  const resolvedView = knownViews.has(effectiveView)
    ? effectiveView
    : user
    ? 'client-dashboard'
    : browserMode
    ? 'website-home'
    : 'home';

  if (isAdminRoute || resolvedView === 'admin-dashboard') {
    if (isAdminLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-[#F3F2F8]">
          <div className="flex flex-col items-center gap-3 text-[#6B7280]">
            <div className="w-8 h-8 rounded-full border-2 border-[#D81B60] border-t-transparent animate-spin" />
            <span className="text-xs font-semibold text-[#1A1D26]">Verifying session...</span>
          </div>
        </div>
      );
    }
    if (!isAdminAuthenticated || !adminUser || adminUser.role !== 'ADMIN') {
      return <AdminLoginPage onExitToSite={exitAdminRoute} />;
    }
    return <AdminDashboard onNavigate={handleNavigate} />;
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden flex flex-col bg-[#F3F2F8] text-[#1A1D26]">
      <AppDownloadBanner hide={(resolvedView === 'home' && !user) || browserMode} />
      <Header
        currentView={resolvedView}
        onNavigate={handleNavigate}
        unreadNotificationsCount={unreadNotificationsCount}
        hideOnMobile={hideMobileChromeForPortal}
      />

      <main className="flex-1 w-full min-w-0">
        {!showAuthLoadingGate && resolvedView === 'home' && !user && (
          <HomePage onNavigate={handleNavigate} onContinueWithBrowser={handleContinueWithBrowser} />
        )}
        {!showAuthLoadingGate && resolvedView === 'website-home' && !user && (
          <WebsiteHomePage onNavigate={handleNavigate} />
        )}
        {resolvedView === 'about' && <AboutPage onNavigate={handleNavigate} />}
        {resolvedView === 'contact' && <ContactPage onNavigate={handleNavigate} />}
        {resolvedView === 'faq' && <FaqPage onNavigate={handleNavigate} />}
        {resolvedView === 'services' && <ServicesPage onNavigate={handleNavigate} />}
        {resolvedView === 'how-it-works' && <HowItWorksPage onNavigate={handleNavigate} />}
        {resolvedView === 'opportunities' && <OpportunitiesPage onNavigate={handleNavigate} />}
        {resolvedView === 'referrals' && (
          <ReferralsPage fintechState={fintechState} onNavigate={handleNavigate} />
        )}
        {!user && resolvedView === 'mining' && (
          <MiningPage fintechState={fintechState} onNavigate={handleNavigate} />
        )}

        {/* Session Loading Gate */}
        {showAuthLoadingGate && (
          <div className="min-h-[70vh] flex items-center justify-center p-4 bg-[#F3F2F8]">
            <div className="flex flex-col items-center gap-3 text-[#6B7280]">
              <div className="w-8 h-8 rounded-full border-2 border-[#FA6800] border-t-transparent animate-spin" />
              <span className="text-xs font-semibold text-[#1A1D26]">Loading account...</span>
            </div>
          </div>
        )}

        {/* Auth Pages */}
        {!isLoading && !user && resolvedView === 'sign-in' && (
          <AuthPages initialView="sign-in" onNavigate={handleNavigate} />
        )}
        {!isLoading && !user && resolvedView === 'sign-up' && (
          <AuthPages initialView="sign-up" onNavigate={handleNavigate} />
        )}
        {!isLoading && !user && resolvedView === 'forgot-password' && (
          <AuthPages initialView="forgot-password" onNavigate={handleNavigate} />
        )}

        {/* Legal Pages */}
        {resolvedView === 'legal-terms' && <LegalPage initialTab="terms" onNavigate={handleNavigate} />}
        {resolvedView === 'legal-privacy' && <LegalPage initialTab="privacy" onNavigate={handleNavigate} />}
        {resolvedView === 'legal-agreement' && <LegalPage initialTab="agreement" onNavigate={handleNavigate} />}
        {resolvedView === 'legal-risk' && <LegalPage initialTab="risk" onNavigate={handleNavigate} />}
        {resolvedView === 'legal-aml' && <LegalPage initialTab="aml" onNavigate={handleNavigate} />}
        {resolvedView === 'legal-withdrawal' && <LegalPage initialTab="withdrawal" onNavigate={handleNavigate} />}
        {resolvedView === 'legal-deposit' && <LegalPage initialTab="deposit" onNavigate={handleNavigate} />}
        {resolvedView === 'legal-cookies' && <LegalPage initialTab="cookies" onNavigate={handleNavigate} />}

        {/* Client Banking Portal */}
        {!isLoading && isClientDashboardView && (
          user ? (
            <ClientDashboard
              initialTab={resolvedView === 'client-dashboard' ? 'dashboard' : resolvedView}
              fintechState={fintechState}
              onUpdateFintechState={setFintechState}
              persistentMining={persistentMining}
              miningReceivedAtMs={miningReceivedAtMs}
              onMiningStatusChange={applyMiningStatus}
              cloudLoaded={cloudLoaded}
              onNavigate={handleNavigate}
              onUnreadCountChange={setUnreadNotificationsCount}
            />
          ) : (
            <AuthPages initialView="sign-in" onNavigate={handleNavigate} />
          )
        )}

        {/* Admin Dashboard */}
        {!isAdminLoading && resolvedView === 'admin-dashboard' && (
          isAdminAuthenticated && adminUser?.role === 'ADMIN' ? (
            <AdminDashboard onNavigate={handleNavigate} />
          ) : (
            <AdminLoginPage onExitToSite={exitAdminRoute} />
          )
        )}
      </main>

      <Footer onNavigate={handleNavigate} hideOnMobilePortal={hideMobileChromeForPortal} />
      <InstallAppModal />
      <OfflineIndicator />
    </div>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App render error:', error, info);
  }

  private handleReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // ignore cleanup failures
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] flex items-center justify-center p-4">
          <div className="aeth-card p-6 sm:p-8 max-w-md w-full text-center space-y-4">
            <img
              src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
              alt="HSBC Capital"
              className="w-12 h-12 rounded-2xl object-contain mx-auto shadow-xs"
            />
            <h1 className="text-lg font-bold text-[#1A1D26]">Unable to Load View</h1>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              A temporary display error occurred. Reload to restore HSBC Capital.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <PWAProvider>
            <MainApp />
          </PWAProvider>
        </AuthProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
