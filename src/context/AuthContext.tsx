import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { UserProfile } from '../types/document';
import {
  apiGetMe,
  apiLogin,
  apiLogout,
  apiRegister,
  apiUpdateMe,
  AUTH_EXPIRED_EVENT,
  clearTokens,
  getAccessToken,
  getRefreshToken,
} from '../api/client';

interface AuthContextValue {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (payload: {
    email: string;
    password: string;
    full_name: string;
    student_group?: string;
    institute?: string;
    faculty?: string;
    department?: string;
  }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  updateProfile: (payload: {
    full_name?: string;
    student_group?: string;
    institute?: string;
    faculty?: string;
    department?: string;
  }) => Promise<UserProfile>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshUser = useCallback(async () => {
    const hasToken = getAccessToken() || getRefreshToken();
    if (!hasToken) {
      setUser(null);
      setIsLoading(false);
      return;
    }
    try {
      const profile = await apiGetMe();
      setUser(profile);
    } catch {
      clearTokens();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // The API client clears tokens and emits this when refresh fails, so the whole UI
  // drops back to the guest/login state instead of staying in a half-authenticated view.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleAuthExpired = () => {
      setUser(null);
      setIsLoading(false);
    };

    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiLogin(email, password);
    setUser(res.user);
    return res.user;
  };

  const register = async (payload: {
    email: string;
    password: string;
    full_name: string;
    student_group?: string;
    institute?: string;
    faculty?: string;
    department?: string;
  }) => {
    const res = await apiRegister(payload);
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    await apiLogout();
    setUser(null);
  };

  const updateProfile = async (payload: {
    full_name?: string;
    student_group?: string;
    institute?: string;
    faculty?: string;
    department?: string;
  }) => {
    const updated = await apiUpdateMe(payload);
    setUser(updated);
    return updated;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        register,
        logout,
        updateProfile,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
