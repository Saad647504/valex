/**
 * One entry per mounted route (see src/lib/routeRegistry.ts), declaring
 * who may call it. routePermissions.test.ts fails if a live route has no
 * entry here, or an entry here no longer matches a live route - so a new
 * route with no corresponding entry breaks the test suite immediately,
 * rather than quietly shipping unreviewed.
 *
 * Three shapes:
 *  - 'public': no account needed at all.
 *  - 'authenticated': any logged-in account; scoping is by ownership or
 *    sharing (a note, a task, a project membership checked by hand), not
 *    by a project role in the URL itself, so the six-tier project matrix
 *    below doesn't apply to it - routePermissions.test.ts only checks
 *    that a logged-out call is rejected and a logged-in one isn't.
 *  - 'project': gated by requireProjectRole (or the equivalent manual
 *    check) on a :projectId path segment. minRole is the lowest project
 *    role that may call it; routePermissionMatrix.test.ts builds one
 *    fresh project with every tier of membership and asserts: no login
 *    -> 401, an authenticated stranger with no role at all -> 404, a
 *    role below minRole -> 403, minRole and above -> let through.
 */

export type ProjectRole = 'VIEWER' | 'MEMBER' | 'ADMIN' | 'OWNER';

export interface PublicRoute {
  kind: 'public';
}

export interface AuthenticatedRoute {
  kind: 'authenticated';
}

export interface ProjectRequestContext {
  projectId: string;
  /**
   * The fixture's plain MEMBER-tier user's id - a safe target for a
   * route that must avoid touching the caller themselves or the owner
   * (a role change, say), so buildRequest doesn't have to look that
   * user up by querying for a role that may have already changed by the
   * time a later tier's call runs buildRequest again.
   */
  memberUserId: string;
  /** A column in the fixture project, and a second one to move a task into. */
  columnId: string;
  secondColumnId: string;
  /** A task already sitting in columnId, owned by the fixture - safe to read, update or move repeatedly. */
  taskId: string;
  /** A checklist item already on taskId - safe to read or PATCH (toggle) repeatedly; never deleted by a route under test here. */
  checklistItemId: string;
}

export interface ProjectRouteRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
}

export interface ProjectRoute {
  kind: 'project';
  minRole: ProjectRole;
  /**
   * How to build the actual request for this route. Defaults to a GET
   * at the route's own path with :projectId substituted. Routes with a
   * second path segment (an invitation id, a member's user id, an
   * email) or a request body need to supply this themselves, using
   * whatever the matrix's shared fixture seeded (see
   * routePermissionMatrix.test.ts's buildProjectFixture).
   */
  buildRequest?: (ctx: ProjectRequestContext) => ProjectRouteRequest | Promise<ProjectRouteRequest>;
  /**
   * Tiers at or above minRole to skip the "this must succeed" check for,
   * because the route has its own narrower business rule that blocks
   * that specific tier for a reason unrelated to the project-role gate
   * under test here (already covered by that route's own test file).
   */
  skipSuccessFor?: ProjectRole[];
}

export type RoutePermission = PublicRoute | AuthenticatedRoute | ProjectRoute;

const projectPath = (ctx: ProjectRequestContext, path: string) => path.replace(':projectId', ctx.projectId);

