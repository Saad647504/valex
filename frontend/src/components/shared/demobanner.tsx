'use client';

import { useAuth } from '@/contexts/authcontext';

// Small persistent reminder that this is a sandbox account, not a real one -
// shown on every app screen for a demo user (never for a real login).
export default function DemoBanner() {
  const { user } = useAuth();

  if (!user?.isDemo) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-full border border-page1-line bg-page1-surface px-4 py-2 text-xs font-medium text-page1-ink shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
      Demo — changes reset after 24h
    </div>
  );
}
