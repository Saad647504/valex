'use client';

import Link from 'next/link';
import { Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-bg flex items-center justify-center px-6">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-5 w-12 h-12 rounded-card bg-pastel-lavender flex items-center justify-center">
          <Compass className="w-6 h-6 text-ink" />
        </div>
        <h1 className="font-heading font-extrabold text-2xl text-ink mb-2">Page not found</h1>
        <p className="text-muted text-sm mb-6">The page you&apos;re looking for doesn&apos;t exist or may have moved.</p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-btn bg-ink px-5 py-2.5 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Go home
        </Link>
      </div>
    </div>
  );
}
