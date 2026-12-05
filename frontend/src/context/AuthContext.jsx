import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { authApi, TOKEN_KEY } from "../services/api";

const AuthContext = createContext(null);

export function roleHome(role) {
  return role ? `/${role}/dashboard` : "/login";
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const clearSession = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const response = await authApi.me();
    setUser(response.data);
    return response.data;
  }, []);

  useEffect(() => {
    const onUnauthorized = () => clearSession();
    window.addEventListener("smartattend:unauthorized", onUnauthorized);
    const restore = async () => {
      const token = sessionStorage.getItem(TOKEN_KEY);
      if (token) {
        try {
          await refreshUser();
        } catch {
          clearSession();
        }
      }
      setReady(true);
    };
    restore();
    return () => window.removeEventListener("smartattend:unauthorized", onUnauthorized);
  }, [clearSession, refreshUser]);

  const login = useCallback(async (credentials) => {
    const response = await authApi.login(credentials);
    sessionStorage.setItem(TOKEN_KEY, response.data.access_token);
    try {
      const profile = await refreshUser();
      return profile;
    } catch (error) {
      clearSession();
      throw error;
    }
  }, [clearSession, refreshUser]);

  const logout = useCallback(async () => {
    try {
      if (sessionStorage.getItem(TOKEN_KEY)) await authApi.logout();
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const value = useMemo(() => ({ user, ready, login, logout, refreshUser }), [
    user, ready, login, logout, refreshUser,
  ]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}

export function useLogout() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return async () => {
    await logout();
    navigate("/login", { replace: true });
  };
}
