'use client';

import { useEffect } from 'react';
import { useAppRouter } from '../router/useapprouter';

const NAV: { label: string; path: string }[] = [
  { label: 'Desk', path: '/' },
  { label: 'Board', path: '/app/board' },
  { label: 'Focus', path: '/app/focus' },
  { label: 'Notes', path: '/app/notes' },
  { label: 'AI', path: '/app/ai' },
  { label: 'Analytics', path: '/app/analytics' },
  { label: 'Projects', path: '/app/projects' },
  { label: 'Team', path: '/app/team' },
  { label: 'Settings', path: '/app/settings' },
];

/** Placeholder scaffold for a view not yet built - proves routing/title/nav, nothing else. */
export default function ViewScaffold({
  title,
  pageId,
  hidden,
  children,
}: {
  title: string;
  pageId?: string;
  hidden?: boolean;
  children?: React.ReactNode;
}) {
  const { navigate } = useAppRouter();
  useEffect(() => {
    if (!hidden) document.title = `${title} – Valex`;
  }, [title, hidden]);
  return (
    <section className="page" id={`p-${pageId ?? title.toLowerCase()}`} hidden={hidden} data-view={title}>
      <div style={{ padding: 24, fontFamily: 'monospace' }}>
        <nav style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {NAV.map((n) => (
            <button key={n.path} data-nav={n.label} onClick={() => navigate(n.path)}>
              {n.label}
            </button>
          ))}
        </nav>
        <h1>{title}</h1>
        {children}
      </div>
    </section>
  );
}
