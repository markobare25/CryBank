import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { Lock, Mail, Eye, EyeOff, ArrowRight, AlertCircle } from 'lucide-react';

interface AdminLoginPageProps {
  onExitToSite?: () => void;
}

export const AdminLoginPage: React.FC<AdminLoginPageProps> = () => {
  const { adminLogin, adminLoginWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter your administrator email and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await adminLogin(email.trim().toLowerCase(), password);
    } catch (err: any) {
      setError(err?.message || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setError(null);
    try {
      await adminLoginWithGoogle();
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in with Google.');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-100 p-6 sm:p-8 space-y-6">
        <div className="flex justify-center">
          <img
            src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
            alt="HSBC Capital Crypto Bank"
            className="w-20 h-20 rounded-2xl object-contain"
          />
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9B1C31]" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
              <input
                type="email"
                name="admin_email"
                required
                autoComplete="off"
                placeholder="Enter admin email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-sm sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#D81B60]/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6B7280] mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
              <input
                type={showPassword ? 'text' : 'password'}
                name="admin_password"
                required
                autoComplete="new-password"
                placeholder="Enter password"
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

          <button
            type="submit"
            disabled={loading || googleLoading}
            className="w-full min-h-[48px] py-3 px-4 rounded-2xl aeth-gradient hover:opacity-95 disabled:opacity-60 text-white font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>{loading ? 'Logging in...' : 'Log In'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-200" />
          <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
            or
          </span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={loading || googleLoading}
          className="w-full min-h-[46px] py-2.5 px-4 rounded-2xl bg-[#F3F2F8] hover:bg-slate-200/80 disabled:opacity-60 text-[#1A1D26] font-semibold text-xs transition-all flex items-center justify-center gap-2.5 cursor-pointer border border-slate-200/80"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.14H1.04v3.14C3.05 21.17 7.21 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.03 14.03c-.25-.74-.39-1.54-.39-2.36s.14-1.62.39-2.36V6.17H1.04C.38 7.5 0 8.99 0 10.67c0 1.68.38 3.17 1.04 4.5l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.83 1.04 6.17l3.99 3.14c.98-2.95 3.73-4.56 6.97-4.56Z"
            />
          </svg>
          <span>{googleLoading ? 'Connecting...' : 'Sign in with Google'}</span>
        </button>
      </div>
    </div>
  );
};
