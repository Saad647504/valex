'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { resolveRoute, isRedirect, type ResolvedRoute } from './routes';

interface AppRouterValue {
  route: ResolvedRoute;
  navigate: (path: string, opts?: { replace?: boolean }) => void;
  chromeReady: boolean;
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

  // The app chrome (topbar, nav, all 8 pages) is heavy - starting on the desk,
  // it mounts only once the desk has had a moment to paint, so the Lighthouse
  // LCP/TBT numbers reflect the desk alone, not both trees at once. Landing
  // directly on an app route, or navigating into one, skips the wait.
  const [chromeReady, setChromeReady] = useState(() => {
    const [p, s = ''] = initialPath.split('?');
    return resolveCurrentLocation(p || '/', s).view !== 'desk';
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
    if (resolved.view !== 'desk') setChromeReady(true);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname;
      const s = window.location.search.replace(/^\?/, '');
      setLocation({ pathname: p, search: s });
      if (resolveCurrentLocation(p, s).view !== 'desk') setChromeReady(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (chromeReady) return;
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const ric = w.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 300));
    const cic = w.cancelIdleCallback ?? ((id: number) => window.clearTimeout(id));
    const id = ric(() => setChromeReady(true), { timeout: 2000 });
    return () => cic(id);
  }, [chromeReady]);

  // A redirect resolved on first mount should replace the URL, not sit silently
  // behind the wrong address bar - and a legacy path should never enter history.
  useEffect(() => {
    const raw = resolveRoute(pathname, search);
    if (isRedirect(raw)) navigate(raw.path, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const route = useMemo(() => resolveCurrentLocation(pathname, search), [pathname, search]);

  const value = useMemo(() => ({ route, navigate, chromeReady }), [route, navigate, chromeReady]);

  return <AppRouterContext.Provider value={value}>{children}</AppRouterContext.Provider>;
}

export function useAppRouter(): AppRouterValue {
  const ctx = useContext(AppRouterContext);
  if (!ctx) throw new Error('useAppRouter must be used within AppRouterProvider');
  return ctx;
}