export const ROUTE_PERMISSIONS: Record<string, RoutePermission> = {
  // auth
  'POST /api/auth/register': { kind: 'public' },
  'POST /api/auth/login': { kind: 'public' },
  'GET /api/auth/me': { kind: 'authenticated' },

  // github (see github.routes.ts) - connect/callback/finish/disconnect
  // all 503 in a test env with no GitHub App configured, even for a
  // role that would otherwise pass, so their "must succeed" check is
  // skipped for every tier the role gate itself lets through.
  'GET /api/github/config': { kind: 'public' },
  'POST /api/github/webhook': { kind: 'public' },
  'POST /api/github/account/link/start': { kind: 'authenticated' },
  'POST /api/github/account/link/callback': { kind: 'authenticated' },
  'GET /api/github/account/link': { kind: 'authenticated' },
  'DELETE /api/github/account/link': { kind: 'authenticated' },
  'POST /api/github/projects/:projectId/connect/start': {
    kind: 'project',
    minRole: 'ADMIN',
    skipSuccessFor: ['ADMIN', 'OWNER'],
    buildRequest: (ctx) => ({
      method: 'POST',
      path: `/api/github/projects/${ctx.projectId}/connect/start`,
      body: { redirectUri: 'https://valex.example/callback' },
    }),
  },
  'POST /api/github/projects/:projectId/connect/callback': {
    kind: 'project',
    minRole: 'ADMIN',
    skipSuccessFor: ['ADMIN', 'OWNER'],
    buildRequest: (ctx) => ({
      method: 'POST',
      path: `/api/github/projects/${ctx.projectId}/connect/callback`,
      body: { code: 'matrix-code', state: 'matrix-state', redirectUri: 'https://valex.example/callback' },
    }),
  },
  'POST /api/github/projects/:projectId/connect/finish': {
    kind: 'project',
    minRole: 'ADMIN',
    skipSuccessFor: ['ADMIN', 'OWNER'],
    buildRequest: (ctx) => ({
      method: 'POST',
      path: `/api/github/projects/${ctx.projectId}/connect/finish`,
      body: { pickToken: 'matrix-pick-token', repositoryId: 1 },
    }),
  },
  'POST /api/github/projects/:projectId/disconnect': {
    kind: 'project',
    minRole: 'ADMIN',
    buildRequest: (ctx) => ({ method: 'POST', path: `/api/github/projects/${ctx.projectId}/disconnect` }),
  },
  'GET /api/github/projects/:projectId/status': {
    kind: 'project',
    minRole: 'VIEWER',
    buildRequest: (ctx) => ({ method: 'GET', path: `/api/github/projects/${ctx.projectId}/status` }),
  },

  // projects
  'GET /api/projects': { kind: 'authenticated' },
  'POST /api/projects': { kind: 'authenticated' },
  'GET /api/projects/:projectId': { kind: 'project', minRole: 'VIEWER' },
  'PUT /api/projects/:projectId': {
    kind: 'project',
    minRole: 'OWNER',
    buildRequest: (ctx) => ({ method: 'PUT', path: projectPath(ctx, '/api/projects/:projectId'), body: { description: 'Matrix check' } }),
  },
  'DELETE /api/projects/:projectId': {
    kind: 'project',
    minRole: 'OWNER',
    buildRequest: (ctx) => ({ method: 'DELETE', path: projectPath(ctx, '/api/projects/:projectId') }),
  },
  'GET /api/projects/:projectId/activity': { kind: 'project', minRole: 'VIEWER' },

  // tasks - keyed by a task id, not a :projectId path segment, so each
  // needs its own buildRequest to find the project through the
  // fixture's task instead of substituting :projectId directly. Reads
  // are VIEWER+; every write is MEMBER+ (a Viewer only looks).
  'GET /api/tasks': { kind: 'authenticated' },
  'POST /api/tasks': {
    kind: 'project',
    minRole: 'MEMBER',
    buildRequest: (ctx) => ({ method: 'POST', path: '/api/tasks', body: { title: 'Matrix task', projectId: ctx.projectId, columnId: ctx.columnId } }),
  },
  'PATCH /api/tasks/:id': {
    kind: 'project',
    minRole: 'MEMBER',
    buildRequest: (ctx) => ({ method: 'PATCH', path: `/api/tasks/${ctx.taskId}`, body: { title: 'Matrix check' } }),
  },
  'PATCH /api/tasks/:id/move': {
    kind: 'project',
    minRole: 'MEMBER',
    buildRequest: (ctx) => ({ method: 'PATCH', path: `/api/tasks/${ctx.taskId}/move`, body: { columnId: ctx.secondColumnId } }),
  },
  'DELETE /api/tasks/:id': {
    kind: 'project',
    minRole: 'MEMBER',
    // Destructive - a fresh disposable task per call, not the fixture's
    // shared taskId, so one tier's successful delete can't 404 the next.
    buildRequest: async (ctx) => {
      const { prisma } = await import('@/lib/prisma');
      // A random high number, not nextTaskNumber(), is enough here - just
      // needs to not collide with the fixture's own task.
      const task = await prisma.task.create({
        data: {
          title: 'Matrix disposable',
          number: 100000 + Math.floor(Math.random() * 100000),
          status: 'TODO',
          priority: 'MEDIUM',
          position: 1,
          projectId: ctx.projectId,
          columnId: ctx.columnId,
          creatorId: ctx.memberUserId,
        },
      });
      return { method: 'DELETE', path: `/api/tasks/${task.id}` };
    },
  },
  'POST /api/tasks/:id/auto-assign': {
    kind: 'project',
    minRole: 'MEMBER',
    buildRequest: (ctx) => ({ method: 'POST', path: `/api/tasks/${ctx.taskId}/auto-assign` }),
  },
  'GET /api/tasks/:taskId/comments': {
    kind: 'project',
    minRole: 'VIEWER',
    buildRequest: (ctx) => ({ method: 'GET', path: `/api/tasks/${ctx.taskId}/comments` }),
  },
  'POST /api/tasks/:taskId/comments': {
    kind: 'project',
    minRole: 'MEMBER',
    buildRequest: (ctx) => ({ method: 'POST', path: `/api/tasks/${ctx.taskId}/comments`, body: { content: 'Matrix comment' } }),
  },
  'GET /api/tasks/:taskId/checklist': {
    kind: 'project',
    minRole: 'VIEWER',
    buildRequest: (ctx) => ({ method: 'GET', path: `/api/tasks/${ctx.taskId}/checklist` }),
  },
  'POST /api/tasks/:taskId/checklist': {
    kind: 'project',
    minRole: 'MEMBER',
    buildRequest: (ctx) => ({ method: 'POST', path: `/api/tasks/${ctx.taskId}/checklist`, body: { text: 'Matrix item' } }),
  },
  'PATCH /api/tasks/:taskId/checklist/:itemId': {
    kind: 'project',
    minRole: 'MEMBER',
    buildRequest: (ctx) => ({ method: 'PATCH', path: `/api/tasks/${ctx.taskId}/checklist/${ctx.checklistItemId}`, body: { completed: true } }),
  },
  'DELETE /api/tasks/:taskId/checklist/:itemId': {
    kind: 'project',
    minRole: 'MEMBER',
    // Destructive - a fresh disposable item per call, same reasoning as the task delete above.
    buildRequest: async (ctx) => {
      const { prisma } = await import('@/lib/prisma');
      const item = await prisma.checklistItem.create({ data: { text: 'Matrix disposable item', taskId: ctx.taskId, position: Math.random() * 1000 + 1000 } });
      return { method: 'DELETE', path: `/api/tasks/${ctx.taskId}/checklist/${item.id}` };
    },
  },

  // notes - a personal (optionally project-shared) resource, scoped by
  // ownership/sharing rather than by project role.
  'GET /api/notes': { kind: 'authenticated' },
  'POST /api/notes': { kind: 'authenticated' },
  'GET /api/notes/:noteId': { kind: 'authenticated' },
  'PATCH /api/notes/:noteId': { kind: 'authenticated' },
  'DELETE /api/notes/:noteId': { kind: 'authenticated' },

  // focus sessions - personal; any project/task reference is a body
  // field checked by hand, not a :projectId path segment.
  'GET /api/sessions/active': { kind: 'authenticated' },
  'POST /api/sessions/start': { kind: 'authenticated' },
  'POST /api/sessions/:id/pause': { kind: 'authenticated' },
  'POST /api/sessions/:id/resume': { kind: 'authenticated' },
  'POST /api/sessions/:id/complete': { kind: 'authenticated' },

  // analytics
  'GET /api/analytics/me': { kind: 'authenticated' },
  'GET /api/analytics/project/:projectId': { kind: 'project', minRole: 'VIEWER' },

  // users
  'GET /api/users/me': { kind: 'authenticated' },
  'GET /api/users/search': { kind: 'authenticated' },
  'PUT /api/users/profile': { kind: 'authenticated' },
  'PUT /api/users/password': { kind: 'authenticated' },
  'DELETE /api/users/me': { kind: 'authenticated' },

  // team - invitations and colleagues are addressed by their own id
  // (and scoped to the caller by hand), not by :projectId.
  'GET /api/team/invitations/pending': { kind: 'authenticated' },
  'POST /api/team/invitations/:invitationId/accept': { kind: 'authenticated' },
  'POST /api/team/invitations/:invitationId/decline': { kind: 'authenticated' },
  // The "Copy invite link" route - a stranger with the link but no
  // account yet must be able to see who invited them before signing up.
  'GET /api/team/invitations/by-token/:token': { kind: 'public' },
  'POST /api/team/invitations/by-token/:token/accept': { kind: 'authenticated' },
  'POST /api/team/invitations/by-token/:token/decline': { kind: 'authenticated' },
  'GET /api/team/colleagues': { kind: 'authenticated' },
  'DELETE /api/team/colleagues/:colleagueId': { kind: 'authenticated' },
  'POST /api/team/invite': { kind: 'authenticated' },

  'GET /api/team/projects/:projectId/invitations': { kind: 'project', minRole: 'ADMIN' },
  'DELETE /api/team/projects/:projectId/invitations/:invitationId': {
    kind: 'project',
    minRole: 'ADMIN',
    buildRequest: async (ctx) => {
      const { prisma } = await import('@/lib/prisma');
      const crypto = await import('crypto');
      const invitation = await prisma.projectInvitation.create({
        data: {
          email: `matrix-${crypto.randomBytes(6).toString('hex')}@example.com`,
          role: 'MEMBER',
          projectId: ctx.projectId,
          inviterId: (await prisma.project.findUniqueOrThrow({ where: { id: ctx.projectId }, select: { ownerId: true } })).ownerId,
          token: crypto.randomBytes(32).toString('hex'),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      return { method: 'DELETE', path: `/api/team/projects/${ctx.projectId}/invitations/${invitation.id}` };
    },
  },
  'GET /api/team/projects/:projectId/members': { kind: 'project', minRole: 'VIEWER' },
  'GET /api/team/projects/:projectId/can-invite/:email': {
    kind: 'project',
    minRole: 'ADMIN',
    buildRequest: (ctx) => ({ method: 'GET', path: `/api/team/projects/${ctx.projectId}/can-invite/matrix-check@example.com` }),
  },
  'DELETE /api/team/projects/:projectId/members/:userId': {
    kind: 'project',
    minRole: 'ADMIN',
    buildRequest: async (ctx) => {
      const { prisma } = await import('@/lib/prisma');
      const { hashPassword } = await import('@/lib/auth');
      const disposable = await prisma.user.create({
        data: {
          email: `matrix-removable-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
          username: `matrix_removable_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          firstName: 'Removable',
          lastName: 'Fixture',
          password: await hashPassword('irrelevant-password-1'),
        },
      });
      await prisma.projectMember.create({ data: { userId: disposable.id, projectId: ctx.projectId, role: 'MEMBER' } });
      return { method: 'DELETE', path: `/api/team/projects/${ctx.projectId}/members/${disposable.id}` };
    },
  },
  'POST /api/team/projects/:projectId/leave': {
    kind: 'project',
    minRole: 'VIEWER',
    buildRequest: (ctx) => ({ method: 'POST', path: `/api/team/projects/${ctx.projectId}/leave` }),
    // The project owner leaving their own project is refused outright
    // (BadRequestError, 400) - a business rule, not a role-gate failure.
    // Covered by team.routes.test.ts's own "owner cannot leave" test.
    skipSuccessFor: ['OWNER'],
  },
  'PUT /api/team/projects/:projectId/members/:userId/role': {
    kind: 'project',
    minRole: 'ADMIN',
    // Targets the fixture's plain MEMBER, never the caller or the
    // owner - changing either of those is blocked by a narrower rule
    // (see team.routes.test.ts) that's orthogonal to the role gate this
    // matrix checks.
    buildRequest: (ctx) => ({ method: 'PUT', path: `/api/team/projects/${ctx.projectId}/members/${ctx.memberUserId}/role`, body: { role: 'VIEWER' } }),
  },

  // notifications
  'GET /api/notifications': { kind: 'authenticated' },
  'PUT /api/notifications/:notificationId/read': { kind: 'authenticated' },
  'PUT /api/notifications/read-all': { kind: 'authenticated' },

  // search
  'POST /api/search': { kind: 'authenticated' },
  'POST /api/search/tasks': { kind: 'authenticated' },

  // ai
  // No account for the demo at all - its own IP-limited route instead.
  'POST /api/ai/demo/chat': { kind: 'public' },
  'GET /api/ai/insights': { kind: 'authenticated' },
  'POST /api/ai/chat': { kind: 'authenticated' },
  'POST /api/ai/suggest-tasks': { kind: 'authenticated' },
  'POST /api/ai/analyze-task': { kind: 'authenticated' },
};
