import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  apiRequest,
  getAccessToken,
  refreshAccessToken,
  setAccessToken,
  setSessionExpiredHandler,
} from "../lib/api";
import type { MeResponse, TokenResponse, UserPublic } from "../lib/types";

interface AuthContextValue {
  user: UserPublic | null;
  unreadNotifications: number;
  loading: boolean;
  accessToken: string | null;
  login: (email: string, password: string) => Promise<UserPublic>;
  register: (payload: {
    email: string;
    password: string;
    full_name: string;
    role: "bidder" | "consignor";
  }) => Promise<UserPublic>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUnreadNotifications: React.Dispatch<React.SetStateAction<number>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [tokenState, setTokenState] = useState<string | null>(null);

  const clearAuth = useCallback(() => {
    setAccessToken(null);
    setTokenState(null);
    setUser(null);
    setUnreadNotifications(0);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await apiRequest<MeResponse>("/api/v1/auth/me");
      setUser(me);
      setUnreadNotifications(me.unread_notifications);
      setTokenState(getAccessToken());
    } catch {
      clearAuth();
    }
  }, [clearAuth]);

  useEffect(() => {
    setSessionExpiredHandler(clearAuth);
    let mounted = true;
    (async () => {
      const renewed = await refreshAccessToken();
      if (!mounted) return;
      if (renewed) {
        setTokenState(renewed);
        await refreshUser();
      }
      if (mounted) setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [clearAuth, refreshUser]);

  const login = async (email: string, password: string): Promise<UserPublic> => {
    const res = await apiRequest<TokenResponse>(
      "/api/v1/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      },
      false,
    );
    setAccessToken(res.access_token);
    setTokenState(res.access_token);
    setUser(res.user);
    await refreshUser();
    return res.user;
  };

  const register = async (payload: {
    email: string;
    password: string;
    full_name: string;
    role: "bidder" | "consignor";
  }): Promise<UserPublic> => {
    const res = await apiRequest<TokenResponse>(
      "/api/v1/auth/register",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      false,
    );
    setAccessToken(res.access_token);
    setTokenState(res.access_token);
    setUser(res.user);
    return res.user;
  };

  const logout = async (): Promise<void> => {
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST" }, false);
    } catch {
      // Clear local state regardless
    }
    clearAuth();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        unreadNotifications,
        loading,
        accessToken: tokenState,
        login,
        register,
        logout,
        refreshUser,
        setUnreadNotifications,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
