// API client and utilities - Prefer env base URL, fallback to Next.js proxy
//
// Every endpoint below is written as "/api/...". NEXT_PUBLIC_API_BASE is the
// backend's origin (e.g. "https://api.example.com"), not a path prefix, so we
// strip an accidental trailing "/api" to avoid building "/api/api/...".
const RAW_API_BASE = process.env.NEXT_PUBLIC_API_BASE || '';
const API_BASE = RAW_API_BASE.replace(/\/api\/?$/, '').replace(/\/$/, '');

// Store JWT token
let authToken: string | null = null;

export const setAuthToken = (token: string | null) => {
  authToken = token;
  if (token) {
    localStorage.setItem('auth_token', token);
  } else {
    localStorage.removeItem('auth_token');
  }
};

export const getAuthToken = (): string | null => {
  if (authToken) return authToken;
  if (typeof window !== 'undefined') {
    authToken = localStorage.getItem('auth_token');
  }
  return authToken;
};

// Free-tier backend hosts (e.g. Render) spin the server down after a period
// of inactivity and take up to ~a minute to wake back up on the next
// request. Rather than let that look like a hang or a broken app, flag any
// request that's still pending past SLOW_REQUEST_MS so the UI can show a
// "waking up the server" screen instead of silence, with a hard timeout so
// a truly dead backend fails with a clear message instead of hanging forever.
export const SLOW_REQUEST_EVENT = 'api:slow-request';
const SLOW_REQUEST_MS = 3000;
export const REQUEST_TIMEOUT_MS = 60000;
let activeSlowRequests = 0;

export interface SlowRequestDetail {
  slow: boolean;
  elapsedMs?: number;
}

const dispatchSlowState = (detail: SlowRequestDetail) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<SlowRequestDetail>(SLOW_REQUEST_EVENT, { detail }));
  }
};

// A session that really ended - a 401 on a request that carried a
// token, meaning the server itself rejected it
// (expired, password changed elsewhere, account deleted), as opposed to
// never having had one, or a login/register attempt's own "wrong
// password" (handled locally by that form, not here). Dispatched once,
// centrally, so every caller - not just the one that happened to notice -
// reacts the same way: auth.tsx clears the stale token and shows the
// login dialog with this reason, instead of quietly falling back to the
// demo as if nothing happened.
export const SESSION_ENDED_EVENT = 'api:session-ended';
export interface SessionEndedDetail {
  reason: string;
}

export interface ApiError extends Error {
  status?: number;
  code?: string;
  body?: { error?: string; message?: string };
}

// Generic API request helper
const apiRequest = async (endpoint: string, options: RequestInit = {}) => {
  const token = getAuthToken();
  const fullUrl = `${API_BASE}${endpoint}`;
  const startedAt = Date.now();
  const controller = new AbortController();

  const config: RequestInit = {
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...options.headers,
    },
    ...options,
    signal: controller.signal,
  };

  let countedAsSlow = false;
  let progressTimer: ReturnType<typeof setInterval> | undefined;
  const slowTimer = setTimeout(() => {
    countedAsSlow = true;
    activeSlowRequests += 1;
    if (activeSlowRequests === 1) {
      dispatchSlowState({ slow: true, elapsedMs: Date.now() - startedAt });
      progressTimer = setInterval(() => {
        dispatchSlowState({ slow: true, elapsedMs: Date.now() - startedAt });
      }, 250);
    }
  }, SLOW_REQUEST_MS);
  const timeoutTimer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(fullUrl, config);

    if (!response.ok) {
      const errorBody: { error?: string; message?: string } = await response.json().catch(() => ({ error: 'Network error' }));
      if (response.status === 401 && token && !endpoint.startsWith('/api/auth/')) {
        setAuthToken(null);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent<SessionEndedDetail>(SESSION_ENDED_EVENT, {
              detail: { reason: errorBody.error || 'Your session ended. Please log in again.' },
            })
          );
        }
      }
      const err = new Error(errorBody.error || `HTTP ${response.status}`) as ApiError;
      err.status = response.status;
      err.body = errorBody;
      throw err;
    }

    return await response.json();
  } catch (fetchError: unknown) {
    const err = fetchError as ApiError | null;
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error('The server is taking too long to respond. Please try again in a moment.') as ApiError;
      timeoutErr.code = 'TIMEOUT';
      // eslint-disable-next-line no-console
      console.error('API: Request timed out:', fullUrl);
      throw timeoutErr;
    }
    // A 4xx here is an expected, already-handled outcome (wrong password,
    // duplicate email, validation failure, etc.) - the caller shows
    // fetchError.body.error to the user, so logging it as a console error
    // would misreport normal user-input rejection as a bug. Only genuine
    // faults (network failure, no status at all, or a 5xx) get logged.
    if (typeof err?.status !== 'number' || err.status >= 500) {
      // eslint-disable-next-line no-console
      console.error('API: Fetch failed:', fetchError);
    }
    throw fetchError;
  } finally {
    clearTimeout(slowTimer);
    clearTimeout(timeoutTimer);
    if (progressTimer) clearInterval(progressTimer);
    if (countedAsSlow) {
      activeSlowRequests -= 1;
      if (activeSlowRequests === 0) dispatchSlowState({ slow: false });
    }
  }
};

