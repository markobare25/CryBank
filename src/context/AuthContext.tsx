import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { User } from '../types/index.ts';
import {
  api,
  authStorage,
  adminAuthStorage,
  onSessionRevoked,
  onAdminSessionRevoked,
  setSyncedUserSnapshot,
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
    } catch {
      authStorage.clearToken();
      authStorage.clearMode();
      setSyncedUserSnapshot(null);
      setUser(null);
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

  useEffect(() => {
    let mounted = true;

    const bootstrapSession = async () => {
      try {
        const [clientResult, adminResult] = await Promise.allSettled([
          api.getMe(),
          api.getAdminMe(),
        ]);

        if (!mounted) return;

        if (clientResult.status === 'fulfilled' && clientResult.value.user) {
          const clientUser = clientResult.value.user;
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
        } else {
          authStorage.clearToken();
          authStorage.clearMode();
          setUser(null);
        }

        if (
          adminResult.status === 'fulfilled' &&
          adminResult.value.user &&
          adminResult.value.user.role === 'ADMIN'
        ) {
          adminAuthStorage.setMode('backend');
          adminAuthStorage.setAuthenticated(true);
          setAdminUser(adminResult.value.user);
          setIsAdminAuthenticated(true);
        } else {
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
    setUser(null);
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
