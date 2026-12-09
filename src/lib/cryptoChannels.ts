import type { CryptoCurrency, CryptoWallet } from '../types/index.ts';

export interface CryptoChannelConfig {
  id: 'btc' | 'usdt_trc20' | 'eth' | 'sol' | 'bnb';
  currency: CryptoCurrency;
  title: string;
  networkLabel: string;
  subtitleTag: string;
  canonicalNetwork: string;
  networkAliases: string[];
  defaultConfirmations: number;
  warningNetworkName: string;
  addressPlaceholder: string;
}

export const CRYPTO_NETWORK_CHANNELS: CryptoChannelConfig[] = [
  {
    id: 'btc',
    currency: 'BTC',
    title: 'Bitcoin (BTC)',
    networkLabel: 'Bitcoin Network',
    subtitleTag: 'SegWit · Native BTC',
    canonicalNetwork: 'Bitcoin Mainnet (SegWit)',
    networkAliases: ['bitcoin network', 'bitcoin mainnet (segwit)', 'bitcoin', 'btc'],
    defaultConfirmations: 3,
    warningNetworkName: 'Bitcoin via BTC',
    addressPlaceholder: 'bc1q... or 1... / 3...',
  },
  {
    id: 'usdt_trc20',
    currency: 'USDT',
    title: 'USDT (TRC-20)',
    networkLabel: 'TRON Network',
    subtitleTag: 'TRC-20 · Low Fee',
    canonicalNetwork: 'Tron (USDT TRC-20)',
    networkAliases: ['tron network', 'tron (usdt trc-20)', 'trc-20 network', 'trc-20', 'tron'],
    defaultConfirmations: 19,
    warningNetworkName: 'USDT via TRC-20 (TRON)',
    addressPlaceholder: 'T... (34-character TRON address)',
  },
  {
    id: 'eth',
    currency: 'ETH',
    title: 'Ethereum (ERC-20)',
    networkLabel: 'Ethereum Network',
    subtitleTag: 'ERC-20 · Mainnet',
    canonicalNetwork: 'Ethereum (ERC-20)',
    networkAliases: ['ethereum network', 'ethereum (erc-20)', 'erc-20 network', 'erc-20', 'ethereum'],
    defaultConfirmations: 12,
    warningNetworkName: 'Ethereum via ERC-20',
    addressPlaceholder: '0x... (42-character EVM address)',
  },
  {
    id: 'sol',
    currency: 'SOL',
    title: 'Solana (SOL)',
    networkLabel: 'Solana Network',
    subtitleTag: 'SPL · Ultra Fast',
    canonicalNetwork: 'Solana Network',
    networkAliases: ['solana network', 'solana mainnet', 'solana', 'sol'],
    defaultConfirmations: 32,
    warningNetworkName: 'Solana via SOL',
    addressPlaceholder: 'Solana Base58 public address (32–44 chars)',
  },
  {
    id: 'bnb',
    currency: 'BNB',
    title: 'BNB Smart Chain (BEP-20)',
    networkLabel: 'BNB Smart Chain',
    subtitleTag: 'BEP-20 · Low Gas',
    canonicalNetwork: 'BNB Smart Chain (BEP-20)',
    networkAliases: ['bnb smart chain', 'bnb smart chain (bep-20)', 'bep-20', 'bsc'],
    defaultConfirmations: 15,
    warningNetworkName: 'BNB via BEP-20 (BNB Smart Chain)',
    addressPlaceholder: '0x... (42-character BEP-20 address)',
  },
];

export function resolveWalletForChannel(
  channel: CryptoChannelConfig,
  wallets: CryptoWallet[]
): CryptoWallet | undefined {
  const active = wallets.filter((w) => w.isActive);
  if (channel.id === 'btc') {
    return active.find((w) => w.currency === 'BTC');
  }
  if (channel.id === 'usdt_trc20') {
    return active.find(
      (w) =>
        w.currency === 'USDT' &&
        (w.network.toLowerCase().includes('tron') || w.network.toLowerCase().includes('trc'))
    );
  }
  if (channel.id === 'eth') {
    return (
      active.find(
        (w) =>
          w.currency === 'ETH' &&
          (w.network.toLowerCase().includes('eth') || w.network.toLowerCase().includes('erc'))
      ) || active.find((w) => w.currency === 'ETH')
    );
  }
  if (channel.id === 'sol') {
    return active.find((w) => w.currency === 'SOL');
  }
  if (channel.id === 'bnb') {
    return active.find((w) => w.currency === 'BNB');
  }
  return undefined;
}

export function getDefaultConfirmationsForChannel(currency: CryptoCurrency, network = ''): number {
  const net = network.toLowerCase();
  if (currency === 'BTC') return 3;
  if (currency === 'USDT' && (net.includes('trc') || net.includes('tron'))) return 19;
  if (currency === 'SOL') return 32;
  if (currency === 'BNB') return 15;
  return 12;
}

export function validateCryptoAddress(
  currency: CryptoCurrency,
  network: string,
  address: string
): { valid: boolean; reason?: string } {
  const clean = (address || '').trim();
  if (!clean) {
    return { valid: false, reason: 'Enter a destination wallet address.' };
  }
  if (/\s/.test(clean)) {
    return { valid: false, reason: 'Wallet address cannot contain spaces.' };
  }

  const net = (network || '').toLowerCase();

  if (currency === 'BTC') {
    const isBech32 = /^(bc1[ac-hj-np-z02-9]{25,87}|BC1[AC-HJ-NP-Z02-9]{25,87})$/.test(clean);
    const isBase58 = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(clean);
    if (!isBech32 && !isBase58) {
      return {
        valid: false,
        reason: 'Invalid Bitcoin address. Expected a Bitcoin Network address starting with bc1, 1, or 3.',
      };
    }
    return { valid: true };
  }

  if (currency === 'USDT') {
    if (net.includes('erc') || net.includes('eth')) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
        return {
          valid: false,
          reason: 'Invalid Ethereum (ERC-20) USDT address. Expected a 42-character 0x hex address.',
        };
      }
      return { valid: true };
    }
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid USDT (TRC-20) address. Expected a 34-character TRON Network address starting with T.',
      };
    }
    return { valid: true };
  }

  if (currency === 'ETH') {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid Ethereum (ERC-20) address. Expected a 42-character address starting with 0x.',
      };
    }
    return { valid: true };
  }

  if (currency === 'SOL') {
    if (
      !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean) ||
      clean.startsWith('0x') ||
      clean.toLowerCase().startsWith('bc1')
    ) {
      return {
        valid: false,
        reason: 'Invalid Solana (SOL) address. Expected a 32–44 character Base58 Solana Network address.',
      };
    }
    return { valid: true };
  }

  if (currency === 'BNB') {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      return {
        valid: false,
        reason: 'Invalid BNB Smart Chain (BEP-20) address. Expected a 42-character 0x address on BNB Smart Chain.',
      };
    }
    return { valid: true };
  }

  return { valid: false, reason: 'Unsupported cryptocurrency or network.' };
}
