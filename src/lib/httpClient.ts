export type AuthSessionMode = 'backend';

const LEGACY_LOCAL_AUTH_KEYS = [
  'hsbc_local_db_v2',
  'hsbc_local_db_v1',
  'aethelgard_local_db_v2',
  'aethelgard_local_db_v1',
  'aethelgard_auth_token',
  'aethelgard_auth_mode',
  'hsbc_admin_auth_token',
  'hsbc_admin_auth_mode',
  'isAdminAuthenticated',
];

const CLIENT_SESSION_HINT_KEY = 'hsbc_client_session_hint';
const ADMIN_SESSION_HINT_KEY = 'hsbc_admin_session_hint';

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

// Keep session tokens in JS memory only (persistent cross-reload auth uses signed HttpOnly cookies).
let clientTokenMemory: string | null = null;
let clientModeMemory: AuthSessionMode | null = null;
let adminTokenMemory: string | null = null;
let adminModeMemory: AuthSessionMode | null = null;
let adminAuthenticatedMemory = false;

function readHint(key: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeHint(key: string, active: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (active) {
      localStorage.setItem(key, '1');
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage restriction errors
  }
}

function purgeLegacyLocalAuthStorage(): void {
  if (typeof localStorage === 'undefined') return;
  for (const key of LEGACY_LOCAL_AUTH_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore storage restriction errors
    }
  }
}

purgeLegacyLocalAuthStorage();

export const authStorage = {
  getToken: () => clientTokenMemory,
  setToken: (token: string) => {
    clientTokenMemory = token;
  },
  clearToken: () => {
    clientTokenMemory = null;
  },
  getMode: (): AuthSessionMode | null => clientModeMemory,
  setMode: (mode: AuthSessionMode) => {
    clientModeMemory = mode;
    writeHint(CLIENT_SESSION_HINT_KEY, true);
  },
  clearMode: () => {
    clientModeMemory = null;
  },
  hasSessionHint: (): boolean => readHint(CLIENT_SESSION_HINT_KEY),
  setSessionHint: (active: boolean) => {
    writeHint(CLIENT_SESSION_HINT_KEY, active);
  },
  clearAll: () => {
    clientTokenMemory = null;
    clientModeMemory = null;
    writeHint(CLIENT_SESSION_HINT_KEY, false);
  },
};

export const adminAuthStorage = {
  getToken: () => adminTokenMemory,
  setToken: (token: string) => {
    adminTokenMemory = token;
  },
  clearToken: () => {
    adminTokenMemory = null;
  },
  getMode: (): AuthSessionMode | null => adminModeMemory,
  setMode: (mode: AuthSessionMode) => {
    adminModeMemory = mode;
    writeHint(ADMIN_SESSION_HINT_KEY, true);
  },
  clearMode: () => {
    adminModeMemory = null;
  },
  hasSessionHint: (): boolean => readHint(ADMIN_SESSION_HINT_KEY),
  setSessionHint: (active: boolean) => {
    writeHint(ADMIN_SESSION_HINT_KEY, active);
  },
  isAuthenticated: () => adminAuthenticatedMemory,
  setAuthenticated: (value: boolean) => {
    adminAuthenticatedMemory = value;
  },
  clearAll: () => {
    adminTokenMemory = null;
    adminModeMemory = null;
    adminAuthenticatedMemory = false;
    writeHint(ADMIN_SESSION_HINT_KEY, false);
  },
};

export function notifySessionRevoked(reason: string) {
  authStorage.clearAll();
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
  return (
    err instanceof BackendUnavailableError ||
    (err as { name?: string })?.name === 'BackendUnavailableError'
  );
}

const SILENT_401_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/user/sync',
  '/api/admin/auth/me',
  '/api/admin/auth/login',
  '/api/admin/auth/setup',
  '/api/admin/auth/refresh',
]);

