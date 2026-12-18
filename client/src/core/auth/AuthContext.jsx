import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, clearToken, setUnauthorizedHandler } from '../api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  const reset = useCallback(() => { clearToken(); setUser(null); }, []);

  // 401 from any call: user becomes null, ProtectedRoute redirects to /login.
  useEffect(() => { setUnauthorizedHandler(() => setUser(null)); }, []);

  useEffect(() => {
    if (!getToken()) return;
    api.get('/auth/me').then((r) => setUser(r.data)).catch(() => reset()).finally(() => setLoading(false));
  }, [reset]);

  const login = useCallback(async (email, password) => {
    const r = await api.post('/auth/login', { email, password });
    setToken(r.data.token);
    setUser(r.data.user);
    return r.data.user;
  }, []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    reset();
  }, [reset]);

  const refreshUser = useCallback(async () => {
    const r = await api.get('/auth/me');
    setUser(r.data);
    return r.data;
  }, []);

  const value = useMemo(() => ({
    user, loading, login, logout, refreshUser,
    role: user?.role ?? null,
    hasRole: (...roles) => !!user && roles.includes(user.role),
  }), [user, loading, login, logout, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
