import { getRedisClient, getStorageMode, parseRedisValue } from '../_lib/redis.js';
import {
  normalizeEmail,
  isValidEmail,
  normalizePhone,
  verifyPassword,
  signSessionToken,
  sanitizeUser,
  setSessionCookie,
  readJsonBody,
} from '../_lib/auth.js';

export async function handleLogin(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const storageMode = getStorageMode();

  try {
    const body = await readJsonBody(req);
    const rawIdentifier = String(body?.identifier || body?.email || '').trim();
    const password = String(body?.password || '');

    if (!rawIdentifier || !password) {
      return res.status(400).json({ error: 'Enter your email or phone number and password.' });
    }

    const redis = getRedisClient();
    let email = '';

    if (rawIdentifier.includes('@')) {
      email = normalizeEmail(rawIdentifier);
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
    } else {
      const phoneNorm = normalizePhone(rawIdentifier);
      if (!phoneNorm.valid) {
        return res.status(400).json({ error: phoneNorm.error });
      }
      const rawPhoneLookup = await redis.get(`user:phone:${phoneNorm.e164}`);
      const phoneLookup = parseRedisValue(rawPhoneLookup);
      if (!phoneLookup) {
        return res.status(401).json({ error: 'Incorrect email/phone or password.', storageMode });
      }
      email =
        typeof phoneLookup === 'string'
          ? normalizeEmail(phoneLookup)
          : normalizeEmail(phoneLookup?.email);
    }

    if (!email) {
      return res.status(401).json({ error: 'Incorrect email/phone or password.', storageMode });
    }

    const rawUserRecord = await redis.get(`user:email:${email}`);
    const userRecord = parseRedisValue(rawUserRecord);
    if (!userRecord || !userRecord.passwordHash) {
      return res.status(401).json({ error: 'Incorrect email/phone or password.', storageMode });
    }

    if (!verifyPassword(password, userRecord.passwordHash)) {
      return res.status(401).json({ error: 'Incorrect email/phone or password.', storageMode });
    }

    if (userRecord.status === 'SUSPENDED') {
      return res.status(403).json({
        error: 'This account has been suspended by compliance oversight. Please contact support.',
        code: 'ACCOUNT_BLOCKED',
        storageMode,
      });
    }

    const safeUser = sanitizeUser(userRecord);
    const token = await signSessionToken(safeUser, redis);
    setSessionCookie(res, token);

    return res.status(200).json({
      user: safeUser,
      token,
      storageMode,
      message: 'Authenticated successfully.',
    });
  } catch (err) {
    console.error('Login error:', err);
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    const message = err?.message && err.message.trim().length > 0 ? err.message : 'Server sign in error.';
    return res.status(status).json({ error: message, storageMode });
  }
}

export default async function handler(req, res) {
  return handleLogin(req, res);
}
