'use client';

import { useEffect } from 'react';
import { AlertCircle } from 'lucide-react';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void; }) {
  useEffect(() => {
    console.error('App error boundary:', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center px-6">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-5 w-12 h-12 rounded-card bg-pastel-peach flex items-center justify-center">
          <AlertCircle className="w-6 h-6 text-ink" />
        </div>
        <h1 className="font-heading font-extrabold text-2xl text-ink mb-2">Something went wrong</h1>
        <p className="text-muted text-sm mb-6">An unexpected error occurred. You can try again.</p>
        <button
          onClick={() => reset()}
          className="inline-flex items-center gap-2 rounded-btn border border-line bg-surface px-5 py-2.5 text-sm font-semibold text-ink duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
