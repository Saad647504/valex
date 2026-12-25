'use client';

import { useEffect, useRef } from 'react';
import { useAppRouter } from '../router/useapprouter';
import type { ViewId } from '../router/routes';
import { useDemoState } from '@/data';
import FocusTicker from '../board/focusticker';
import SearchDialog, { type SearchDialogHandle } from './searchdialog';

const NAV_ICONS: { view: ViewId; path: string; label: string }[] = [
  { view: 'focus', path: '/valex/c/i-focus.webp', label: 'Focus' },
  { view: 'notes', path: '/valex/c/i-notes.webp', label: 'Notes' },
  { view: 'ai', path: '/valex/c/i-ai.webp', label: 'AI' },
  { view: 'analytics', path: '/valex/c/i-stats.webp', label: 'Analytics' },
];

export default function AppChrome({
  view,
  children,
}: {
  view: ViewId;
  children: React.ReactNode;
}) {
  const { navigate, route } = useAppRouter();
  const state = useDemoState();
  const project = state.projects[state.activeProjectIndex];
  const unread = state.notifications.filter((n) => n.unread).length;
  const taskOpen = view === 'board' && !!route.taskId;
  const quiet = view === 'focus' && state.focus.running;
  const wrapRef = useRef<HTMLDivElement>(null);
  const initialViewRef = useRef<ViewId>(route.view);
  const searchRef = useRef<SearchDialogHandle>(null);

  useEffect(() => {
    // #wrap starts covered by the desk (inert, behind it in z-index) when the
    // first page loaded there; the desk engine's enter()/leave() own both
    // `inert` and the `.show` z-index bump from here on, never React, or the
    // camera-flight animation would get cut instantly instead of playing.
    if (initialViewRef.current === 'desk') wrapRef.current?.setAttribute('inert', '');
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (view === 'desk') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.open();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [view]);

  return (
    <div id="wrap" ref={wrapRef} className={`valexapp${taskOpen ? ' open' : ''}${quiet ? ' quiet' : ''}`}>
      <FocusTicker />
      <div id="light" />
      <div id="app">
        <div id="topb">
          <button className="logo" title="Back to the desk" onClick={() => navigate('/')}>
            VALEX
          </button>
          <button className="pj" aria-haspopup="true" aria-expanded="false">
            <span>{project?.name ?? 'Projects'}</span>
          </button>
          <div className="tb2">
            <button onClick={() => navigate('/app/board')}>Board</button>
            <button onClick={() => navigate('/app/focus')}>Focus</button>
            <button onClick={() => navigate('/app/notes')}>Notes</button>
            <button onClick={() => navigate('/app/ai')}>AI</button>
            <button onClick={() => navigate('/app/analytics')}>Analytics</button>
          </div>
          <button className="se" aria-label="Search tasks, notes, people" onClick={() => searchRef.current?.open()}>
            <svg viewBox="0 0 24 24">
              <path d="M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500L21 21" />
            </svg>
            <span>Search tasks, notes, people</span>
          </button>
          <button className="be" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded="false">
            <svg viewBox="0 0 24 24">
              <path d="M4.500 18h15c-1.500-1.800-2-3.500-2-7.500a5.500 5.500 0 0 0-11 0c0 4-.5 5.700-2 7.500zM10 20.500a2.200 2.200 0 0 0 4 0" />
            </svg>
            <i hidden={!unread} />
          </button>
          <button id="meb" className="av" style={{ background: state.me.color }} aria-label="Your account">
            {state.me.initials}
          </button>
        </div>
        <nav aria-label="Main">
          <div id="pool" hidden />
          <button
            data-p="board"
            className="o"
            aria-current={view === 'board' ? 'page' : undefined}
            onClick={() => navigate('/app/board')}
          >
            <svg className="gr" viewBox="0 0 24 24">
              <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
            </svg>
            <span>Board</span>
          </button>
          {NAV_ICONS.map((n) => (
            <button
              key={n.view}
              data-p={n.view}
              className="o"
              aria-current={view === n.view ? 'page' : undefined}
              onClick={() => navigate(`/app/${n.view}`)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={n.path} alt="" />
              <span>{n.label}</span>
            </button>
          ))}
          <div className="sub">
            <button data-go="team" aria-current={view === 'team' ? 'page' : undefined} onClick={() => navigate('/app/team')}>
              <svg viewBox="0 0 24 24">
                <path d="M9 11a3.6 3.6 0 1 0 0-7.2A3.6 3.6 0 0 0 9 11zM2.5 20c0-4 2.6-6.300 6.500-6.300s6.500 2.300 6.500 6.300M16 4a3.400 3.400 0 0 1 0 6.800M17.500 14c2.600.600 4 2.800 4 6" />
              </svg>
              Team
            </button>
            <button data-go="settings" aria-current={view === 'settings' ? 'page' : undefined} onClick={() => navigate('/app/settings')}>
              <svg viewBox="0 0 24 24">
                <path d="M12 15.200a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400zM12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100" />
              </svg>
              Settings
            </button>
          </div>
        </nav>
        <main>{children}</main>
      </div>
      <SearchDialog ref={searchRef} />
    </div>
  );
}
