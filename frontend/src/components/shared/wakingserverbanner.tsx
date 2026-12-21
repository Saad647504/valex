'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SLOW_REQUEST_EVENT, REQUEST_TIMEOUT_MS, type SlowRequestDetail } from '@/lib/api';

// Free-tier backends spin down when idle and take up to ~a minute to wake
// on the next request. Without this, that looks exactly like the app is
// broken. lib/api.ts dispatches SLOW_REQUEST_EVENT (with real elapsed time)
// while a request has been pending longer than expected; this reflects that
// back as a full-screen loading state instead of a frozen button.
export default function WakingServerBanner() {
  const [visible, setVisible] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<SlowRequestDetail>).detail;
      setVisible(!!detail?.slow);
      if (typeof detail?.elapsedMs === 'number') setElapsedMs(detail.elapsedMs);
    };
    window.addEventListener(SLOW_REQUEST_EVENT, handler);
    return () => window.removeEventListener(SLOW_REQUEST_EVENT, handler);
  }, []);

  if (!visible) return null;

  const percent = Math.min(100, Math.round((elapsedMs / REQUEST_TIMEOUT_MS) * 100));
  const nearTimeout = elapsedMs > REQUEST_TIMEOUT_MS * 0.85;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 px-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-page1-amber" />
        <div>
          <p className="text-base font-semibold text-white">Waking up the server…</p>
          <p className="mt-1 text-sm text-white/60">
            {nearTimeout
              ? 'Still working on it - this can take up to a minute on the free tier.'
              : 'Free-tier servers sleep when idle. Hang tight.'}
          </p>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
          <div
            className="h-full rounded-full bg-page1-amber transition-[width] duration-200 ease-linear"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </div>
  );
}
