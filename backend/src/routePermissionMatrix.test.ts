import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { ROUTE_PERMISSIONS, type ProjectRequestContext, type ProjectRole, type RoutePermission } from '@/routePermissions.manifest';

const env = loadEnv();
const app = createApp(env);

async function makeUser(label: string) {
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const user = await prisma.user.create({
    data: {
      email: `vitest-matrix-${label}-${unique}@example.com`,
      username: `vitest_matrix_${label}_${unique}`,
      firstName: `Matrix${label}`,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  return { user, token: signToken({ userId: user.id }, env) };
}

const testUserIds: string[] = [];

afterAll(async () => {
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  // Fixture debris left behind on purpose by a request that an
  // unauthorized tier never let complete (a disposable member or
  // invitation created for a mutating route, that only the authorized
  // tiers actually got to consume).
  await prisma.projectInvitation.deleteMany({ where: { email: { startsWith: 'matrix-' } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: 'matrix-removable-' } } });
  await prisma.$disconnect();
});

const ROLE_RANK: Record<ProjectRole, number> = { VIEWER: 0, MEMBER: 1, ADMIN: 2, OWNER: 3 };
const ROLES: ProjectRole[] = ['VIEWER', 'MEMBER', 'ADMIN', 'OWNER'];

let fixtureCounter = 0;

async function buildProjectFixture() {
  const label = `f${fixtureCounter++}`;
  const [owner, admin, member, viewer, stranger] = await Promise.all([
    makeUser(`${label}o`),
    makeUser(`${label}a`),
    makeUser(`${label}m`),
    makeUser(`${label}v`),
    makeUser(`${label}s`),
  ]);
  testUserIds.push(owner.user.id, admin.user.id, member.user.id, viewer.user.id, stranger.user.id);

  const project = await prisma.project.create({
    data: {
      name: `Matrix fixture ${label}`,
      key: `MX${fixtureCounter}`,
      ownerId: owner.user.id,
      columns: { create: [{ name: 'To Do', position: 1 }, { name: 'Doing', position: 2 }] },
    },
    include: { columns: true },
  });
  await prisma.projectMember.createMany({
    data: [
      { userId: admin.user.id, projectId: project.id, role: 'ADMIN' },
      { userId: member.user.id, projectId: project.id, role: 'MEMBER' },
      { userId: viewer.user.id, projectId: project.id, role: 'VIEWER' },
    ],
  });

  const [columnId, secondColumnId] = project.columns.map((c) => c.id);
  // A high, unlikely-to-collide number - real task numbers come from
  // nextTaskNumber()'s own per-project counter, starting at 1, which
  // POST /api/tasks's own matrix entry actually exercises against this
  // same project.
  const task = await prisma.task.create({
    data: { title: 'Matrix fixture task', number: 900000, status: 'TODO', priority: 'MEDIUM', position: 1, projectId: project.id, columnId, creatorId: owner.user.id },
  });
  const checklistItem = await prisma.checklistItem.create({ data: { text: 'Matrix fixture item', taskId: task.id, position: 1 } });

  const tokens: Record<ProjectRole, string> = { VIEWER: viewer.token, MEMBER: member.token, ADMIN: admin.token, OWNER: owner.token };
  const ctx: ProjectRequestContext = {
    projectId: project.id,
    memberUserId: member.user.id,
    columnId,
    secondColumnId,
    taskId: task.id,
    checklistItemId: checklistItem.id,
  };
  return { ctx, tokens, strangerToken: stranger.token };
}

async function sendRequest(token: string | undefined, spec: RoutePermission & { kind: 'project' }, routeKey: string, ctx: ProjectRequestContext) {
  const [defaultMethod, defaultPath] = routeKey.split(' ');
  const built = spec.buildRequest
    ? await spec.buildRequest(ctx)
    : { method: defaultMethod as 'GET', path: defaultPath.replace(':projectId', ctx.projectId) };

  const method = built.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
  let req = request(app)[method](built.path);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  if (built.body !== undefined) req = req.send(built.body as Record<string, unknown>);
  return req;
}

const projectRouteEntries = Object.entries(ROUTE_PERMISSIONS).filter(
  (entry): entry is [string, RoutePermission & { kind: 'project' }] => entry[1].kind === 'project'
);

describe('generated project-role permission matrix', () => {
  it.each(projectRouteEntries)('%s requires at least %s', async (routeKey, spec) => {
    const { ctx, tokens, strangerToken } = await buildProjectFixture();

    const noLogin = await sendRequest(undefined, spec, routeKey, ctx);
    expect(noLogin.status, 'no login').toBe(401);

    const stranger = await sendRequest(strangerToken, spec, routeKey, ctx);
    expect(stranger.status, 'authenticated stranger, no role at all').toBe(404);

    for (const role of ROLES) {
      const res = await sendRequest(tokens[role], spec, routeKey, ctx);
      if (ROLE_RANK[role] < ROLE_RANK[spec.minRole]) {
        expect(res.status, `${role} (below ${spec.minRole})`).toBe(403);
      } else if (spec.skipSuccessFor?.includes(role)) {
        expect([401, 403, 404], `${role} (role gate itself should not block this)`).not.toContain(res.status);
      } else {
        expect(res.status, `${role} (at/above ${spec.minRole})`).toBeLessThan(400);
      }
    }
  });
});
