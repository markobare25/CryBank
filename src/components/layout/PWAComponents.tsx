import React, { useState } from 'react';
import {
  Download,
  Smartphone,
  Share,
  PlusSquare,
  X,
  CheckCircle2,
  WifiOff,
  Copy,
  Check,
  Compass,
} from 'lucide-react';
import { usePWA } from '../../context/PWAContext.tsx';

export const AppDownloadBanner: React.FC<{ hide?: boolean }> = ({ hide = false }) => {
  const { isInstalled, isBannerDismissed, dismissBanner, triggerInstall } = usePWA();

  if (hide || isInstalled || isBannerDismissed) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Mobile app download notice"
      className="w-full bg-[#FFF0E5] border-b border-[#FCD9BD] text-[#1A1D26]"
    >
      <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <img
            src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
            alt="HSBC Capital App Icon"
            className="w-9 h-9 rounded-xl object-contain shrink-0 ring-1 ring-black/5 bg-white"
          />
          <p className="text-xs sm:text-[13px] font-medium text-[#1A1D26] leading-snug">
            Install the HSBC Capital mobile app for instant access and alerts
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={triggerInstall}
            className="min-h-[38px] px-3 sm:px-4 py-1.5 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs whitespace-nowrap flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Get App</span>
          </button>

          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss app download banner"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-[#6B7280] hover:text-[#1A1D26] hover:bg-white/70 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const { isOnline } = usePWA();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:right-auto max-w-[calc(100vw-2rem)] z-50 flex items-center gap-2 rounded-xl bg-[#FA6800] px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Cached resources active</span>
    </div>
  );
};

export const InstallAppModal: React.FC = () => {
  const {
    showInstallModal,
    closeInstallModal,
    isInstallable,
    isIOS,
    isIOSSafari,
    isAndroid,
    apkAvailable,
    triggerInstall,
  } = usePWA();
  const [linkCopied, setLinkCopied] = useState<boolean>(false);
  const isDesktop = !isIOS && !isAndroid;

  if (!showInstallModal) return null;

  const handleCopyUrl = () => {
    if (typeof window !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href).catch(() => {});
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-500/25 backdrop-blur-xs p-4"
      onClick={closeInstallModal}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-modal-title"
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-5 sm:p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
              alt="HSBC Capital App Icon"
              className="w-12 h-12 shrink-0 rounded-2xl object-contain bg-white shadow-xs ring-1 ring-slate-100"
            />
            <div className="min-w-0">
              <h3 id="install-modal-title" className="text-base font-bold text-[#1A1D26]">
                {isIOS ? 'Install on iPhone / iPad' : 'Install HSBC Capital App'}
              </h3>
              <p className="text-xs text-[#6B7280]">Add to your Home Screen</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeInstallModal}
            aria-label="Close install instructions"
            className="min-w-[40px] min-h-[40px] shrink-0 flex items-center justify-center rounded-full text-[#6B7280] hover:text-[#1A1D26] hover:bg-[#F3F2F8] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isIOS && isInstallable && (
          <button
            type="button"
            onClick={triggerInstall}
            className="w-full min-h-[44px] py-3 px-4 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] text-white font-bold text-xs shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Install to Home Screen</span>
          </button>
        )}

        {isIOS && !isIOSSafari && (
          <div className="rounded-2xl bg-[#FFF0E5] p-3.5 space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-[#1A1D26]">
              <Compass className="w-4 h-4 text-[#FA6800] shrink-0 mt-0.5" />
              <span>
                Open this page in <strong>Safari</strong> to add HSBC Capital to your Home Screen.
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white text-xs font-semibold text-[#1A1D26] flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              {linkCopied ? <Check className="w-3.5 h-3.5 text-[#FA6800]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{linkCopied ? 'Link Copied' : 'Copy Link for Safari'}</span>
            </button>
          </div>
        )}

        {isIOS && (
          <div className="rounded-2xl bg-[#F3F2F8] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1A1D26] flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#FA6800]" />
                iPhone &amp; iPad (Safari)
              </span>
              <span className="text-[10px] font-semibold text-[#FA6800]">
                {isIOSSafari ? 'Safari' : 'iOS'}
              </span>
            </div>

            <ol className="text-xs text-[#1A1D26] space-y-2.5">
              <li className="flex items-start gap-3 p-3 rounded-xl bg-white">
                <div className="w-8 h-8 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center shrink-0">
                  <Share className="w-4 h-4" />
                </div>
                <div className="space-y-0.5">
                  <div className="font-semibold">1. Tap Share in Safari</div>
                  <p className="text-[11px] text-[#6B7280]">Located in Safari&apos;s toolbar.</p>
                </div>
              </li>

              <li className="flex items-start gap-3 p-3 rounded-xl bg-white">
                <div className="w-8 h-8 rounded-full bg-[#FFF0E5] text-[#FA6800] flex items-center justify-center shrink-0">
                  <PlusSquare className="w-4 h-4" />
                </div>
                <div className="space-y-0.5">
                  <div className="font-semibold">2. Select &apos;Add to Home Screen&apos;</div>
                  <p className="text-[11px] text-[#6B7280]">Tap Add to launch full-screen.</p>
                </div>
              </li>
            </ol>

            <div className="flex items-center gap-2 text-[11px] text-[#6B7280] pt-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Opens as a standalone mobile app.</span>
            </div>
          </div>
        )}

        {isAndroid && (
          <div className="rounded-2xl bg-[#F3F2F8] p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#1A1D26] flex items-center gap-2">
              <Download className="w-4 h-4 text-[#0B57D0]" />
              Android (Chrome &amp; Samsung Internet)
            </div>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              In Chrome tap menu (<strong>⋮</strong>) → <strong>Install app</strong>. In Samsung Internet tap menu (<strong>≡</strong>) → <strong>Add page to</strong> → <strong>Home screen</strong>.
            </p>

            {apkAvailable && (
              <a
                href="/app.apk"
                download="HSBC-Capital.apk"
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#0B57D0] hover:bg-[#0947AD] text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Download Android APK</span>
              </a>
            )}
          </div>
        )}

        {isDesktop && (
          <div className="rounded-2xl bg-[#F3F2F8] p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#1A1D26] flex items-center gap-2">
              <Download className="w-4 h-4 text-[#0B57D0]" />
              Desktop App (Chrome, Edge &amp; Safari)
            </div>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              Click the install icon in your Chrome or Edge address bar, or on macOS Safari choose <strong>File → Add to Dock</strong>.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={closeInstallModal}
          className="w-full min-h-[44px] py-2.5 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-xs font-semibold text-[#1A1D26] transition-colors cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
};
