import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { storage } from './storage.ts';
import { getStorageMode, isRedisConfigured } from './redisAdapter.ts';
import type { User } from '../types/index.ts';

export const apiApp = express();
apiApp.set('trust proxy', 1);

const CLIENT_COOKIE_NAME = 'hsbc_session';
const CLIENT_REFRESH_COOKIE_NAME = 'hsbc_refresh';
const ADMIN_COOKIE_NAME = 'hsbc_admin_session';
const ADMIN_REFRESH_COOKIE_NAME = 'hsbc_admin_refresh';
const PERSISTENT_COOKIE_MAX_AGE = 400 * 24 * 60 * 60; // 400 days sliding (max browser cookie cap)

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

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (origin.startsWith('https://')) return true;
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
  if (referer.startsWith('https://')) return true;
  return false;
}

function setSessionCookie(req: Request, res: Response, name: string, token: string): void {
  const attrs = isSecureRequest(req)
    ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${PERSISTENT_COOKIE_MAX_AGE}`
    : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${PERSISTENT_COOKIE_MAX_AGE}`;
  appendSetCookie(res, `${name}=${encodeURIComponent(token)}; ${attrs}`);
}

function clearSessionCookie(req: Request, res: Response, name: string): void {
  const attrs = isSecureRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  appendSetCookie(res, `${name}=; ${attrs}`);
}

function setAuthCookies(
  req: Request,
  res: Response,
  isAdmin: boolean,
  accessToken: string,
  refreshToken?: string
): void {
  setSessionCookie(req, res, isAdmin ? ADMIN_COOKIE_NAME : CLIENT_COOKIE_NAME, accessToken);
  if (refreshToken) {
    setSessionCookie(
      req,
      res,
      isAdmin ? ADMIN_REFRESH_COOKIE_NAME : CLIENT_REFRESH_COOKIE_NAME,
      refreshToken
    );
  }
}

function clearAuthCookies(req: Request, res: Response, isAdmin: boolean): void {
  clearSessionCookie(req, res, isAdmin ? ADMIN_COOKIE_NAME : CLIENT_COOKIE_NAME);
  clearSessionCookie(req, res, isAdmin ? ADMIN_REFRESH_COOKIE_NAME : CLIENT_REFRESH_COOKIE_NAME);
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

apiApp.use(express.json());
apiApp.use('/api', async (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  try {
    await storage.ensureReady();
    next();
  } catch (err) {
    next(err);
  }
});

apiApp.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    status: 'healthy',
    storageMode: getStorageMode(),
    redisConfigured: isRedisConfigured(),
    timestamp: new Date().toISOString(),
  });
});

interface AuthenticatedRequest extends Request {
  user?: User;
  refreshedToken?: string;
}

function extractRequestToken(
  req: Request,
  preferAdminCookie = false
): { token: string | null; refreshToken: string | null; viaCookie: boolean } {
  const cookies = parseCookies(req.headers.cookie);
  const refreshCookie = preferAdminCookie
    ? cookies[ADMIN_REFRESH_COOKIE_NAME] || null
    : cookies[CLIENT_REFRESH_COOKIE_NAME] || null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, refreshToken: refreshCookie, viaCookie: false };
  }
  const primary = preferAdminCookie ? cookies[ADMIN_COOKIE_NAME] : cookies[CLIENT_COOKIE_NAME];
  if (primary) return { token: primary, refreshToken: refreshCookie, viaCookie: true };
  return { token: null, refreshToken: refreshCookie, viaCookie: Boolean(refreshCookie) };
}

