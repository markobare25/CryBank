import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from '../types/index.ts';
import { auth, authPersistenceReady } from '../lib/firebase.ts';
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
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(() =>
    adminAuthStorage.isAuthenticated()
  );
  const [isAdminLoading, setIsAdminLoading] = useState<boolean>(true);
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);

  const clearBlockedNotice = useCallback(() => {
    setBlockedNotice(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const mode = authStorage.getMode();
    const hasServerSession = mode === 'server' && Boolean(authStorage.getToken());
    const hasLocalSession = mode === 'local' && Boolean(authStorage.getToken());
    const hasFirebaseSession = mode === 'firebase' && Boolean(auth.currentUser);
    if (!hasServerSession && !hasLocalSession && !hasFirebaseSession) {
      setUser(null);
      setIsLoading(false);
      return;
    }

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
      console.error('Failed to refresh user profile:', err);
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

  // Restore client and admin sessions directly from the shared server backend on mount
  useEffect(() => {
    let mounted = true;

    const adminMode = adminAuthStorage.getMode();
    const adminToken = adminAuthStorage.getToken();
    if ((adminMode === 'server' || adminMode === 'local') && adminToken) {
      api
        .getAdminMe()
        .then((res) => {
          if (!mounted) return;
          adminAuthStorage.setAuthenticated(true);
          setAdminUser(res.user);
          setIsAdminAuthenticated(true);
        })
        .catch((err) => {
          if (!mounted) return;
          if (!isBackendUnavailableError(err)) {
            adminAuthStorage.clearAll();
            setAdminUser(null);
            setIsAdminAuthenticated(false);
          }
        })
        .finally(() => {
          if (mounted) setIsAdminLoading(false);
        });
    } else if (adminMode !== 'firebase') {
      adminAuthStorage.clearAll();
      setAdminUser(null);
      setIsAdminAuthenticated(false);
      setIsAdminLoading(false);
    }

    const clientMode = authStorage.getMode();
    const clientToken = authStorage.getToken();
    if ((clientMode === 'server' || clientMode === 'local') && clientToken) {
      api
        .getMe()
        .then(async (res) => {
          if (!mounted) return;
          const activeMode = authStorage.getMode();
          if ((activeMode !== 'server' && activeMode !== 'local') || !authStorage.getToken()) return;
          if (res.user.status === 'SUSPENDED') {
            await api.logout();
            if (mounted) {
              setUser(null);
              setBlockedNotice('Your account has been restricted by compliance oversight.');
            }
          } else {
            setUser(res.user);
          }
        })
        .catch((err) => {
          if (!mounted) return;
          if (!isBackendUnavailableError(err)) {
            authStorage.clearToken();
            authStorage.clearMode();
            setUser(null);
          }
        })
        .finally(() => {
          if (mounted) setIsLoading(false);
        });
    } else if (clientMode !== 'firebase') {
      authStorage.clearToken();
      authStorage.clearMode();
      setUser(null);
      setIsLoading(false);
    }

    // Only sync Firebase Auth if an explicit Firebase session exists
    let unsubscribe: (() => void) | undefined;
    if (clientMode === 'firebase' || adminMode === 'firebase') {
      authPersistenceReady.finally(() => {
        if (!mounted) return;
        unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
          if (!mounted) return;

          if (!fbUser) {
            if (adminAuthStorage.getMode() === 'firebase') {
              adminAuthStorage.clearAll();
              setAdminUser(null);
              setIsAdminAuthenticated(false);
              setIsAdminLoading(false);
            }
            if (authStorage.getMode() === 'firebase') {
              authStorage.clearToken();
              authStorage.clearMode();
              setUser(null);
              setIsLoading(false);
            }
            return;
          }

          if (adminAuthStorage.getMode() === 'firebase') {
            try {
              const adminRes = await api.getAdminMe();
              if (mounted && auth.currentUser?.uid === fbUser.uid) {
                setAdminUser(adminRes.user);
                setIsAdminAuthenticated(true);
              }
            } catch {
              if (mounted && adminAuthStorage.getMode() === 'firebase') {
                adminAuthStorage.clearAll();
                setAdminUser(null);
                setIsAdminAuthenticated(false);
              }
            } finally {
              if (mounted) setIsAdminLoading(false);
            }
          }

          if (authStorage.getMode() === 'firebase') {
            try {
              const token = await fbUser.getIdToken();
              if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;
              authStorage.setToken(token);
              const res = await api.getMe();
              if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;
              if (res.user.status === 'SUSPENDED') {
                await api.logout();
                if (mounted) {
                  setUser(null);
                  setBlockedNotice('Your account has been restricted by compliance oversight.');
                }
              } else {
                setUser(res.user);
              }
            } catch (err) {
              console.error('Auth state sync error:', err);
              if (mounted && !auth.currentUser) {
                setUser(null);
              }
            } finally {
              if (mounted) setIsLoading(false);
            }
          }
        });
      });
    }

    return () => {
      mounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Real-time enforcement: immediately log out blocked or deleted accounts
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const handleRevoked = async (reason: string) => {
      if (cancelled) return;
      await api.logout().catch(() => {});
      if (!cancelled) {
        setUser(null);
        setBlockedNotice(reason);
      }
    };

    if (auth.currentUser && authStorage.getMode() === 'firebase') {
      const unsubStatus = api.subscribeUserStatus(user.id, (reason) => {
        void handleRevoked(reason);
      });
      return () => {
        cancelled = true;
        unsubStatus();
      };
    }

    const checkSession = () => {
      if (cancelled) return;
      api
        .getMe()
        .then((res) => {
          if (!cancelled && res.user.status === 'SUSPENDED') {
            void handleRevoked('Your account has been restricted by compliance oversight.');
          }
        })
        .catch(() => {
          // 403 ACCOUNT_BLOCKED / 401 handled via onSessionRevoked
        });
    };

    const interval = setInterval(checkSession, 6000);
    const onFocus = () => checkSession();
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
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
