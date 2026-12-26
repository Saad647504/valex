'use client';

/**
 * The real account half of BUILD.md Phase 3 point 2 - separate from
 * DemoState's own `signedIn` flag, which just means "has entered the app
 * at all" (demo or real). This tracks whether there's an actual backend
 * session, independent of that, and is the one thing getDemoStore()/
 * useDemoState() (see ./index.ts) check to decide demo vs. server-backed.
 */

import { createContext, useContext, useEffect, useState } from 'react';
import { authAPI, getAuthToken, pingBackendHealth, setAuthToken, userAPI } from '@/lib/api';
import { resetServerStore } from './serverstore';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  avatar?: string | null;
}

interface RegisterData {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

interface AuthState {
  status: 'loading' | 'guest' | 'authenticated';
  user: AuthUser | null;
  login(email: string, password: string): Promise<void>;
  register(data: RegisterData): Promise<void>;
  logout(): void;
  refreshUser(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    // BUILD.md point 3: the page wakes a sleeping server quietly on load,
    // well before anyone actually needs it (e.g. clicks "Log in").
    pingBackendHealth();
    const token = getAuthToken();
    if (!token) {
      setStatus('guest');
      return;
    }
    authAPI
      .getMe()
      .then((me: AuthUser) => {
        setUser(me);
        setStatus('authenticated');
      })
      .catch(() => {
        setAuthToken(null);
        setStatus('guest');
      });
  }, []);

  async function login(email: string, password: string) {
    const response = await authAPI.login(email, password);
    setUser(response.user);
    setStatus('authenticated');
  }

  async function register(data: RegisterData) {
    const response = await authAPI.register(data);
    setAuthToken(response.token);
    setUser(response.user);
    setStatus('authenticated');
  }

  function logout() {
    // Drop this tab's server-backed store (socket included) before
    // clearing the token, so whoever signs in next - on this same page,
    // no refresh - gets a genuinely fresh one instead of this person's
    // leftover projects.
    resetServerStore();
    authAPI.logout();
    setUser(null);
    setStatus('guest');
  }

  async function refreshUser() {
    const me = await userAPI.getCurrentUser();
    setUser(me);
  }

  return (
    <AuthContext.Provider value={{ status, user, login, register, logout, refreshUser }}>{children}</AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}

/** Synchronous, outside React - for code that isn't a component (getDemoStore(), the router). */
export function hasRealSession(): boolean {
  return !!getAuthToken();
}
