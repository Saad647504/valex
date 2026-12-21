'use client';

import { useState } from 'react';
import { ArrowRight, Github } from 'lucide-react';
import { useAuth } from '@/contexts/authcontext';
import { useNotifications } from '@/contexts/notificationcontext';

interface GetStartedProps {
  onNavigate: (view: string) => void;
}

export default function GetStarted({ onNavigate }: GetStartedProps) {
  const [demoLoading, setDemoLoading] = useState(false);
  const { demoLogin } = useAuth();
  const { error: notifyError } = useNotifications();

  const handleTryDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      onNavigate('projects');
    } catch {
      notifyError('Demo unavailable', 'Could not start the demo right now. Please try again.', { variant: 'center', duration: 2600 });
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <section className="bg-page1-bg px-6 py-24 md:py-36">
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-8 text-center">
        <h2 className="font-heading text-3xl font-extrabold tracking-tight text-page1-ink md:text-5xl">
          Start a board in seconds.
        </h2>
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <button
            type="button"
            onClick={handleTryDemo}
            disabled={demoLoading}
            className="inline-flex items-center justify-center gap-2 rounded-btn bg-page1-amber px-6 py-3 text-sm font-bold text-page1-bg motion-safe:transition-opacity motion-safe:duration-150 hover:opacity-90 disabled:opacity-60"
          >
            {demoLoading ? 'Loading...' : 'Try demo'}
            <ArrowRight className="h-4 w-4" />
          </button>
          <a
            href="https://github.com/Saad647504/valex"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-btn border border-page1-line px-6 py-3 text-sm font-semibold text-page1-ink motion-safe:transition-colors motion-safe:duration-150 hover:bg-page1-surface"
          >
            <Github className="h-4 w-4" />
            View on GitHub
          </a>
        </div>
      </div>
    </section>
  );
}
