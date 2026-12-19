import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from './api';
import { cognitoSignIn, decodeCognitoIdToken, isCognitoConfigured } from './cognito';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'organizer' | 'coordinator';
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authMode: 'cognito' | 'local';
  login: (email: string, password: string) => Promise<AuthUser>;
  enterDemo: (role: 'organizer' | 'coordinator') => Promise<AuthUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const authMode: 'cognito' | 'local' = isCognitoConfigured() ? 'cognito' : 'local';

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    if (authMode === 'cognito') {
      const claims = decodeCognitoIdToken(token);
      if (claims) {
        setUser({ id: claims.id, email: claims.email, name: claims.name, role: claims.role });
      } else {
        setStoredToken(null);
        setUser(null);
      }
      setLoading(false);
      return;
    }

    apiFetch<{ user: { userId?: string; id?: string; email: string; name: string; role: 'organizer' | 'coordinator' } }>('/auth/me')
      .then((res) => {
        setUser({
          id: res.user.id || res.user.userId || '',
          email: res.user.email,
          name: res.user.name,
          role: res.user.role,
        });
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [authMode]);

  const login = useCallback(
    async (email: string, password: string) => {
      if (authMode === 'cognito') {
        const res = await cognitoSignIn(email, password);
        setStoredToken(res.token);
        setUser(res.user);
        return res.user;
      }

      const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(res.token);
      setUser(res.user);
      return res.user;
    },
    [authMode]
  );

  const enterDemo = useCallback(
    async (role: 'organizer' | 'coordinator') => {
      if (authMode === 'cognito') {
        throw new Error('One-click demo bypass is disabled in Cognito production mode. Sign in with your Cognito email and password.');
      }
      const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/demo-session', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setStoredToken(res.token);
      setUser(res.user);
      return res.user;
    },
    [authMode]
  );

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, authMode, login, enterDemo, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
