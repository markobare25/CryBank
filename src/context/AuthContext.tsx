import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from '../types/index.ts';
import { auth } from '../lib/firebase.ts';
import {
  fetchUserProfile,
  isFirebaseUserAdmin,
  ensureAdminSeededData,
} from '../lib/authService.ts';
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
  adminLoginWithGoogle: () => Promise<User>;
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
      if (!auth.currentUser) {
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

  useEffect(() => {
    let mounted = true;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!mounted) return;

      if (!fbUser) {
        authStorage.clearToken();
        authStorage.clearMode();
        adminAuthStorage.clearAll();
        setSyncedUserSnapshot(null);
        setUser(null);
        setAdminUser(null);
        setIsAdminAuthenticated(false);
        setIsLoading(false);
        setIsAdminLoading(false);
        return;
      }

      try {
        const isAdmin = await isFirebaseUserAdmin(fbUser);
        if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;

        if (isAdmin) {
          const adminProfile = await ensureAdminSeededData(fbUser);
          if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;
          const token = await fbUser.getIdToken();
          adminAuthStorage.setMode('backend');
          adminAuthStorage.setToken(token);
          adminAuthStorage.setAuthenticated(true);
          setSyncedUserSnapshot(adminProfile);
          setAdminUser(adminProfile);
          setIsAdminAuthenticated(true);
          setUser(adminProfile);
          setIsLoading(false);
          setIsAdminLoading(false);
          return;
        }

        // Regular client: wait briefly in case registration batch commit is completing
        let profile = await fetchUserProfile(fbUser.uid);
        for (let attempt = 0; attempt < 6 && !profile && mounted; attempt++) {
          if (auth.currentUser?.uid !== fbUser.uid) return;
          await new Promise((r) => setTimeout(r, 250));
          profile = await fetchUserProfile(fbUser.uid);
        }

        if (!mounted || auth.currentUser?.uid !== fbUser.uid) return;

        adminAuthStorage.clearAll();
        setAdminUser(null);
        setIsAdminAuthenticated(false);

        if (!profile) {
          authStorage.clearToken();
          authStorage.clearMode();
          setSyncedUserSnapshot(null);
          setUser(null);
          return;
        }

        if (profile.status === 'SUSPENDED') {
          await api.logout().catch(() => {});
          if (mounted) {
            setUser(null);
            setBlockedNotice('Your account has been restricted by compliance oversight.');
          }
          return;
        }

        const token = await fbUser.getIdToken();
        authStorage.setMode('backend');
        authStorage.setToken(token);
        setSyncedUserSnapshot(profile);
        setUser(profile);
      } catch {
        if (mounted) {
          authStorage.clearToken();
          authStorage.clearMode();
          adminAuthStorage.clearAll();
          setSyncedUserSnapshot(null);
          setUser(null);
          setAdminUser(null);
          setIsAdminAuthenticated(false);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
          setIsAdminLoading(false);
        }
      }
    });

    return () => {
      mounted = false;
      unsubAuth();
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
    if (res.user.role === 'ADMIN') {
      setAdminUser(res.user);
      setIsAdminAuthenticated(true);
      setIsAdminLoading(false);
    }
    return res.user;
  };

  const adminLogin = async (email: string, password: string): Promise<User> => {
    const res = await api.adminLogin({ email, password });
    setAdminUser(res.user);
    setIsAdminAuthenticated(true);
    setIsAdminLoading(false);
    return res.user;
  };

  const adminLoginWithGoogle = async (): Promise<User> => {
    const res = await api.adminLoginWithGoogle();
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

  const logout = async () => {
    await api.logout();
    setUser(null);
    setAdminUser(null);
    setIsAdminAuthenticated(false);
  };

  const adminLogout = async () => {
    await api.adminLogout();
    setAdminUser(null);
    setIsAdminAuthenticated(false);
    setUser(null);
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
        adminLoginWithGoogle,
        setupSuperAdmin,
        changeAdminPassword,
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