const createAuthMiddleware = (preferAdminCookie = false) => {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const { token, refreshToken, viaCookie } = extractRequestToken(req, preferAdminCookie);
    if (!token && !refreshToken) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    if (viaCookie && !isCookieMutationCsrfSafe(req)) {
      res.status(403).json({ error: 'Cross-site request validation failed.' });
      return;
    }

    if (token) {
      const sessionCheck = storage.verifySessionWithStatus(token);
      if (sessionCheck.blocked) {
        clearAuthCookies(req, res, preferAdminCookie);
        res.status(403).json({
          error: 'This account has been restricted by compliance oversight. Active session terminated.',
          code: 'ACCOUNT_BLOCKED',
        });
        return;
      }

      if (sessionCheck.user) {
        req.user = sessionCheck.user;
        // On /me bootstrap or if persistent refresh cookie is missing, silently slide session & cookies
        if (
          req.path === '/api/auth/me' ||
          req.path === '/api/admin/auth/me' ||
          !refreshToken
        ) {
          const refreshed = await storage.runLocked(() =>
            storage.refreshSession(
              refreshToken || token,
              preferAdminCookie ? 'ADMIN' : undefined
            )
          );
          if (refreshed.blocked) {
            clearAuthCookies(req, res, preferAdminCookie);
            res.status(403).json({
              error: 'This account has been restricted by compliance oversight. Active session terminated.',
              code: 'ACCOUNT_BLOCKED',
            });
            return;
          }
          if (refreshed.user && refreshed.token) {
            setAuthCookies(req, res, preferAdminCookie, refreshed.token, refreshed.refreshToken);
            req.user = refreshed.user;
            req.refreshedToken = refreshed.token;
          }
        }
        next();
        return;
      }
    }

    // Access token missing/expired — try persistent HttpOnly refresh token seamlessly
    if (refreshToken) {
      if (!isCookieMutationCsrfSafe(req)) {
        res.status(403).json({ error: 'Cross-site request validation failed.' });
        return;
      }
      const refreshed = await storage.runLocked(() =>
        storage.refreshSession(refreshToken, preferAdminCookie ? 'ADMIN' : undefined)
      );
      if (refreshed.blocked) {
        clearAuthCookies(req, res, preferAdminCookie);
        res.status(403).json({
          error: 'This account has been restricted by compliance oversight. Active session terminated.',
          code: 'ACCOUNT_BLOCKED',
        });
        return;
      }
      if (refreshed.user && refreshed.token) {
        setAuthCookies(req, res, preferAdminCookie, refreshed.token, refreshed.refreshToken);
        req.user = refreshed.user;
        req.refreshedToken = refreshed.token;
        next();
        return;
      }
    }

    if (viaCookie) {
      clearAuthCookies(req, res, preferAdminCookie);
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

apiApp.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const {
      fullName,
      email,
      phone,
      phoneDialCode,
      country,
      password,
      confirmPassword,
      referralCode,
      termsAccepted,
      privacyAccepted,
    } = req.body || {};

    if (confirmPassword !== undefined && password !== String(confirmPassword)) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }
    if (termsAccepted === false || privacyAccepted === false) {
      res.status(400).json({
        error: 'You must accept both the Terms & Conditions and Privacy Policy to open an account.',
      });
      return;
    }

    const result = await storage.runLocked(() =>
      storage.registerUser({
        fullName: String(fullName || ''),
        email: String(email || ''),
        phone: phone ? String(phone) : undefined,
        phoneDialCode: phoneDialCode ? String(phoneDialCode) : undefined,
        country: country ? String(country) : undefined,
        password: String(password || ''),
        referralCode: referralCode ? String(referralCode) : undefined,
      })
    );

    clearAuthCookies(req, res, true);
    setAuthCookies(req, res, false, result.token, result.refreshToken);
    res.status(200).json({
      user: result.user,
      token: result.token,
      message: 'Account successfully registered.',
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || 'Registration failed.' });
  }
});

apiApp.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const identifier = String(req.body?.identifier || req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    const result = await storage.runLocked(() => storage.loginUser(identifier, password));
    clearAuthCookies(req, res, true);
    setAuthCookies(req, res, false, result.token, result.refreshToken);
    res.status(200).json({
      user: result.user,
      token: result.token,
      message: 'Authenticated successfully.',
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 401;
    const code = status === 403 ? 'ACCOUNT_BLOCKED' : undefined;
    res.status(status).json({ error: err?.message || 'Incorrect email or password.', ...(code ? { code } : {}) });
  }
});

apiApp.post('/api/auth/refresh', async (req: Request, res: Response) => {
  try {
    const { token, refreshToken, viaCookie } = extractRequestToken(req, false);
    if (viaCookie && !isCookieMutationCsrfSafe(req)) {
      res.status(403).json({ error: 'Cross-site request validation failed.' });
      return;
    }
    const candidate = refreshToken || token;
    if (!candidate) {
      res.status(401).json({ error: 'No active session to refresh.', code: 'SESSION_INVALID' });
      return;
    }

    const refreshed = await storage.runLocked(() => storage.refreshSession(candidate));
    if (refreshed.blocked) {
      clearAuthCookies(req, res, false);
      res.status(403).json({
        error: 'This account has been restricted by compliance oversight. Active session terminated.',
        code: 'ACCOUNT_BLOCKED',
      });
      return;
    }
    if (!refreshed.user || !refreshed.token) {
      clearAuthCookies(req, res, false);
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.', code: 'SESSION_INVALID' });
      return;
    }

    setAuthCookies(req, res, false, refreshed.token, refreshed.refreshToken);
    res.json({
      user: refreshed.user,
      token: refreshed.token,
      refreshed: true,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to refresh session.' });
  }
});

apiApp.post('/api/auth/logout', async (req: Request, res: Response) => {
  const { token, refreshToken, viaCookie } = extractRequestToken(req, false);
  if (viaCookie && !isCookieMutationCsrfSafe(req)) {
    res.status(403).json({ error: 'Cross-site request validation failed.' });
    return;
  }
  if (token || refreshToken) {
    await storage
      .runLocked(() => storage.revokeSessionByTokens(token, refreshToken, 'USER_LOGOUT'))
      .catch(() => {});
  }
  clearAuthCookies(req, res, false);
  res.json({ success: true, message: 'Signed out successfully.' });
});

apiApp.post('/api/user/sync', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = req.body || {};
    const updated = await storage.runLocked(async () => {
      const user = await storage.updateClientProfile(req.user!.customerId, {
        fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
        country: typeof body.country === 'string' ? body.country : undefined,
        twoFactorEnabled: typeof body.twoFactorEnabled === 'boolean' ? body.twoFactorEnabled : undefined,
      });
      if (body.fintechState && typeof body.fintechState === 'object') {
        storage.saveUserFintechState(req.user!.customerId, body.fintechState);
      }
      return user;
    });
    res.json({
      user: updated,
      syncedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || 'Unable to synchronize user data.' });
  }
});

