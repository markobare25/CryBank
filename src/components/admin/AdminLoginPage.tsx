import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { api } from '../../lib/api.ts';
import type { AdminAuthStatus } from '../../types/index.ts';
import {
  ShieldCheck,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  LogOut,
  ArrowLeft,
  KeyRound,
} from 'lucide-react';

interface AdminLoginPageProps {
  onExitToSite: () => void;
}

export const AdminLoginPage: React.FC<AdminLoginPageProps> = ({ onExitToSite }) => {
  const { user, adminLogin, setupSuperAdmin, adminLoginWithGoogle, logout } = useAuth();
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRegularUserSignedIn = Boolean(user && user.role !== 'ADMIN');
  const needsInitialSetup = Boolean(authStatus && !authStatus.passwordConfigured);

  useEffect(() => {
    let active = true;
    api
      .getAdminAuthStatus()
      .then((status) => {
        if (!active) return;
        setAuthStatus(status);
        if (!status.passwordConfigured && status.email) {
          setEmail(status.email);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter your administrator email and password.');
      return;
    }
    if (needsInitialSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (needsInitialSetup) {
        await setupSuperAdmin(email.trim(), password);
      } else {
        await adminLogin(email.trim(), password);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to authenticate administrator credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAdminSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await adminLoginWithGoogle();
    } catch (err: any) {
      setError(err?.message || 'Google administrator authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between px-1">
          <button
            type="button"
            onClick={onExitToSite}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Aethelgard Capital</span>
          </button>
          <span className="text-[11px] font-mono font-bold text-[#D81B60]">/admin</span>
        </div>

        <div className="bg-white rounded-3xl shadow-xl border border-slate-100 overflow-hidden">
          <div className="aeth-gradient text-white px-6 py-8 text-center space-y-2.5 relative overflow-hidden">
            <svg
              aria-hidden="true"
              viewBox="0 0 240 160"
              className="pointer-events-none absolute -top-8 -right-8 w-44 h-44 opacity-15"
              fill="none"
            >
              <circle cx="140" cy="60" r="56" stroke="white" strokeWidth="18" />
            </svg>
            <div className="relative z-10 w-12 h-12 mx-auto rounded-2xl bg-white text-[#D81B60] flex items-center justify-center shadow-sm">
              {needsInitialSetup ? <KeyRound className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
            </div>
            <div className="relative z-10 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-widest text-white/90">
                Aethelgard Capital
              </div>
              <h1 className="text-xl font-extrabold tracking-tight">
                {needsInitialSetup ? 'Super Admin Setup' : 'Administrator Portal'}
              </h1>
              <p className="text-xs text-white/90">
                {needsInitialSetup
                  ? 'Initialize your secure Super Administrator password to activate /admin.'
                  : 'Authorized Super Administrator only. Role verification enforced.'}
              </p>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-5">
            {isRegularUserSignedIn ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-2">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#9B1C31]" />
                    <span>Administrator Access Required</span>
                  </div>
                  <p className="leading-relaxed">
                    You are currently signed in as a client account ({user?.email}). Regular users
                    cannot access the administration portal.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={async () => {
                      setLoading(true);
                      try {
                        await logout();
                      } finally {
                        setLoading(false);
                      }
                    }}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl aeth-gradient text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out &amp; Use Admin Account</span>
                  </button>
                  <button
                    type="button"
                    onClick={onExitToSite}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200 text-[#1A1D26] text-xs font-semibold cursor-pointer"
                  >
                    Return to Client Portal
                  </button>
                </div>
              </div>
            ) : (
              <>
                {needsInitialSetup && (
                  <div className="p-3.5 rounded-2xl bg-[#FFF0E5] border border-[#FA6800]/25 text-[#1A1D26] text-xs leading-relaxed">
                    First-time setup for Super Admin (<span className="font-mono font-bold">{authStatus?.email}</span>). Choose a strong password (8+ chars with uppercase, lowercase, number, and symbol).
                  </div>
                )}

                {error && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9B1C31]" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                      Super Administrator Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                      <input
                        type="email"
                        required
                        readOnly={needsInitialSetup}
                        autoComplete="username"
                        placeholder="admin@company.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-sm sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#D81B60]/30"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                      {needsInitialSetup ? 'Create Strong Password' : 'Password'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete={needsInitialSetup ? 'new-password' : 'current-password'}
                        placeholder="••••••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full min-h-[46px] pl-10 pr-10 py-2.5 rounded-xl bg-[#F3F2F8] text-sm sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#D81B60]/30"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {needsInitialSetup && (
                    <div>
                      <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          placeholder="••••••••••••"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-sm sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#D81B60]/30"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] py-3 px-4 rounded-2xl aeth-gradient hover:opacity-95 disabled:opacity-60 text-white font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {loading
                        ? 'Verifying Clearance...'
                        : needsInitialSetup
                        ? 'Initialize & Sign In to Admin Panel'
                        : 'Sign In to Admin Panel'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                {!needsInitialSetup && (
                  <>
                    <div className="relative flex items-center py-1">
                      <div className="flex-grow border-t border-slate-100" />
                      <span className="shrink-0 mx-3 text-[11px] text-[#6B7280] font-medium">or</span>
                      <div className="flex-grow border-t border-slate-100" />
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogleAdminSignIn}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#FFF0E5] hover:bg-[#FFE3CF] text-[#1A1D26] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#D81B60]" />
                      <span>Continue with Google Admin Account</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

