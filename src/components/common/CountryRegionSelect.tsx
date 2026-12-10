import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Globe, Search, ChevronDown, Check } from 'lucide-react';
import { COUNTRIES, type CountryOption } from '../../lib/countries.ts';

interface CountryRegionSelectProps {
  mode: 'code' | 'name';
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  showGlobeIcon?: boolean;
  compactHeight?: boolean;
}

export const CountryRegionSelect: React.FC<CountryRegionSelectProps> = ({
  mode,
  value,
  onChange,
  placeholder = 'Select country or region',
  ariaLabel = 'Country / Region',
  showGlobeIcon = false,
  compactHeight = false,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selectedCountry: CountryOption | undefined = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (mode === 'code') {
      return COUNTRIES.find((c) => c.code.toUpperCase() === trimmed.toUpperCase());
    }
    const lower = trimmed.toLowerCase();
    return (
      COUNTRIES.find((c) => c.name.toLowerCase() === lower) ||
      COUNTRIES.find((c) => c.code.toLowerCase() === lower)
    );
  }, [mode, value]);

  const filteredCountries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return COUNTRIES;
    const digitsOnly = q.replace(/[^0-9]/g, '');
    return COUNTRIES.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.code.toLowerCase().includes(q)) return true;
      if (c.dialCode.toLowerCase().includes(q)) return true;
      if (digitsOnly && c.dialCode.replace(/[^0-9]/g, '').includes(digitsOnly)) return true;
      return false;
    });
  }, [searchQuery]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      return;
    }
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleSelect = (country: CountryOption) => {
    onChange(mode === 'code' ? country.code : country.name);
    setOpen(false);
  };

  const displayLabel = selectedCountry
    ? mode === 'code'
      ? `${selectedCountry.flag} ${selectedCountry.name} (${selectedCountry.dialCode})`
      : `${selectedCountry.flag} ${selectedCountry.name}`
    : value.trim() || placeholder;

  return (
    <div ref={containerRef} className="relative w-full">
      {showGlobeIcon && (
        <Globe className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B7280] pointer-events-none z-10" />
      )}
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full ${compactHeight ? 'min-h-[42px] py-2' : 'min-h-[44px] py-2.5'} ${
          showGlobeIcon ? 'pl-10' : 'pl-3.5'
        } pr-8 rounded-xl border bg-white text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
          compactHeight ? 'text-xs' : 'text-sm sm:text-xs'
        } ${
          open
            ? 'border-[#9B1C31] ring-2 ring-[#9B1C31]/20'
            : 'border-slate-200 hover:border-slate-300 focus:outline-none focus:border-[#9B1C31] focus:ring-2 focus:ring-[#9B1C31]/20'
        }`}
      >
        <span className={`truncate ${selectedCountry || value.trim() ? 'text-[#1A1D26]' : 'text-slate-400'}`}>
          {displayLabel}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#6B7280] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 mt-1.5 z-50 min-w-[260px] bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
        >
          <div className="p-2 border-b border-slate-100 bg-slate-50/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search country, ISO, or +code..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-base sm:text-xs text-[#1A1D26] placeholder-slate-400 focus:outline-none focus:border-[#9B1C31] focus:ring-1 focus:ring-[#9B1C31]/25"
              />
            </div>
          </div>

          <div
            ref={listRef}
            className="max-h-60 overflow-y-auto overscroll-contain divide-y divide-slate-50"
          >
            {filteredCountries.length === 0 ? (
              <div className="px-3.5 py-4 text-center text-xs text-[#6B7280]">
                No matching countries or regions found.
              </div>
            ) : (
              filteredCountries.map((country) => {
                const isSelected = selectedCountry?.code === country.code;
                return (
                  <button
                    key={country.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(country)}
                    className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#9B1C31]/10 text-[#9B1C31] font-bold'
                        : 'text-[#1A1D26] hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">
                      {country.flag} {country.name}{' '}
                      {mode === 'code' && (
                        <span className="font-mono text-[#6B7280] font-normal">({country.dialCode})</span>
                      )}
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#9B1C31] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