apiApp.post('/api/admin/auth/logout', async (req: Request, res: Response) => {
  const { token, refreshToken, viaCookie } = extractRequestToken(req, true);
  if (viaCookie && !isCookieMutationCsrfSafe(req)) {
    res.status(403).json({ error: 'Cross-site request validation failed.' });
    return;
  }
  if (token || refreshToken) {
    await storage
      .runLocked(() => storage.revokeSessionByTokens(token, refreshToken, 'ADMIN_LOGOUT'))
      .catch(() => {});
  }
  clearAuthCookies(req, res, true);
  res.json({ success: true, message: 'Administrator signed out.' });
});

apiApp.post('/api/admin/auth/refresh', async (req: Request, res: Response) => {
  try {
    const { token, refreshToken, viaCookie } = extractRequestToken(req, true);
    if (viaCookie && !isCookieMutationCsrfSafe(req)) {
      res.status(403).json({ error: 'Cross-site request validation failed.' });
      return;
    }
    const candidate = refreshToken || token;
    if (!candidate) {
      res.status(401).json({ error: 'No active administrator session.', code: 'SESSION_INVALID' });
      return;
    }
    const refreshed = await storage.runLocked(() => storage.refreshSession(candidate, 'ADMIN'));
    if (refreshed.blocked) {
      clearAuthCookies(req, res, true);
      res.status(403).json({
        error: 'This administrator account has been restricted by compliance oversight.',
        code: 'ACCOUNT_BLOCKED',
      });
      return;
    }
    if (!refreshed.user || !refreshed.token) {
      clearAuthCookies(req, res, true);
      res.status(401).json({ error: 'Session expired or invalid.', code: 'SESSION_INVALID' });
      return;
    }
    setAuthCookies(req, res, true, refreshed.token, refreshed.refreshToken);
    res.json({ user: refreshed.user, token: refreshed.token, refreshed: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to refresh administrator session.' });
  }
});

apiApp.get('/api/admin/auth/status', (_req: Request, res: Response) => {
  res.json(storage.getAdminAuthStatus());
});

apiApp.post('/api/admin/auth/setup', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.setupSuperAdminPassword(String(email || ''), String(password || ''))
    );
    clearAuthCookies(req, res, false);
    setAuthCookies(req, res, true, result.token, result.refreshToken);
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

apiApp.post('/api/admin/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.loginAdmin(String(email || ''), String(password || ''))
    );
    clearAuthCookies(req, res, false);
    setAuthCookies(req, res, true, result.token, result.refreshToken);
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

apiApp.get('/api/admin/auth/me', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    user: req.user,
    ...(req.refreshedToken ? { token: req.refreshedToken } : {}),
  });
});

apiApp.post('/api/admin/auth/change-password', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.changeAdminPassword(req.user!, String(currentPassword || ''), String(newPassword || ''))
    );
    setAuthCookies(req, res, true, result.token, result.refreshToken);
    res.json({
      success: true,
      token: result.token,
      message: 'Administrator password updated securely.',
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || 'Unable to update administrator password.' });
  }
});

apiApp.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    user: req.user,
    ...(req.refreshedToken ? { token: req.refreshedToken } : {}),
  });
});

apiApp.put('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = await storage.runLocked(() =>
      storage.updateClientProfile(req.user!.customerId, req.body || {})
    );
    res.json({ user: updated, message: 'Profile preferences saved.' });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});

apiApp.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Enter your registered email.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    await storage.runLocked(() => storage.recordPasswordResetRequest(email));
    res.json({
      message:
        'If an account exists for that email address, a 30-minute recovery code has been issued. Enter your code below or contact HSBC Capital compliance support if you need verification assistance.',
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to process password recovery request.' });
  }
});

