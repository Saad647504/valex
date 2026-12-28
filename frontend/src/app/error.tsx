'use client';
import '@/valexapp/styles/index.css';

import { useEffect } from 'react';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('App error boundary:', error);
  }, [error]);

  return (
    <div className="nf">
      <p className="nf-logo">VALEX</p>
      <h1>Something went wrong.</h1>
      <p>Your work is saved. Try again, or reload the page.</p>
      <button className="btn" onClick={() => reset()}>
        Try again
      </button>
    </div>
  );
}
