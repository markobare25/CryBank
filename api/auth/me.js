import { getRedisClient, parseRedisValue, MISSING_REDIS_ERROR } from '../_lib/redis.js';
import {
  extractRequestToken,
  verifySessionToken,
  sanitizeUser,
  clearSessionCookie,
} from '../_lib/auth.js';

export async function handleMe(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { token, viaCookie } = extractRequestToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const redis = getRedisClient();
    const claims = await verifySessionToken(token, redis);
    if (!claims?.email) {
      if (viaCookie) clearSessionCookie(res);
      return res.status(401).json({ error: 'Session expired or invalid.', code: 'SESSION_INVALID' });
    }

    const rawUserRecord = await redis.get(`user:email:${claims.email}`);
    const userRecord = parseRedisValue(rawUserRecord);
    if (!userRecord) {
      if (viaCookie) clearSessionCookie(res);
      return res.status(401).json({ error: 'Account session not found.', code: 'SESSION_INVALID' });
    }

    if (userRecord.status === 'SUSPENDED') {
      if (viaCookie) clearSessionCookie(res);
      return res.status(403).json({
        error: 'This account has been restricted by compliance oversight.',
        code: 'ACCOUNT_BLOCKED',
      });
    }

    return res.status(200).json({ user: sanitizeUser(userRecord) });
  } catch (err) {
    console.error('Auth me error:', err);
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    const message =
      err?.message && err.message.trim().length > 0 ? err.message : MISSING_REDIS_ERROR;
    return res.status(status).json({ error: message });
  }
}

export default async function handler(req, res) {
  return handleMe(req, res);
}
