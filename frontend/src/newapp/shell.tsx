'use client';

import { AppRouterProvider, useAppRouter } from './router/useapprouter';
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

function ActiveView() {
  const { route } = useAppRouter();
  switch (route.view) {
    case 'desk':
      return <DeskView />;
    case 'board':
      return <BoardView projectId={route.projectId} taskId={route.taskId} />;
    case 'focus':
      return <FocusView />;
    case 'notes':
      return <NotesView />;
    case 'ai':
      return <AiView />;
    case 'analytics':
      return <AnalyticsView />;
    case 'projects':
      return <ProjectsView />;
    case 'team':
      return <TeamView />;
    case 'settings':
      return <SettingsView />;
    default:
      return <NotFoundView />;
  }
}

export default function AppShell({ initialPath }: { initialPath: string }) {
  return (
    <AppRouterProvider initialPath={initialPath}>
      <ActiveView />
    </AppRouterProvider>
  );
}