apiApp.post('/api/auth/reset-password', async (req: Request, res: Response) => {
  try {
    const { email, code, newPassword, confirmPassword } = req.body || {};
    if (confirmPassword !== undefined && String(newPassword || '') !== String(confirmPassword)) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }
    await storage.runLocked(() =>
      storage.resetPasswordWithCode(String(email || ''), String(code || ''), String(newPassword || ''))
    );
    res.json({
      success: true,
      message: 'Your password has been reset. You can now sign in with your new credentials.',
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || 'Unable to reset password.' });
  }
});

apiApp.post('/api/auth/kyc/submit', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = await storage.runLocked(() =>
      storage.updateKycStatus(req.user!.customerId, 'SUBMITTED', req.user!)
    );
    res.json({ user: updated, message: 'Identity documentation submitted for compliance review.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/auth/kyc/complete', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = await storage.runLocked(() =>
      storage.completeIdentityVerification(req.user!.customerId, req.body || {})
    );
    res.json({
      user: updated,
      message: 'Congratulations! You have been fully verified.',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Identity verification failed.' });
  }
});

// --- PUBLIC & CLIENT ROUTES ---

apiApp.get('/api/public/settings', (_req: Request, res: Response) => {
  res.json({ settings: storage.getSettings() });
});

apiApp.get('/api/public/time', (_req: Request, res: Response) => {
  res.json({ nowMs: Date.now() });
});

async function resolveReviewActor(
  req: Request,
  res?: Response
): Promise<
  | { ok: true; userId: string; customerId: string; displayName: string }
  | { ok: false; status: number; error: string }
> {
  const { token, refreshToken, viaCookie } = extractRequestToken(req, false);
  if (!token && !refreshToken) {
    return { ok: false, status: 401, error: 'Please sign in to submit a verified review.' };
  }
  if (viaCookie && !isCookieMutationCsrfSafe(req)) {
    return { ok: false, status: 403, error: 'Cross-site request validation failed.' };
  }

  if (token) {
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
  }

  if (refreshToken) {
    const refreshed = await storage.runLocked(() => storage.refreshSession(refreshToken));
    if (refreshed.blocked) {
      return { ok: false, status: 403, error: 'Suspended accounts cannot submit reviews.' };
    }
    if (refreshed.user && refreshed.token) {
      if (res) {
        setAuthCookies(req, res, false, refreshed.token, refreshed.refreshToken);
      }
      return {
        ok: true,
        userId: refreshed.user.id,
        customerId: refreshed.user.customerId,
        displayName: refreshed.user.fullName,
      };
    }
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

apiApp.get('/api/public/app-stats', (_req: Request, res: Response) => {
  res.json({ stats: storage.getAppStats() });
});

apiApp.post('/api/public/app-stats/download', async (req: Request, res: Response) => {
  try {
    const rawToken = typeof req.body?.clientToken === 'string' ? req.body.clientToken : '';
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.socket?.remoteAddress) || 'unknown';
    const effectiveToken = rawToken ? `${rawToken}:${ip}` : '';
    const stats = await storage.runLocked(() => storage.recordAppDownload(effectiveToken));
    res.json({ stats });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to record app download.' });
  }
});

apiApp.get('/api/public/reviews', async (req: Request, res: Response) => {
  try {
    const ratingRaw = req.query.rating ? Number(req.query.rating) : null;
    const ratingFilter =
      ratingRaw && Number.isInteger(ratingRaw) && ratingRaw >= 1 && ratingRaw <= 5 ? ratingRaw : null;
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'helpful';
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const offset = req.query.offset ? Number(req.query.offset) : 0;

    let voterKey: string | null = null;
    const actor = await resolveReviewActor(req, res);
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

apiApp.post('/api/public/reviews/:id/helpful', async (req: Request, res: Response) => {
  try {
    const helpful = req.body?.helpful !== false;
    let voterKey: string | null = null;
    const actor = await resolveReviewActor(req, res);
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

    const result = await storage.runLocked(() =>
      storage.voteReviewHelpful(req.params.id, voterKey!, helpful)
    );
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to record helpful vote.' });
  }
});

apiApp.get('/api/client/reviews/mine', async (req: Request, res: Response) => {
  const actor = await resolveReviewActor(req, res);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  res.json({ review: storage.getUserReview(actor.userId) });
});

apiApp.post('/api/client/reviews', async (req: Request, res: Response) => {
  const actor = await resolveReviewActor(req, res);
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
    const result = await storage.runLocked(() =>
      storage.submitAppReview({
        userId: actor.userId,
        customerId: actor.customerId,
        reviewerName: resolvedName,
        rating: Number(rating),
        comment: String(comment || ''),
      })
    );
    res.status(201).json({ ...result, message: 'Thank you. Your verified review has been published.' });
  } catch (err: any) {
    const status = err?.statusCode === 409 ? 409 : 400;
    res.status(status).json({ error: err?.message || 'Unable to publish review.' });
  }
});

apiApp.put('/api/client/reviews', async (req: Request, res: Response) => {
  const actor = await resolveReviewActor(req, res);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  try {
    const { rating, comment } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.updateAppReview({
        userId: actor.userId,
        rating: Number(rating),
        comment: String(comment || ''),
      })
    );
    res.json({ ...result, message: 'Your review has been updated.' });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to update review.' });
  }
});

apiApp.get('/api/client/fintech-state', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const state = await storage.runLocked(() => storage.getUserFintechState(req.user!.customerId));
    res.json({ state });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.put('/api/client/fintech-state', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const state = await storage.runLocked(() =>
      storage.saveUserFintechState(req.user!.customerId, req.body || {})
    );
    res.json({ state });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/client/overview', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await storage.runLocked(() => ({
      overview: storage.getClientFinancialOverview(req.user!.customerId),
      settings: storage.getSettings(),
    }));
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/client/wallets', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ wallets: storage.getActiveWallets() });
});

apiApp.post('/api/client/deposits', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
    const deposit = await storage.runLocked(() =>
      storage.submitDepositRequest({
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
      })
    );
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

apiApp.put('/api/client/deposits/:id/tx-hash', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { txHash, proofFileName, proofNote } = req.body;
    const deposit = await storage.runLocked(() =>
      storage.updateDepositTxHash(req.params.id, req.user!.customerId, txHash, proofFileName, proofNote)
    );
    res.json({ deposit, message: 'Settlement proof submitted. Verification queue active.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/client/deposits', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ deposits: storage.getClientDeposits(req.user!.customerId) });
});

// Investments & Plans
apiApp.get('/api/client/investment-plans', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ plans: storage.getInvestmentPlans(false) });
});

