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

  // The app chrome and its 8 pages show due dates and other text read with
  // the browser's own clock and timezone - the server only ever has its own
  // (UTC, in production), so sending that text in the server-rendered HTML
  // disagrees with what the client computes on its first render whenever the
  // visitor is somewhere the date has already turned over (React #418/#423/
  // #425). Only the desk is server-rendered; the chrome always starts
  // unready and is switched on from an effect, after mount, once the
  // browser's clock is the one in use.
  const [chromeReady, setChromeReady] = useState(false);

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
    if (resolveCurrentLocation(pathname, search).view !== 'desk') {
      // Landed directly on an app route - there's no desk paint to protect,
      // so show it the moment the browser's clock is available instead of
      // waiting out the pre-warm timeout below.
      setChromeReady(true);
      return;
    }
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const ric = w.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 300));
    const cic = w.cancelIdleCallback ?? ((id: number) => window.clearTimeout(id));
    const id = ric(() => setChromeReady(true), { timeout: 2000 });
    return () => cic(id);
  }, [chromeReady, pathname, search]);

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
