import React, { useState } from 'react';
import { Mail, MapPin, Send, CheckCircle2 } from 'lucide-react';

interface ContactPageProps {
  onNavigate: (view: string) => void;
}

export const ContactPage: React.FC<ContactPageProps> = ({ onNavigate }) => {
  const [submitted, setSubmitted] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    inquiryType: 'Investment Allocation',
    message: '',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-[#F3F2F8] text-[#1A1D26] py-6 sm:py-10">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Gradient Header Card */}
        <div className="aeth-gradient rounded-3xl p-6 sm:p-10 text-white shadow-[0_14px_34px_rgba(216,27,96,0.22)] relative overflow-hidden">
          <svg
            className="pointer-events-none absolute -top-12 -right-8 w-64 h-64 opacity-15"
            viewBox="0 0 200 200"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="120" cy="70" r="64" stroke="white" strokeWidth="18" />
          </svg>
          <div className="relative max-w-2xl space-y-2.5">
            <div className="text-xs font-semibold text-white/85 uppercase tracking-wider">
              Client Support Desk
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Contact Aethelgard Capital
            </h1>
            <p className="text-white/90 text-sm sm:text-base">
              Direct channels to our treasury allocation, credit underwriting, and compliance teams.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Office & Direct Info Column */}
          <div className="lg:col-span-5 space-y-4">
            <div className="aeth-card p-5 sm:p-6 space-y-2.5">
              <div className="flex items-center gap-2 text-[#FA6800] text-xs font-bold">
                <MapPin className="w-4 h-4" />
                <span>Geneva Headquarters</span>
              </div>
              <div className="text-sm font-bold text-[#1A1D26]">Aethelgard Capital Management Ltd.</div>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                42 Quai du Rhône, 1204 Geneva, Switzerland<br />
                Registration: #AC-8921-EU
              </p>
            </div>

            <div className="aeth-card p-5 sm:p-6 space-y-2.5">
              <div className="flex items-center gap-2 text-[#FA6800] text-xs font-bold">
                <MapPin className="w-4 h-4" />
                <span>London Operations Desk</span>
              </div>
              <div className="text-sm font-bold text-[#1A1D26]">Liquidity, Credit &amp; Custody</div>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                25 Bank Street, Canary Wharf, London E14 5JP, United Kingdom
              </p>
            </div>

            <div className="rounded-2xl bg-[#FFF0E5] p-5 sm:p-6 space-y-2.5">
              <div className="flex items-center gap-2 text-[#FA6800] text-xs font-bold">
                <Mail className="w-4 h-4" />
                <span>Direct Email</span>
              </div>
              <div className="text-xs text-[#1A1D26] font-mono space-y-0.5 font-semibold">
                <div>compliance@aethelgard-capital.com</div>
                <div>treasury@aethelgard-capital.com</div>
              </div>
              <p className="text-[11px] text-[#6B7280]">
                Encrypted PGP communication available for corporate accounts.
              </p>
            </div>
          </div>

          {/* Form Column */}
          <div className="lg:col-span-7">
            <div className="aeth-card p-5 sm:p-8">
              {submitted ? (
                <div className="py-10 text-center space-y-4">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h2 className="text-xl font-bold text-[#1A1D26]">Inquiry Received</h2>
                  <p className="text-sm text-[#6B7280] max-w-md mx-auto leading-relaxed">
                    Thank you, {formData.name}. Our client desk has logged your message and will reply to {formData.email} shortly.
                  </p>
                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setSubmitted(false)}
                      className="min-h-[44px] px-4 text-xs text-[#FA6800] hover:underline font-bold cursor-pointer"
                    >
                      Send another message
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('client-dashboard')}
                      className="min-h-[44px] px-5 py-2 rounded-xl bg-[#FA6800] hover:bg-[#E05A00] text-white text-xs font-bold cursor-pointer"
                    >
                      Dashboard
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#1A1D26]">Send a Message</h2>
                    <p className="text-xs text-[#6B7280]">Connect directly with our relationship desk.</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1D26] mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        placeholder="e.g. Alistair Vance"
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#F3F2F8] border border-slate-200 rounded-xl text-base sm:text-sm text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#FA6800] focus:bg-white transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1D26] mb-1">Email</label>
                      <input
                        type="email"
                        required
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="name@example.com"
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#F3F2F8] border border-slate-200 rounded-xl text-base sm:text-sm text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#FA6800] focus:bg-white transition-colors"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1D26] mb-1">Phone Number</label>
                      <input
                        type="tel"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        placeholder="+44 20 7946 0912"
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#F3F2F8] border border-slate-200 rounded-xl text-base sm:text-sm text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#FA6800] focus:bg-white transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1D26] mb-1">Topic</label>
                      <select
                        value={formData.inquiryType}
                        onChange={(e) => setFormData({ ...formData, inquiryType: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#F3F2F8] border border-slate-200 rounded-xl text-base sm:text-sm text-[#1A1D26] focus:outline-none focus:border-[#FA6800] focus:bg-white transition-colors"
                      >
                        <option>Investment Allocation</option>
                        <option>Loan &amp; Credit Underwriting</option>
                        <option>Crypto Deposit or Withdrawal Settlement</option>
                        <option>KYC Verification</option>
                        <option>AETHEL Mining &amp; Referral Program</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1A1D26] mb-1">Message</label>
                    <textarea
                      rows={4}
                      required
                      value={formData.message}
                      onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                      placeholder="Include your Client ID, TX hash, investment plan, or loan inquiry..."
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#F3F2F8] border border-slate-200 rounded-xl text-base sm:text-sm text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#FA6800] focus:bg-white transition-colors"
                    ></textarea>
                  </div>

                  <div className="pt-1">
                    <button
                      type="submit"
                      className="w-full min-h-[44px] py-3 text-sm font-bold text-white bg-[#FA6800] hover:bg-[#E05A00] rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>Send Inquiry</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
