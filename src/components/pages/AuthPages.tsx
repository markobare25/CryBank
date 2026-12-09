import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { Lock, Mail, User, ArrowRight, CheckCircle2, AlertCircle, ShieldCheck } from 'lucide-react';

interface AuthPagesProps {
  initialView: 'sign-in' | 'sign-up' | 'forgot-password';
  onNavigate: (view: string) => void;
}

export const AuthPages: React.FC<AuthPagesProps> = ({ initialView, onNavigate }) => {
  const { login, register, forgotPassword, quickLoginAs } = useAuth();
  const [currentMode, setCurrentMode] = useState<'sign-in' | 'sign-up' | 'forgot-password'>(initialView);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');

  const [resetEmail, setResetEmail] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setCurrentMode(initialView);
    setError(null);
    setResetMessage(null);
  }, [initialView]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPassword) {
      setError('Enter your email and password.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const u = await login(loginEmail.trim(), loginPassword);
      onNavigate(u.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard');
    } catch (err: any) {
      setError(err?.message || 'Incorrect email or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim() || !password) {
      setError('Complete all required fields.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const u = await register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        referralCode: referralCode.trim() || undefined,
      });
      onNavigate(u.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard');
    } catch (err: any) {
      setError(err?.message || 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) {
      setError('Enter your registered email.');
      return;
    }
    setLoading(true);
    setError(null);
    setResetMessage(null);
    try {
      const msg = await forgotPassword(resetEmail.trim());
      setResetMessage(msg);
    } catch (err: any) {
      setError(err?.message || 'Unable to send reset link.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickClientLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const u = await quickLoginAs();
      onNavigate(u.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard');
    } catch (err: any) {
      setError(err?.message || 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4 bg-[#F3F2F8] text-[#1A1D26]">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl overflow-hidden">
        {/* Gradient Top Banner */}
        <div className="aeth-gradient text-white px-6 py-7 text-center space-y-2 relative overflow-hidden">
          <div className="w-11 h-11 mx-auto rounded-full bg-white text-[#D81B60] flex items-center justify-center font-black text-lg shadow-xs">
            A
          </div>
          <h2 className="text-xl font-extrabold tracking-tight">
            {currentMode === 'sign-in'
              ? 'Sign In'
              : currentMode === 'sign-up'
              ? 'Open Account'
              : 'Reset Password'}
          </h2>
          <p className="text-xs text-white/90">
            {currentMode === 'sign-in'
              ? 'Access your Aethelgard Capital account'
              : currentMode === 'sign-up'
              ? 'Create your crypto banking account'
              : 'Enter your email for reset instructions'}
          </p>
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          {error && (
            <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {resetMessage && (
            <div className="p-3 rounded-2xl bg-emerald-50 text-emerald-700 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{resetMessage}</span>
            </div>
          )}

          {currentMode === 'sign-in' && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#6B7280]">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setResetEmail(loginEmail);
                      setCurrentMode('forgot-password');
                    }}
                    className="text-[11px] text-[#FA6800] hover:underline font-semibold cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] py-3 px-4 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-60 text-white font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{loading ? 'Signing In...' : 'Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="text-center text-xs text-[#6B7280] pt-1">
                New here?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setCurrentMode('sign-up');
                  }}
                  className="font-bold text-[#FA6800] hover:underline cursor-pointer"
                >
                  Open Account
                </button>
              </div>
            </form>
          )}

          {currentMode === 'sign-up' && (
            <form onSubmit={handleSignUp} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Full Name</label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    placeholder="Jane Antoni"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Minimum 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                  Referral Code (Optional)
                </label>
                <input
                  type="text"
                  placeholder="AETH-9821"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs font-mono text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30 uppercase placeholder:normal-case"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] py-3 px-4 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-60 text-white font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{loading ? 'Creating...' : 'Create Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="text-center text-xs text-[#6B7280] pt-1">
                Have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setCurrentMode('sign-in');
                  }}
                  className="font-bold text-[#FA6800] hover:underline cursor-pointer"
                >
                  Sign In
                </button>
              </div>
            </form>
          )}

          {currentMode === 'forgot-password' && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#FA6800]/30"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] py-2.5 rounded-2xl bg-[#FA6800] hover:bg-[#E05A00] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {loading ? 'Sending...' : 'Send Reset Email'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setResetMessage(null);
                  setCurrentMode('sign-in');
                }}
                className="w-full min-h-[44px] py-2.5 rounded-2xl bg-[#F3F2F8] text-xs font-semibold text-[#1A1D26] hover:bg-slate-200 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-slate-100 space-y-2">
            <button
              type="button"
              disabled={loading}
              onClick={handleQuickClientLogin}
              className="w-full min-h-[44px] py-2.5 px-3 rounded-2xl bg-[#FFF0E5] hover:bg-[#FFE3CF] text-[#1A1D26] text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#FA6800]" />
              <span>Demo Client Account</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
