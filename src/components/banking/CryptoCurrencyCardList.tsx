import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { CryptoChannelConfig } from '../../lib/cryptoChannels.ts';

export const CryptoAssetLogo: React.FC<{
  channelId: CryptoChannelConfig['id'];
  size?: 'sm' | 'md';
}> = ({ channelId, size = 'md' }) => {
  const boxCls = size === 'sm' ? 'w-9 h-9 rounded-xl' : 'w-11 h-11 rounded-xl';
  const svgSize = size === 'sm' ? 'w-6 h-6' : 'w-7 h-7';

  return (
    <div
      className={`${boxCls} bg-white border border-slate-100 shadow-2xs flex items-center justify-center shrink-0`}
    >
      {channelId === 'btc' && (
        <svg viewBox="0 0 32 32" className={svgSize} aria-hidden="true">
          <circle cx="16" cy="16" r="15" fill="#F7931A" />
          <path
            fill="#FFFFFF"
            d="M21.2 14.3c.3-2-1.2-3-3.2-3.7l.7-2.6-1.6-.4-.6 2.5c-.4-.1-.9-.2-1.3-.3l.6-2.5-1.6-.4-.7 2.6c-.3-.1-.7-.2-1-.2l-2.2-.5-.4 1.7s1.2.3 1.2.3c.7.2.8.6.8 1l-.8 3.2c0 .1.1.1.2.1h-.2l-1.1 4.4c-.1.2-.3.5-.8.4 0 0-1.2-.3-1.2-.3l-.8 1.8 2.1.5c.4.1.8.2 1.2.3l-.7 2.7 1.6.4.7-2.6c.4.1.9.2 1.3.3l-.7 2.6 1.6.4.7-2.7c2.7.5 4.8.3 5.7-2.2.7-2 0-3.1-1.5-3.9 1-.2 1.8-.9 2-2.3zm-3.6 5.1c-.5 2-4 .9-5.1.7l.9-3.6c1.1.3 4.7.8 4.2 2.9zm.5-5.1c-.5 1.8-3.3.9-4.3.7l.8-3.3c1 .2 4 .7 3.5 2.6z"
          />
        </svg>
      )}
      {channelId === 'usdt_trc20' && (
        <svg viewBox="0 0 32 32" className={svgSize} aria-hidden="true">
          <circle cx="16" cy="16" r="15" fill="#26A17B" />
          <path
            fill="#FFFFFF"
            d="M17.9 17.1v-.1c-.1 0-.7.1-1.9.1-1 0-1.7-.1-1.9-.1v.1c-3.8-.2-6.6-.8-6.6-1.6s2.8-1.4 6.6-1.6v2.6c.3 0 1 .1 1.9.1s1.7-.1 1.9-.1V14c3.8.2 6.6.8 6.6 1.6s-2.8 1.4-6.6 1.5zm0-3.5V11h5.3V7.9H8.8V11h5.3v2.6c-4.3.2-7.5 1-7.5 2s3.2 1.8 7.5 2v7h3.8v-7c4.3-.2 7.5-1 7.5-2s-3.2-1.8-7.5-2z"
          />
        </svg>
      )}
      {channelId === 'eth' && (
        <svg viewBox="0 0 32 32" className={svgSize} aria-hidden="true">
          <circle cx="16" cy="16" r="15" fill="#627EEA" />
          <path fill="#FFFFFF" fillOpacity="0.85" d="M16.2 6.2L16 6.8v12.4l.2.2 5.7-3.4z" />
          <path fill="#FFFFFF" d="M16.2 6.2l-5.7 9.8 5.7 3.4v-13.2z" />
          <path fill="#FFFFFF" fillOpacity="0.85" d="M16.2 20.5l-.1.1v4.5l.1.3 5.7-8.1z" />
          <path fill="#FFFFFF" d="M16.2 25.4v-4.9l-5.7-3.2z" />
        </svg>
      )}
      {channelId === 'sol' && (
        <svg viewBox="0 0 32 32" className={svgSize} aria-hidden="true">
          <defs>
            <linearGradient id="solGradA" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#9945FF" />
              <stop offset="100%" stopColor="#14F195" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="15" fill="#181B24" />
          <path fill="url(#solGradA)" d="M10 19.6c.2-.2.4-.3.7-.3h12.2c.4 0 .6.5.3.8l-1.9 2c-.2.2-.4.3-.7.3H8.4c-.4 0-.6-.5-.3-.8l1.9-2z" />
          <path fill="url(#solGradA)" d="M10 9.6c.2-.2.4-.3.7-.3h12.2c.4 0 .6.5.3.8l-1.9 2c-.2.2-.4.3-.7.3H8.4c-.4 0-.6-.5-.3-.8l1.9-2z" />
          <path fill="url(#solGradA)" d="M22.2 14.6c-.2-.2-.4-.3-.7-.3H9.3c-.4 0-.6.5-.3.8l1.9 2c.2.2.4.3.7.3h12.2c.4 0 .6-.5.3-.8l-1.9-2z" />
        </svg>
      )}
      {channelId === 'bnb' && (
        <svg viewBox="0 0 32 32" className={svgSize} aria-hidden="true">
          <circle cx="16" cy="16" r="15" fill="#F3BA2F" />
          <path
            fill="#FFFFFF"
            d="M12.4 14.5L16 10.9l3.6 3.6 2.1-2.1L16 6.7l-5.7 5.7 2.1 2.1zm-5.7 1.5l2.1-2.1 2.1 2.1-2.1 2.1-2.1-2.1zm5.7 1.5L16 21.1l3.6-3.6 2.1 2.1L16 25.3l-5.7-5.7 2.1-2.1zm8.7-1.5l2.1-2.1 2.1 2.1-2.1 2.1-2.1-2.1zM16 13.7l2.3 2.3-2.3 2.3-2.3-2.3 2.3-2.3z"
          />
        </svg>
      )}
    </div>
  );
};

interface CryptoCurrencyCardListProps {
  channels: CryptoChannelConfig[];
  onSelect: (channel: CryptoChannelConfig) => void;
  getSubtitle?: (channel: CryptoChannelConfig) => string;
  getBadgeText?: (channel: CryptoChannelConfig) => string | null;
}

export const CryptoCurrencyCardList: React.FC<CryptoCurrencyCardListProps> = ({
  channels,
  onSelect,
  getSubtitle,
  getBadgeText,
}) => {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-bold tracking-wider uppercase text-[#4B5563]">
          SELECT CRYPTOCURRENCY
        </span>
        <span className="text-xs font-medium text-[#6B7280]">{channels.length} options</span>
      </div>

      <div className="max-h-[460px] overflow-y-auto pr-1 space-y-3">
        {channels.map((channel) => {
          const subtitle = getSubtitle
            ? getSubtitle(channel)
            : `${channel.networkLabel} · ${channel.subtitleTag}`;
          const badgeText = getBadgeText ? getBadgeText(channel) : null;

          return (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelect(channel)}
              className="w-full text-left bg-white border border-slate-200/90 hover:border-[#FA6800]/60 rounded-2xl px-4 py-3.5 shadow-[0_2px_10px_rgba(26,29,38,0.04)] hover:shadow-[0_6px_18px_rgba(250,104,0,0.09)] flex items-center justify-between gap-3 transition-all cursor-pointer group"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <CryptoAssetLogo channelId={channel.id} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[15px] font-bold text-[#1A1D26] leading-tight">
                      {channel.title}
                    </span>
                    {badgeText && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#FFF0E5] text-[#D95800]">
                        {badgeText}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#6B7280] truncate mt-0.5">{subtitle}</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#FA6800] group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
};
