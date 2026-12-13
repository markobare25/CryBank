import crypto from 'crypto';

export const SESSION_COOKIE_NAME = 'hsbc_session';
export const SESSION_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let cachedSessionSecret = null;

async function resolveSessionSecret(redis) {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured) return configured;
  if (cachedSessionSecret) return cachedSessionSecret;

  if (redis) {
    try {
      const existing = await redis.get('system:session_secret');
      if (typeof existing === 'string' && existing.length >= 32) {
        cachedSessionSecret = existing;
        return existing;
      }
      const generated = crypto.randomBytes(32).toString('hex');
      await redis.set('system:session_secret', generated);
      cachedSessionSecret = generated;
      return generated;
    } catch {
      // Fall through to ephemeral secret if Redis read/write fails
    }
  }

  cachedSessionSecret = crypto.randomBytes(32).toString('hex');
  return cachedSessionSecret;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return EMAIL_FORMAT_REGEX.test(normalizeEmail(email));
}

export function normalizePhone(rawPhone, dialCode) {
  const raw = String(rawPhone || '').trim();
  if (!raw) {
    return { valid: false, e164: '', error: 'Phone number is required.' };
  }

  let digitsOnly = '';
  if (raw.startsWith('+')) {
    digitsOnly = raw.replace(/\D/g, '');
  } else if (raw.startsWith('00')) {
    digitsOnly = raw.slice(2).replace(/\D/g, '');
  } else if (dialCode) {
    const cleanDial = String(dialCode).replace(/\D/g, '');
    const national = raw.replace(/\D/g, '').replace(/^0+/, '');
    digitsOnly = `${cleanDial}${national}`;
  } else {
    digitsOnly = raw.replace(/\D/g, '');
  }

  const e164 = `+${digitsOnly}`;
  if (!/^\+[1-9]\d{6,14}$/.test(e164)) {
    return {
      valid: false,
      e164: '',
      error: 'Please enter a valid international phone number with country code (e.g. +254784846464).',
    };
  }
  return { valid: true, e164 };
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export async function signSessionToken(user, redis) {
  const secret = await resolveSessionSecret(redis);
  const payload = {
    sub: user.id,
    customerId: user.customerId,
    email: user.email,
    role: user.role || 'CLIENT',
    exp: Date.now() + SESSION_COOKIE_MAX_AGE_SEC * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export async function verifySessionToken(token, redis) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const secret = await resolveSessionSecret(redis);
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
    if (!payload?.email || !payload?.exp || Date.now() > Number(payload.exp)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function generateCustomerId(uid) {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) % 9000;
  }
  return `CLT-${1000 + Math.abs(hash)}`;
}

export function generateOwnReferralCode(customerId, uid = '') {
  const cleanCid = String(customerId || 'CLT0000').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  let suffix = '';
  if (uid) {
    let h = 0;
    for (let i = 0; i < uid.length; i++) {
      h = (h * 33 + uid.charCodeAt(i)) % 65535;
    }
    suffix = `-${h.toString(36).toUpperCase().padStart(3, '0')}`;
  }
  return `HSBC-${cleanCid}${suffix}`.slice(0, 32);
}

export function sanitizeUser(record) {
  if (!record || typeof record !== 'object') return null;
  const { passwordHash: _ph, salt: _s, ...safe } = record;
  return {
    ...safe,
    balance: typeof safe.balance === 'number' ? Math.round(safe.balance * 100) / 100 : 0,
    transactions: Array.isArray(safe.transactions) ? safe.transactions : [],
    investments: Array.isArray(safe.investments) ? safe.investments : [],
    deposits: Array.isArray(safe.deposits) ? safe.deposits : [],
    withdrawals: Array.isArray(safe.withdrawals) ? safe.withdrawals : [],
    transfers: Array.isArray(safe.transfers) ? safe.transfers : [],
    loans: Array.isArray(safe.loans) ? safe.loans : [],
    loanRepayments: Array.isArray(safe.loanRepayments) ? safe.loanRepayments : [],
    miningLogs: Array.isArray(safe.miningLogs) ? safe.miningLogs : [],
    withdrawalMethods: Array.isArray(safe.withdrawalMethods) ? safe.withdrawalMethods : [],
    notifications: Array.isArray(safe.notifications) ? safe.notifications : [],
  };
}

export function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractRequestToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers?.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export function isCookieMutationCsrfSafe(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (typeof req.headers?.['x-requested-with'] === 'string' && req.headers['x-requested-with'].length > 0) {
    return true;
  }
  const rawOrigin = req.headers?.origin;
  const hostHeader =
    (typeof req.headers?.['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.headers?.host) || '';
  if (typeof rawOrigin === 'string' && hostHeader) {
    try {
      return new URL(rawOrigin).host === hostHeader;
    } catch {
      return false;
    }
  }
  return false;
}

export function setSessionCookie(res, token) {
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(
    token
  )}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_COOKIE_MAX_AGE_SEC}`;
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookie);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookie]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookie]);
  }
}

export function clearSessionCookie(res) {
  const cookie = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookie);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookie]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookie]);
  }
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  try {
    if (typeof req.body === 'string') {
      return req.body ? JSON.parse(req.body) : {};
    }
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    const raw = Buffer.concat(chunks).toString('utf-8').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON request payload.');
    err.statusCode = 400;
    throw err;
  }
}
