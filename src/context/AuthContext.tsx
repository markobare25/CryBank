import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { User } from '../types/index.ts';
import {
  api,
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  setSyncedUserSnapshot,
  isBackendUnavailableError,
} from '../lib/api.ts';

export interface RegisterOutcome {
  user: User | null;
  requiresEmailConfirmation?: boolean;
  message: string;
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  adminUser: User | null;
  isAdminAuthenticated: boolean;
  isAdminLoading: boolean;
  blockedNotice: string | null;
  clearBlockedNotice: () => void;
  login: (email: string, password: string) => Promise<User>;
  adminLogin: (email: string, password: string) => Promise<User>;
  setupSuperAdmin: (email: string, password: string) => Promise<User>;
  changeAdminPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  register: (payload: {
    fullName: string;
    email: string;
    phone?: string;
    phoneDialCode?: string;
    country?: string;
    password: string;
    confirmPassword?: string;
    referralCode?: string;
    termsAccepted?: boolean;
    privacyAccepted?: boolean;
  }) => Promise<RegisterOutcome>;
  forgotPassword: (email: string) => Promise<string>;
  resetPassword: (payload: {
    email: string;
    code: string;
    newPassword: string;
    confirmPassword?: string;
  }) => Promise<string>;
  logout: () => Promise<void>;
  adminLogout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;
const VISIBILITY_REFRESH_MIN_GAP_MS = 5 * 60 * 1000;

const waitMs = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

async function retryOnUnavailable<T>(
  fn: () => Promise<T>,
  shouldRetry: () => boolean,
  delaysMs: number[] = [500, 1200]
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isBackendUnavailableError(err) || !shouldRetry()) {
      throw err;
    }
    let lastError: unknown = err;
    for (const delay of delaysMs) {
      await waitMs(delay);
      try {
        return await fn();
      } catch (nextErr) {
        lastError = nextErr;
        if (!isBackendUnavailableError(nextErr)) {
          throw nextErr;
        }
      }
    }
    throw lastError;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(false);
  const [isAdminLoading, setIsAdminLoading] = useState<boolean>(true);
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);

  const pendingClientRehydrateRef = useRef<boolean>(false);
  const pendingAdminRehydrateRef = useRef<boolean>(false);
  const lastClientKeepAliveRef = useRef<number>(0);
  const lastAdminKeepAliveRef = useRef<number>(0);

  const clearBlockedNotice = useCallback(() => {
    setBlockedNotice(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.getMe();
      pendingClientRehydrateRef.current = false;
      lastClientKeepAliveRef.current = Date.now();
      if (res.user.status === 'SUSPENDED') {
        await api.logout();
        setUser(null);
        setBlockedNotice('Your account has been restricted by compliance oversight.');
        return;
      }
      setUser(res.user);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        // Keep current user session intact across temporary offline/restart windows
        if (authStorage.hasSessionHint()) {
          pendingClientRehydrateRef.current = true;
        }
        return;
      }
      pendingClientRehydrateRef.current = false;
      authStorage.clearAll();
      setSyncedUserSnapshot(null);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshAdminSessionState = useCallback(async () => {
    try {
      const res = await api.getAdminMe();
      pendingAdminRehydrateRef.current = false;
      lastAdminKeepAliveRef.current = Date.now();
      if (res.user && res.user.role === 'ADMIN') {
        adminAuthStorage.setMode('backend');
        adminAuthStorage.setAuthenticated(true);
        setAdminUser(res.user);
        setIsAdminAuthenticated(true);
      } else {
        adminAuthStorage.clearAll();
        setAdminUser(null);
        setIsAdminAuthenticated(false);
      }
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        if (adminAuthStorage.hasSessionHint()) {
          pendingAdminRehydrateRef.current = true;
        }
        return;
      }
      pendingAdminRehydrateRef.current = false;
      adminAuthStorage.clearAll();
      setAdminUser(null);
      setIsAdminAuthenticated(false);
    } finally {
      setIsAdminLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubRevoked = onSessionRevoked((reason) => {
      pendingClientRehydrateRef.current = false;
      setSyncedUserSnapshot(null);
      setUser(null);
      setBlockedNotice(reason);
    });
    const unsubAdminRevoked = onAdminSessionRevoked(() => {
      pendingAdminRehydrateRef.current = false;
      setAdminUser(null);
      setIsAdminAuthenticated(false);
    });
    return () => {
      unsubRevoked();
      unsubAdminRevoked();
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    const bootstrapSession = async () => {
      try {
        const [clientResult, adminResult] = await Promise.allSettled([
          retryOnUnavailable(() => api.getMe(), () => authStorage.hasSessionHint()),
          retryOnUnavailable(() => api.getAdminMe(), () => adminAuthStorage.hasSessionHint()),
        ]);

        if (!mounted) return;

        if (clientResult.status === 'fulfilled' && clientResult.value.user) {
          const clientUser = clientResult.value.user;
          pendingClientRehydrateRef.current = false;
          lastClientKeepAliveRef.current = Date.now();
          if (clientUser.status === 'SUSPENDED') {
            await api.logout().catch(() => {});
            if (mounted) {
              setUser(null);
              setBlockedNotice('Your account has been restricted by compliance oversight.');
            }
          } else {
            authStorage.setMode('backend');
            setSyncedUserSnapshot(clientUser);
            setUser(clientUser);
          }
        } else if (
          clientResult.status === 'rejected' &&
          isBackendUnavailableError(clientResult.reason) &&
          authStorage.hasSessionHint()
        ) {
          pendingClientRehydrateRef.current = true;
        } else {
          pendingClientRehydrateRef.current = false;
          authStorage.clearAll();
          setSyncedUserSnapshot(null);
          setUser(null);
        }

        if (
          adminResult.status === 'fulfilled' &&
          adminResult.value.user &&
          adminResult.value.user.role === 'ADMIN'
        ) {
          pendingAdminRehydrateRef.current = false;
          lastAdminKeepAliveRef.current = Date.now();
          adminAuthStorage.setMode('backend');
          adminAuthStorage.setAuthenticated(true);
          setAdminUser(adminResult.value.user);
          setIsAdminAuthenticated(true);
        } else if (
          adminResult.status === 'rejected' &&
          isBackendUnavailableError(adminResult.reason) &&
          adminAuthStorage.hasSessionHint()
        ) {
          pendingAdminRehydrateRef.current = true;
        } else {
          pendingAdminRehydrateRef.current = false;
          adminAuthStorage.clearAll();
          setAdminUser(null);
          setIsAdminAuthenticated(false);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
          setIsAdminLoading(false);
        }
      }
    };

    void bootstrapSession();

    return () => {
      mounted = false;
    };
  }, []);

  // Keep persistent client and admin sessions alive across long browser/device sessions,
  // tab backgrounding, and transient network/server restarts without auto-logging out.
  useEffect(() => {
    const hasClientSession = Boolean(user) || authStorage.hasSessionHint();
    const hasAdminSession = Boolean(isAdminAuthenticated) || adminAuthStorage.hasSessionHint();
    if (!hasClientSession && !hasAdminSession) return;

    const runClientKeepAlive = async (forceRehydrate = false) => {
      if (pendingClientRehydrateRef.current || forceRehydrate) {
        if (!user && authStorage.hasSessionHint()) {
          await refreshUser();
          return;
        }
      }
      if (user) {
        lastClientKeepAliveRef.current = Date.now();
        await api.refreshSession().catch(() => null);
      }
    };

    const runAdminKeepAlive = async (forceRehydrate = false) => {
      if (pendingAdminRehydrateRef.current || forceRehydrate) {
        if (!isAdminAuthenticated && adminAuthStorage.hasSessionHint()) {
          await refreshAdminSessionState();
          return;
        }
      }
      if (isAdminAuthenticated) {
        lastAdminKeepAliveRef.current = Date.now();
        await api.refreshAdminSession().catch(() => null);
      }
    };

    const handleOnline = () => {
      if (hasClientSession) void runClientKeepAlive(true);
      if (hasAdminSession) void runAdminKeepAlive(true);
    };

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (
        hasClientSession &&
        (pendingClientRehydrateRef.current ||
          now - lastClientKeepAliveRef.current >= VISIBILITY_REFRESH_MIN_GAP_MS)
      ) {
        void runClientKeepAlive();
      }
      if (
        hasAdminSession &&
        (pendingAdminRehydrateRef.current ||
          now - lastAdminKeepAliveRef.current >= VISIBILITY_REFRESH_MIN_GAP_MS)
      ) {
        void runAdminKeepAlive();
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        if (hasClientSession) void runClientKeepAlive();
        if (hasAdminSession) void runAdminKeepAlive();
      }
    }, REFRESH_INTERVAL_MS);

    const rehydrateId =
      pendingClientRehydrateRef.current || pendingAdminRehydrateRef.current
        ? window.setInterval(() => {
            if (document.visibilityState !== 'visible') return;
            if (pendingClientRehydrateRef.current) void runClientKeepAlive(true);
            if (pendingAdminRehydrateRef.current) void runAdminKeepAlive(true);
          }, 5000)
        : undefined;

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      if (rehydrateId !== undefined) window.clearInterval(rehydrateId);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user, isAdminAuthenticated, isLoading, isAdminLoading, refreshUser, refreshAdminSessionState]);

  useEffect(() => {
    if (!user || user.role === 'ADMIN') return;
    let cancelled = false;

    const unsubStatus = api.subscribeUserStatus(user.id, async (reason) => {
      if (cancelled) return;
      await api.logout().catch(() => {});
      if (!cancelled) {
        setUser(null);
        setBlockedNotice(reason);
      }
    });

    return () => {
      cancelled = true;
      unsubStatus();
    };
  }, [user?.id, user?.role]);

  const login = async (email: string, password: string): Promise<User> => {
    setBlockedNotice(null);
    const res = await api.login({ email, password });
    pendingClientRehydrateRef.current = false;
    lastClientKeepAliveRef.current = Date.now();
    setUser(res.user);
    setAdminUser(null);
    setIsAdminAuthenticated(false);
    return res.user;
  };

  const adminLogin = async (email: string, password: string): Promise<User> => {
    const res = await api.adminLogin({ email, password });
    if (res.user.role !== 'ADMIN') {
      adminAuthStorage.clearAll();
      throw new Error('Administrator clearance required.');
    }
    pendingAdminRehydrateRef.current = false;
    lastAdminKeepAliveRef.current = Date.now();
    setUser(null);
    setAdminUser(res.user);
    setIsAdminAuthenticated(true);
    setIsAdminLoading(false);
    return res.user;
  };

  const setupSuperAdmin = async (email: string, password: string): Promise<User> => {
    const res = await api.setupSuperAdmin({ email, password });
    pendingAdminRehydrateRef.current = false;
    lastAdminKeepAliveRef.current = Date.now();
    setAdminUser(res.user);
    setIsAdminAuthenticated(true);
    setIsAdminLoading(false);
    return res.user;
  };

  const changeAdminPassword = async (currentPassword: string, newPassword: string): Promise<void> => {
    await api.changeAdminPassword({ currentPassword, newPassword });
  };

  const register = async (payload: {
    fullName: string;
    email: string;
    phone?: string;
    phoneDialCode?: string;
    country?: string;
    password: string;
    confirmPassword?: string;
    referralCode?: string;
    termsAccepted?: boolean;
    privacyAccepted?: boolean;
  }): Promise<RegisterOutcome> => {
    setBlockedNotice(null);
    const res = await api.register(payload);
    if (res.user) {
      pendingClientRehydrateRef.current = false;
      lastClientKeepAliveRef.current = Date.now();
      setUser(res.user);
    }
    return {
      user: res.user,
      message: res.message,
    };
  };

  const forgotPassword = async (email: string): Promise<string> => {
    const res = await api.forgotPassword(email);
    return res.message;
  };

  const resetPassword = async (payload: {
    email: string;
    code: string;
    newPassword: string;
    confirmPassword?: string;
  }): Promise<string> => {
    const res = await api.resetPassword(payload);
    return res.message;
  };

  const logout = async () => {
    pendingClientRehydrateRef.current = false;
    await api.logout();
    setUser(null);
  };

  const adminLogout = async () => {
    pendingAdminRehydrateRef.current = false;
    await api.adminLogout();
    setAdminUser(null);
    setIsAdminAuthenticated(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        adminUser,
        isAdminAuthenticated,
        isAdminLoading,
        blockedNotice,
        clearBlockedNotice,
        login,
        adminLogin,
        setupSuperAdmin,
        changeAdminPassword,
        register,
        forgotPassword,
        resetPassword,
        logout,
        adminLogout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};
