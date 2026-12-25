'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { getDemoStore } from './store';

export * from './types';
export { NOTE_COLORS } from './seed';
export { getDemoStore } from './store';

/**
 * The one hook every screen uses to read the demo's live state. The store
 * always starts from the same seed on the server and on the client's first
 * render (so hydration never mismatches), then swaps in whatever this
 * browser actually saved, once, right after mount.
 */
export function useDemoState() {
  const store = getDemoStore();
  useEffect(() => {
    store.hydrateFromStorage();
  }, [store]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

export function useDemoStore() {
  return getDemoStore();
}
