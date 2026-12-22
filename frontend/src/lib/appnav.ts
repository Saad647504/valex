'use client';

import { useRouter } from 'next/navigation';

// Maps the legacy view-name navigation API (used throughout the shared
// feature components' onNavigate props) onto the new /app/* routes.
const VIEW_ROUTES: Record<string, string> = {
  projects: '/app/board',
  timer: '/app/focus',
  notes: '/app/notes',
  ai: '/app/ai',
  analytics: '/app/analytics',
  profile: '/app/settings',
  search: '/app/search',
  notifications: '/app/notifications',
  people: '/app/people',
  colleagues: '/app/colleagues',
  login: '/',
};

export function useAppNav() {
  const router = useRouter();
  return (view: string, projectId?: string) => {
    if (view === 'kanban') {
      router.push(projectId ? `/app/board/${projectId}` : '/app/board');
      return;
    }
    router.push(VIEW_ROUTES[view] || '/app/board');
  };
}