apiApp.post('/api/client/investments', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { principalAmountUSD, termsAccepted, planId, durationWeeks } = req.body;
    const inv = await storage.runLocked(() =>
      storage.activateInvestment(
        req.user!.customerId,
        parseFloat(principalAmountUSD),
        termsAccepted === true,
        planId,
        durationWeeks ? parseInt(durationWeeks, 10) : undefined
      )
    );
    res.status(201).json({
      investment: inv,
      message: `Investment of $${inv.principalAmountUSD.toLocaleString()} USD activated successfully.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/client/investments/:id/withdraw', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const mode = req.body?.mode === 'EARLY' ? 'EARLY' : 'MATURED';
    const result = await storage.runLocked(() =>
      storage.withdrawInvestment(req.params.id, req.user!.customerId, mode)
    );
    res.json({
      ...result,
      message: `Released $${result.releasedUSD.toLocaleString()} USD to your available balance.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/client/investments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ investments: storage.getClientInvestments(req.user!.customerId) });
});

// Withdrawal Methods & Withdrawals
apiApp.get('/api/client/withdrawal-methods', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ methods: storage.getWithdrawalMethods(req.user!.customerId) });
});

apiApp.post('/api/client/withdrawal-methods', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const method = await storage.runLocked(() =>
      storage.saveWithdrawalMethod(req.user!.customerId, req.body)
    );
    res.status(201).json({ method, message: 'Beneficiary withdrawal method saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.delete('/api/client/withdrawal-methods/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  await storage.runLocked(() => storage.deleteWithdrawalMethod(req.params.id, req.user!.customerId));
  res.json({ success: true });
});

apiApp.post('/api/client/withdrawals', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { currency, network, destinationAddress, beneficiaryLabel, amountUSD } = req.body;
    const w = await storage.runLocked(() =>
      storage.submitWithdrawalRequest({
        customerId: req.user!.customerId,
        userEmail: req.user!.email,
        currency,
        network,
        destinationAddress,
        beneficiaryLabel,
        amountUSD: parseFloat(amountUSD),
      })
    );
    res.status(201).json({ withdrawal: w, message: 'Withdrawal request submitted for review.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/client/withdrawals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ withdrawals: storage.getClientWithdrawals(req.user!.customerId) });
});

// Loans & Repayments
apiApp.get('/api/client/loan-offers', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ offers: storage.getLoanOffers(false) });
});

apiApp.get('/api/client/loans', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(storage.getClientLoans(req.user!.customerId));
});

