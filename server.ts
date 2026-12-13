import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { storage } from './src/server/storage.ts';
import { getRedisClient, getStorageMode, isRedisConfigured, parseRedisValue } from './api/_lib/redis.js';
import { verifySessionToken as verifyRedisSessionToken, sanitizeUser as sanitizeRedisUser } from './api/_lib/auth.js';
import { handleRegister } from './api/auth/register.js';
import { handleLogin } from './api/auth/login.js';
import { handleMe } from './api/auth/me.js';
import { handleLogout } from './api/auth/logout.js';
import { handleUserSync } from './api/user/sync.js';
import type { User } from './src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const flagIdx = process.argv.findIndex((arg) => arg === '--port' || arg.startsWith('--port='));
  if (flagIdx !== -1) {
    const raw = process.argv[flagIdx].startsWith('--port=')
      ? process.argv[flagIdx].slice('--port='.length)
      : process.argv[flagIdx + 1];
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      return parsed;
    }
  }
  return 3000;
}

const app = express();
app.set('trust proxy', 1);
const PORT = resolveServerPort();

const CLIENT_COOKIE_NAME = 'hsbc_session';
const ADMIN_COOKIE_NAME = 'hsbc_admin_session';
const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30 days

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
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

function appendSetCookie(res: Response, cookieString: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieString);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieString]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieString]);
  }
}

function setSessionCookie(res: Response, name: string, token: string): void {
  appendSetCookie(
    res,
    `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_COOKIE_MAX_AGE}`
  );
}

