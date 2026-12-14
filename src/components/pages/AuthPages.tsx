import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { COUNTRIES, validateStrongPassword } from '../../lib/countries.ts';
import { normalizePhoneToE164 } from '../../lib/phone.ts';
import { CountryRegionSelect } from '../common/CountryRegionSelect.tsx';
import {
  Lock,
  Mail,
  User,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Phone,
  X,
} from 'lucide-react';

interface AuthPagesProps {
  initialView: 'sign-in' | 'sign-up' | 'forgot-password';
  onNavigate: (view: string) => void;
}

export const AuthPages: React.FC<AuthPagesProps> = ({ initialView, onNavigate }) => {
  const {
    login,
    register,
    forgotPassword,
    resetPassword,
    blockedNotice,
    clearBlockedNotice,
  } = useAuth();
  const [currentMode, setCurrentMode] = useState<'sign-in' | 'sign-up' | 'forgot-password'>(initialView);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Open Account Registration Form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>('GB');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [referralCode, setReferralCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get('ref');
      if (fromUrl && fromUrl.trim()) {
        return fromUrl.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
      }
      return sessionStorage.getItem('hsbc_pending_ref_code') || '';
    } catch {
      return '';
    }
  });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetNewPassword, setShowResetNewPassword] = useState(false);
  const [showResetConfirmPassword, setShowResetConfirmPassword] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [registrationNotice, setRegistrationNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setCurrentMode(initialView);
    setLoginEmail('');
    setLoginPassword('');
    setFullName('');
    setEmail('');
    setPhoneNumber('');
    setPassword('');
    setConfirmPassword('');
    setTermsAccepted(false);
    setPrivacyAccepted(false);
    setResetEmail('');
    setResetCode('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setError(null);
    setResetMessage(null);
    setResetStep('request');
    setRegistrationNotice(null);
  }, [initialView]);

  const resetAllFormInputs = () => {
    setLoginEmail('');
    setLoginPassword('');
    setFullName('');
    setEmail('');
    setPhoneNumber('');
    setPassword('');
    setConfirmPassword('');
    setTermsAccepted(false);
    setPrivacyAccepted(false);
    setResetEmail('');
    setResetCode('');
    setResetNewPassword('');
    setResetConfirmPassword('');
  };

  const selectedCountry =
    COUNTRIES.find((c) => c.code === selectedCountryCode) || COUNTRIES[0];

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawIdentifier = loginEmail.trim();
    if (!rawIdentifier || !loginPassword) {
      setError('Enter your email or phone number and password.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const normalizedIdentifier = rawIdentifier.includes('@')
        ? rawIdentifier.toLowerCase()
        : rawIdentifier;
      const u = await login(normalizedIdentifier, loginPassword);
      resetAllFormInputs();
      onNavigate(u.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard');
    } catch (err: any) {
      setError(err instanceof Error && err.message ? err.message : String(err || 'Sign in failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || !email.trim() || !phoneNumber.trim() || !password || !confirmPassword) {
      setError('Please complete all required registration fields.');
      return;
    }

    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
      setError(pwCheck.error || 'Password does not meet security requirements.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (!termsAccepted || !privacyAccepted) {
      setError('Please accept both required agreements before creating your account.');
      return;
    }

    const phoneCheck = normalizePhoneToE164(phoneNumber, selectedCountry.dialCode);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error || 'Please enter a valid international phone number.');
      return;
    }

    setLoading(true);
    setRegistrationNotice(null);
    try {
      const outcome = await register({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phoneCheck.e164,
        phoneDialCode: selectedCountry.dialCode,
        country: selectedCountry.name,
        password,
        confirmPassword,
        referralCode: referralCode.trim() || undefined,
        termsAccepted: true,
        privacyAccepted: true,
      });
      try {
        sessionStorage.removeItem('hsbc_pending_ref_code');
      } catch {
        // ignore storage errors
      }
      if (outcome.user) {
        resetAllFormInputs();
        onNavigate(outcome.user.role === 'ADMIN' ? 'admin-dashboard' : 'client-dashboard');
      } else if (outcome.requiresEmailConfirmation) {
        resetAllFormInputs();
        setRegistrationNotice(outcome.message);
      }
    } catch (err: any) {
      setError(err instanceof Error && err.message ? err.message : String(err || 'Registration failed.'));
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
      const msg = await forgotPassword(resetEmail.trim().toLowerCase());
      setResetMessage(msg);
      setResetStep('confirm');
    } catch (err: any) {
      setError(err?.message || 'Unable to process password reset request.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!resetEmail.trim() || !resetCode.trim()) {
      setError('Enter your registered email and recovery code.');
      return;
    }
    const pwCheck = validateStrongPassword(resetNewPassword);
    if (!pwCheck.valid) {
      setError(pwCheck.error || 'New password does not meet security requirements.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    setResetMessage(null);
    try {
      const msg = await resetPassword({
        email: resetEmail.trim().toLowerCase(),
        code: resetCode.trim().toUpperCase(),
        newPassword: resetNewPassword,
        confirmPassword: resetConfirmPassword,
      });
      setResetMessage(msg);
      setResetCode('');
      setResetNewPassword('');
      setResetConfirmPassword('');
    } catch (err: any) {
      setError(err?.message || 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  // Dedicated clean white modal/card styled with #9B1C31 crimson/burgundy accents for Open Account
  if (currentMode === 'sign-up') {
    return (
      <div className="min-h-[88vh] flex items-center justify-center p-4 sm:p-6 bg-slate-900/45 backdrop-blur-xs">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="open-account-title"
          className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-slate-200/80"
        >
          {/* Header */}
          <div className="px-6 sm:px-8 pt-6 pb-5 border-b border-slate-100 rounded-t-3xl flex items-start justify-between gap-4 bg-white">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2.5">
                <img
                  src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
                  alt="Aethelgard Capital"
                  className="w-9 h-9 rounded-lg object-contain shrink-0 shadow-xs"
                />
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#9B1C31]">
                  Aethelgard Capital
                </span>
              </div>
              <h2 id="open-account-title" className="text-2xl font-extrabold text-[#1A1D26] tracking-tight pt-1">
                Open Account
              </h2>
              <p className="text-xs text-[#6B7280]">
                Register your institutional digital banking and asset management account
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="Close registration"
              className="p-2 rounded-xl text-slate-400 hover:text-[#1A1D26] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSignUp} autoComplete="off" className="p-6 sm:p-8 space-y-4 bg-white rounded-b-3xl">
            {registrationNotice && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{registrationNotice}</span>
              </div>
            )}

            {error && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9B1C31]" />
                <span>{error}</span>
              </div>
            )}

            {/* Full Legal Name */}
            <div>
              <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                Full Legal Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                <input
                  type="text"
                  name="aeth_reg_name"
                  required
                  autoComplete="off"
                  data-lpignore="true"
                  placeholder="Enter your full legal name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm sm:text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                />
              </div>
            </div>

            {/* Email Address */}
            <div>
              <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                <input
                  type="email"
                  name="aeth_reg_email"
                  required
                  autoComplete="off"
                  data-lpignore="true"
                  placeholder="Enter your email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm sm:text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                />
              </div>
            </div>

            {/* Country / Region + Phone Number */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                  Country / Region
                </label>
                <CountryRegionSelect
                  mode="code"
                  value={selectedCountryCode}
                  onChange={setSelectedCountryCode}
                  ariaLabel="Country / Region"
                  showGlobeIcon
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                  Phone Number
                </label>
                <div className="flex min-h-[44px] rounded-xl border border-slate-200 bg-white overflow-hidden focus-within:border-[#9B1C31] focus-within:ring-2 focus-within:ring-[#9B1C31]/20">
                  <div className="px-3 flex items-center gap-1.5 bg-slate-50 border-r border-slate-200 text-xs font-mono font-bold text-[#1A1D26] shrink-0 select-none">
                    <span>{selectedCountry.flag}</span>
                    <span>{selectedCountry.dialCode}</span>
                  </div>
                  <div className="relative flex-1 min-w-0">
                    <Phone className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      type="tel"
                      name="aeth_reg_phone"
                      required
                      autoComplete="off"
                      data-lpignore="true"
                      placeholder="Enter phone number"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="w-full h-full pl-8 pr-3 py-2.5 bg-transparent text-sm sm:text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Password & Confirm Password */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="aeth_reg_pass"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    data-lpignore="true"
                    placeholder="Min 8 chars, 1 uppercase, 1 special"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 bg-white text-sm sm:text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#1A1D26] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    name="aeth_reg_pass_confirm"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    data-lpignore="true"
                    placeholder="Re-enter your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 bg-white text-sm sm:text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#1A1D26] cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Referral Code (Optional) */}
            <div>
              <label className="block text-xs font-semibold text-[#1A1D26] mb-1.5">
                Referral Code (Optional)
              </label>
              <input
                type="text"
                autoComplete="off"
                placeholder="Optional referral code"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm sm:text-xs font-mono text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20 uppercase placeholder:normal-case"
              />
            </div>

            {/* Required Consent Checkboxes */}
            <div className="space-y-2.5 pt-1">
              <label className="flex items-start gap-2.5 text-xs text-[#4B5563] cursor-pointer leading-relaxed">
                <input
                  type="checkbox"
                  required
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-[#9B1C31] shrink-0 cursor-pointer"
                />
                <span>
                  I accept and agree to the Terms &amp; Conditions and institutional trading client agreement.
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-[#4B5563] cursor-pointer leading-relaxed">
                <input
                  type="checkbox"
                  required
                  checked={privacyAccepted}
                  onChange={(e) => setPrivacyAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-[#9B1C31] shrink-0 cursor-pointer"
                />
                <span>
                  I accept and agree to the Privacy Policy and consent to automated identity verification processing.
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#9B1C31] hover:bg-[#801628] disabled:opacity-60 text-white font-bold text-sm transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>{loading ? 'Creating Account...' : 'Create Account'}</span>
            </button>

            <div className="text-center text-xs text-[#6B7280] pt-1">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  resetAllFormInputs();
                  setCurrentMode('sign-in');
                }}
                className="font-bold text-[#9B1C31] hover:underline cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4 bg-[#F3F2F8] text-[#1A1D26]">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl overflow-hidden">
        {/* Gradient Top Banner */}
        <div className="aeth-gradient text-white px-6 py-7 text-center space-y-2 relative overflow-hidden">
          <img
            src="/assets/aistudio/IMG-20261210-WA0001_8a9dbe3a.jpg"
            alt="Aethelgard Capital"
            className="w-14 h-14 mx-auto rounded-2xl object-contain bg-white p-0.5 shadow-sm"
          />
          <h2 className="text-xl font-extrabold tracking-tight">
            {currentMode === 'sign-in' ? 'Sign In' : 'Reset Password'}
          </h2>
          <p className="text-xs text-white/90">
            {currentMode === 'sign-in'
              ? 'Access your Aethelgard Capital account'
              : resetStep === 'request'
              ? 'Request a verified password recovery code'
              : 'Enter your recovery code and new password'}
          </p>
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          {blockedNotice && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{blockedNotice}</span>
              </div>
              <button
                type="button"
                onClick={clearBlockedNotice}
                className="text-rose-500 hover:text-rose-800 cursor-pointer shrink-0"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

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
            <form onSubmit={handleSignIn} autoComplete="off" className="space-y-4">

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">
                  Email or Phone Number
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="text"
                    name="aeth_login_id"
                    inputMode="email"
                    required
                    autoComplete="off"
                    data-lpignore="true"
                    data-form-type="other"
                    placeholder="Enter email or phone number"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#9B1C31]/30"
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
                      resetAllFormInputs();
                      setCurrentMode('forgot-password');
                    }}
                    className="text-[11px] text-[#9B1C31] hover:underline font-semibold cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    name="aeth_login_key"
                    required
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-form-type="other"
                    placeholder="Enter password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#9B1C31]/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((v) => !v)}
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
                  >
                    {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] py-3 px-4 rounded-2xl bg-[#9B1C31] hover:bg-[#801628] disabled:opacity-60 text-white font-bold text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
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
                    resetAllFormInputs();
                    setCurrentMode('sign-up');
                  }}
                  className="font-bold text-[#9B1C31] hover:underline cursor-pointer"
                >
                  Open Account
                </button>
              </div>
            </form>
          )}

          {currentMode === 'forgot-password' && resetStep === 'request' && (
            <form onSubmit={handleResetPassword} autoComplete="off" className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="email"
                    name="aeth_reset_email"
                    required
                    autoComplete="off"
                    data-lpignore="true"
                    placeholder="Enter your email address"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#9B1C31]/30"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] py-2.5 rounded-2xl bg-[#9B1C31] hover:bg-[#801628] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {loading ? 'Submitting Request...' : 'Request Recovery Code'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setResetMessage(null);
                  setResetStep('confirm');
                }}
                className="w-full min-h-[42px] py-2 rounded-2xl border border-slate-200 text-xs font-semibold text-[#9B1C31] hover:bg-rose-50/50 cursor-pointer"
              >
                Already have a recovery code? Enter code &amp; new password
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setResetMessage(null);
                  setResetStep('request');
                  setCurrentMode('sign-in');
                }}
                className="w-full min-h-[44px] py-2.5 rounded-2xl bg-[#F3F2F8] text-xs font-semibold text-[#1A1D26] hover:bg-slate-200 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {currentMode === 'forgot-password' && resetStep === 'confirm' && (
            <form onSubmit={handleConfirmPasswordReset} autoComplete="off" className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Registered Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type="email"
                    name="aeth_reset_confirm_email"
                    required
                    autoComplete="off"
                    data-lpignore="true"
                    placeholder="Enter your email address"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#9B1C31]/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Recovery Code</label>
                <input
                  type="text"
                  required
                  placeholder="Enter 8-character code"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F3F2F8] font-mono uppercase text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#9B1C31]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">New Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type={showResetNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Min 8 chars, 1 uppercase, 1 special"
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#9B1C31]/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetNewPassword((v) => !v)}
                    aria-label={showResetNewPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
                  >
                    {showResetNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7280] mb-1">Confirm New Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                  <input
                    type={showResetConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                    value={resetConfirmPassword}
                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-[#F3F2F8] text-base sm:text-xs text-[#1A1D26] placeholder-[#6B7280]/60 focus:outline-none focus:ring-2 focus:ring-[#9B1C31]/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetConfirmPassword((v) => !v)}
                    aria-label={showResetConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
                  >
                    {showResetConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] py-2.5 rounded-2xl bg-[#9B1C31] hover:bg-[#801628] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {loading ? 'Updating Password...' : 'Set New Password'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setResetStep('request');
                }}
                className="w-full min-h-[40px] py-2 rounded-2xl border border-slate-200 text-xs font-semibold text-[#6B7280] hover:text-[#1A1D26] cursor-pointer"
              >
                Request a New Code
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setResetMessage(null);
                  setResetStep('request');
                  setCurrentMode('sign-in');
                }}
                className="w-full min-h-[44px] py-2.5 rounded-2xl bg-[#F3F2F8] text-xs font-semibold text-[#1A1D26] hover:bg-slate-200 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
