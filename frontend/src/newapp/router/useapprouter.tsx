'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { resolveRoute, isRedirect, type ResolvedRoute } from './routes';

interface AppRouterValue {
  route: ResolvedRoute;
  navigate: (path: string, opts?: { replace?: boolean }) => void;
}

const AppRouterContext = createContext<AppRouterValue | null>(null);

function resolveCurrentLocation(pathname: string, search: string): ResolvedRoute {
  const resolved = resolveRoute(pathname, search);
  if (isRedirect(resolved)) {
    return resolveCurrentLocation(resolved.path.split('?')[0], resolved.path.split('?')[1] ?? '');
  }
  return resolved;
}

/**
 * Owns the one route everything lives under. Never calls Next's router -
 * the desk-to-app transition needs both trees mounted at once, which a real
 * Next navigation (unmount/remount per segment) can't give it.
 */
export function AppRouterProvider({
  initialPath,
  children,
}: {
  initialPath: string;
  children: React.ReactNode;
}) {
  const [{ pathname, search }, setLocation] = useState(() => {
    const [p, s = ''] = initialPath.split('?');
    return { pathname: p || '/', search: s };
  });

  const navigate = useCallback((path: string, opts?: { replace?: boolean }) => {
    const [pathname, search = ''] = path.split('?');
    const resolved = resolveCurrentLocation(pathname, search);
    const url = resolved.path;
    if (opts?.replace) {
      window.history.replaceState(null, '', url);
    } else {
      window.history.pushState(null, '', url);
    }
    const [p, s = ''] = url.split('?');
    setLocation({ pathname: p, search: s });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setLocation({ pathname: window.location.pathname, search: window.location.search.replace(/^\?/, '') });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // A redirect resolved on first mount should replace the URL, not sit silently
  // behind the wrong address bar - and a legacy path should never enter history.
  useEffect(() => {
    const raw = resolveRoute(pathname, search);
    if (isRedirect(raw)) navigate(raw.path, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const route = useMemo(() => resolveCurrentLocation(pathname, search), [pathname, search]);

  const value = useMemo(() => ({ route, navigate }), [route, navigate]);

  return <AppRouterContext.Provider value={value}>{children}</AppRouterContext.Provider>;
}

export function useAppRouter(): AppRouterValue {
  const ctx = useContext(AppRouterContext);
  if (!ctx) throw new Error('useAppRouter must be used within AppRouterProvider');
  return ctx;
}