function clearSessionCookie(res: Response, name: string): void {
  appendSetCookie(
    res,
    `${name}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

function isCookieMutationCsrfSafe(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (typeof req.headers['x-requested-with'] === 'string' && req.headers['x-requested-with'].length > 0) {
    return true;
  }
  const rawOrigin = req.headers.origin;
  const hostHeader =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.headers.host) || '';
  if (typeof rawOrigin === 'string' && hostHeader) {
    try {
      const originHost = new URL(rawOrigin).host;
      return originHost === hostHeader;
    } catch {
      return false;
    }
  }
  return false;
}

app.use(express.json());
app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.get('/api/health', (_req: Request, res: Response) => {
  let firebaseProjectId: string | null = process.env.VITE_FIREBASE_PROJECT_ID || null;
  let firestoreDatabaseId: string | null = process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || null;
  try {
    const fbCfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(fbCfgPath)) {
      const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8'));
      firebaseProjectId = fbCfg.projectId || firebaseProjectId;
      firestoreDatabaseId = fbCfg.firestoreDatabaseId || firestoreDatabaseId;
    }
  } catch {
    // ignore
  }
  res.json({
    ok: true,
    status: 'healthy',
    storageMode: firebaseProjectId ? 'firebase-firestore' : getStorageMode(),
    firebaseConfigured: Boolean(firebaseProjectId),
    firebaseProjectId,
    firestoreDatabaseId,
    redisConfigured: isRedisConfigured(),
    timestamp: new Date().toISOString(),
  });
});

interface AuthenticatedRequest extends Request {
  user?: User;
}

async function syncStorageUserToRedis(customerIdOrEmail: string): Promise<void> {
  try {
    const clean = (customerIdOrEmail || '').trim();
    if (!clean) return;
    const userRecord = clean.includes('@')
      ? storage.findUserByEmail(clean)
      : storage.findUserByCustomerId(clean);
    if (!userRecord) return;
    const snapshot = storage.buildRedisSyncSnapshot(userRecord.customerId);
    if (!snapshot) return;
    const redis = getRedisClient();
    const key = `user:email:${userRecord.email.trim().toLowerCase()}`;
    const existing = parseRedisValue(await redis.get(key)) as Record<string, any> | null;
    if (existing) {
      await redis.set(key, { ...existing, ...snapshot });
    }
  } catch {
    // Non-blocking sync to Redis
  }
}

function extractRequestToken(
  req: Request,
  preferAdminCookie = false
): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const primary = preferAdminCookie ? cookies[ADMIN_COOKIE_NAME] : cookies[CLIENT_COOKIE_NAME];
  if (primary) return { token: primary, viaCookie: true };
  return { token: null, viaCookie: false };
}

const createAuthMiddleware = (preferAdminCookie = false) => {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const { token, viaCookie } = extractRequestToken(req, preferAdminCookie);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    if (viaCookie && !isCookieMutationCsrfSafe(req)) {
      res.status(403).json({ error: 'Cross-site request validation failed.' });
      return;
    }

    const sessionCheck = storage.verifySessionWithStatus(token);
    if (sessionCheck.blocked) {
      clearSessionCookie(res, preferAdminCookie ? ADMIN_COOKIE_NAME : CLIENT_COOKIE_NAME);
      res.status(403).json({
        error: 'This account has been restricted by compliance oversight. Active session terminated.',
        code: 'ACCOUNT_BLOCKED',
      });
      return;
    }

    if (sessionCheck.user) {
      req.user = sessionCheck.user;
      next();
      return;
    }

    try {
      const redis = getRedisClient();
      const claims = await verifyRedisSessionToken(token, redis);
      if (claims?.email) {
        const redisRecord = parseRedisValue(
          await redis.get(`user:email:${claims.email}`)
        ) as Record<string, any> | null;
        if (redisRecord) {
          if (redisRecord.status === 'SUSPENDED') {
            clearSessionCookie(res, preferAdminCookie ? ADMIN_COOKIE_NAME : CLIENT_COOKIE_NAME);
            res.status(403).json({
              error: 'This account has been restricted by compliance oversight. Active session terminated.',
              code: 'ACCOUNT_BLOCKED',
            });
            return;
          }
          const safeRedisUser = sanitizeRedisUser(redisRecord) as User;
          req.user = storage.ensureRedisUserSynced(safeRedisUser);
          next();
          return;
        }
      }
    } catch {
      // Fall through to 401 below
    }

    if (viaCookie) {
      clearSessionCookie(res, preferAdminCookie ? ADMIN_COOKIE_NAME : CLIENT_COOKIE_NAME);
    }
    res.status(401).json({
      error: 'Session expired or invalid. Please sign in again.',
      code: 'SESSION_INVALID',
    });
  };
};

const requireAuth = createAuthMiddleware(false);
const requireAdminAuth = createAuthMiddleware(true);

const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  void requireAdminAuth(req, res, () => {
    if (
      req.user?.role !== 'ADMIN' ||
      req.user?.email.trim().toLowerCase() !== storage.getSuperAdminEmail()
    ) {
      res.status(403).json({ error: 'Super Administrator clearance required for this operation.' });
      return;
    }
    next();
  });
};

// --- SELF-CONTAINED BACKEND AUTHENTICATION ROUTES ---

app.post('/api/auth/register', (req: Request, res: Response) => {
  void handleRegister(req, res);
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  void handleLogin(req, res);
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  void handleLogout(req, res);
});

app.post('/api/user/sync', (req: Request, res: Response) => {
  void handleUserSync(req, res);
});

app.post('/api/admin/auth/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res, ADMIN_COOKIE_NAME);
  res.json({ success: true, message: 'Administrator signed out.' });
});

app.get('/api/admin/auth/status', (_req: Request, res: Response) => {
  res.json(storage.getAdminAuthStatus());
});

app.post('/api/admin/auth/setup', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    const result = await storage.setupSuperAdminPassword(String(email || ''), String(password || ''));
    setSessionCookie(res, ADMIN_COOKIE_NAME, result.token);
    res.json({
      user: result.user,
      token: result.token,
      message: 'Super Administrator credentials configured.',
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || 'Administrator setup failed.' });
  }
});

app.post('/api/admin/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    const result = await storage.loginAdmin(String(email || ''), String(password || ''));
    setSessionCookie(res, ADMIN_COOKIE_NAME, result.token);
    res.json({
      user: result.user,
      token: result.token,
      message: 'Administrator session established.',
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 401;
    res.status(status).json({ error: err?.message || 'Incorrect email or password.' });
  }
});

app.get('/api/admin/auth/me', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

app.post('/api/admin/auth/change-password', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    await storage.changeAdminPassword(req.user!, String(currentPassword || ''), String(newPassword || ''));
    res.json({ success: true, message: 'Administrator password updated securely.' });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || 'Unable to update administrator password.' });
  }
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  void handleMe(req, res);
});

app.put('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = storage.updateClientProfile(req.user!.customerId, req.body || {});
    void syncStorageUserToRedis(updated.customerId);
    res.json({ user: updated, message: 'Profile preferences saved.' });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});

app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: 'Enter your registered email.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  res.json({
    message:
      'If an account exists for that email address, please contact HSBC Capital compliance support to complete verified credential recovery.',
  });
});

app.post('/api/auth/kyc/submit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = storage.updateKycStatus(req.user!.customerId, 'SUBMITTED', req.user!);
    void syncStorageUserToRedis(updated.customerId);
    res.json({ user: updated, message: 'Identity documentation submitted for compliance review.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/kyc/complete', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = storage.completeIdentityVerification(req.user!.customerId, req.body || {});
    void syncStorageUserToRedis(updated.customerId);
    res.json({
      user: updated,
      message: 'Congratulations! You have been fully verified.',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Identity verification failed.' });
  }
});

// --- PUBLIC & CLIENT ROUTES ---

app.get('/api/public/settings', (_req: Request, res: Response) => {
  res.json({ settings: storage.getSettings() });
});

app.get('/api/public/time', (_req: Request, res: Response) => {
  res.json({ nowMs: Date.now() });
});

async function resolveReviewActor(req: Request): Promise<
  | { ok: true; userId: string; customerId: string; displayName: string }
  | { ok: false; status: number; error: string }
> {
  const { token, viaCookie } = extractRequestToken(req, false);
  if (!token) {
    return { ok: false, status: 401, error: 'Please sign in to submit a verified review.' };
  }
  if (viaCookie && !isCookieMutationCsrfSafe(req)) {
    return { ok: false, status: 403, error: 'Cross-site request validation failed.' };
  }

  const sessionCheck = storage.verifySessionWithStatus(token);
  if (sessionCheck.blocked) {
    return { ok: false, status: 403, error: 'Suspended accounts cannot submit reviews.' };
  }
  if (sessionCheck.user) {
    return {
      ok: true,
      userId: sessionCheck.user.id,
      customerId: sessionCheck.user.customerId,
      displayName: sessionCheck.user.fullName,
    };
  }

  try {
    const redis = getRedisClient();
    const claims = await verifyRedisSessionToken(token, redis);
    if (claims?.email) {
      const redisRecord = parseRedisValue(
        await redis.get(`user:email:${claims.email}`)
      ) as Record<string, any> | null;
      if (redisRecord) {
        if (redisRecord.status === 'SUSPENDED') {
          return { ok: false, status: 403, error: 'Suspended accounts cannot submit reviews.' };
        }
        return {
          ok: true,
          userId: String(redisRecord.id || claims.sub || claims.email),
          customerId: String(redisRecord.customerId || claims.customerId || claims.email),
          displayName: String(redisRecord.fullName || claims.email.split('@')[0] || 'HSBC Client'),
        };
      }
    }
  } catch {
    // ignore lookup failure
  }

  return { ok: false, status: 401, error: 'Session expired or invalid. Please sign in again.' };
}

function resolveAnonymousVoterKey(req: Request, voterToken?: string): string | null {
  const cleanToken = String(voterToken || '').trim();
  if (!cleanToken || cleanToken.length < 8) return null;
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : req.socket?.remoteAddress) || 'unknown';
  const digest = crypto
    .createHash('sha256')
    .update(`${cleanToken}:${ip}`)
    .digest('hex')
    .slice(0, 28);
  return `anon:${digest}`;
}

app.get('/api/public/app-stats', (_req: Request, res: Response) => {
  res.json({ stats: storage.getAppStats() });
});

app.post('/api/public/app-stats/download', (req: Request, res: Response) => {
  const rawToken = typeof req.body?.clientToken === 'string' ? req.body.clientToken : '';
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : req.socket?.remoteAddress) || 'unknown';
  const effectiveToken = rawToken ? `${rawToken}:${ip}` : '';
  const stats = storage.recordAppDownload(effectiveToken);
  res.json({ stats });
});

app.get('/api/public/reviews', async (req: Request, res: Response) => {
  try {
    const ratingRaw = req.query.rating ? Number(req.query.rating) : null;
    const ratingFilter =
      ratingRaw && Number.isInteger(ratingRaw) && ratingRaw >= 1 && ratingRaw <= 5 ? ratingRaw : null;
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'helpful';
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const offset = req.query.offset ? Number(req.query.offset) : 0;

    let voterKey: string | null = null;
    const actor = await resolveReviewActor(req);
    if (actor.ok) {
      voterKey = `user:${actor.userId}`;
    }
    if (!voterKey && typeof req.query.voterToken === 'string') {
      voterKey = resolveAnonymousVoterKey(req, req.query.voterToken);
    }

    const result = storage.getPublicReviews({
      ratingFilter,
      sort,
      limit,
      offset,
      voterKey,
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to load reviews.' });
  }
});

app.post('/api/public/reviews/:id/helpful', async (req: Request, res: Response) => {
  try {
    const helpful = req.body?.helpful !== false;
    let voterKey: string | null = null;
    const actor = await resolveReviewActor(req);
    if (actor.ok) {
      voterKey = `user:${actor.userId}`;
    }
    if (!voterKey) {
      voterKey = resolveAnonymousVoterKey(req, req.body?.voterToken);
    }
    if (!voterKey) {
      res.status(400).json({ error: 'Voter session identifier is required.' });
      return;
    }

    const result = storage.voteReviewHelpful(req.params.id, voterKey, helpful);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to record helpful vote.' });
  }
});

app.get('/api/client/reviews/mine', async (req: Request, res: Response) => {
  const actor = await resolveReviewActor(req);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  res.json({ review: storage.getUserReview(actor.userId) });
});

app.post('/api/client/reviews', async (req: Request, res: Response) => {
  const actor = await resolveReviewActor(req);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  try {
    const { rating, comment, reviewerName } = req.body || {};
    const resolvedName =
      typeof reviewerName === 'string' && reviewerName.trim().length >= 2
        ? reviewerName.trim()
        : actor.displayName;
    const result = storage.submitAppReview({
      userId: actor.userId,
      customerId: actor.customerId,
      reviewerName: resolvedName,
      rating: Number(rating),
      comment: String(comment || ''),
    });
    res.status(201).json({ ...result, message: 'Thank you. Your verified review has been published.' });
  } catch (err: any) {
    const status = err?.statusCode === 409 ? 409 : 400;
    res.status(status).json({ error: err?.message || 'Unable to publish review.' });
  }
});

app.put('/api/client/reviews', async (req: Request, res: Response) => {
  const actor = await resolveReviewActor(req);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  try {
    const { rating, comment } = req.body || {};
    const result = storage.updateAppReview({
      userId: actor.userId,
      rating: Number(rating),
      comment: String(comment || ''),
    });
    res.json({ ...result, message: 'Your review has been updated.' });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to update review.' });
  }
});

app.get('/api/client/fintech-state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const state = storage.getUserFintechState(req.user!.customerId);
    res.json({ state });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/client/fintech-state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const state = storage.saveUserFintechState(req.user!.customerId, req.body || {});
    res.json({ state });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/client/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const overview = storage.getClientFinancialOverview(req.user!.customerId);
    const settings = storage.getSettings();
    res.json({ overview, settings });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/client/wallets', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ wallets: storage.getActiveWallets() });
});

app.post('/api/client/deposits', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      method,
      currency,
      network,
      walletAddress,
      intendedAmountUSD,
      cryptoAmount,
      txHash,
      proofFileName,
      proofNote,
      purpose,
      loanId,
      loanReferenceNumber,
    } = req.body;
    const deposit = storage.submitDepositRequest({
      customerId: req.user!.customerId,
      userEmail: req.user!.email,
      method,
      currency,
      network,
      walletAddress,
      intendedAmountUSD: parseFloat(intendedAmountUSD),
      cryptoAmount,
      txHash,
      proofFileName,
      proofNote,
      purpose,
      loanId,
      loanReferenceNumber,
    });
    res.status(201).json({
      deposit,
      message:
        deposit.purpose === 'LOAN_COLLATERAL'
          ? 'Collateral deposit recorded — Awaiting Payment verification.'
          : 'Deposit recorded. Awaiting verification.',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/client/deposits/:id/tx-hash', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { txHash, proofFileName, proofNote } = req.body;
    const deposit = storage.updateDepositTxHash(req.params.id, req.user!.customerId, txHash, proofFileName, proofNote);
    res.json({ deposit, message: 'Settlement proof submitted. Verification queue active.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/client/deposits', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ deposits: storage.getClientDeposits(req.user!.customerId) });
});

// Investments & Plans
app.get('/api/client/investment-plans', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ plans: storage.getInvestmentPlans(false) });
});

app.post('/api/client/investments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { principalAmountUSD, termsAccepted, planId, durationWeeks } = req.body;
    const inv = storage.activateInvestment(
      req.user!.customerId,
      parseFloat(principalAmountUSD),
      termsAccepted === true,
      planId,
      durationWeeks ? parseInt(durationWeeks, 10) : undefined
    );
    res.status(201).json({
      investment: inv,
      message: `Investment of $${inv.principalAmountUSD.toLocaleString()} USD activated successfully.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/investments/:id/withdraw', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const mode = req.body?.mode === 'EARLY' ? 'EARLY' : 'MATURED';
    const result = storage.withdrawInvestment(req.params.id, req.user!.customerId, mode);
    res.json({
      ...result,
      message: `Released $${result.releasedUSD.toLocaleString()} USD to your available balance.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/client/investments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ investments: storage.getClientInvestments(req.user!.customerId) });
});

// Withdrawal Methods & Withdrawals
app.get('/api/client/withdrawal-methods', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ methods: storage.getWithdrawalMethods(req.user!.customerId) });
});

app.post('/api/client/withdrawal-methods', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const method = storage.saveWithdrawalMethod(req.user!.customerId, req.body);
    res.status(201).json({ method, message: 'Beneficiary withdrawal method saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/client/withdrawal-methods/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  storage.deleteWithdrawalMethod(req.params.id, req.user!.customerId);
  res.json({ success: true });
});

app.post('/api/client/withdrawals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { currency, network, destinationAddress, beneficiaryLabel, amountUSD } = req.body;
    const w = storage.submitWithdrawalRequest({
      customerId: req.user!.customerId,
      userEmail: req.user!.email,
      currency,
      network,
      destinationAddress,
      beneficiaryLabel,
      amountUSD: parseFloat(amountUSD),
    });
    res.status(201).json({ withdrawal: w, message: 'Withdrawal request submitted for review.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/client/withdrawals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ withdrawals: storage.getClientWithdrawals(req.user!.customerId) });
});

// Loans & Repayments
app.get('/api/client/loan-offers', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ offers: storage.getLoanOffers(false) });
});

app.get('/api/client/loans', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(storage.getClientLoans(req.user!.customerId));
});

app.post('/api/client/loans/assess-limit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { offerId } = req.body || {};
    const assessment = storage.assessLoanLimit(req.user!.customerId, offerId);
    res.json({ assessment });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/loans', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { offerId, principalAmountUSD, durationMonths, purpose, proceedWithCollateralArrangement } = req.body;
    const loan = storage.applyForLoan({
      customerId: req.user!.customerId,
      userEmail: req.user!.email,
      offerId,
      principalAmountUSD: parseFloat(principalAmountUSD),
      durationMonths: parseInt(durationMonths, 10),
      purpose,
      proceedWithCollateralArrangement: proceedWithCollateralArrangement === true,
    });
    res.status(201).json({ loan, message: `Loan application ${loan.referenceNumber} submitted for review.` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/loans/:id/respond-info', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = storage.respondToLoanInfo(req.params.id, req.user!.customerId, req.body?.response || '');
    res.json({ loan, message: 'Additional details submitted to underwriting.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/loans/:id/collateral', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { method, walletId, asset, network, txHash, proofNote } = req.body || {};
    const loan = storage.submitLoanCollateral({
      loanId: req.params.id,
      customerId: req.user!.customerId,
      method,
      walletId,
      asset,
      network,
      txHash,
      proofNote,
    });
    res.json({
      loan,
      message: 'Collateral submission recorded and queued for administrator verification.',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/loans/:id/repay', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { amountUSD, note } = req.body;
    const result = storage.repayLoan({
      loanId: req.params.id,
      customerId: req.user!.customerId,
      amountUSD: parseFloat(amountUSD),
      note,
    });
    res.json({
      ...result,
      message: `Repayment of $${result.repayment.amountUSD.toLocaleString()} USD processed.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Internal Transfers
app.get('/api/client/transfers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ transfers: storage.getClientTransfers(req.user!.customerId) });
});

app.get('/api/client/transfers/lookup', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const identifier = String(req.query.identifier || '');
    const recipient = storage.lookupTransferRecipient(identifier, req.user!.customerId);
    res.json({ recipient });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post('/api/client/transfers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { recipientIdentifier, amountUSD, note, idempotencyKey } = req.body;
    const transfer = storage.executeInternalTransfer({
      senderCustomerId: req.user!.customerId,
      recipientIdentifier,
      amountUSD: parseFloat(amountUSD),
      note,
      idempotencyKey,
    });
    res.status(201).json({
      transfer,
      message: `Transferred $${transfer.amountUSD.toLocaleString()} USD to ${transfer.recipientName} (${transfer.referenceNumber}).`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Mining Packages, Persistent State & Activity
app.get('/api/client/mining/state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ mining: storage.getMiningState(req.user!.customerId) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/mining/start', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const packageId = typeof req.body?.packageId === 'string' ? req.body.packageId : undefined;
    res.json({ mining: storage.startMining(req.user!.customerId, packageId) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/mining/sync', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ mining: storage.syncMining(req.user!.customerId) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/client/mining/stop', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ mining: storage.stopMining(req.user!.customerId) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/client/mining/packages', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ packages: storage.getMiningPackages(false) });
});

app.get('/api/client/mining/logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ logs: storage.getClientMiningLogs(req.user!.customerId) });
});

app.post('/api/client/mining/logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { packageId, packageName, durationSeconds, aethelEarned, hashRateTH, startedAt } = req.body;
    const log = storage.recordMiningActivity({
      customerId: req.user!.customerId,
      packageId,
      packageName,
      durationSeconds: Number(durationSeconds),
      aethelEarned: Number(aethelEarned),
      hashRateTH: Number(hashRateTH),
      startedAt,
    });
    res.status(201).json({ log });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/client/ledger', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ ledger: storage.getClientLedger(req.user!.customerId) });
});

app.get('/api/client/referrals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(storage.getClientReferrals(req.user!.customerId));
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to load referrals.' });
  }
});

app.get('/api/client/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ notifications: storage.getNotifications(req.user!.customerId) });
});

app.put('/api/client/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  storage.markNotificationRead(req.params.id, req.user!.customerId);
  res.json({ success: true });
});

app.put('/api/client/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  storage.markAllNotificationsRead(req.user!.customerId);
  res.json({ success: true });
});

// Client Live Customer Support Chat
app.get('/api/client/support/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const markRead = req.query.markRead !== 'false';
  res.json(storage.getClientSupportConversation(req.user!.customerId, markRead));
});

