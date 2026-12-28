'use client';

import { useEffect, useState } from 'react';

const SLOW_AFTER_MS = 5000;
export const WAKING_UP = 'Waking up the server. This can take up to a minute.';

/** The coffee cup from the sidebar. It steams while something is loading. */
export function Cup({ busy }: { busy?: boolean }) {
  return (
    <span className={busy ? 'cup busy' : 'cup'} aria-hidden="true">
      {busy && (
        <svg viewBox="0 0 30 26">
          <path d="M8 25c-5-6 5-9 0-17" />
          <path d="M15 25c-5-7 5-11 0-20" />
          <path d="M22 25c-5-6 5-9 0-17" />
        </svg>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/valex/c/i-ai.webp" alt="" />
    </span>
  );
}

/** One loading line for the whole app. The free server can need a minute to wake up, so it says so when it takes long. */
export default function Waiting({ children }: { children: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="waiting" role="status">
      <Cup busy />
      <p>{slow ? WAKING_UP : children}</p>
    </div>
  );
}
