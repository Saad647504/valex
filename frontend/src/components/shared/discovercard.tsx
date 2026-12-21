'use client';

import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';

const STORAGE_KEY = 'valex_discover_dismissed';

export default function DiscoverCard() {
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    setDismissed(localStorage.getItem(STORAGE_KEY) === '1');
  }, []);

  if (dismissed) return null;

  const dismiss = () => {
    localStorage.setItem(STORAGE_KEY, '1');
    setDismissed(true);
  };

  return (
    <div className="mx-6 sm:mx-8 mt-6 flex items-center gap-3 rounded-card border border-cta/30 bg-cta/10 px-4 py-3 text-sm text-ink">
      <Sparkles className="w-4 h-4 flex-shrink-0 text-cta" />
      <span className="flex-1">Explore Focus, Notes, AI and Analytics from the sidebar.</span>
      <button
        onClick={dismiss}
        aria-label="Dismiss"
        className="flex-shrink-0 text-muted hover:text-ink transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