app.post('/api/client/support/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { body, subject } = req.body || {};
    const result = storage.sendClientSupportMessage(req.user!.customerId, body, subject);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to send support message.' });
  }
});

// --- ADMIN ROUTES ---

app.get('/api/admin/overview', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    overview: storage.getAdminOverview(),
    settings: storage.getSettings(),
  });
});

app.get('/api/admin/clients', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ clients: storage.getAllClients() });
});

app.get('/api/admin/clients/:id/statement', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(storage.getClientStatement(req.params.id));
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.put('/api/admin/clients/:id/status', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status } = req.body;
    const client = storage.updateClientStatus(req.params.id, status, req.user!);
    void syncStorageUserToRedis(client.customerId);
    res.json({ client });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/admin/clients/:id/kyc', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { kycStatus } = req.body;
    const client = storage.updateKycStatus(req.params.id, kycStatus, req.user!);
    void syncStorageUserToRedis(client.customerId);
    res.json({ client });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/clients/:id', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const existing = storage.findUserByCustomerId(req.params.id);
    const result = storage.deleteClient(req.params.id, req.user!);
    try {
      const redis = getRedisClient();
      if (result.email) {
        await redis.del(`user:email:${result.email.trim().toLowerCase()}`);
      }
      if (existing?.phoneE164 || existing?.phone) {
        await redis.del(`user:phone:${(existing.phoneE164 || existing.phone).trim()}`);
      }
    } catch {
      // non-blocking
    }
    res.json({ ...result, message: 'Client account permanently deleted.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to delete client account.' });
  }
});