// Fire-and-forget ping to start waking a sleeping free-tier backend as early
// as possible (e.g. on landing page load), well before the user takes any
// action that actually needs it. Deliberately bypasses apiRequest - this
// should never trigger the slow-request UI on its own.
export const pingBackendHealth = () => {
  if (typeof window === 'undefined') return;
  fetch(`${API_BASE}/health`).catch(() => {});
};

// Auth APIs
export const authAPI = {
  login: async (email: string, password: string) => {
    const response = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    if (response.token) {
      setAuthToken(response.token);
    }
    return response;
  },

  register: (userData: {
    firstName: string;
    lastName: string;
    email: string;
    username?: string;
    password: string;
  }) => apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(userData),
  }),

  logout: () => {
    setAuthToken(null);
  },

  getMe: () => apiRequest('/api/auth/me'),

  demoLogin: async () => {
    const response = await apiRequest('/api/auth/demo', { method: 'POST' });
    if (response.token) {
      setAuthToken(response.token);
    }
    return response;
  },
};

// Project APIs
export const projectAPI = {
  getProjects: () => apiRequest('/api/projects'),
  
  getProject: (projectId: string) => apiRequest(`/api/projects/${projectId}`),
  
  getProjectByKey: (projectKey: string) => apiRequest(`/api/projects/key/${projectKey}`),
  
  createProject: (projectData: {
    name: string;
    description?: string;
    key: string;
    color?: string;
  }) => apiRequest('/api/projects', {
    method: 'POST',
    body: JSON.stringify(projectData),
  }),

  deleteProject: (projectId: string) => apiRequest(`/api/projects/${projectId}`, {
    method: 'DELETE',
  }),

  updateProject: (projectId: string, projectData: { name?: string; description?: string; key?: string }) =>
    apiRequest(`/api/projects/${projectId}`, {
      method: 'PUT',
      body: JSON.stringify(projectData),
    }),

  getActivity: (projectId: string) => apiRequest(`/api/projects/${projectId}/activity`),
};

// Task APIs
export const taskAPI = {
  createTask: (taskData: {
    title: string;
    description?: string;
    projectId: string;
    columnId: string;
    assigneeId?: string;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    estimatedMinutes?: number;
    dueDate?: string | null;
    useAI?: boolean;
    // Round-tripped by the server (never stored) in both the HTTP
    // response and the live task-created event, so whichever of those
    // two a creating tab sees first can match the other to this exact
    // create - see serverstore.ts's createTask()/settleCreatedTask().
    clientId?: string;
  }) => apiRequest('/api/tasks', {
    method: 'POST',
    body: JSON.stringify(taskData),
  }),

  updateTask: (taskId: string, taskData: {
    title?: string;
    description?: string;
    assigneeId?: string | null;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    estimatedMinutes?: number | null;
    dueDate?: string | null;
  }) => apiRequest(`/api/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify(taskData),
  }),

  moveTask: (taskId: string, moveData: {
    columnId: string;
    position: number;
    fromColumn: string;
  }) => apiRequest(`/api/tasks/${taskId}/move`, {
    method: 'PATCH',
    body: JSON.stringify(moveData),
  }),
  autoAssign: (taskId: string) => apiRequest(`/api/tasks/${taskId}/auto-assign`, {
    method: 'POST'
  }),

  deleteTask: (taskId: string) => apiRequest(`/api/tasks/${taskId}`, {
    method: 'DELETE',
  }),

  // Matches the real move route's shape ({columnId, afterTaskId}) - added
  // alongside the older moveTask above rather than changing it, since that
  // one's still called from the pre-redesign (now unreachable) UI.
  moveTaskTo: (taskId: string, moveData: { columnId: string; afterTaskId: string | null | undefined }) =>
    apiRequest(`/api/tasks/${taskId}/move`, {
      method: 'PATCH',
      body: JSON.stringify(moveData),
    }),

  getComments: (taskId: string) => apiRequest(`/api/tasks/${taskId}/comments`),

  addComment: (taskId: string, content: string, clientId?: string) => apiRequest(`/api/tasks/${taskId}/comments`, {
    method: 'POST',
    body: JSON.stringify({ content, clientId }),
  }),

  getChecklist: (taskId: string) => apiRequest(`/api/tasks/${taskId}/checklist`),

  addChecklistItem: (taskId: string, text: string, clientId?: string) => apiRequest(`/api/tasks/${taskId}/checklist`, {
    method: 'POST',
    body: JSON.stringify({ text, clientId }),
  }),

  setChecklistItemDone: (taskId: string, itemId: string, completed: boolean) =>
    apiRequest(`/api/tasks/${taskId}/checklist/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    }),

  deleteChecklistItem: (taskId: string, itemId: string) => apiRequest(`/api/tasks/${taskId}/checklist/${itemId}`, {
    method: 'DELETE',
  }),
};

