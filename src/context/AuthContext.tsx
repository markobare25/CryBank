import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { User } from '../types/index.ts';
import {
  api,
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  isBackendUnavailableError,
} from '../lib/api.ts';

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
  adminLoginWithGoogle: () => Promise<User>;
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
  }) => Promise<User>;
  forgotPassword: (email: string) => Promise<string>;
  logout: () => Promise<void>;
  adminLogout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(false);
  const [isAdminLoading, setIsAdminLoading] = useState<boolean>(true);
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);

  const clearBlockedNotice = useCallback(() => {
    setBlockedNotice(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.getMe();
      if (res.user.status === 'SUSPENDED') {
        await api.logout();
        setUser(null);
        setBlockedNotice('Your account has been restricted by compliance oversight.');
        return;
      }
      setUser(res.user);
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        authStorage.clearToken();
        authStorage.clearMode();
        setUser(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubRevoked = onSessionRevoked((reason) => {
      setUser(null);
      setBlockedNotice(reason);
    });
    const unsubAdminRevoked = onAdminSessionRevoked(() => {
      setAdminUser(null);
      setIsAdminAuthenticated(false);
    });
    return () => {
      unsubRevoked();
      unsubAdminRevoked();
    };
  }, []);

  // Restore client and admin sessions via signed HttpOnly cookies on startup / reload
  useEffect(() => {
    let mounted = true;

    const restoreSessions = async () => {
      const isAdminPath =
        typeof window !== 'undefined' &&
        (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/'));

      const clientPromise = (async () => {
        try {
          const res = await api.getMe();
          if (!mounted) return;
          if (res.user.status === 'SUSPENDED') {
            await api.logout();
            if (mounted) {
              setUser(null);
              setBlockedNotice('Your account has been restricted by compliance oversight.');
            }
          } else {
            setUser(res.user);
          }
        } catch {
          if (mounted) {
            authStorage.clearToken();
            authStorage.clearMode();
            setUser(null);
          }
        } finally {
          if (mounted) setIsLoading(false);
        }
      })();

      const adminPromise = (async () => {
        if (!isAdminPath && !adminAuthStorage.getToken()) {
          if (mounted) setIsAdminLoading(false);
          return;
        }
        try {
          const redirectRes = await api.consumeAdminGoogleRedirect().catch(() => null);
          if (mounted && redirectRes?.user) {
            setAdminUser(redirectRes.user);
            setIsAdminAuthenticated(true);
            setIsAdminLoading(false);
            return;
          }
          const adminRes = await api.getAdminMe();
          if (mounted) {
            setAdminUser(adminRes.user);
            setIsAdminAuthenticated(true);
          }
        } catch {
          if (mounted) {
            adminAuthStorage.clearAll();
            setAdminUser(null);
            setIsAdminAuthenticated(false);
          }
        } finally {
          if (mounted) setIsAdminLoading(false);
        }
      })();

      await Promise.all([clientPromise, adminPromise]);
    };

    void restoreSessions();

    return () => {
      mounted = false;
    };
  }, []);

  // Periodic status oversight check while signed in
  useEffect(() => {
    if (!user) return;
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
  }, [user?.id]);

  const login = async (email: string, password: string): Promise<User> => {
    setBlockedNotice(null);
    const res = await api.login({ email, password });
    setUser(res.user);
    return res.user;
  };

  const adminLogin = async (email: string, password: string): Promise<User> => {
    const res = await api.adminLogin({ email, password });
    setAdminUser(res.user);
    setIsAdminAuthenticated(true);
    setIsAdminLoading(false);
    return res.user;
  };

  const setupSuperAdmin = async (email: string, password: string): Promise<User> => {
    const res = await api.setupSuperAdmin({ email, password });
    setAdminUser(res.user);
    setIsAdminAuthenticated(true);
    setIsAdminLoading(false);
    return res.user;
  };

  const changeAdminPassword = async (currentPassword: string, newPassword: string): Promise<void> => {
    await api.changeAdminPassword({ currentPassword, newPassword });
  };

  const adminLoginWithGoogle = async (): Promise<User> => {
    const res = await api.adminLoginWithGoogle();
    setAdminUser(res.user);
    setIsAdminAuthenticated(true);
    setIsAdminLoading(false);
    return res.user;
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
  }): Promise<User> => {
    setBlockedNotice(null);
    const res = await api.register(payload);
    setUser(res.user);
    return res.user;
  };

  const forgotPassword = async (email: string): Promise<string> => {
    const res = await api.forgotPassword(email);
    return res.message;
  };

  const logout = async () => {
    await api.logout();
    setUser(null);
  };

  const adminLogout = async () => {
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
        adminLoginWithGoogle,
        register,
        forgotPassword,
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