app.post('/api/admin/clients/:id/balance-adjust', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { amountUSD, description } = req.body || {};
    const result = storage.adjustClientBalance({
      customerId: req.params.id,
      amountUSD: Number(amountUSD),
      description: String(description || ''),
      actor: req.user!,
    });
    void syncStorageUserToRedis(req.params.id);
    res.status(201).json({
      ...result,
      message: `Added $${Number(amountUSD).toLocaleString()} USD (${result.referenceNumber}).`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Balance adjustment failed.' });
  }
});

app.post('/api/admin/clients/:id/mining-adjust', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { amountAethel, description, idempotencyKey } = req.body || {};
    const result = storage.adjustClientMiningBalance({
      customerId: req.params.id,
      amountAethel: Number(amountAethel),
      description: String(description || ''),
      idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
      actor: req.user!,
    });
    void syncStorageUserToRedis(req.params.id);
    res.status(201).json({
      ...result,
      message: `Credited +${Number(amountAethel).toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC (${result.referenceNumber}).`,
    });
  } catch (err: any) {
    const status = err?.statusCode === 409 ? 409 : err?.statusCode === 403 ? 403 : 400;
    res.status(status).json({ error: err.message || 'Mining coin adjustment failed.' });
  }
});

// Admin Live Customer Support Chat
app.get('/api/admin/support/threads', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ threads: storage.getAdminSupportThreads() });
});

