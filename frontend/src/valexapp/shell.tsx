'use client';

import { useEffect, useRef, useState } from 'react';
import './styles/index.css';
import { AppRouterProvider, useAppRouter } from './router/useapprouter';
import AppChrome from './chrome/appchrome';
import LoginDialog, { type LoginDialogHandle } from './board/logindialog';
import DeskView from './views/deskview';
import BoardView from './views/boardview';
import FocusView from './views/focusview';
import NotesView from './views/notesview';
import AiView from './views/aiview';
import AnalyticsView from './views/analyticsview';
import ProjectsView from './views/projectsview';
import TeamView from './views/teamview';
import SettingsView from './views/settingsview';
import NotFoundView from './views/notfoundview';

/**
 * Every app page is always mounted, hidden with the plain [hidden] attribute,
 * same as design-kit/preview's own <section class="page" hidden> sections -
 * only one toggles visible, nothing remounts on navigation. The desk and the
 * app chrome are both always mounted too, so the flight between them (next
 * up) can animate across both at once instead of swapping them out.
 */
function AppBody() {
  const { route, chromeReady } = useAppRouter();
  const loginRef = useRef<LoginDialogHandle>(null);

  // One delegated listener for every [data-login] button, same as the
  // preview's single document-level click handler - the desk, the footer and
  // Settings all just mark their buttons, none of them owns the dialog.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (target.closest('[data-login]')) loginRef.current?.open(!!target.closest('#p-settings'));
    }
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  if (route.view === 'not-found') {
    return <NotFoundView />;
  }

  return (
    <>
      <DeskView />
      {chromeReady && (
        <AppChrome view={route.view}>
          <BoardView hidden={route.view !== 'board'} projectId={route.projectId} taskId={route.taskId} />
          <FocusView hidden={route.view !== 'focus'} />
          <NotesView hidden={route.view !== 'notes'} noteId={route.noteId} />
          <AiView hidden={route.view !== 'ai'} />
          <AnalyticsView hidden={route.view !== 'analytics'} />
          <ProjectsView hidden={route.view !== 'projects'} />
          <TeamView hidden={route.view !== 'team'} />
          <SettingsView hidden={route.view !== 'settings'} />
        </AppChrome>
      )}
      <div id="say" role="status" />
      <LoginDialog ref={loginRef} />
    </>
  );
}

export default function AppShell({ initialPath }: { initialPath: string }) {
  // The demo's data (localStorage, relative "time ago" labels) only exists on
  // the client, so the server and the client's first hydration-matching pass
  // both render nothing here - the real content appears right after mount,
  // avoiding any server/client text mismatch.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  return (
    <AppRouterProvider initialPath={initialPath}>
      <AppBody />
    </AppRouterProvider>
  );
}
