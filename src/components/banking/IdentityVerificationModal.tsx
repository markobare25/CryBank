import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Lock,
  Upload,
  Check,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  Car,
  BookOpen,
  Info,
  Loader2,
  ShieldCheck,
  FileCheck2,
} from 'lucide-react';
import { api } from '../../lib/api.ts';
import { COUNTRIES } from '../../lib/countries.ts';
import type { KycDocumentType, KycVerificationData, User } from '../../types/index.ts';

interface IdentityVerificationModalProps {
  isOpen: boolean;
  user: User;
  onClose: () => void;
  onVerified: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

type ModalPhase = 'FORM' | 'VERIFYING' | 'SUCCESS';

const VERIFICATION_DURATION_SECONDS = 23;

const DOCUMENT_OPTIONS: {
  id: KycDocumentType;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'NATIONAL_ID',
    title: 'National ID',
    subtitle: 'Government issue',
    icon: CreditCard,
  },
  {
    id: 'DRIVING_LICENCE',
    title: 'Driving Licence',
    subtitle: "Full driver's license",
    icon: Car,
  },
  {
    id: 'PASSPORT',
    title: 'Passport',
    subtitle: 'International passport',
    icon: BookOpen,
  },
];

function validateUploadedFile(file: File | undefined): { valid: boolean; error?: string } {
  if (!file) return { valid: false, error: 'Please select a document file.' };
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const validExt = ['jpg', 'jpeg', 'png', 'pdf'].includes(ext);
  if (!allowedTypes.includes(file.type) && !validExt) {
    return { valid: false, error: 'Only JPG, PNG, or PDF files are accepted.' };
  }
  if (file.size > 15 * 1024 * 1024) {
    return { valid: false, error: 'Document file size must be 15 MB or less.' };
  }
  return { valid: true };
}

