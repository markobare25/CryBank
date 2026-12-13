import type { User } from '../types/index.ts';
import { normalizePhoneToE164 } from './phone.ts';

const ACCOUNTS_KEY = 'hsbc_free_accounts_v1';
const PHONE_INDEX_KEY = 'hsbc_free_phone_index_v1';
const ACTIVE_EMAIL_KEY = 'hsbc_free_active_email_v1';
const FREE_MODE_FLAG_KEY = 'hsbc_free_mode_active_v1';

interface StoredFreeAccount {
  user: User;
  saltHex: string;
  hashHex: string;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function derivePbkdf2Hex(password: string, saltBytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Secure browser cryptography is unavailable.');
  }
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBuffer = new Uint8Array(saltBytes).buffer;
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return toHex(new Uint8Array(bits));
}

function readAccounts(): Record<string, StoredFreeAccount> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAccounts(map: Record<string, StoredFreeAccount>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function readPhoneIndex(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PHONE_INDEX_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writePhoneIndex(map: Record<string, string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PHONE_INDEX_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function setFreeModeActive(active: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (active) {
      localStorage.setItem(FREE_MODE_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(FREE_MODE_FLAG_KEY);
    }
  } catch {
    // ignore
  }
}

export function isFreeModeActive(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(FREE_MODE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function hasFreeAccountDuplicate(email: string, phone: string): boolean {
  if (!isFreeModeActive()) return false;
  const cleanEmail = email.trim().toLowerCase();
  const accounts = readAccounts();
  if (accounts[cleanEmail]) return true;
  const phoneIndex = readPhoneIndex();
  const norm = normalizePhoneToE164(phone);
  if (norm.valid && phoneIndex[norm.e164]) return true;
  return false;
}

export async function saveFreeAccount(user: User, password: string): Promise<void> {
  const email = user.email.trim().toLowerCase();
  const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hashHex = await derivePbkdf2Hex(password, saltBytes);
  const accounts = readAccounts();
  accounts[email] = {
    user,
    saltHex: toHex(saltBytes),
    hashHex,
  };
  writeAccounts(accounts);

  if (user.phone) {
    const phoneIndex = readPhoneIndex();
    const norm = normalizePhoneToE164(user.phone);
    phoneIndex[norm.valid ? norm.e164 : user.phone.trim()] = email;
    writePhoneIndex(phoneIndex);
  }

  try {
    localStorage.setItem(ACTIVE_EMAIL_KEY, email);
  } catch {
    // ignore
  }
}

export async function loginFreeAccount(
  identifier: string,
  password: string
): Promise<{ user: User; token: string } | null> {
  const clean = identifier.trim();
  const accounts = readAccounts();
  let email = '';

  if (clean.includes('@')) {
    email = clean.toLowerCase();
  } else {
    const norm = normalizePhoneToE164(clean);
    if (!norm.valid) return null;
    const phoneIndex = readPhoneIndex();
    email = phoneIndex[norm.e164] || '';
  }

  const record = email ? accounts[email] : undefined;
  if (!record) return null;

  const derived = await derivePbkdf2Hex(password, fromHex(record.saltHex));
  if (derived !== record.hashHex) {
    return null;
  }

  try {
    localStorage.setItem(ACTIVE_EMAIL_KEY, email);
  } catch {
    // ignore
  }

  return {
    user: record.user,
    token: `free-session-${email}`,
  };
}

export function getActiveFreeUser(): User | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const email = (localStorage.getItem(ACTIVE_EMAIL_KEY) || '').trim().toLowerCase();
    if (!email) return null;
    const accounts = readAccounts();
    return accounts[email]?.user || null;
  } catch {
    return null;
  }
}

export function setActiveFreeEmail(email: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ACTIVE_EMAIL_KEY, email.trim().toLowerCase());
  } catch {
    // ignore
  }
}

export function mergeFreeUserRecord(serverUser: User, password?: string): User {
  const email = serverUser.email.trim().toLowerCase();
  const accounts = readAccounts();
  const existing = accounts[email]?.user;
  const serverUpdated = serverUser.updatedAt ? Date.parse(serverUser.updatedAt) : 0;
  const localUpdated = existing?.updatedAt ? Date.parse(existing.updatedAt) : 0;
  const chosen = existing && localUpdated > serverUpdated ? existing : serverUser;

  if (accounts[email]) {
    accounts[email].user = chosen;
    writeAccounts(accounts);
  } else if (password) {
    void saveFreeAccount(chosen, password);
  }
  setActiveFreeEmail(email);
  return chosen;
}

export function syncFreeUser(patch: Partial<User>, fallbackUser?: User | null): User | null {
  if (typeof localStorage === 'undefined') return fallbackUser || null;
  const email =
    (localStorage.getItem(ACTIVE_EMAIL_KEY) || fallbackUser?.email || '').trim().toLowerCase();
  if (!email) return fallbackUser || null;

  const accounts = readAccounts();
  const baseUser = accounts[email]?.user || fallbackUser;
  if (!baseUser) return null;

  const now = new Date().toISOString();
  const updated: User = {
    ...baseUser,
    ...patch,
    fintechState: patch.fintechState
      ? { ...(baseUser.fintechState || {}), ...patch.fintechState }
      : baseUser.fintechState,
    updatedAt: now,
  };

  if (accounts[email]) {
    accounts[email].user = updated;
    writeAccounts(accounts);
  }
  return updated;
}

export function clearActiveFreeUser(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(ACTIVE_EMAIL_KEY);
  } catch {
    // ignore
  }
}
