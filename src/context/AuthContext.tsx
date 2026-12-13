import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from '../types/index.ts';
import { auth, authPersistenceReady } from '../lib/firebase.ts';
import { waitForRegistrationLock } from '../lib/firebaseAuthProfile.ts';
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
    await authPersistenceReady;
    const fbUser = auth.currentUser;
    if (!fbUser) {
      authStorage.clearToken();
      authStorage.clearMode();
      setUser(null);
      setIsLoading(false);
      return;
    }

    await waitForRegistrationLock(fbUser.email, fbUser.uid);
    if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) {
      authStorage.clearToken();
      authStorage.clearMode();
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const token = await fbUser.getIdToken();
      authStorage.setMode('firebase');
      authStorage.setToken(token);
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

  // Single centralized Firebase Auth listener restoring client and admin sessions
  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;

    authPersistenceReady
      .then(() => api.consumeAdminGoogleRedirect().catch(() => null))
      .then((redirectAdminRes) => {
        if (!mounted) return;
        if (redirectAdminRes?.user) {
          setAdminUser(redirectAdminRes.user);
          setIsAdminAuthenticated(true);
          setIsAdminLoading(false);
        }
      })
      .finally(() => {
        if (!mounted) return;
        unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
          if (!mounted) return;

          if (!fbUser) {
            adminAuthStorage.clearAll();
            setAdminUser(null);
            setIsAdminAuthenticated(false);
            setIsAdminLoading(false);

            authStorage.clearToken();
            authStorage.clearMode();
            setUser(null);
            setIsLoading(false);
            return;
          }

          await waitForRegistrationLock(fbUser.email, fbUser.uid);
          if (!mounted || auth.currentUser?.uid !== fbUser.uid) {
            if (mounted && !auth.currentUser) {
              adminAuthStorage.clearAll();
              setAdminUser(null);
              setIsAdminAuthenticated(false);
              setIsAdminLoading(false);
              authStorage.clearToken();
              authStorage.clearMode();
              setUser(null);
              setIsLoading(false);
            }
            return;
          }

          const activeAdminMode = adminAuthStorage.getMode();
          if (activeAdminMode === 'firebase') {
            try {
              const adminRes = await api.getAdminMe();
              if (mounted && auth.currentUser?.uid === fbUser.uid) {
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
          } else {
            setAdminUser(null);
            setIsAdminAuthenticated(false);
            setIsAdminLoading(false);
          }

          const activeClientMode = authStorage.getMode();
          if (activeClientMode === 'firebase' || activeAdminMode !== 'firebase') {
            try {
              const token = await fbUser.getIdToken();
              if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;
              authStorage.setMode('firebase');
              authStorage.setToken(token);
              let res;
              try {
                res = await api.getMe();
              } catch (firstErr) {
                if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;
                await new Promise((resolve) => setTimeout(resolve, 450));
                if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;
                try {
                  res = await api.getMe();
                } catch {
                  if (auth.currentUser?.uid === fbUser.uid) {
                    setUser((prev) =>
                      prev || {
                        id: fbUser.uid,
                        customerId: `CLT-${fbUser.uid.slice(0, 6).toUpperCase()}`,
                        fullName: fbUser.displayName || 'Client Account',
                        email: (fbUser.email || '').toLowerCase(),
                        phone: fbUser.phoneNumber || '',
                        country: 'United Kingdom',
                        role: 'CLIENT',
                        kycStatus: 'UNVERIFIED',
                        isVerified: false,
                        status: 'ACTIVE',
                        twoFactorEnabled: false,
                        createdAt: new Date().toISOString(),
                      }
                    );
                  }
                  throw firstErr;
                }
              }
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
                authStorage.clearToken();
                authStorage.clearMode();
                setUser(null);
              }
            } finally {
              if (mounted) setIsLoading(false);
            }
          } else {
            setUser(null);
            setIsLoading(false);
          }
        });
      });

    return () => {
      mounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Real-time Firestore enforcement: immediately log out blocked or deleted accounts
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

    if (auth.currentUser) {
      const unsubStatus = api.subscribeUserStatus(user.id, (reason) => {
        void handleRevoked(reason);
      });
      return () => {
        cancelled = true;
        unsubStatus();
      };
    }

    return () => {
      cancelled = true;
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
