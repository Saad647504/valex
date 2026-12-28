export type ViewId =
  | 'desk'
  | 'board'
  | 'focus'
  | 'notes'
  | 'ai'
  | 'analytics'
  | 'projects'
  | 'team'
  | 'settings'
  | 'invite'
  | 'github-callback'
  | 'not-found';

export interface ResolvedRoute {
  view: ViewId;
  projectId?: string;
  taskId?: string;
  noteId?: string;
  inviteToken?: string;
  path: string;
}

interface Redirect {
  path: string;
}

const LEGACY_REDIRECTS: Record<string, string> = {
  '/app/colleagues': '/app/team',
  '/app/people': '/app/team',
  '/app/search': '/app/board',
  '/app/notifications': '/app/board',
  '/app/board/projects': '/app/projects',
};

function withSearch(path: string, search: string): string {
  return search ? `${path}${path.includes('?') ? '&' : '?'}${search.replace(/^\?/, '')}` : path;
}

export function resolveRoute(pathname: string, search: string): ResolvedRoute | Redirect {
  const clean = (pathname.replace(/\/+$/, '') || '/').toLowerCase();

  if (clean in LEGACY_REDIRECTS) {
    return { path: withSearch(LEGACY_REDIRECTS[clean], search) };
  }

  if (clean === '/') {
    return { view: 'desk', path: '/' };
  }

  if (clean === '/app' || clean === '/app/board') {
    const params = new URLSearchParams(search);
    const taskId = params.get('task') ?? undefined;
    return { view: 'board', taskId, path: withSearch('/app/board', search) };
  }

  const boardMatch = clean.match(/^\/app\/board\/([^/]+)$/);
  if (boardMatch) {
    const params = new URLSearchParams(search);
    const taskId = params.get('task') ?? undefined;
    return {
      view: 'board',
      projectId: decodeURIComponent(boardMatch[1]),
      taskId,
      path: withSearch(clean, search),
    };
  }

  const inviteMatch = clean.match(/^\/invite\/([^/]+)$/);
  if (inviteMatch) {
    return { view: 'invite', inviteToken: decodeURIComponent(inviteMatch[1]), path: withSearch(clean, search) };
  }

  // The one fixed GitHub OAuth callback address (BUILD.md Phase 4
  // review point 1) - every flow (connect a project, link an account)
  // lands here, with no query of its own beyond what GitHub itself
  // appended (?code=&state=, or ?error=&state=).
  if (clean === '/app/github') {
    return { view: 'github-callback', path: withSearch(clean, search) };
  }

  if (clean === '/app/notes') {
    const params = new URLSearchParams(search);
    const noteId = params.get('note') ?? undefined;
    return { view: 'notes', noteId, path: withSearch('/app/notes', search) };
  }

  const simple: Record<string, ViewId> = {
    '/app/focus': 'focus',
    '/app/ai': 'ai',
    '/app/analytics': 'analytics',
    '/app/projects': 'projects',
    '/app/team': 'team',
    '/app/settings': 'settings',
  };
  if (clean in simple) {
    return { view: simple[clean], path: withSearch(clean, search) };
  }

  return { view: 'not-found', path: withSearch(clean, search) };
}

export function isRedirect(r: ResolvedRoute | Redirect): r is Redirect {
  return !('view' in r);
}
