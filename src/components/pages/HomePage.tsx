import React, { useEffect, useState } from 'react';
import {
  Star,
  Download,
  ExternalLink,
  Laptop,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Lock,
  Share2,
  Database,
  Trash2,
  Info,
  X,
  Check,
  Copy,
  Smartphone,
  Share,
  PlusSquare,
  Wallet,
  TrendingUp,
  Zap,
  Users,
  ArrowDownLeft,
  LifeBuoy,
  Landmark,
  CheckCircle2,
  MessageSquareText,
  HardDriveDownload,
  Globe,
} from 'lucide-react';
import { usePWA } from '../../context/PWAContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { TOKEN_PRICE_USDT } from '../../lib/fintechData.ts';
import type { AppStatsSummary } from '../../types/index.ts';
import { AppReviewsSection } from './AppReviewsSection.tsx';

interface HomePageProps {
  onNavigate: (view: string) => void;
  onContinueWithBrowser: () => void;
}

interface GalleryScreenshot {
  src: string;
  title: string;
  subtitle: string;
}

const APP_PREVIEW_SCREENSHOTS: GalleryScreenshot[] = [
  {
    src: '/assets/aistudio/Screenshot_20261210_164755_Chrome_cce30e10.jpg',
    title: 'Client Dashboard',
    subtitle: 'Available balance, quick actions & portfolio overview',
  },
  {
    src: '/assets/aistudio/Screenshot_20261209_104524_Chrome_30e37864.jpg',
    title: 'Crypto Deposits',
    subtitle: 'BTC, USDT (TRC-20/ERC-20), ETH, SOL & BNB',
  },
  {
    src: '/assets/aistudio/Screenshot_20261209_104543_Chrome_7a0c11de.jpg',
    title: 'Deposit Channels',
    subtitle: 'Verified network selection & wallet address copy',
  },
  {
    src: '/assets/aistudio/IMG-20261210-WA0002_a53e6c8b.jpg',
    title: 'HSBC Mining',
    subtitle: '24-hour mining cycles & live coin history',
  },
  {
    src: '/assets/aistudio/Screenshot_20261210_161013_Chrome_43e7aaab.jpg',
    title: 'Referrals & Tiers',
    subtitle: '1.5% investment profit commission & mining boosts',
  },
];

// Configurable promotional figures supplied for the landing-page design.
// Live user reviews and web download events are tracked separately on the backend.
export const PLAY_STORE_LISTING_CONFIG = {
  appName: 'HSBC Capital',
  developerName: 'HSBC Capital Management Ltd.',
  category: 'Finance',
  shortDescription:
    'Crypto banking, BTC/ETH/USDT custody, investment plans, loans & 24-hour HSBC mining.',
  promoRating: '4.8',
  promoReviewsCount: 378,
  promoDownloadsDisplay: '500K+',
  promoAppSizeDisplay: '15 MB',
  updatedOn: '12 Dec 2026',
};

function formatDownloadsCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M+`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K+`;
  return count.toLocaleString();
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate, onContinueWithBrowser }) => {
  const { user } = useAuth();
  const {
    isInstalled,
    isStandalone,
    hasNativeAndroidInstalled,
    hasPwaInstalled,
    isInstallable,
    isIOS,
    isIOSSafari,
    isAndroid,
    apkAvailable,
    triggerInstall,
    getAndroidIntentUrl,
    getAppLaunchUrl,
    recordDownloadClick,
  } = usePWA();

  const [stats, setStats] = useState<AppStatsSummary | null>(null);
  const [showRatingInfo, setShowRatingInfo] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [showFullAbout, setShowFullAbout] = useState(false);
  const [activeScreenshot, setActiveScreenshot] = useState<GalleryScreenshot | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [openNotice, setOpenNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/public/app-stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.stats) {
          setStats(data.stats);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadAction = async () => {
    setOpenNotice(null);
    const updatedCount = await recordDownloadClick();
    if (updatedCount !== null) {
      setStats((prev) => (prev ? { ...prev, downloadsCount: updatedCount } : prev));
    }

    if (apkAvailable && isAndroid) {
      setShowInstallGuide(true);
      const link = document.createElement('a');
      link.href = '/app.apk';
      link.download = 'HSBC.apk';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    if (isInstallable && !isIOS) {
      const outcome = await triggerInstall();
      if (outcome !== 'accepted') {
        setShowInstallGuide(true);
      }
      return;
    }

    setShowInstallGuide(true);
  };

  const handleOpenAppAction = (e?: React.MouseEvent) => {
    if (isStandalone || !isAndroid || !hasNativeAndroidInstalled) {
      e?.preventDefault();
      if (typeof window !== 'undefined' && !isStandalone) {
        window.history.pushState({}, '', '/app');
      }
      onNavigate(user ? (user.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard') : 'website-home');
      if (isAndroid && !hasNativeAndroidInstalled && hasPwaInstalled) {
        setOpenNotice(
          'Opened HSBC Capital App view. Launch HSBC Capital from your Home Screen icon for full-screen standalone mode.'
        );
      }
      return;
    }
  };

  const handleCopyUrl = () => {
    if (typeof window !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href).catch(() => {});
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const operationalFeatures = [
    {
      icon: Wallet,
      title: 'User Account Management',
      detail: 'Secure registration, profile controls, 2FA preferences, and KYC identity verification.',
    },
    {
      icon: ArrowDownLeft,
      title: 'Deposits & Withdrawals',
      detail: 'BTC, ETH, USDT (ERC-20 & TRC-20), SOL, and BNB deposit channels plus saved beneficiary withdrawals.',
    },
    {
      icon: TrendingUp,
      title: 'Investment Management',
      detail: 'Fixed-term investment plans with transparent weekly rates, accruals, and maturity tracking.',
    },
    {
      icon: Landmark,
      title: 'Balances, Loans & Transfers',
      detail: 'Real-time USD & token ledger history, instant internal P2P transfers, and collateralized loans.',
    },
    {
      icon: Zap,
      title: '24-Hour HSBC Mining',
      detail: `Server-synced mining cycles at $${TOKEN_PRICE_USDT.toFixed(3)} USDT per HSBC with tier-based daily caps.`,
    },
    {
      icon: Users,
      title: 'Referrals & Rewards',
      detail: 'Share verified invite links to earn 1.5% commission on referee investment profits and mining boosts.',
    },
    {
      icon: LifeBuoy,
      title: 'Live Customer Support',
      detail: 'Direct in-app support messaging with compliance and account specialists.',
    },
  ];

  const hasApk = Boolean(stats?.apkAvailable ?? apkAvailable);
  const liveReviewsCount = stats?.totalReviews ?? 0;
  const baselineReviews = PLAY_STORE_LISTING_CONFIG.promoReviewsCount;
  const totalDisplayedReviews = baselineReviews + liveReviewsCount;
  const displayRatingValue =
    stats && liveReviewsCount > 0 && stats.averageRating !== null
      ? (
          Math.round(
            ((Number(PLAY_STORE_LISTING_CONFIG.promoRating) * baselineReviews +
              stats.averageRating * liveReviewsCount) /
              (baselineReviews + liveReviewsCount)) *
              10
          ) / 10
        ).toFixed(1)
      : PLAY_STORE_LISTING_CONFIG.promoRating;
  const liveDownloadsCount = stats?.downloadsCount ?? 0;
  const displayDownloadsLabel = PLAY_STORE_LISTING_CONFIG.promoDownloadsDisplay;
  const mainButtonLabel = isInstalled
    ? 'OPEN'
    : isAndroid
    ? hasApk
      ? 'DOWNLOAD APK'
      : 'DOWNLOAD'
    : isIOS
    ? 'DOWNLOAD'
    : 'DOWNLOAD APP';
  const isDesktop = !isAndroid && !isIOS;

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] pb-14">
      <div className="max-w-4xl mx-auto sm:px-6 lg:px-8 sm:pt-5 space-y-4">
        {/* Top Listing Card (Banner + App Identity + Stats Row + Blue Download/Open CTA) */}
        <section className="bg-white sm:rounded-3xl shadow-[0_2px_14px_rgba(26,29,38,0.05)] overflow-hidden">
          {/* Large Branded Play-Store Feature Graphic Banner */}
          <div className="aeth-gradient relative h-48 sm:h-60 px-5 sm:px-8 flex items-center justify-center overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.22)_0%,transparent_65%)]"
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 420 220"
              className="pointer-events-none absolute inset-0 w-full h-full opacity-15"
              fill="none"
            >
              <circle cx="80" cy="60" r="64" stroke="white" strokeWidth="24" />
              <circle cx="340" cy="160" r="78" stroke="white" strokeWidth="28" />
              <path
                d="M40 190 C130 110 260 110 380 175"
                stroke="white"
                strokeWidth="20"
                strokeLinecap="round"
              />
            </svg>

            <div className="relative z-10 flex items-center gap-4 sm:gap-5 max-w-full">
              <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-3xl bg-white/18 backdrop-blur-xs p-2 ring-1 ring-white/35 shadow-[0_18px_40px_rgba(26,29,38,0.28)] shrink-0">
                <img
                  src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                  alt={PLAY_STORE_LISTING_CONFIG.appName}
                  className="w-full h-full rounded-2xl object-contain bg-white"
                />
              </div>
              <div className="text-white text-left space-y-1 min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">
                  Official Mobile App
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                  {PLAY_STORE_LISTING_CONFIG.appName}
                </div>
                <p className="text-xs sm:text-sm text-white/90 max-w-xs line-clamp-2">
                  Crypto Banking · Investments · Credit · HSBC Mining
                </p>
              </div>
            </div>
          </div>

          {/* App Header Identity + Statistics + Blue Download/Open Button */}
          <div className="px-4 py-5 sm:px-8 sm:py-6 space-y-5">
            {/* App Icon + Title + Developer + Category */}
            <div className="flex items-start gap-4">
              <img
                src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                alt="HSBC Capital App Icon"
                className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-2xl object-contain bg-white shrink-0 shadow-sm ring-1 ring-slate-200/80"
              />
              <div className="min-w-0 flex-1 space-y-1 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1D26] tracking-tight truncate">
                    {PLAY_STORE_LISTING_CONFIG.appName}
                  </h1>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#F3F2F8] text-[#4B5563] text-[10px] font-bold uppercase tracking-wide">
                    {PLAY_STORE_LISTING_CONFIG.category}
                  </span>
                </div>
                <div className="text-xs sm:text-sm font-semibold text-[#D81B60]">
                  {PLAY_STORE_LISTING_CONFIG.developerName}
                </div>
                <p className="text-xs text-[#6B7280]">
                  {PLAY_STORE_LISTING_CONFIG.shortDescription}
                </p>
              </div>
            </div>

            {/* 4-Column Play-Store Statistics Row */}
            <div className="grid grid-cols-4 divide-x divide-slate-200/80 py-2 text-center border-y border-slate-100">
              {/* Rating */}
              <div className="px-1 sm:px-3 flex flex-col items-center justify-center">
                <div className="text-base sm:text-lg font-extrabold text-[#1A1D26] tabular-nums flex items-center justify-center gap-1">
                  <span>{displayRatingValue}</span>
                  <Star className="w-4 h-4 fill-[#0B57D0] text-[#0B57D0]" />
                </div>
                <button
                  type="button"
                  onClick={() => setShowRatingInfo((v) => !v)}
                  className="mt-0.5 text-[11px] font-medium text-[#6B7280] inline-flex items-center gap-1 hover:text-[#1A1D26] cursor-pointer"
                >
                  <span>Rating</span>
                  <Info className="w-3 h-3 shrink-0" />
                </button>
              </div>

              {/* Reviews */}
              <div className="px-1 sm:px-3 flex flex-col items-center justify-center">
                <div className="text-base sm:text-lg font-extrabold text-[#1A1D26] tabular-nums inline-flex items-center justify-center gap-1">
                  <MessageSquareText className="w-3.5 h-3.5 text-[#D81B60]" />
                  <span>{totalDisplayedReviews.toLocaleString()}</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-[#6B7280]">Reviews</div>
              </div>

              {/* Downloads */}
              <div className="px-1 sm:px-3 flex flex-col items-center justify-center">
                <div className="text-base sm:text-lg font-extrabold text-[#1A1D26] tabular-nums inline-flex items-center justify-center gap-1">
                  <Download className="w-3.5 h-3.5 text-[#FA6800]" />
                  <span>{displayDownloadsLabel}</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-[#6B7280]">Downloads</div>
              </div>

              {/* App Size */}
              <div className="px-1 sm:px-3 flex flex-col items-center justify-center">
                <div className="text-base sm:text-lg font-extrabold text-[#1A1D26] tabular-nums inline-flex items-center justify-center gap-1">
                  <HardDriveDownload className="w-3.5 h-3.5 text-[#1A1D26]" />
                  <span>{PLAY_STORE_LISTING_CONFIG.promoAppSizeDisplay}</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-[#6B7280]">App Size</div>
              </div>
            </div>

            {showRatingInfo && (
              <div className="rounded-2xl bg-[#F3F2F8] px-4 py-3 text-xs text-[#6B7280] flex items-start justify-between gap-3">
                <span>
                  Listing summary (4.8★ · 378 baseline reviews · 500K+ · 15 MB) is synchronized with{' '}
                  <strong>{liveReviewsCount.toLocaleString()}</strong> verified in-app review
                  {liveReviewsCount === 1 ? '' : 's'} and{' '}
                  <strong>{formatDownloadsCount(liveDownloadsCount)}</strong> recorded web install
                  {liveDownloadsCount === 1 ? '' : 's'} (live web bundle:{' '}
                  {stats?.appSizeLabel || 'Web App'}). Figures are self-hosted platform metrics, not
                  Google Play Store verification.
                </span>
                <button
                  type="button"
                  onClick={() => setShowRatingInfo(false)}
                  aria-label="Close metric explanation"
                  className="text-[#1A1D26] shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Primary Download / Open CTA + Continue with Browser */}
            <div className="space-y-3">
              {isInstalled ? (
                <a
                  href={getAppLaunchUrl()}
                  target={isStandalone || (isAndroid && hasNativeAndroidInstalled) ? undefined : '_blank'}
                  rel={isStandalone || (isAndroid && hasNativeAndroidInstalled) ? undefined : 'noopener noreferrer'}
                  onClick={handleOpenAppAction}
                  className="w-full min-h-[48px] px-6 py-3 rounded-full bg-[#0B57D0] hover:bg-[#0947AD] active:scale-[0.99] text-white font-bold text-sm tracking-wide shadow-sm flex items-center justify-center gap-2 transition-all"
                >
                  <span>{mainButtonLabel}</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={handleDownloadAction}
                  className="w-full min-h-[48px] px-6 py-3 rounded-full bg-[#0B57D0] hover:bg-[#0947AD] active:scale-[0.99] text-white font-bold text-sm tracking-wide shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{mainButtonLabel}</span>
                </button>
              )}

              {/* Secondary Button: Centered directly below main button */}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onContinueWithBrowser}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-white hover:bg-[#F8F7FC] border border-slate-300/90 text-[#1A1D26] text-xs font-semibold shadow-2xs transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Globe className="w-3.5 h-3.5 text-[#6B7280]" />
                  <span>Continue with Browser</span>
                </button>
              </div>

              {openNotice && (
                <div className="rounded-xl bg-[#FFF0E5] border border-[#FCD9BD] px-3.5 py-2.5 text-xs text-[#1A1D26] flex items-start justify-between gap-2">
                  <span>{openNotice}</span>
                  <button
                    type="button"
                    onClick={() => setOpenNotice(null)}
                    aria-label="Dismiss launch notice"
                    className="text-[#6B7280] hover:text-[#1A1D26] shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
                {!isInstalled && (
                  <button
                    type="button"
                    onClick={() => setShowInstallGuide((prev) => !prev)}
                    className="font-semibold text-[#0B57D0] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{showInstallGuide ? 'Hide install guide' : 'Installation instructions'}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        showInstallGuide ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                )}

                {isAndroid && !isInstalled && (
                  <a
                    href={getAndroidIntentUrl('/app')}
                    className="font-semibold text-[#D81B60] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Already installed? Open App</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs text-[#6B7280] px-1">
                <Laptop className="w-4 h-4 shrink-0 text-[#6B7280]" />
                <span>
                  {isDesktop
                    ? 'Install as a Desktop App (Chrome/Edge/Safari) or continue directly in your browser'
                    : 'Available for Android, iPhone/iPad & Desktop browsers'}
                </span>
              </div>

              {/* Device-Specific Installation Instructions Panel */}
              {!isInstalled && showInstallGuide && (
                <div className="rounded-2xl bg-[#F8F7FC] border border-slate-200/80 p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#1A1D26] flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-[#D81B60]" />
                      <span>
                        {isDesktop
                          ? 'Install HSBC Capital on Desktop'
                          : isIOS
                          ? 'Install HSBC Capital on iPhone / iPad'
                          : 'Install HSBC Capital on Android'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInstallGuide(false)}
                      aria-label="Close installation instructions"
                      className="text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {isIOS ? (
                    <div className="space-y-2.5">
                      {!isIOSSafari && (
                        <div className="rounded-xl bg-[#FFF0E5] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className="text-xs text-[#1A1D26]">
                            Open this page in <strong>Safari</strong> to add HSBC Capital to your Home Screen.
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyUrl}
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-white text-xs font-bold text-[#1A1D26] inline-flex items-center gap-1.5 shadow-xs shrink-0 cursor-pointer"
                          >
                            {linkCopied ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{linkCopied ? 'Copied' : 'Copy Link'}</span>
                          </button>
                        </div>
                      )}
                      <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <li className="rounded-xl bg-white p-3 flex items-start gap-2.5 border border-slate-100">
                          <Share className="w-4 h-4 text-[#FA6800] shrink-0 mt-0.5" />
                          <span>
                            <strong>1. Tap Share</strong> in Safari&apos;s toolbar.
                          </span>
                        </li>
                        <li className="rounded-xl bg-white p-3 flex items-start gap-2.5 border border-slate-100">
                          <PlusSquare className="w-4 h-4 text-[#FA6800] shrink-0 mt-0.5" />
                          <span>
                            <strong>2. Add to Home Screen</strong> to launch like a native app.
                          </span>
                        </li>
                      </ol>
                    </div>
                  ) : isAndroid ? (
                    <div className="space-y-2.5 text-xs text-[#1A1D26]">
                      {hasApk ? (
                        <div className="rounded-xl bg-white p-3 border border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div>
                            <div className="font-bold">Official Android Package (com.hsbc.capital)</div>
                            <p className="text-[11px] text-[#6B7280]">
                              Download HSBC.apk directly and allow installation from your browser if prompted.
                            </p>
                          </div>
                          <a
                            href="/app.apk"
                            download="HSBC.apk"
                            className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#0B57D0] hover:bg-[#0947AD] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download APK</span>
                          </a>
                        </div>
                      ) : (
                        <div className="rounded-xl bg-[#FFF0E5] p-3 text-[11px] text-[#1A1D26]">
                          <strong>Web App (PWA) Distribution:</strong> A compiled native APK binary is not currently hosted on this server. Installing via Android Chrome or Samsung Internet adds HSBC Capital directly to your Android Home Screen &amp; App Drawer.
                        </div>
                      )}

                      <div className="rounded-xl bg-white p-3 border border-slate-100 space-y-1.5">
                        <div className="font-bold">Install via Android Chrome or Samsung Internet</div>
                        <p className="text-[11px] text-[#6B7280] leading-relaxed">
                          In <strong>Chrome</strong>, tap menu (<strong>⋮</strong>) → <strong>Install app</strong>. In <strong>Samsung Internet</strong>, tap the menu (<strong>≡</strong>) → <strong>Add page to</strong> → <strong>Home screen</strong>.
                        </p>
                        {isInstallable && (
                          <button
                            type="button"
                            onClick={triggerInstall}
                            className="mt-1 min-h-[36px] px-4 py-1.5 rounded-full bg-[#0B57D0] hover:bg-[#0947AD] text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Install Now</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5 text-xs text-[#1A1D26]">
                      <div className="rounded-xl bg-white p-3 border border-slate-100 space-y-1.5">
                        <div className="font-bold">Desktop App Installation (Chrome, Edge &amp; Safari)</div>
                        <p className="text-[11px] text-[#6B7280] leading-relaxed">
                          In <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>, click the install icon in your browser&apos;s address bar (or open menu → <strong>Install HSBC Capital</strong>). On <strong>macOS Safari</strong>, choose <strong>File → Add to Dock</strong>. Or click <strong>Continue with Browser</strong> above to open the website directly.
                        </p>
                        {isInstallable && (
                          <button
                            type="button"
                            onClick={triggerInstall}
                            className="mt-1 min-h-[36px] px-4 py-1.5 rounded-full bg-[#0B57D0] hover:bg-[#0947AD] text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Install Desktop App</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="px-4 sm:px-0 space-y-4">
          {/* App Preview Gallery (Genuine App Screenshots) */}
          <section className="aeth-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-[#1A1D26]">App preview</h2>
                <p className="text-xs text-[#6B7280]">
                  Screenshots captured directly from the live HSBC Capital mobile app
                </p>
              </div>
              <span className="text-[11px] font-semibold text-[#D81B60]">
                Tap to enlarge
              </span>
            </div>

            <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x snap-mandatory">
              {APP_PREVIEW_SCREENSHOTS.map((shot) => (
                <button
                  key={shot.src}
                  type="button"
                  onClick={() => setActiveScreenshot(shot)}
                  className="snap-start shrink-0 w-[180px] sm:w-[205px] text-left group cursor-pointer focus:outline-none"
                >
                  <div className="rounded-2xl overflow-hidden border border-slate-200/80 bg-[#F8F7FC] shadow-xs group-hover:shadow-md transition-shadow aspect-[9/19]">
                    <img
                      src={shot.src}
                      alt={`${shot.title} — ${shot.subtitle}`}
                      loading="lazy"
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                  <div className="mt-2 px-0.5">
                    <div className="text-xs font-bold text-[#1A1D26] truncate">
                      {shot.title}
                    </div>
                    <div className="text-[11px] text-[#6B7280] line-clamp-1">
                      {shot.subtitle}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* About This App */}
          <section className="aeth-card p-5 sm:p-6 space-y-4">
            <button
              type="button"
              onClick={() => setShowFullAbout((prev) => !prev)}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <h2 className="text-lg sm:text-xl font-bold text-[#1A1D26]">About this app</h2>
              <ArrowRight
                className={`w-5 h-5 text-[#1A1D26] transition-transform ${
                  showFullAbout ? 'rotate-90 text-[#D81B60]' : ''
                }`}
              />
            </button>

            <p className="text-xs sm:text-sm text-[#4B5563] leading-relaxed">
              Manage your verified HSBC Capital crypto banking account from your phone. Track real-time USD and digital asset balances, deposit and withdraw across supported blockchain networks, activate fixed-term investment plans, apply for collateralized loans, send instant internal transfers, mine HSBC coins in 24-hour cycles, and reach live customer support.
            </p>

            {/* Operational Feature Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {(showFullAbout ? operationalFeatures : operationalFeatures.slice(0, 4)).map(
                (feat) => {
                  const Icon = feat.icon;
                  return (
                    <div
                      key={feat.title}
                      className="rounded-2xl bg-[#F8F7FC] border border-slate-100 p-3.5 flex items-start gap-3"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-bold text-[#1A1D26]">{feat.title}</div>
                        <p className="text-[11px] text-[#6B7280] leading-relaxed">{feat.detail}</p>
                      </div>
                    </div>
                  );
                }
              )}
            </div>

            {!showFullAbout && operationalFeatures.length > 4 && (
              <button
                type="button"
                onClick={() => setShowFullAbout(true)}
                className="text-xs font-bold text-[#0B57D0] hover:underline cursor-pointer"
              >
                Show all {operationalFeatures.length} features
              </button>
            )}

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-bold text-[#1A1D26]">Updated on</div>
                <div className="text-[#6B7280] mt-0.5">12 Dec 2026</div>
              </div>
              <div className="flex flex-wrap gap-2">
                {['Finance', 'Crypto Banking', 'Investments', 'HSBC Mining'].map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 rounded-full border border-slate-200 text-[11px] font-semibold text-[#4B5563]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-[#6B7280] leading-relaxed">
              Compliance notice: HSBC Capital Management Ltd. is a crypto banking, investment, lending, and HSBC mining platform — not a chartered depository bank. Projected investment returns are non-guaranteed and subject to platform terms.
            </p>
          </section>

          {/* Data Safety */}
          <section className="aeth-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg sm:text-xl font-bold text-[#1A1D26]">Data safety</h2>
              <button
                type="button"
                onClick={() => onNavigate('legal-privacy')}
                aria-label="View Privacy Policy"
                className="text-[#1A1D26] hover:text-[#D81B60] cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-[#6B7280] leading-relaxed">
              Safety starts with understanding how HSBC Capital collects, protects, and handles your account information. Privacy and security controls apply across web and mobile installations.
            </p>

            <div className="rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
              <div className="p-4 flex items-start gap-3.5">
                <Share2 className="w-4.5 h-4.5 text-[#4B5563] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#1A1D26]">
                    No personal data sold to third-party advertisers
                  </div>
                  <p className="text-[11px] text-[#6B7280]">
                    Account profiles and financial records remain confined to HSBC Capital platform services and compliance verification.
                  </p>
                </div>
              </div>

              <div className="p-4 flex items-start gap-3.5">
                <Database className="w-4.5 h-4.5 text-[#4B5563] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#1A1D26]">
                    Data collected for account &amp; regulatory compliance
                  </div>
                  <p className="text-[11px] text-[#6B7280]">
                    Full name, email, phone number, country, KYC identity verification details, and double-entry transaction ledger records.
                  </p>
                </div>
              </div>

              <div className="p-4 flex items-start gap-3.5">
                <Lock className="w-4.5 h-4.5 text-[#4B5563] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#1A1D26]">
                    Data is encrypted in transit &amp; session-protected
                  </div>
                  <p className="text-[11px] text-[#6B7280]">
                    Protected using HTTPS/TLS transport encryption, authenticated user sessions, and strict account ownership checks.
                  </p>
                </div>
              </div>

              <div className="p-4 flex items-start gap-3.5">
                <Trash2 className="w-4.5 h-4.5 text-[#4B5563] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#1A1D26]">
                    You can request data review or account closure
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('legal-privacy')}
                    className="text-[11px] font-semibold text-[#0B57D0] hover:underline cursor-pointer"
                  >
                    Read Privacy Policy &amp; Data Handling Terms
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Genuine Ratings & Reviews */}
          <AppReviewsSection onNavigate={onNavigate} onStatsUpdate={setStats} />

          {/* Existing Account Sign-In / Open Website Card */}
          <section className="rounded-2xl bg-white border border-slate-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-[#1A1D26]">
                  Prefer Using the Website in Your Browser?
                </div>
                <p className="text-xs text-[#6B7280]">
                  Open the full HSBC Capital website, sign in securely to your existing account, or open a new verified account.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onContinueWithBrowser}
                className="min-h-[42px] px-4 py-2 rounded-full border border-slate-300 bg-white hover:bg-[#F8F7FC] text-xs font-semibold text-[#1A1D26] cursor-pointer"
              >
                Continue with Browser
              </button>
              <button
                type="button"
                onClick={() => onNavigate('sign-in')}
                className="min-h-[42px] px-4 py-2 rounded-full border border-slate-200 hover:bg-[#F3F2F8] text-xs font-bold text-[#1A1D26] cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onNavigate('sign-up')}
                className="min-h-[42px] px-4 py-2 rounded-full bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold cursor-pointer"
              >
                Open Account
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Screenshot Zoom Lightbox Modal */}
      {activeScreenshot && (
        <div
          className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveScreenshot(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeScreenshot.title}
            className="max-w-sm w-full bg-white rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#1A1D26] truncate">
                  {activeScreenshot.title}
                </div>
                <div className="text-[11px] text-[#6B7280] truncate">
                  {activeScreenshot.subtitle}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreenshot(null)}
                aria-label="Close screenshot preview"
                className="min-w-[36px] min-h-[36px] rounded-full hover:bg-slate-100 flex items-center justify-center text-[#1A1D26] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-[#F3F2F8] p-3 flex items-center justify-center max-h-[75vh] overflow-y-auto">
              <img
                src={activeScreenshot.src}
                alt={activeScreenshot.title}
                className="w-full max-w-[300px] rounded-2xl shadow-md"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
