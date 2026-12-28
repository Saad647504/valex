'use client';

import { useEffect, useRef, useState } from 'react';
import { useAppRouter } from '../router/useapprouter';
import type { ViewId } from '../router/routes';
import { useDemoState, useDemoStore } from '@/data';
import FocusTicker from '../board/focusticker';
import SearchDialog, { type SearchDialogHandle } from './searchdialog';
import { activityTimeLabel, useMounted } from '../board/dateformat';

type Popover = 'project' | 'bell' | 'more' | null;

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
  const store = useDemoStore();
  const mounted = useMounted();
  const project = state.projects[state.activeProjectIndex];
  const unread = state.notifications.filter((n) => n.unread).length;
  const taskOpen = view === 'board' && !!route.taskId;
  // The menu steps back during a session, but never when the session's task is gone: that would leave no way out.
  const focusTaskExists = state.projects.some((p) => p.key === state.focus.projectKey && p.tasks.some((t) => t.id === state.focus.taskId));
  const quiet = view === 'focus' && state.focus.running && focusTaskExists;
  const wrapRef = useRef<HTMLDivElement>(null);
  const initialViewRef = useRef<ViewId>(route.view);
  const searchRef = useRef<SearchDialogHandle>(null);
  const pjButtonRef = useRef<HTMLButtonElement>(null);
  const [popover, setPopover] = useState<Popover>(null);
  const [pmPos, setPmPos] = useState({ left: 0, top: 0 });
  const [notifFilter, setNotifFilter] = useState<'All' | 'Unread' | 'Read'>('All');

  useEffect(() => {
    if (!popover) return;
    function onPointerDown(e: PointerEvent) {
      const t = e.target as HTMLElement;
      if (!t.closest('.pop, .pj, .be, #meb')) setPopover(null);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setPopover(null);
    }
    function onResize() {
      setPopover(null);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [popover]);

  function personName(w: string): string {
    return w === 'DU' ? `${state.me.first} ${state.me.last}`.trim() : state.people[w]?.name ?? w;
  }

  function openProjectSwitcher() {
    if (popover === 'project') {
      setPopover(null);
      return;
    }
    const r = pjButtonRef.current?.getBoundingClientRect();
    if (r) setPmPos({ left: r.left, top: r.bottom + 8 });
    setPopover('project');
  }

  function clickNotification(id: string, taskId: number | undefined, projectKeyForTask: string | undefined) {
    store.markNotificationRead(id);
    if (taskId == null) return;
    const i = state.projects.findIndex((p) => p.key === projectKeyForTask);
    if (i < 0) return;
    setPopover(null);
    if (i !== state.activeProjectIndex) store.openProject(i);
    navigate(`/app/board?task=${taskId}`);
  }

  const notifList = state.notifications.filter((n) => notifFilter === 'All' || (notifFilter === 'Unread') === n.unread);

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
          <button
            ref={pjButtonRef}
            className="pj"
            aria-haspopup="true"
            aria-expanded={popover === 'project'}
            onClick={openProjectSwitcher}
          >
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
          <button
            className="be"
            aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            aria-expanded={popover === 'bell'}
            onClick={() => setPopover((p) => (p === 'bell' ? null : 'bell'))}
          >
            <svg viewBox="0 0 24 24">
              <path d="M4.500 18h15c-1.500-1.800-2-3.500-2-7.500a5.500 5.500 0 0 0-11 0c0 4-.5 5.700-2 7.500zM10 20.500a2.200 2.200 0 0 0 4 0" />
            </svg>
            <i hidden={!unread} />
          </button>
          <button
            id="meb"
            className="av"
            style={{ background: state.me.color }}
            aria-label="Your account"
            onClick={() => setPopover((p) => (p === 'more' ? null : 'more'))}
          >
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
        <div className="pop pm" hidden={popover !== 'project'} style={{ left: pmPos.left, top: pmPos.top }}>
          {state.projects.map((p, i) => (
            <button
              key={p.key}
              data-i={i}
              aria-current={i === state.activeProjectIndex ? 'true' : undefined}
              onClick={() => {
                setPopover(null);
                if (i !== state.activeProjectIndex) store.openProject(i);
                else navigate('/app/board');
              }}
            >
              <em>{p.key}</em>
              <span>{p.name}</span>
              <small>{p.tasks.length ? `${p.tasks.filter((k) => k.c === 2).length} of ${p.tasks.length} done` : 'No tasks yet'}</small>
            </button>
          ))}
          <div className="pmf">
            <button
              className="all"
              onClick={() => {
                setPopover(null);
                navigate('/app/projects');
              }}
            >
              All projects
            </button>
            <button
              className="nw"
              onClick={() => {
                setPopover(null);
                navigate('/app/projects');
              }}
            >
              New project
            </button>
          </div>
        </div>
        <div className="pop" id="bellp" hidden={popover !== 'bell'}>
          <div className="ph">
            <h2>Notifications</h2>
            <button className="lk" onClick={() => store.markAllNotificationsRead()}>
              Mark all read
            </button>
          </div>
          <div className="chips">
            {(['All', 'Unread', 'Read'] as const).map((x) => (
              <button key={x} aria-pressed={x === notifFilter} onClick={() => setNotifFilter(x)}>
                {x}
              </button>
            ))}
          </div>
          {notifList.length ? (
            notifList.map((n) => (
              <div key={n.id} className={`nt${n.unread ? ' un' : ''}`}>
                <span className="av" style={{ background: n.person === 'DU' ? state.me.color : state.people[n.person]?.color ?? '#e2d3bd' }}>
                  {n.person === 'DU' ? state.me.initials : n.person}
                </span>
                <div>
                  <button className="nb1" onClick={() => clickNotification(n.id, n.taskId, n.projectKeyForTask)}>
                    <b>{personName(n.person)}</b> {n.headline}
                  </button>
                  {n.detail && <p>{n.detail}</p>}
                  {n.invite && !n.invite.resolution && (
                    <div className="f">
                      <button className="yb" onClick={() => store.acceptInvite(n.id)}>
                        Accept
                      </button>
                      <button className="lk" onClick={() => store.declineInvite(n.id)}>
                        Decline
                      </button>
                    </div>
                  )}
                  {n.invite?.resolution && <p>{n.invite.resolution}</p>}
                </div>
                <small>{mounted ? activityTimeLabel(n.at) : ''}</small>
              </div>
            ))
          ) : (
            <p className="no">{notifFilter === 'Unread' ? 'You\u2019re all caught up.' : 'Nothing here yet.'}</p>
          )}
        </div>
        <div className="pop mm" hidden={popover !== 'more'}>
          <button
            onClick={() => {
              setPopover(null);
              navigate('/app/projects');
            }}
          >
            Projects
          </button>
          <button
            onClick={() => {
              setPopover(null);
              navigate('/app/team');
            }}
          >
            Team
          </button>
          <button
            onClick={() => {
              setPopover(null);
              navigate('/app/settings');
            }}
          >
            Settings
          </button>
          <button
            className="gg"
            onClick={() => {
              setPopover(null);
              navigate('/app/board');
            }}
          >
            GitHub
          </button>
          <button
            className="bk"
            onClick={() => {
              setPopover(null);
              navigate('/');
            }}
          >
            Back to the desk
          </button>
        </div>
      </div>
      <SearchDialog ref={searchRef} />
    </div>
  );
}
