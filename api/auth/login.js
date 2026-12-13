import { getRedisClient } from '../_lib/redis.js';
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
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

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
      const phoneLookup = await redis.get(`user:phone:${phoneNorm.e164}`);
      if (!phoneLookup) {
        return res.status(401).json({ error: 'Incorrect email/phone or password.' });
      }
      email =
        typeof phoneLookup === 'string'
          ? normalizeEmail(phoneLookup)
          : normalizeEmail(phoneLookup?.email);
    }

    if (!email) {
      return res.status(401).json({ error: 'Incorrect email/phone or password.' });
    }

    const userRecord = await redis.get(`user:email:${email}`);
    if (!userRecord || !userRecord.passwordHash) {
      return res.status(401).json({ error: 'Incorrect email/phone or password.' });
    }

    if (!verifyPassword(password, userRecord.passwordHash)) {
      return res.status(401).json({ error: 'Incorrect email/phone or password.' });
    }

    if (userRecord.status === 'SUSPENDED') {
      return res.status(403).json({
        error: 'This account has been suspended by compliance oversight. Please contact support.',
        code: 'ACCOUNT_BLOCKED',
      });
    }

    const safeUser = sanitizeUser(userRecord);
    const token = await signSessionToken(safeUser, redis);
    setSessionCookie(res, token);

    return res.status(200).json({
      user: safeUser,
      token,
      message: 'Authenticated successfully.',
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Unable to sign in. Please try again.' });
  }
}

export default handleLogin;