apiApp.post('/api/client/loans/assess-limit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { offerId } = req.body || {};
    const assessment = storage.assessLoanLimit(req.user!.customerId, offerId);
    res.json({ assessment });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/client/loans', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { offerId, principalAmountUSD, durationMonths, purpose, proceedWithCollateralArrangement } = req.body;
    const loan = await storage.runLocked(() =>
      storage.applyForLoan({
        customerId: req.user!.customerId,
        userEmail: req.user!.email,
        offerId,
        principalAmountUSD: parseFloat(principalAmountUSD),
        durationMonths: parseInt(durationMonths, 10),
        purpose,
        proceedWithCollateralArrangement: proceedWithCollateralArrangement === true,
      })
    );
    res.status(201).json({ loan, message: `Loan application ${loan.referenceNumber} submitted for review.` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/client/loans/:id/respond-info', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = await storage.runLocked(() =>
      storage.respondToLoanInfo(req.params.id, req.user!.customerId, req.body?.response || '')
    );
    res.json({ loan, message: 'Additional details submitted to underwriting.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/client/loans/:id/collateral', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { method, walletId, asset, network, txHash, proofNote } = req.body || {};
    const loan = await storage.runLocked(() =>
      storage.submitLoanCollateral({
        loanId: req.params.id,
        customerId: req.user!.customerId,
        method,
        walletId,
        asset,
        network,
        txHash,
        proofNote,
      })
    );
    res.json({
      loan,
      message: 'Collateral submission recorded and queued for administrator verification.',
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/client/loans/:id/repay', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { amountUSD, note } = req.body;
    const result = await storage.runLocked(() =>
      storage.repayLoan({
        loanId: req.params.id,
        customerId: req.user!.customerId,
        amountUSD: parseFloat(amountUSD),
        note,
      })
    );
    res.json({
      ...result,
      message: `Repayment of $${result.repayment.amountUSD.toLocaleString()} USD processed.`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Internal Transfers
apiApp.get('/api/client/transfers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ transfers: storage.getClientTransfers(req.user!.customerId) });
});

apiApp.get('/api/client/transfers/lookup', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const identifier = String(req.query.identifier || '');
    const recipient = storage.lookupTransferRecipient(identifier, req.user!.customerId);
    res.json({ recipient });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

apiApp.post('/api/client/transfers', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { recipientIdentifier, amountUSD, note, idempotencyKey } = req.body;
    const transfer = await storage.runLocked(() =>
      storage.executeInternalTransfer({
        senderCustomerId: req.user!.customerId,
        recipientIdentifier,
        amountUSD: parseFloat(amountUSD),
        note,
        idempotencyKey,
      })
    );
    res.status(201).json({
      transfer,
      message: `Transferred $${transfer.amountUSD.toLocaleString()} USD to ${transfer.recipientName} (${transfer.referenceNumber}).`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Mining Packages, Persistent State & Activity
apiApp.get('/api/client/mining/state', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const mining = await storage.runLocked(() => storage.getMiningState(req.user!.customerId));
    res.json({ mining });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});

apiApp.post('/api/client/mining/start', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const packageId = typeof req.body?.packageId === 'string' ? req.body.packageId : undefined;
    const mining = await storage.runLocked(() =>
      storage.startMining(req.user!.customerId, packageId)
    );
    res.json({ mining });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});

apiApp.post('/api/client/mining/sync', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const mining = await storage.runLocked(() => storage.syncMining(req.user!.customerId));
    res.json({ mining });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});

apiApp.post('/api/client/mining/stop', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const mining = await storage.runLocked(() => storage.stopMining(req.user!.customerId));
    res.json({ mining });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});

apiApp.get('/api/client/mining/packages', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ packages: storage.getMiningPackages(false) });
});

apiApp.get('/api/client/mining/logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ logs: storage.getClientMiningLogs(req.user!.customerId) });
});

apiApp.post('/api/client/mining/logs', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { packageId, packageName, durationSeconds, aethelEarned, hashRateTH, startedAt } = req.body;
    const log = await storage.runLocked(() =>
      storage.recordMiningActivity({
        customerId: req.user!.customerId,
        packageId,
        packageName,
        durationSeconds: Number(durationSeconds),
        aethelEarned: Number(aethelEarned),
        hashRateTH: Number(hashRateTH),
        startedAt,
      })
    );
    res.status(201).json({ log });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});

apiApp.get('/api/client/ledger', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ ledger: storage.getClientLedger(req.user!.customerId) });
});

apiApp.get('/api/client/referrals', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const summary = await storage.runLocked(() => storage.getClientReferrals(req.user!.customerId));
    res.json(summary);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to load referrals.' });
  }
});

apiApp.get('/api/client/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ notifications: storage.getNotifications(req.user!.customerId) });
});

apiApp.put('/api/client/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  await storage.runLocked(() => storage.markNotificationRead(req.params.id, req.user!.customerId));
  res.json({ success: true });
});

apiApp.put('/api/client/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  await storage.runLocked(() => storage.markAllNotificationsRead(req.user!.customerId));
  res.json({ success: true });
});

// Client Live Customer Support Chat
apiApp.get('/api/client/support/messages', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const markRead = req.query.markRead !== 'false';
  const result = markRead
    ? await storage.runLocked(() => storage.getClientSupportConversation(req.user!.customerId, true))
    : storage.getClientSupportConversation(req.user!.customerId, false);
  res.json(result);
});

apiApp.post('/api/client/support/messages', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { body, subject } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.sendClientSupportMessage(req.user!.customerId, body, subject)
    );
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to send support message.' });
  }
});

