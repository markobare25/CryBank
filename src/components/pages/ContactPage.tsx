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
    inquiryType: 'Treasury & Investment Allocation',
    message: '',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-12 lg:py-16 transition-colors">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Header */}
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            Client Relationship Concierge
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Institutional &amp; Private Client Desk.
          </h1>
          <p className="text-slate-600 dark:text-slate-300 text-base leading-relaxed">
            Direct channels to our treasury allocation committee, credit underwriting team, and compliance desk across Geneva, London, and Singapore.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Office & Direct Info Column */}
          <div className="lg:col-span-5 space-y-6">
            <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-xs font-semibold">
                <MapPin className="w-4 h-4" />
                <span>Geneva Headquarters</span>
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Aethelgard Capital Management Ltd.</div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                42 Quai du Rhône, 1204 Geneva, Switzerland<br />
                Registration: #AC-8921-EU
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-xs font-semibold">
                <MapPin className="w-4 h-4" />
                <span>London Operations Desk</span>
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Liquidity, Credit &amp; Custody</div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                25 Bank Street, Canary Wharf, London E14 5JP, United Kingdom
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-xs font-semibold">
                <Mail className="w-4 h-4" />
                <span>Direct Institutional Email</span>
              </div>
              <div className="text-xs text-slate-800 dark:text-slate-200 font-mono space-y-0.5">
                <div>compliance@aethelgard.com</div>
                <div>treasury@aethelgard.com</div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Encrypted PGP communication available for verified corporate clients.
              </p>
            </div>
          </div>

          {/* Form Column */}
          <div className="lg:col-span-7">
            <div className="p-5 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
              {submitted ? (
                <div className="py-12 text-center space-y-4">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">Inquiry Dispatched to Client Desk</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                    Thank you, {formData.name}. A senior relationship officer has logged your request and will respond to {formData.email} within 2 business hours.
                  </p>
                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setSubmitted(false)}
                      className="min-h-[44px] px-4 text-xs text-amber-600 dark:text-amber-400 hover:underline font-bold cursor-pointer"
                    >
                      Send another inquiry
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('client-dashboard')}
                      className="min-h-[44px] px-4 py-2 rounded-lg bg-[#0B132B] dark:bg-amber-500 text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Return to Portal
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Direct Concierge Message</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Complete this form to connect with our relationship management team.</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        placeholder="e.g. Alistair Vance"
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-base sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Corporate or Personal Email</label>
                      <input
                        type="email"
                        required
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="e.g. a.vance@vancefamily.ch"
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-base sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Phone Number</label>
                      <input
                        type="tel"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        placeholder="+44 20 7946 0912"
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-base sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Inquiry Purpose</label>
                      <select
                        value={formData.inquiryType}
                        onChange={(e) => setFormData({ ...formData, inquiryType: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 transition-colors"
                      >
                        <option>Treasury &amp; Investment Allocation</option>
                        <option>Credit &amp; Loan Facility Underwriting</option>
                        <option>Digital Asset or Bank Wire Settlement</option>
                        <option>Compliance &amp; KYC Verification</option>
                        <option>AETHEL Validator &amp; Partner Program</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Message or Allocation Profile</label>
                    <textarea
                      rows={4}
                      required
                      value={formData.message}
                      onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                      placeholder="Specify account ID (if applicable), intended treasury allocation, credit facility inquiry, or settlement documentation details..."
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-base sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
                    ></textarea>
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      className="w-full min-h-[44px] py-3 text-sm font-bold text-white dark:text-slate-950 bg-[#0B132B] hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>Transmit Concierge Inquiry</span>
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