// Analytics APIs
export const analyticsAPI = {
  getProjectAnalytics: (projectKey: string) =>
    apiRequest(`/api/analytics/project/key/${projectKey}`),

  getPersonalAnalytics: (userId: string) =>
    apiRequest(`/api/analytics/user/${userId}`),

  // The routes above are the pre-redesign shape, left as-is for the
  // unreachable old UI. The real backend now serves these instead.
  getMyWindow: (days: 7 | 14, timezone: string) =>
    apiRequest(`/api/analytics/me?days=${days}&timezone=${encodeURIComponent(timezone)}`),

  getProjectWindow: (projectId: string, days: 7 | 14, timezone: string) =>
    apiRequest(`/api/analytics/project/${projectId}?days=${days}&timezone=${encodeURIComponent(timezone)}`),
};

// Search APIs
export const searchAPI = {
  search: (query: string, filters?: Record<string, unknown>) => apiRequest('/api/search', {
    method: 'POST',
    body: JSON.stringify({ query, ...filters }),
  }),

  searchTasks: (body: {
    projectId: string;
    filters?: Record<string, unknown>;
    page?: number;
    limit?: number;
  }) => apiRequest('/api/search/tasks', {
    method: 'POST',
    body: JSON.stringify(body),
  }),
};

// AI APIs
export const aiAPI = {
  chat: (message: string, context?: unknown) => apiRequest('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ message, context }),
  }),

  analyzeTask: (title: string, description: string, projectId: string) => apiRequest('/api/ai/analyze-task', {
    method: 'POST',
    body: JSON.stringify({ title, description, projectId }),
  }),

  suggestTasks: (projectContext: string) => apiRequest('/api/ai/suggest-tasks', {
    method: 'POST',
    body: JSON.stringify({ projectContext }),
  }),

  getInsights: () => apiRequest('/api/ai/insights'),

  // Current route shapes, project-scoped - added alongside the above
  // rather than changing it, since that's still called from the
  // pre-redesign (now unreachable) UI.
  chatInProject: (message: string, projectId: string) => apiRequest('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ message, projectId }),
  }),

  suggestTasksForProject: (projectId: string, context?: string) => apiRequest('/api/ai/suggest-tasks', {
    method: 'POST',
    body: JSON.stringify({ projectId, context }),
  }),

  // No account for the demo - a plain fetch, not apiRequest, since there's
  // never an auth token to attach and this must work with none.
  demoChat: async (message: string, context: unknown) => {
    const res = await fetch(`${API_BASE}/api/ai/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, context }),
    });
    const body: { error?: string; message?: string } = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body.message || body.error || `HTTP ${res.status}`) as ApiError;
      err.status = res.status;
      err.body = body;
      throw err;
    }
    // The route always sends { message } on 200 - only the error path omits it.
    return body as { message: string };
  },
};

// Session APIs
export const sessionAPI = {
  startSession: (sessionData: {
    duration: number;
    projectId?: string;
    taskId?: string;
    sessionType?: 'FOCUS' | 'BREAK';
  }) => apiRequest('/api/sessions/start', {
    method: 'POST',
    body: JSON.stringify(sessionData),
  }),

  completeSession: (sessionId: string, data: {
    actualDuration?: number;
    notes?: string;
  }) => apiRequest(`/api/sessions/${sessionId}/complete`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  pauseSession: (sessionId: string) => apiRequest(`/api/sessions/${sessionId}/pause`, {
    method: 'POST',
  }),

  resumeSession: (sessionId: string) => apiRequest(`/api/sessions/${sessionId}/resume`, {
    method: 'POST',
  }),

  getStats: () => apiRequest('/api/sessions/stats', {
    method: 'GET',
  }),

  getActiveSession: () => apiRequest('/api/sessions/active'),
};

// Notes APIs
export const notesAPI = {
  getNotes: (search?: string, tag?: string) => {
    const params = new URLSearchParams();
    if (search) params.append('search', search);
    if (tag) params.append('tag', tag);
    const queryString = params.toString();
    return apiRequest(`/api/notes${queryString ? `?${queryString}` : ''}`);
  },

  createNote: (noteData: {
    title: string;
    content: string;
    color?: string;
    tags?: string[];
    projectId?: string;
    isPrivate?: boolean;
  }) => apiRequest('/api/notes', {
    method: 'POST',
    body: JSON.stringify(noteData),
  }),

  updateNote: (noteId: string, noteData: {
    title?: string;
    content?: string;
    color?: string;
    tags?: string[];
    projectId?: string;
    isPinned?: boolean;
    isStarred?: boolean;
    isPrivate?: boolean;
  }) => apiRequest(`/api/notes/${noteId}`, {
    method: 'PATCH',
    body: JSON.stringify(noteData),
  }),

  deleteNote: (noteId: string) => apiRequest(`/api/notes/${noteId}`, {
    method: 'DELETE',
  }),

  getNote: (noteId: string) => apiRequest(`/api/notes/${noteId}`),
};

// GitHub APIs
export type GithubConnectOutcome =
  | { status: 'needs-install'; installUrl: string }
  | { status: 'no-repositories'; installSettingsUrl?: string }
  | { status: 'pick'; pickToken: string; options: Array<{ installationId: number; repositoryId: number; repositoryFullName: string; installSettingsUrl: string }> }
  | { status: 'error'; message: string };

export type GithubCallbackResult =
  | { kind: 'account'; result: { status: 'linked'; githubLogin: string } | { status: 'error'; message: string } }
  | { kind: 'project'; projectKey: string; result: GithubConnectOutcome }
  | { kind: 'cancelled'; projectKey: string | null };

export const githubAPI = {
  // Pre-existing, unrelated to the newer GithubConnection status -
  // still used by the older GithubBadge dashboard widget, left as-is.
  getStatus: () => apiRequest('/api/github/status'),

  getConfig: (): Promise<{ enabled: boolean }> => apiRequest('/api/github/config'),

  getAccountLink: (): Promise<{ linked: boolean; githubLogin?: string }> => apiRequest('/api/github/account/link'),

  // No redirectUri here, or in connectStart below - the server builds
  // the one fixed callback address itself, it never takes one from
  // the browser.
  linkAccountStart: (): Promise<{ authorizeUrl: string }> => apiRequest('/api/github/account/link/start', { method: 'POST', body: JSON.stringify({}) }),

  unlinkAccount: () => apiRequest('/api/github/account/link', { method: 'DELETE' }),

  connectStart: (projectId: string): Promise<{ authorizeUrl: string }> =>
    apiRequest(`/api/github/projects/${projectId}/connect/start`, { method: 'POST', body: JSON.stringify({}) }),

  // The one shared landing spot for both flows - which of the two a
  // given `code`/`state` (or `error`) belongs to is decided server-side
  // from the state itself, never from the URL this was reached at.
  callback: (params: { code: string; state: string } | { error: string; state?: string }): Promise<GithubCallbackResult> =>
    apiRequest('/api/github/callback', { method: 'POST', body: JSON.stringify(params) }),

  connectFinish: (projectId: string, pickToken: string, repositoryId: number) =>
    apiRequest(`/api/github/projects/${projectId}/connect/finish`, { method: 'POST', body: JSON.stringify({ pickToken, repositoryId }) }),

  disconnect: (projectId: string) => apiRequest(`/api/github/projects/${projectId}/disconnect`, { method: 'POST' }),

  getProjectStatus: (projectId: string) => apiRequest(`/api/github/projects/${projectId}/status`),
};


// User APIs
export const userAPI = {
  searchUsers: (query: string) => apiRequest(`/api/users/search?q=${encodeURIComponent(query)}`),

  getUserProfile: (username: string) => apiRequest(`/api/users/profile/${username}`),

  getCurrentUser: () => apiRequest('/api/users/me'),

  updateProfile: (profileData: {
    firstName?: string;
    lastName?: string;
    username?: string;
    email?: string;
    avatar?: string;
    avatarColor?: string;
    chosenDesk?: string;
    reducedMotion?: boolean;
    currentPassword?: string;
  }) => apiRequest('/api/users/profile', {
    method: 'PUT',
    body: JSON.stringify(profileData),
  }),

  updatePassword: (passwordData: {
    currentPassword: string;
    newPassword: string;
  }) => apiRequest('/api/users/password', {
    method: 'PUT',
    body: JSON.stringify(passwordData),
  }),

  inviteUserToProject: (projectId: string, userData: {
    userId: string;
    role?: 'MEMBER' | 'ADMIN' | 'VIEWER';
  }) => apiRequest(`/api/team/projects/${projectId}/invite-user`, {
    method: 'POST',
    body: JSON.stringify(userData),
  }),

  deleteAccount: (password: string) => apiRequest('/api/users/me', {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  }),
};

// Notifications APIs
export const notificationsAPI = {
  getNotifications: (unreadOnly = false, limit = 20) => apiRequest(`/api/notifications?unreadOnly=${unreadOnly}&limit=${limit}`),
  
  markAsRead: (notificationId: string) => apiRequest(`/api/notifications/${notificationId}/read`, {
    method: 'PUT',
  }),
  
  markAllAsRead: () => apiRequest('/api/notifications/read-all', {
    method: 'PUT',
  }),
};

// Team APIs
export const teamAPI = {
  // Send invitation by email
  sendInvitation: (projectId: string, inviteData: {
    email: string;
    role?: 'MEMBER' | 'ADMIN' | 'VIEWER';
  }) => apiRequest('/api/team/invite', {
    method: 'POST',
    body: JSON.stringify({ ...inviteData, projectId }),
  }),

  // Get project members
  getMembers: (projectId: string) => apiRequest(`/api/team/projects/${projectId}/members`),

  // Get a project's own pending invitations (admin/owner only)
  getProjectInvitations: (projectId: string) => apiRequest(`/api/team/projects/${projectId}/invitations`),

  // Remove member from project
  removeMember: (projectId: string, memberId: string) => apiRequest(`/api/team/projects/${projectId}/members/${memberId}`, {
    method: 'DELETE',
  }),

  // Leave a project you don't own
  leaveProject: (projectId: string) => apiRequest(`/api/team/projects/${projectId}/leave`, {
    method: 'POST',
  }),

  // Cancel a pending invitation by its own id
  cancelInvitation: (projectId: string, invitationId: string) =>
    apiRequest(`/api/team/projects/${projectId}/invitations/${invitationId}`, {
      method: 'DELETE',
    }),

  // Update member role
  updateMemberRole: (projectId: string, memberId: string, role: string) => apiRequest(`/api/team/projects/${projectId}/members/${memberId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  }),

  // Matches the real route's method (PUT, not PATCH) - added alongside
  // updateMemberRole above rather than changing it, since that's still
  // called from the pre-redesign (now unreachable) UI.
  setMemberRole: (projectId: string, memberId: string, role: 'ADMIN' | 'MEMBER' | 'VIEWER') =>
    apiRequest(`/api/team/projects/${projectId}/members/${memberId}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    }),

  // Get pending invitations for current user
  getPendingInvitations: () => apiRequest('/api/team/invitations/pending'),

  // Accept invitation
  acceptInvitation: (token: string) => apiRequest(`/api/team/invitations/${token}/accept`, {
    method: 'POST',
  }),

  // Decline invitation
  declineInvitation: (token: string) => apiRequest(`/api/team/invitations/${token}/decline`, {
    method: 'POST',
  }),

  // Get user's colleagues
  getColleagues: () => apiRequest('/api/team/colleagues'),

  // Remove colleague relationship
  removeColleague: (colleagueId: string) => apiRequest(`/api/team/colleagues/${colleagueId}`, {
    method: 'DELETE',
  }),

  // Check if invitation can be sent
  canInvite: (projectId: string, email: string) => apiRequest(`/api/team/projects/${projectId}/can-invite/${encodeURIComponent(email)}`),

  // The "Copy invite link" flow - looking up a link's preview needs no
  // account yet, so this one bypasses apiRequest's Authorization header
  // (harmless either way, but this can be called before any login).
  getInvitationPreview: (token: string) => apiRequest(`/api/team/invitations/by-token/${token}`),

  acceptInvitationByToken: (token: string) => apiRequest(`/api/team/invitations/by-token/${token}/accept`, {
    method: 'POST',
  }),

  declineInvitationByToken: (token: string) => apiRequest(`/api/team/invitations/by-token/${token}/decline`, {
    method: 'POST',
  }),
};

export default {
  auth: authAPI,
  projects: projectAPI,
  tasks: taskAPI,
  analytics: analyticsAPI,
  search: searchAPI,
  ai: aiAPI,
  sessions: sessionAPI,
  notes: notesAPI,
  team: teamAPI,
  users: userAPI,
  notifications: notificationsAPI,
};