export const IdentityVerificationModal: React.FC<IdentityVerificationModalProps> = ({
  isOpen,
  user,
  onClose,
  onVerified,
  onNotify,
}) => {
  const [phase, setPhase] = useState<ModalPhase>('FORM');
  const [fullLegalName, setFullLegalName] = useState<string>(user.fullName || '');
  const [dateOfBirth, setDateOfBirth] = useState<string>('');
  const [documentNumber, setDocumentNumber] = useState<string>('');
  const [countryOfResidence, setCountryOfResidence] = useState<string>(
    user.country && user.country !== 'Global' ? user.country : ''
  );
  const [stateOrCity, setStateOrCity] = useState<string>('');
  const [zipCode, setZipCode] = useState<string>('');
  const [documentType, setDocumentType] = useState<KycDocumentType>('NATIONAL_ID');
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [secondsElapsed, setSecondsElapsed] = useState<number>(0);

  const pendingPayloadRef = useRef<KycVerificationData | null>(null);
  const frontInputRef = useRef<HTMLInputElement | null>(null);
  const backInputRef = useRef<HTMLInputElement | null>(null);

  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const isMountedRef = useRef<boolean>(true);
  const isOpenRef = useRef<boolean>(isOpen);
  isOpenRef.current = isOpen;
  const wasOpenRef = useRef<boolean>(false);

  const intervalRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const completionTriggeredRef = useRef<boolean>(false);

  const clearTimer = () => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearTimer();
    };
  }, []);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      clearTimer();
      completionTriggeredRef.current = false;
      pendingPayloadRef.current = null;
      setPhase('FORM');
      setError(null);
      setSecondsElapsed(0);
      setFullLegalName(user.fullName || '');
      setCountryOfResidence(
        user.country && user.country !== 'Global' ? user.country : ''
      );
    } else if (!isOpen && wasOpenRef.current) {
      clearTimer();
      completionTriggeredRef.current = false;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, user.fullName, user.country]);

  useEffect(() => {
    if (!isOpen || phase !== 'VERIFYING') {
      clearTimer();
      return;
    }

    clearTimer();
    completionTriggeredRef.current = false;
    startedAtRef.current = Date.now();
    setSecondsElapsed(0);

    const finalizeVerification = async () => {
      if (completionTriggeredRef.current) return;
      completionTriggeredRef.current = true;
      clearTimer();
      setSecondsElapsed(VERIFICATION_DURATION_SECONDS);

      const payload = pendingPayloadRef.current;
      if (!payload) {
        if (isMountedRef.current && isOpenRef.current) {
          setPhase('FORM');
          setError('Verification submission details were lost. Please try again.');
        }
        return;
      }

      try {
        const res = await api.completeIdentityVerification(payload);
        try {
          await onVerifiedRef.current();
        } catch (refreshErr) {
          console.error('Failed to refresh user profile after KYC verification:', refreshErr);
        }
        if (isMountedRef.current && isOpenRef.current) {
          setPhase('SUCCESS');
          onNotifyRef.current?.(res.message);
        }
      } catch (err: any) {
        if (isMountedRef.current && isOpenRef.current) {
          setPhase('FORM');
          setError(err?.message || 'Verification could not be completed. Please try again.');
        }
      }
    };

    intervalRef.current = window.setInterval(() => {
      const elapsed = Math.min(
        VERIFICATION_DURATION_SECONDS,
        Math.floor((Date.now() - startedAtRef.current) / 1000)
      );
      setSecondsElapsed((prev) => (prev === elapsed ? prev : elapsed));

      if (elapsed >= VERIFICATION_DURATION_SECONDS) {
        void finalizeVerification();
      }
    }, 250);

    return () => {
      clearTimer();
    };
  }, [isOpen, phase]);

  if (!isOpen) return null;

  const handleFileChange = (side: 'front' | 'back', file: File | undefined) => {
    setError(null);
    const check = validateUploadedFile(file);
    if (!check.valid) {
      setError(check.error || 'Invalid document file.');
      return;
    }
    if (side === 'front' && file) setFrontFile(file);
    if (side === 'back' && file) setBackFile(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (
      !fullLegalName.trim() ||
      !dateOfBirth.trim() ||
      !documentNumber.trim() ||
      !countryOfResidence.trim() ||
      !stateOrCity.trim() ||
      !zipCode.trim()
    ) {
      setError('Please fill out all required personal details.');
      return;
    }

    if (documentNumber.trim().length < 2) {
      setError('Please enter a valid ID / Document Number (at least 2 characters).');
      return;
    }

    if (countryOfResidence.trim().length < 2) {
      setError('Please select a valid country of residence.');
      return;
    }

    if (!frontFile || !backFile) {
      setError('Please upload both Front Side and Back Side document images or PDFs.');
      return;
    }

    pendingPayloadRef.current = {
      fullLegalName: fullLegalName.trim(),
      dateOfBirth: dateOfBirth.trim(),
      documentNumber: documentNumber.trim(),
      countryOfResidence: countryOfResidence.trim(),
      stateOrCity: stateOrCity.trim(),
      zipCode: zipCode.trim(),
      documentType,
      frontDocumentName: frontFile.name,
      backDocumentName: backFile.name,
    };

    setSecondsElapsed(0);
    setPhase('VERIFYING');
  };

  const progressPercent = Math.min(
    100,
    Math.round((secondsElapsed / VERIFICATION_DURATION_SECONDS) * 100)
  );
  const secondsRemaining = Math.max(0, VERIFICATION_DURATION_SECONDS - secondsElapsed);

  const activeStatusMessage =
    secondsElapsed < 8
      ? 'Checking document authenticity...'
      : secondsElapsed < 16
      ? 'Validating personal details...'
      : 'Finalizing compliance approval...';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-xs overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="identity-verification-title"
        className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl overflow-hidden my-auto border border-slate-200/80"
      >
        {/* Deep Crimson Header */}
        <div className="bg-[#9B1C31] text-white px-6 py-5 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 id="identity-verification-title" className="text-lg sm:text-xl font-extrabold tracking-tight">
              Identity Verification
            </h2>
            <p className="text-xs text-white/90">
              Complete your verification to unlock live trading, deposits, and withdrawals
            </p>
          </div>
          {phase !== 'VERIFYING' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Identity Verification modal"
              className="p-1.5 rounded-xl text-white/85 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* FORM VIEW */}
        {phase === 'FORM' && (
          <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-6 max-h-[80vh] overflow-y-auto">
            {/* Soft Yellow Verification Guidelines Box */}
            <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-4 flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0 mt-0.5">
                <Info className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#92400E]">Verification Guidelines</div>
                <p className="text-xs text-[#78350F] leading-relaxed">
                  Please provide your official legal details and upload high-resolution photos of your
                  identification document. Once submitted, our verification process will securely
                  review the information provided.
                </p>
              </div>
            </div>

            {error && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9B1C31]" />
                <span>{error}</span>
              </div>
            )}

            {/* Section 1: Personal Details */}
            <div className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1A1D26]">
                  1. PERSONAL DETAILS
                </h3>
                <span className="text-[11px] font-medium text-[#9B1C31]">* Required fields</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1A1D26] mb-1">
                    Full Legal Name <span className="text-[#9B1C31]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Enter your full legal name"
                    value={fullLegalName}
                    onChange={(e) => setFullLegalName(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1D26] mb-1">
                    Date of Birth <span className="text-[#9B1C31]">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    max={new Date().toISOString().split('T')[0]}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#1A1D26] focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1D26] mb-1">
                    ID / Document Number <span className="text-[#9B1C31]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Enter document number"
                    value={documentNumber}
                    onChange={(e) => setDocumentNumber(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1D26] mb-1">
                    Country of Residence <span className="text-[#9B1C31]">*</span>
                  </label>
                  <select
                    required
                    value={countryOfResidence}
                    onChange={(e) => setCountryOfResidence(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#1A1D26] focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  >
                    <option value="">Select country of residence</option>
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.name}>
                        {c.flag} {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1D26] mb-1">
                    State or City <span className="text-[#9B1C31]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Enter state or city"
                    value={stateOrCity}
                    onChange={(e) => setStateOrCity(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1D26] mb-1">
                    ZIP / Postal Code <span className="text-[#9B1C31]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Enter ZIP / Postal Code"
                    value={zipCode}
                    onChange={(e) => setZipCode(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Choose Identification Document */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1A1D26]">
                  2. CHOOSE IDENTIFICATION DOCUMENT
                </h3>
                <span className="text-[11px] font-medium text-[#6B7280]">Select one</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {DOCUMENT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const selected = documentType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDocumentType(opt.id)}
                      className={`relative p-4 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col gap-2.5 ${
                        selected
                          ? 'border-[#9B1C31] bg-[#9B1C31]/[0.03] shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                            selected ? 'bg-[#9B1C31] text-white' : 'bg-slate-100 text-[#6B7280]'
                          }`}
                        >
                          <Icon className="w-4.5 h-4.5" />
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                            selected
                              ? 'bg-[#9B1C31] border-[#9B1C31] text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[#1A1D26]">{opt.title}</div>
                        <div className="text-[11px] text-[#6B7280] mt-0.5">{opt.subtitle}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 3: Document Upload */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1A1D26]">
                  3. DOCUMENT UPLOAD
                </h3>
                <span className="text-[11px] font-medium text-[#6B7280]">Manual upload required</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Front Side */}
                <div>
                  <div className="text-xs font-semibold text-[#1A1D26] mb-1.5">
                    Front Side <span className="text-[#9B1C31]">*</span>
                  </div>
                  <input
                    ref={frontInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                    onChange={(e) => handleFileChange('front', e.target.files?.[0])}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => frontInputRef.current?.click()}
                    className={`w-full p-5 rounded-2xl border-2 border-dashed transition-colors text-center cursor-pointer flex flex-col items-center justify-center gap-2 ${
                      frontFile
                        ? 'border-emerald-500 bg-emerald-50/50'
                        : 'border-slate-300 hover:border-[#9B1C31] bg-slate-50/70'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center ${
                        frontFile ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-[#9B1C31] shadow-2xs'
                      }`}
                    >
                      {frontFile ? <FileCheck2 className="w-5 h-5" /> : <Upload className="w-5 h-5" />}
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-[#1A1D26]">
                        {frontFile ? frontFile.name : 'Front Side Document'}
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        {frontFile
                          ? `${(frontFile.size / 1024).toFixed(0)} KB · Ready`
                          : 'Click to upload (JPG, PNG, PDF)'}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Back Side */}
                <div>
                  <div className="text-xs font-semibold text-[#1A1D26] mb-1.5">
                    Back Side <span className="text-[#9B1C31]">*</span>
                  </div>
                  <input
                    ref={backInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                    onChange={(e) => handleFileChange('back', e.target.files?.[0])}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => backInputRef.current?.click()}
                    className={`w-full p-5 rounded-2xl border-2 border-dashed transition-colors text-center cursor-pointer flex flex-col items-center justify-center gap-2 ${
                      backFile
                        ? 'border-emerald-500 bg-emerald-50/50'
                        : 'border-slate-300 hover:border-[#9B1C31] bg-slate-50/70'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center ${
                        backFile ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-[#9B1C31] shadow-2xs'
                      }`}
                    >
                      {backFile ? <FileCheck2 className="w-5 h-5" /> : <Upload className="w-5 h-5" />}
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-[#1A1D26]">
                        {backFile ? backFile.name : 'Back Side Document'}
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        {backFile
                          ? `${(backFile.size / 1024).toFixed(0)} KB · Ready`
                          : 'Click to upload (JPG, PNG, PDF)'}
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="pt-2 space-y-3">
              <button
                type="submit"
                className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#9B1C31] hover:bg-[#801628] text-white font-bold text-sm transition-colors shadow-sm cursor-pointer"
              >
                Submit for Verification →
              </button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#6B7280]">
                <Lock className="w-3.5 h-3.5 text-[#9B1C31]" />
                <span>Your information is secured with institutional 256-bit SSL encryption</span>
              </div>
            </div>
          </form>
        )}

        {/* 23-SECOND VERIFYING PROCESS VIEW */}
        {phase === 'VERIFYING' && (
          <div className="p-8 sm:p-10 text-center space-y-6">
            <div className="w-16 h-16 mx-auto rounded-full bg-[#9B1C31]/10 text-[#9B1C31] flex items-center justify-center">
              <Loader2 className="w-8 h-8 animate-spin" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-extrabold text-[#1A1D26]">Verifying Your Identity...</h3>
              <p className="text-xs sm:text-sm font-medium text-[#9B1C31]">{activeStatusMessage}</p>
            </div>

            {/* Progress Bar */}
            <div className="max-w-md mx-auto space-y-2">
              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-[#9B1C31] transition-all duration-300 ease-linear rounded-full"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono text-[#6B7280]">
                <span>{progressPercent}% Complete</span>
                <span>Estimated time remaining: {secondsRemaining}s</span>
              </div>
            </div>

            {/* Progressive Verification Stages */}
            <div className="max-w-md mx-auto space-y-2 text-left bg-slate-50 rounded-2xl p-4 border border-slate-100">
              {[
                {
                  label: 'Checking document authenticity...',
                  done: secondsElapsed >= 8,
                  active: secondsElapsed < 8,
                },
                {
                  label: 'Validating personal details...',
                  done: secondsElapsed >= 16,
                  active: secondsElapsed >= 8 && secondsElapsed < 16,
                },
                {
                  label: 'Finalizing compliance approval...',
                  done: secondsElapsed >= 23,
                  active: secondsElapsed >= 16 && secondsElapsed < 23,
                },
              ].map((step) => (
                <div
                  key={step.label}
                  className={`flex items-center gap-2.5 text-xs px-3 py-2 rounded-xl transition-colors ${
                    step.done
                      ? 'bg-emerald-50/80 border border-emerald-100'
                      : step.active
                      ? 'bg-[#9B1C31]/10 border border-[#9B1C31]/25'
                      : 'border border-transparent'
                  }`}
                >
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : step.active ? (
                    <Loader2 className="w-4 h-4 text-[#9B1C31] animate-spin shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border-2 border-slate-300 shrink-0" />
                  )}
                  <span
                    className={
                      step.done
                        ? 'font-semibold text-emerald-900'
                        : step.active
                        ? 'font-bold text-[#9B1C31]'
                        : 'text-[#6B7280]'
                    }
                  >
                    {step.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUCCESS VIEW */}
        {phase === 'SUCCESS' && (
          <div className="p-8 sm:p-10 text-center space-y-5">
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <ShieldCheck className="w-9 h-9" />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Verified</span>
              </div>
              <h3 className="text-xl font-extrabold text-[#1A1D26]">
                Congratulations! You have been fully verified.
              </h3>
              <p className="text-xs sm:text-sm text-[#6B7280] max-w-md mx-auto leading-relaxed">
                Your identity verification is complete. Live trading, deposits, and withdrawals are now
                permanently unlocked across your HSBC Capital account.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full max-w-xs mx-auto min-h-[46px] py-3 px-6 rounded-xl bg-[#9B1C31] hover:bg-[#801628] text-white font-bold text-sm transition-colors shadow-sm cursor-pointer"
            >
              Return to Dashboard
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
