import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface RelatedApplication {
  id?: string;
  platform: string;
  url?: string;
}

interface NavigatorWithRelatedApps extends Navigator {
  getInstalledRelatedApps?: () => Promise<RelatedApplication[]>;
  standalone?: boolean;
}

interface PWAContextType {
  isInstallable: boolean;
  isInstalled: boolean;
  isStandalone: boolean;
  hasNativeAndroidInstalled: boolean;
  hasPwaInstalled: boolean;
  isIOS: boolean;
  isIOSSafari: boolean;
  isAndroid: boolean;
  isOnline: boolean;
  apkAvailable: boolean;
  showInstallModal: boolean;
  isBannerDismissed: boolean;
  dismissBanner: () => void;
  openInstallModal: () => void;
  closeInstallModal: () => void;
  triggerInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  getAndroidIntentUrl: (fallbackPath?: string) => string;
  getAppLaunchUrl: () => string;
  recordDownloadClick: () => Promise<number | null>;
}

const PWAContext = createContext<PWAContextType | undefined>(undefined);

const DOWNLOAD_TOKEN_KEY = 'hsbc_app_dl_token';
const ANDROID_PACKAGE_ID = 'com.hsbc.capital';

function getOrCreateClientToken(): string {
  try {
    const existing = localStorage.getItem(DOWNLOAD_TOKEN_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DOWNLOAD_TOKEN_KEY, generated);
    return generated;
  } catch {
    return `dl-${Date.now().toString(36)}`;
  }
}

export function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as NavigatorWithRelatedApps).standalone === true ||
    document.referrer.includes('android-app://')
  );
}

function detectAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

function detectIOSDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  const hasTouch =
    (typeof document !== 'undefined' && 'ontouchend' in document) ||
    navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/.test(ua) || (ua.includes('mac') && hasTouch);
}

function detectIOSSafari(): boolean {
  if (!detectIOSDevice() || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  const isOtherIOSBrowser = /(crios|fxios|edgios|opios|duckduckgo|gsa|fbav|fban|instagram|line)/.test(ua);
  return /safari/.test(ua) && !isOtherIOSBrowser;
}

export const PWAProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [hasNativeAndroidInstalled, setHasNativeAndroidInstalled] = useState<boolean>(false);
  const [hasPwaInstalled, setHasPwaInstalled] = useState<boolean>(() => detectStandalone());
  const [isIOS, setIsIOS] = useState<boolean>(() => detectIOSDevice());
  const [isIOSSafari, setIsIOSSafari] = useState<boolean>(() => detectIOSSafari());
  const [isAndroid, setIsAndroid] = useState<boolean>(() => detectAndroidDevice());
  const [apkAvailable, setApkAvailable] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showInstallModal, setShowInstallModal] = useState<boolean>(false);
  const [isBannerDismissed, setIsBannerDismissed] = useState<boolean>(false);

  const isInstalled = isStandalone || hasNativeAndroidInstalled || hasPwaInstalled;

  useEffect(() => {
    const standalone = detectStandalone();
    setIsStandalone(standalone);
    if (standalone) {
      setHasPwaInstalled(true);
    }
    setIsIOS(detectIOSDevice());
    setIsIOSSafari(detectIOSSafari());
    setIsAndroid(detectAndroidDevice());

    // Use standard W3C getInstalledRelatedApps API where supported (Android Chrome / Edge)
    const nav = navigator as NavigatorWithRelatedApps;
    if (typeof nav.getInstalledRelatedApps === 'function') {
      nav
        .getInstalledRelatedApps()
        .then((apps) => {
          if (!Array.isArray(apps) || apps.length === 0) return;
          const nativeMatch = apps.some(
            (a) => a.platform === 'play' || a.id === ANDROID_PACKAGE_ID
          );
          const webappMatch = apps.some((a) => a.platform === 'webapp');
          if (nativeMatch) setHasNativeAndroidInstalled(true);
          if (webappMatch) setHasPwaInstalled(true);
        })
        .catch(() => {
          // Silently ignore if unsupported in iframe or restricted origin
        });
    }

    // Check if an official Android APK binary is hosted at /app.apk
    fetch('/app.apk', { method: 'HEAD' })
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        setApkAvailable(res.ok && !ct.includes('text/html'));
      })
      .catch(() => {
        setApkAvailable(false);
      });

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsStandalone(true);
        setHasPwaInstalled(true);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setHasPwaInstalled(true);
      setDeferredPrompt(null);
      setShowInstallModal(false);
      const token = getOrCreateClientToken();
      fetch('/api/public/app-stats/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientToken: token }),
      }).catch(() => {});
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    mediaQuery.addEventListener?.('change', handleDisplayChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      mediaQuery.removeEventListener?.('change', handleDisplayChange);
    };
  }, []);

  const dismissBanner = useCallback(() => setIsBannerDismissed(true), []);
  const openInstallModal = useCallback(() => setShowInstallModal(true), []);
  const closeInstallModal = useCallback(() => setShowInstallModal(false), []);

  const recordDownloadClick = useCallback(async (): Promise<number | null> => {
    try {
      const token = getOrCreateClientToken();
      const res = await fetch('/api/public/app-stats/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientToken: token }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return typeof data?.stats?.downloadsCount === 'number' ? data.stats.downloadsCount : null;
    } catch {
      return null;
    }
  }, []);

  const getAndroidIntentUrl = useCallback((fallbackPath = '/app') => {
    if (typeof window === 'undefined') return fallbackPath;
    const origin = window.location.origin;
    const host = window.location.host;
    const scheme = window.location.protocol.replace(':', '') || 'https';
    const fallbackUrl = `${origin}${fallbackPath.startsWith('/') ? fallbackPath : `/${fallbackPath}`}`;
    return `intent://${host}/app#Intent;scheme=${scheme};package=${ANDROID_PACKAGE_ID};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
  }, []);

  const getAppLaunchUrl = useCallback(() => {
    if (typeof window === 'undefined') return '/app';
    if (isAndroid && hasNativeAndroidInstalled) {
      return getAndroidIntentUrl('/app');
    }
    return `${window.location.origin}/app`;
  }, [isAndroid, hasNativeAndroidInstalled, getAndroidIntentUrl]);

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    void recordDownloadClick();

    if (isIOS) {
      setShowInstallModal(true);
      return 'unavailable';
    }

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          setHasPwaInstalled(true);
          setDeferredPrompt(null);
          setShowInstallModal(false);
          return 'accepted';
        }
        return 'dismissed';
      } catch {
        // Fall through to install instructions modal
      }
    }
    setShowInstallModal(true);
    return 'unavailable';
  }, [deferredPrompt, isIOS, recordDownloadClick]);

  return (
    <PWAContext.Provider
      value={{
        isInstallable: Boolean(deferredPrompt),
        isInstalled,
        isStandalone,
        hasNativeAndroidInstalled,
        hasPwaInstalled,
        isIOS,
        isIOSSafari,
        isAndroid,
        isOnline,
        apkAvailable,
        showInstallModal,
        isBannerDismissed,
        dismissBanner,
        openInstallModal,
        closeInstallModal,
        triggerInstall,
        getAndroidIntentUrl,
        getAppLaunchUrl,
        recordDownloadClick,
      }}
    >
      {children}
    </PWAContext.Provider>
  );
};

export function usePWA() {
  const ctx = useContext(PWAContext);
  if (!ctx) throw new Error('usePWA must be used within a PWAProvider');
  return ctx;
}
