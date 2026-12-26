'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { hasRealSession } from './auth';
import { getServerStore } from './serverstore';
import { getDemoStore as getDemoStoreImpl } from './store';

export * from './types';
export { NOTE_COLORS } from './seed';

/**
 * The one store every screen reads and writes through (BUILD.md Phase 3
 * point 1: "the screens don't change"). Dispatches to the real,
 * server-backed store once there's a signed-in session (a token in
 * localStorage), and to the local-only demo store otherwise. Safe to call
 * as a plain function outside React (e.g. from landjourney.ts) - that only
 * ever happens client-side, well after mount, so there's no hydration
 * concern to defer for.
 */
export function getDemoStore() {
  return hasRealSession() ? getServerStore() : getDemoStoreImpl();
}

/**
 * Same dispatch, but deferred past the first commit for the two hooks
 * below: the server always renders with the demo store (no session to
 * check), so the client's first render has to match that exactly, same as
 * DemoStore's own seed-everywhere-first rule - only once mounted is it
 * safe to swap in the real one.
 */
function useResolvedStore() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready && hasRealSession() ? getServerStore() : getDemoStoreImpl();
}

/**
 * The one hook every screen uses to read the demo's live state. The store
 * always starts from the same seed on the server and on the client's first
 * render (so hydration never mismatches), then swaps in whatever this
 * browser actually saved, once, right after mount.
 */
export function useDemoState() {
  const store = useResolvedStore();
  useEffect(() => {
    store.hydrateFromStorage();
  }, [store]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

export function useDemoStore() {
  return useResolvedStore();
}
