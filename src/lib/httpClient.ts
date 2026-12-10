export type AuthSessionMode = 'firebase' | 'server' | 'local';

const TOKEN_KEY = 'aethelgard_auth_token';
const AUTH_MODE_KEY = 'aethelgard_auth_mode';
const ADMIN_TOKEN_KEY = 'hsbc_admin_auth_token';
const ADMIN_MODE_KEY = 'hsbc_admin_auth_mode';
const ADMIN_AUTH_FLAG_KEY = 'isAdminAuthenticated';

type SessionRevokedListener = (reason: string) => void;
const sessionRevokedListeners = new Set<SessionRevokedListener>();
const adminSessionRevokedListeners = new Set<SessionRevokedListener>();

export const onSessionRevoked = (listener: SessionRevokedListener) => {
  sessionRevokedListeners.add(listener);
  return () => {
    sessionRevokedListeners.delete(listener);
  };
};

export const onAdminSessionRevoked = (listener: SessionRevokedListener) => {
  adminSessionRevokedListeners.add(listener);
  return () => {
    adminSessionRevokedListeners.delete(listener);
  };
};

const memoryAuthStorage: Record<string, string> = {};

function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : memoryAuthStorage[key] || null;
  } catch {
    return memoryAuthStorage[key] || null;
  }
}

function safeStorageSet(key: string, value: string): void {
  memoryAuthStorage[key] = value;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage restriction errors
  }
}

function safeStorageRemove(key: string): void {
  delete memoryAuthStorage[key];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage restriction errors
  }
}

export const authStorage = {
  getToken: () => safeStorageGet(TOKEN_KEY),
  setToken: (token: string) => safeStorageSet(TOKEN_KEY, token),
  clearToken: () => safeStorageRemove(TOKEN_KEY),
  getMode: () => safeStorageGet(AUTH_MODE_KEY) as AuthSessionMode | null,
  setMode: (mode: AuthSessionMode) => safeStorageSet(AUTH_MODE_KEY, mode),
  clearMode: () => safeStorageRemove(AUTH_MODE_KEY),
};

export const adminAuthStorage = {
  getToken: () => safeStorageGet(ADMIN_TOKEN_KEY),
  setToken: (token: string) => safeStorageSet(ADMIN_TOKEN_KEY, token),
  clearToken: () => safeStorageRemove(ADMIN_TOKEN_KEY),
  getMode: () => safeStorageGet(ADMIN_MODE_KEY) as AuthSessionMode | null,
  setMode: (mode: AuthSessionMode) => safeStorageSet(ADMIN_MODE_KEY, mode),
  clearMode: () => safeStorageRemove(ADMIN_MODE_KEY),
  isAuthenticated: () =>
    safeStorageGet(ADMIN_AUTH_FLAG_KEY) === 'true' &&
    Boolean(safeStorageGet(ADMIN_TOKEN_KEY)),
  setAuthenticated: (value: boolean) => {
    if (value) safeStorageSet(ADMIN_AUTH_FLAG_KEY, 'true');
    else safeStorageRemove(ADMIN_AUTH_FLAG_KEY);
  },
  clearAll: () => {
    safeStorageRemove(ADMIN_TOKEN_KEY);
    safeStorageRemove(ADMIN_MODE_KEY);
    safeStorageRemove(ADMIN_AUTH_FLAG_KEY);
  },
};

export function notifySessionRevoked(reason: string) {
  authStorage.clearToken();
  authStorage.clearMode();
  sessionRevokedListeners.forEach((fn) => {
    try {
      fn(reason);
    } catch {
      // ignore listener error
    }
  });
}

export function notifyAdminSessionRevoked(reason: string) {
  adminAuthStorage.clearAll();
  adminSessionRevokedListeners.forEach((fn) => {
    try {
      fn(reason);
    } catch {
      // ignore listener error
    }
  });
}

export type BackendUnavailableReason = 'network' | 'not-deployed' | 'server-error';

export class BackendUnavailableError extends Error {
  public readonly reason: BackendUnavailableReason;

  constructor(status?: number, reason: BackendUnavailableReason = 'network') {
    super(status ? `Backend unavailable (${status})` : 'Backend unavailable');
    this.name = 'BackendUnavailableError';
    this.reason = reason;
  }
}

export function isBackendUnavailableError(err: unknown): err is BackendUnavailableError {
  return err instanceof BackendUnavailableError || (err as { name?: string })?.name === 'BackendUnavailableError';
}

export const isServerSession = () =>
  authStorage.getMode() === 'server' && Boolean(authStorage.getToken());

export const isLocalSession = () =>
  authStorage.getMode() === 'local' && Boolean(authStorage.getToken());

export const isAdminServerSession = () =>
  adminAuthStorage.getMode() === 'server' && Boolean(adminAuthStorage.getToken());

export const isAdminLocalSession = () =>
  adminAuthStorage.getMode() === 'local' && Boolean(adminAuthStorage.getToken());

const UNAUTHENTICATED_API_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/admin/auth/login',
  '/api/admin/auth/logout',
  '/api/admin/auth/setup',
  '/api/admin/auth/status',
]);

export async function serverFetch<T>(
  path: string,
  init: RequestInit & { useAdminAuth?: boolean } = {}
): Promise<T> {
  const { useAdminAuth, ...fetchInit } = init;
  const isAdminRequest = Boolean(useAdminAuth) || path.startsWith('/api/admin/');
  const skipAuth = UNAUTHENTICATED_API_PATHS.has(path) || path.startsWith('/api/public/');
  const token = skipAuth
    ? null
    : isAdminRequest
    ? adminAuthStorage.getToken()
    : authStorage.getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((fetchInit.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin', ...fetchInit, headers });
  } catch {
    throw new BackendUnavailableError(undefined, 'network');
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (!isJson) {
    if (res.ok || res.status === 404 || res.status === 405) {
      throw new BackendUnavailableError(res.status, 'not-deployed');
    }
    if (res.status >= 500) {
      throw new BackendUnavailableError(res.status, 'server-error');
    }
  }

  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    if (res.status === 403 && data?.code === 'ACCOUNT_BLOCKED') {
      if (isAdminRequest) {
        notifyAdminSessionRevoked(
          data.error || 'This administrator account has been restricted by compliance oversight.'
        );
      } else {
        notifySessionRevoked(data.error || 'This account has been restricted by compliance oversight.');
      }
    } else if (
      res.status === 401 &&
      path !== '/api/auth/login' &&
      path !== '/api/admin/auth/login' &&
      path !== '/api/admin/auth/setup' &&
      path !== '/api/admin/auth/change-password'
    ) {
      if (isAdminRequest && isAdminServerSession()) {
        notifyAdminSessionRevoked(data.error || 'Your administrator session has expired. Please log in again.');
      } else if (!isAdminRequest && isServerSession()) {
        notifySessionRevoked(data.error || 'Your session has expired. Please sign in again.');
      }
    }

    if ((res.status === 404 || res.status === 405) && (!data?.error || UNAUTHENTICATED_API_PATHS.has(path))) {
      throw new BackendUnavailableError(res.status, 'not-deployed');
    }
    if (!data?.error && res.status >= 500) {
      throw new BackendUnavailableError(res.status, 'server-error');
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data as T;
}
