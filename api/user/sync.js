import { getRedisClient, getStorageMode, parseRedisValue } from '../_lib/redis.js';
import {
  extractRequestToken,
  isCookieMutationCsrfSafe,
  verifySessionToken,
  sanitizeUser,
  clearSessionCookie,
  readJsonBody,
} from '../_lib/auth.js';

const MAX_ARRAY_ITEMS = 500;

function sanitizeArray(val, fallback) {
  if (val === undefined) return fallback;
  if (!Array.isArray(val)) return fallback;
  return val.slice(0, MAX_ARRAY_ITEMS);
}

export async function handleUserSync(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const storageMode = getStorageMode();

  try {
    const { token, viaCookie } = extractRequestToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.', storageMode });
    }
    if (viaCookie && !isCookieMutationCsrfSafe(req)) {
      return res.status(403).json({ error: 'Cross-site request validation failed.', storageMode });
    }

    const redis = getRedisClient();
    const claims = await verifySessionToken(token, redis);
    if (!claims?.email) {
      if (viaCookie) clearSessionCookie(res);
      return res.status(401).json({ error: 'Session expired or invalid.', code: 'SESSION_INVALID', storageMode });
    }

    const key = `user:email:${claims.email}`;
    const rawExisting = await redis.get(key);
    const existing = parseRedisValue(rawExisting);
    if (!existing) {
      return res.status(404).json({ error: 'Account record not found.', storageMode });
    }
    if (existing.status === 'SUSPENDED') {
      if (viaCookie) clearSessionCookie(res);
      return res.status(403).json({
        error: 'This account has been restricted by compliance oversight.',
        code: 'ACCOUNT_BLOCKED',
        storageMode,
      });
    }

    const body = await readJsonBody(req);
    const now = new Date().toISOString();

    let nextBalance = typeof existing.balance === 'number' ? existing.balance : 0;
    if (typeof body?.balance === 'number' && Number.isFinite(body.balance) && body.balance >= 0) {
      nextBalance = Math.round(body.balance * 100) / 100;
    }

    const nextFintechState =
      body?.fintechState && typeof body.fintechState === 'object'
        ? {
            ...(existing.fintechState || {}),
            ...body.fintechState,
            sampleBalanceUSDT:
              typeof body.fintechState.sampleBalanceUSDT === 'number' &&
              Number.isFinite(body.fintechState.sampleBalanceUSDT)
                ? Math.round(body.fintechState.sampleBalanceUSDT * 100) / 100
                : existing.fintechState?.sampleBalanceUSDT ?? nextBalance,
          }
        : existing.fintechState;

    const updatedUser = {
      ...existing,
      fullName:
        typeof body?.fullName === 'string' && body.fullName.trim().length >= 2
          ? body.fullName.trim().slice(0, 120)
          : existing.fullName,
      country:
        typeof body?.country === 'string' && body.country.trim().length >= 2
          ? body.country.trim().slice(0, 80)
          : existing.country,
      twoFactorEnabled:
        typeof body?.twoFactorEnabled === 'boolean'
          ? body.twoFactorEnabled
          : existing.twoFactorEnabled,
      kycStatus:
        body?.kycStatus && ['UNVERIFIED', 'SUBMITTED', 'VERIFIED', 'REJECTED'].includes(body.kycStatus)
          ? body.kycStatus
          : existing.kycStatus,
      isVerified:
        typeof body?.isVerified === 'boolean' ? body.isVerified : existing.isVerified,
      kycDetails:
        body?.kycDetails && typeof body.kycDetails === 'object'
          ? body.kycDetails
          : existing.kycDetails,
      balance: nextBalance,
      transactions: sanitizeArray(body?.transactions, existing.transactions || []),
      investments: sanitizeArray(body?.investments, existing.investments || []),
      deposits: sanitizeArray(body?.deposits, existing.deposits || []),
      withdrawals: sanitizeArray(body?.withdrawals, existing.withdrawals || []),
      transfers: sanitizeArray(body?.transfers, existing.transfers || []),
      loans: sanitizeArray(body?.loans, existing.loans || []),
      loanRepayments: sanitizeArray(body?.loanRepayments, existing.loanRepayments || []),
      miningLogs: sanitizeArray(body?.miningLogs, existing.miningLogs || []),
      withdrawalMethods: sanitizeArray(body?.withdrawalMethods, existing.withdrawalMethods || []),
      notifications: sanitizeArray(body?.notifications, existing.notifications || []),
      fintechState: nextFintechState,
      updatedAt: now,
    };

    await redis.set(key, updatedUser);

    return res.status(200).json({
      user: sanitizeUser(updatedUser),
      syncedAt: now,
      storageMode,
    });
  } catch (err) {
    console.error('User sync error:', err);
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    const message = err?.message && err.message.trim().length > 0 ? err.message : 'Unable to synchronize user data.';
    return res.status(status).json({ error: message, storageMode });
  }
}

export default async function handler(req, res) {
  return handleUserSync(req, res);
}