app.get('/api/admin/support/threads/:customerId/messages', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const markRead = req.query.markRead !== 'false';
  res.json(storage.getAdminSupportConversation(req.params.customerId, markRead));
});

app.post('/api/admin/support/threads/:customerId/read', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const thread = storage.markSupportThreadReadByAdmin(req.params.customerId);
  res.json({ thread });
});

app.post('/api/admin/support/threads/:customerId/messages', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { body } = req.body || {};
    const result = storage.sendAdminSupportReply(req.params.customerId, body, req.user!);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to dispatch support reply.' });
  }
});

app.get('/api/admin/deposits', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ deposits: storage.getAllDeposits() });
});

app.post('/api/admin/deposits/verify-blockchain', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const { txHash, currency } = req.body;
  const result = storage.verifyBlockchainTx(txHash, currency);
  res.json(result);
});

app.post('/api/admin/deposits/:id/approve', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { notes } = req.body;
    const deposit = storage.approveDeposit(req.params.id, req.user!, notes);
    void syncStorageUserToRedis(deposit.customerId);
    res.json({ deposit, message: 'Deposit confirmed and credited to client ledger.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/deposits/:id/reject', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { reason } = req.body;
    const deposit = storage.rejectDeposit(req.params.id, req.user!, reason || 'Failed verification');
    void syncStorageUserToRedis(deposit.customerId);
    res.json({ deposit, message: 'Deposit rejected.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/investment-plans', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ plans: storage.getInvestmentPlans(true) });
});

app.post('/api/admin/investment-plans', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const plan = storage.upsertInvestmentPlan(req.body, req.user!);
    res.json({ plan, message: 'Investment package saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/investments', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ investments: storage.getAllInvestments() });
});

