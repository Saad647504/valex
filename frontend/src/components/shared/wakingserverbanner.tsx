'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SLOW_REQUEST_EVENT } from '@/lib/api';

// Free-tier backends spin down when idle and take up to ~a minute to wake
// on the next request. Without this, that looks exactly like the app is
// broken. lib/api.ts dispatches SLOW_REQUEST_EVENT when a request has been
// pending longer than expected; this just reflects that back to the user.
export default function WakingServerBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ slow: boolean }>).detail;
      setVisible(!!detail?.slow);
    };
    window.addEventListener(SLOW_REQUEST_EVENT, handler);
    return () => window.removeEventListener(SLOW_REQUEST_EVENT, handler);
  }, []);

  if (!visible) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] bg-amber-500/95 text-amber-950 text-sm font-medium flex items-center justify-center gap-2 py-2 px-4">
      <Loader2 className="w-4 h-4 animate-spin" />
      Waking up the server - this can take up to a minute on the free tier. Hang tight.
    </div>
  );
}
