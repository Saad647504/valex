'use client';
import { useEffect } from 'react';
export default function NotFoundView() {
  useEffect(() => { document.title = 'Not found – Valex'; }, []);
  return (
    <div data-view="NotFound" style={{ padding: 24, fontFamily: 'monospace' }}>
      <h1>Page not found</h1>
    </div>
  );
}
