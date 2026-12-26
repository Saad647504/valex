'use client';

/**
 * The real account half of BUILD.md Phase 3 point 2 - separate from
 * DemoState's own `signedIn` flag, which just means "has entered the app
 * at all" (demo or real). This tracks whether there's an actual backend
 * session, independent of that, and is the one thing getDemoStore()/
 * useDemoState() (see ./index.ts) check to decide demo vs. server-backed.
 */

import { createContext, useContext, useEffect, useState } from 'react';
import {
  authAPI,
  getAuthToken,
  pingBackendHealth,
  setAuthToken,
  userAPI,
  SESSION_ENDED_EVENT,
  type SessionEndedDetail,
} from '@/lib/api';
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
  status: 'loading' | 'guest' | 'authenticated' | 'session-ended';
  user: AuthUser | null;
  sessionEndedReason: string | null;
  login(email: string, password: string): Promise<void>;
  register(data: RegisterData): Promise<void>;
  logout(): void;
  refreshUser(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionEndedReason, setSessionEndedReason] = useState<string | null>(null);

  useEffect(() => {
    // BUILD.md point 3: the page wakes a sleeping server quietly on load,
    // well before anyone actually needs it (e.g. clicks "Log in").
    pingBackendHealth();
    const token = getAuthToken();
    if (!token) {
      setStatus('guest');
      return;
    }
    // A token alone is enough to render the signed-in shell straight
    // away - getMe() only fills in who that is. BUILD.md's new point 5:
    // a sleeping or unreachable server on refresh must not look like a
    // sign-out. Only a genuine 401 ends the session, and that's handled
    // once, centrally, below (lib/api.ts dispatches it for every
    // request, not just this one) - anything else here is left as-is,
    // and whichever screen actually needed the data (e.g. the board) has
    // its own "try again".
    setStatus('authenticated');
    authAPI
      .getMe()
      .then((me: AuthUser) => setUser(me))
      .catch(() => {});
  }, []);

  useEffect(() => {
    function onSessionEnded(e: Event) {
      const reason = (e as CustomEvent<SessionEndedDetail>).detail?.reason;
      resetServerStore();
      setUser(null);
      setSessionEndedReason(reason || 'Your session ended. Please log in again.');
      setStatus('session-ended');
    }
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  }, []);

  async function login(email: string, password: string) {
    const response = await authAPI.login(email, password);
    setUser(response.user);
    setSessionEndedReason(null);
    setStatus('authenticated');
  }

  async function register(data: RegisterData) {
    const response = await authAPI.register(data);
    setAuthToken(response.token);
    setUser(response.user);
    setSessionEndedReason(null);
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
    setSessionEndedReason(null);
    setStatus('guest');
  }

  async function refreshUser() {
    const me = await userAPI.getCurrentUser();
    setUser(me);
  }

  return (
    <AuthContext.Provider value={{ status, user, sessionEndedReason, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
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
