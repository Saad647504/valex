'use client';

import { useEffect } from 'react';
import { useDemoState, useDemoStore } from '@/data';

/** Drives the focus-session clock while it's running, same as the preview's setInterval(tick). */
export default function FocusTicker() {
  const state = useDemoState();
  const store = useDemoStore();
  const running = state.focus.running;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => store.tickFocus(), 1000);
    return () => clearInterval(id);
  }, [running, store]);

  return null;
}