const NO_REFRESH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/admin/auth/login',
  '/api/admin/auth/setup',
  '/api/admin/auth/refresh',
  '/api/admin/auth/logout',
]);

let clientRefreshInFlight: Promise<string | null> | null = null;
let adminRefreshInFlight: Promise<string | null> | null = null;

async function performSessionRefresh(isAdmin: boolean): Promise<string | null> {
  const path = isAdmin ? '/api/admin/auth/refresh' : '/api/auth/refresh';
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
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
      if (isAdmin) {
        notifyAdminSessionRevoked(
          data.error || 'This administrator account has been restricted by compliance oversight.'
        );
      } else {
        notifySessionRevoked(
          data.error || 'This account has been restricted by compliance oversight.'
        );
      }
      throw new Error(data.error || 'Account restricted.');
    }
    if (res.status >= 500 && !data?.error) {
      throw new BackendUnavailableError(res.status, 'server-error');
    }
    return null;
  }

  if (typeof data?.token === 'string' && data.token) {
    if (isAdmin) {
      adminAuthStorage.setMode('backend');
      adminAuthStorage.setToken(data.token);
      adminAuthStorage.setAuthenticated(true);
    } else {
      authStorage.setMode('backend');
      authStorage.setToken(data.token);
    }
    return data.token;
  }

  return null;
}

export async function refreshAuthSession(isAdmin = false): Promise<string | null> {
  if (isAdmin) {
    if (!adminRefreshInFlight) {
      adminRefreshInFlight = performSessionRefresh(true).finally(() => {
        adminRefreshInFlight = null;
      });
    }
    return adminRefreshInFlight;
  }

  if (!clientRefreshInFlight) {
    clientRefreshInFlight = performSessionRefresh(false).finally(() => {
      clientRefreshInFlight = null;
    });
  }
  return clientRefreshInFlight;
}

export async function serverFetch<T>(
  path: string,
  init: RequestInit & { useAdminAuth?: boolean; _retriedAfterRefresh?: boolean } = {}
): Promise<T> {
  const { useAdminAuth, _retriedAfterRefresh, ...fetchInit } = init;
  const isAdminRequest = Boolean(useAdminAuth) || path.startsWith('/api/admin/');
  const skipAuth = path.startsWith('/api/public/');
  const token = skipAuth
    ? null
    : isAdminRequest
    ? adminAuthStorage.getToken()
    : authStorage.getToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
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
    const cleanPath = path.split('?')[0];

    if (res.status === 403 && data?.code === 'ACCOUNT_BLOCKED') {
      if (isAdminRequest) {
        notifyAdminSessionRevoked(
          data.error || 'This administrator account has been restricted by compliance oversight.'
        );
      } else {
        notifySessionRevoked(data.error || 'This account has been restricted by compliance oversight.');
      }
    } else if (res.status === 401) {
      const hasKnownSession = Boolean(token) || (isAdminRequest ? adminAuthStorage.hasSessionHint() : authStorage.hasSessionHint());
      if (!skipAuth && !_retriedAfterRefresh && !NO_REFRESH_PATHS.has(cleanPath) && hasKnownSession) {
        const refreshedToken = await refreshAuthSession(isAdminRequest);
        if (refreshedToken) {
          return serverFetch<T>(path, {
            ...init,
            _retriedAfterRefresh: true,
          });
        }
      }

      if (!SILENT_401_PATHS.has(cleanPath)) {
        if (isAdminRequest) {
          notifyAdminSessionRevoked(data.error || 'Your administrator session has expired. Please log in again.');
        } else {
          notifySessionRevoked(data.error || 'Your session has expired. Please sign in again.');
        }
      }
    }

    if ((res.status === 404 || res.status === 405) && !data?.error) {
      throw new BackendUnavailableError(res.status, 'not-deployed');
    }
    if (!data?.error && res.status >= 500) {
      throw new BackendUnavailableError(res.status, 'server-error');
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data as T;
}