// --- ADMIN ROUTES ---

apiApp.get('/api/admin/overview', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  const data = await storage.runLocked(() => ({
    overview: storage.getAdminOverview(),
    settings: storage.getSettings(),
  }));
  res.json(data);
});

apiApp.get('/api/admin/clients', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  const clients = await storage.runLocked(() => storage.getAllClients());
  res.json({ clients });
});

apiApp.get('/api/admin/clients/:id/statement', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const statement = await storage.runLocked(() => storage.getClientStatement(req.params.id));
    res.json(statement);
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

apiApp.post('/api/admin/clients/:id/recovery-code', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const recovery = await storage.runLocked(() =>
      storage.issueAdminRecoveryCode(req.params.id, req.user!)
    );
    res.status(201).json(recovery);
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || 'Unable to issue recovery code.' });
  }
});

apiApp.put('/api/admin/clients/:id/status', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status } = req.body;
    const client = await storage.runLocked(() =>
      storage.updateClientStatus(req.params.id, status, req.user!)
    );
    res.json({ client });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.put('/api/admin/clients/:id/kyc', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { kycStatus } = req.body;
    const client = await storage.runLocked(() =>
      storage.updateKycStatus(req.params.id, kycStatus, req.user!)
    );
    res.json({ client });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.delete('/api/admin/clients/:id', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await storage.runLocked(() => storage.deleteClient(req.params.id, req.user!));
    res.json({ ...result, message: 'Client account permanently deleted.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to delete client account.' });
  }
});

apiApp.post('/api/admin/clients/:id/balance-adjust', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { amountUSD, description } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.adjustClientBalance({
        customerId: req.params.id,
        amountUSD: Number(amountUSD),
        description: String(description || ''),
        actor: req.user!,
      })
    );
    res.status(201).json({
      ...result,
      message: `Added $${Number(amountUSD).toLocaleString()} USD (${result.referenceNumber}).`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Balance adjustment failed.' });
  }
});

apiApp.post('/api/admin/clients/:id/mining-adjust', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { amountAethel, description, idempotencyKey } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.adjustClientMiningBalance({
        customerId: req.params.id,
        amountAethel: Number(amountAethel),
        description: String(description || ''),
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
        actor: req.user!,
      })
    );
    res.status(201).json({
      ...result,
      message: `Credited +${Number(amountAethel).toLocaleString(undefined, { maximumFractionDigits: 4 })} HSBC (${result.referenceNumber}).`,
    });
  } catch (err: any) {
    const status = err?.statusCode === 409 ? 409 : err?.statusCode === 403 ? 403 : 400;
    res.status(status).json({ error: err.message || 'Mining points adjustment failed.' });
  }
});

// Admin Live Customer Support Chat
apiApp.get('/api/admin/support/threads', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ threads: storage.getAdminSupportThreads() });
});

apiApp.get('/api/admin/support/threads/:customerId/messages', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const markRead = req.query.markRead !== 'false';
  const result = markRead
    ? await storage.runLocked(() => storage.getAdminSupportConversation(req.params.customerId, true))
    : storage.getAdminSupportConversation(req.params.customerId, false);
  res.json(result);
});

apiApp.post('/api/admin/support/threads/:customerId/read', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const thread = await storage.runLocked(() =>
    storage.markSupportThreadReadByAdmin(req.params.customerId)
  );
  res.json({ thread });
});

apiApp.post('/api/admin/support/threads/:customerId/messages', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { body } = req.body || {};
    const result = await storage.runLocked(() =>
      storage.sendAdminSupportReply(req.params.customerId, body, req.user!)
    );
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to dispatch support reply.' });
  }
});

apiApp.get('/api/admin/deposits', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ deposits: storage.getAllDeposits() });
});

apiApp.post('/api/admin/deposits/verify-blockchain', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const { txHash, currency } = req.body;
  const result = storage.verifyBlockchainTx(txHash, currency);
  res.json(result);
});

apiApp.post('/api/admin/deposits/:id/approve', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { notes } = req.body;
    const deposit = await storage.runLocked(() =>
      storage.approveDeposit(req.params.id, req.user!, notes)
    );
    res.json({ deposit, message: 'Deposit confirmed and credited to client ledger.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/admin/deposits/:id/reject', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { reason } = req.body;
    const deposit = await storage.runLocked(() =>
      storage.rejectDeposit(req.params.id, req.user!, reason || 'Failed verification')
    );
    res.json({ deposit, message: 'Deposit rejected.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/investment-plans', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ plans: storage.getInvestmentPlans(true) });
});

apiApp.post('/api/admin/investment-plans', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const plan = await storage.runLocked(() => storage.upsertInvestmentPlan(req.body, req.user!));
    res.json({ plan, message: 'Investment package saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/investments', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ investments: storage.getAllInvestments() });
});