app.post('/api/admin/investments/accrue-batch', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const result = storage.forceAccrualBatch(req.user!);
  res.json({
    result,
    message: `Accrual batch executed. Distributed $${result.totalDistributedUSD.toFixed(2)} USD across ${result.processedCount} active investments.`,
  });
});

app.get('/api/admin/withdrawals', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ withdrawals: storage.getAllWithdrawals() });
});

app.post('/api/admin/withdrawals/:id/approve', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const w = storage.approveWithdrawal(req.params.id, req.user!);
    void syncStorageUserToRedis(w.customerId);
    res.json({ withdrawal: w, message: 'Withdrawal approved for processing.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/withdrawals/:id/complete', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { blockchainTxRef } = req.body;
    if (!blockchainTxRef) {
      res.status(400).json({ error: 'Settlement or transaction reference is required.' });
      return;
    }
    const w = storage.completeWithdrawal(req.params.id, blockchainTxRef, req.user!);
    void syncStorageUserToRedis(w.customerId);
    res.json({ withdrawal: w, message: 'Withdrawal marked completed.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/withdrawals/:id/reject', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { reason } = req.body;
    const w = storage.rejectWithdrawal(req.params.id, reason || 'Compliance check rejection', req.user!);
    void syncStorageUserToRedis(w.customerId);
    res.json({ withdrawal: w, message: 'Withdrawal rejected and funds refunded to client ledger.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/loan-offers', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ offers: storage.getLoanOffers(true) });
});

app.post('/api/admin/loan-offers', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const offer = storage.upsertLoanOffer(req.body, req.user!);
    res.json({ offer, message: 'Loan offer saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/loans', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json(storage.getAllLoans());
});

app.post('/api/admin/loans/:id/approve', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = storage.approveLoan(req.params.id, req.user!);
    res.json({ loan, message: 'Loan approved for disbursement.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/loans/:id/request-info', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = storage.requestLoanInfo(req.params.id, req.body?.question || 'Please provide income verification.', req.user!);
    res.json({ loan, message: 'Additional information requested from client.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/loans/:id/reject', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = storage.rejectLoan(req.params.id, req.body?.reason || 'Did not meet underwriting requirements.', req.user!);
    res.json({ loan, message: 'Loan application rejected.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/loans/:id/disburse', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = storage.disburseLoan(req.params.id, req.user!);
    void syncStorageUserToRedis(loan.customerId);
    res.json({ loan, message: 'Loan principal disbursed to client available balance.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/loans/:id/collateral/verify', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const decision = req.body?.decision === 'REJECT' ? 'REJECT' : 'VERIFY';
    const loan = storage.verifyLoanCollateral(req.params.id, decision, req.body?.reason, req.user!);
    res.json({
      loan,
      message:
        decision === 'VERIFY'
          ? 'Loan collateral verified and secured in custody.'
          : 'Loan collateral rejected.',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/loans/:id/collateral/release', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = storage.releaseLoanCollateral(req.params.id, req.user!);
    res.json({ loan, message: 'Loan collateral released to client.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/transfers', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ transfers: storage.getAllTransfers() });
});

app.get('/api/admin/mining/packages', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ packages: storage.getMiningPackages(true) });
});

app.post('/api/admin/mining/packages', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const pkg = storage.upsertMiningPackage(req.body, req.user!);
    res.json({ package: pkg, message: 'Mining package saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/mining/logs', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ logs: storage.getAllMiningLogs() });
});

app.get('/api/admin/ledger', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ ledger: storage.getAllLedger() });
});

app.post('/api/admin/notifications', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { customerId, title, message, type } = req.body;
    if (!title || !message) {
      res.status(400).json({ error: 'Title and message are required.' });
      return;
    }
    const count = storage.sendAdminNotification({ customerId: customerId || 'ALL', title, message, type }, req.user!);
    res.json({ count, message: `Notification sent to ${count} client account(s).` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/wallets', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ wallets: storage.getAllWallets() });
});

app.post('/api/admin/wallets', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const wallet = storage.upsertWallet(req.body, req.user!);
    res.json({ wallet, message: 'Wallet saved successfully.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/settings', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ settings: storage.getSettings() });
});

app.put('/api/admin/settings', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const settings = storage.updateSettings(req.body, req.user!);
    res.json({ settings, message: 'Platform settings updated.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/audit-logs', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ auditLogs: storage.getAuditLogs() });
});

app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

setInterval(() => {
  storage.processScheduledAccruals();
}, 30 * 60 * 1000);

app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
  const filePath = path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300');
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
    return;
  }
  res.status(404).json({ error: 'assetlinks.json not found' });
});

app.get('/.well-known/apple-app-site-association', (_req: Request, res: Response) => {
  const filePath = path.resolve(__dirname, 'public', '.well-known', 'apple-app-site-association');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300');
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
    return;
  }
  res.status(404).json({ error: 'apple-app-site-association not found' });
});

app.get('/app.apk', (_req: Request, res: Response) => {
  const candidates = [
    path.resolve(__dirname, 'public', 'app.apk'),
    path.resolve(__dirname, 'dist', 'app.apk'),
  ];
  const apkPath = candidates.find((p) => fs.existsSync(p));
  if (!apkPath) {
    res.status(404).json({ error: 'Android APK binary not yet hosted at /public/app.apk.' });
    return;
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="HSBC.apk"');
  res.sendFile(apkPath);
});

async function startServer() {
  const distPath = path.resolve(__dirname, 'dist');
  const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));
  const isRunningViaTsx = process.execArgv.some((arg) => arg.includes('tsx'));
  const shouldAttemptVite = process.env.NODE_ENV !== 'production' && (isRunningViaTsx || !hasDistBuild);
  let usingVite = false;

  if (shouldAttemptVite) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'spa',
        plugins: [
          {
            name: 'disable-hmr-websocket',
            transform(code, id) {
              if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
                return code
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR disabled: WebSocket connection skipped */'
                  )
                  .replace(
                    'else throw new SendBeforeConnectError("send was called before connect");',
                    'else return;'
                  );
              }
            },
          },
        ],
      });
      app.use((req: Request, res: Response, next: NextFunction) => {
        if (
          req.url.startsWith('/src/') ||
          req.url === '/' ||
          req.url.endsWith('.html') ||
          req.url.includes('sw.js') ||
          req.url.endsWith('manifest.json')
        ) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
        next();
      });
      app.use(vite.middlewares);
      app.use('*', async (req: Request, res: Response, next: NextFunction) => {
        const url = req.originalUrl;
        if (req.path.startsWith('/api/') || req.path.startsWith('/assets/') || /\.[a-zA-Z0-9]{1,8}$/.test(req.path)) {
          res.status(404).end();
          return;
        }
        try {
          const indexHtmlPath = path.resolve(__dirname, 'index.html');
          let template = fs.readFileSync(indexHtmlPath, 'utf-8');
          template = await vite.transformIndexHtml(url, template);
          res
            .status(200)
            .set({
              'Content-Type': 'text/html',
              'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            })
            .end(template);
        } catch (e) {
          vite.ssrFixStacktrace(e as Error);
          next(e);
        }
      });
      usingVite = true;
    } catch (viteErr) {
      if (!hasDistBuild) {
        throw viteErr;
      }
      console.error('Vite middleware unavailable, serving prebuilt dist bundle:', viteErr);
    }
  }

  if (!usingVite) {
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.json')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/assets/') ||
        /\.[a-zA-Z0-9]{1,8}$/.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api/')) {
      const status = typeof err?.status === 'number' ? err.status : 400;
      res.status(status).json({ error: err?.message || 'Invalid server request.' });
      return;
    }
    next(err);
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HSBC Capital Platform active on port ${PORT}`);
  });
}

startServer();