apiApp.post('/api/admin/investments/accrue-batch', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const result = await storage.runLocked(() => storage.forceAccrualBatch(req.user!));
  res.json({
    result,
    message: `Accrual batch executed. Distributed $${result.totalDistributedUSD.toFixed(2)} USD across ${result.processedCount} active investments.`,
  });
});

apiApp.get('/api/admin/withdrawals', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ withdrawals: storage.getAllWithdrawals() });
});

apiApp.post('/api/admin/withdrawals/:id/approve', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const w = await storage.runLocked(() => storage.approveWithdrawal(req.params.id, req.user!));
    res.json({ withdrawal: w, message: 'Withdrawal approved for processing.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/admin/withdrawals/:id/complete', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { blockchainTxRef } = req.body;
    if (!blockchainTxRef) {
      res.status(400).json({ error: 'Settlement or transaction reference is required.' });
      return;
    }
    const w = await storage.runLocked(() =>
      storage.completeWithdrawal(req.params.id, blockchainTxRef, req.user!)
    );
    res.json({ withdrawal: w, message: 'Withdrawal marked completed.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/admin/withdrawals/:id/reject', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { reason } = req.body;
    const w = await storage.runLocked(() =>
      storage.rejectWithdrawal(req.params.id, reason || 'Compliance check rejection', req.user!)
    );
    res.json({ withdrawal: w, message: 'Withdrawal rejected and funds refunded to client ledger.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/loan-offers', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ offers: storage.getLoanOffers(true) });
});

apiApp.post('/api/admin/loan-offers', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const offer = await storage.runLocked(() => storage.upsertLoanOffer(req.body, req.user!));
    res.json({ offer, message: 'Loan offer saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/loans', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json(storage.getAllLoans());
});

apiApp.post('/api/admin/loans/:id/approve', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = await storage.runLocked(() => storage.approveLoan(req.params.id, req.user!));
    res.json({ loan, message: 'Loan approved for disbursement.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/admin/loans/:id/request-info', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = await storage.runLocked(() =>
      storage.requestLoanInfo(req.params.id, req.body?.question || 'Please provide income verification.', req.user!)
    );
    res.json({ loan, message: 'Additional information requested from client.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/admin/loans/:id/reject', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = await storage.runLocked(() =>
      storage.rejectLoan(req.params.id, req.body?.reason || 'Did not meet underwriting requirements.', req.user!)
    );
    res.json({ loan, message: 'Loan application rejected.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/admin/loans/:id/disburse', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = await storage.runLocked(() => storage.disburseLoan(req.params.id, req.user!));
    res.json({ loan, message: 'Loan principal disbursed to client available balance.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.post('/api/admin/loans/:id/collateral/verify', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const decision = req.body?.decision === 'REJECT' ? 'REJECT' : 'VERIFY';
    const loan = await storage.runLocked(() =>
      storage.verifyLoanCollateral(req.params.id, decision, req.body?.reason, req.user!)
    );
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

apiApp.post('/api/admin/loans/:id/collateral/release', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const loan = await storage.runLocked(() => storage.releaseLoanCollateral(req.params.id, req.user!));
    res.json({ loan, message: 'Loan collateral released to client.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/transfers', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ transfers: storage.getAllTransfers() });
});

apiApp.get('/api/admin/mining/packages', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ packages: storage.getMiningPackages(true) });
});

apiApp.post('/api/admin/mining/packages', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pkg = await storage.runLocked(() => storage.upsertMiningPackage(req.body, req.user!));
    res.json({ package: pkg, message: 'Mining package saved.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/mining/logs', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ logs: storage.getAllMiningLogs() });
});

apiApp.get('/api/admin/ledger', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ ledger: storage.getAllLedger() });
});

apiApp.post('/api/admin/notifications', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { customerId, title, message, type } = req.body;
    if (!title || !message) {
      res.status(400).json({ error: 'Title and message are required.' });
      return;
    }
    const count = await storage.runLocked(() =>
      storage.sendAdminNotification({ customerId: customerId || 'ALL', title, message, type }, req.user!)
    );
    res.json({ count, message: `Notification sent to ${count} client account(s).` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/wallets', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ wallets: storage.getAllWallets() });
});

apiApp.post('/api/admin/wallets', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const wallet = await storage.runLocked(() => storage.upsertWallet(req.body, req.user!));
    res.json({ wallet, message: 'Wallet saved successfully.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/settings', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ settings: storage.getSettings() });
});

apiApp.put('/api/admin/settings', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const settings = await storage.runLocked(() => storage.updateSettings(req.body, req.user!));
    res.json({ settings, message: 'Platform settings updated.' });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

apiApp.get('/api/admin/audit-logs', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ auditLogs: storage.getAuditLogs() });
});

apiApp.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

apiApp.use((err: any, req: Request, res: Response, next: NextFunction) => {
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
