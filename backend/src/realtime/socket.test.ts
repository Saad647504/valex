import http from 'http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import type { Server as SocketIOServer } from 'socket.io';
import { loadEnv } from '@/config/env';
import { signToken } from '@/lib/auth';
import { hashPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  activeExpiryTimerCountForTests,
  createSocketServer,
  disconnectUserSockets,
  kickFromProject,
  MAX_SETTIMEOUT_MS,
  projectRoom,
  scheduleSocketExpiry,
} from '@/realtime/socket';
import jwt from 'jsonwebtoken';

const env = loadEnv();
let httpServer: http.Server;
let io: SocketIOServer;
let baseUrl: string;

const testUserIds: string[] = [];
const clients: ClientSocket[] = [];

function connectClient(token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = ioClient(baseUrl, { auth: { token }, transports: ['websocket'] });
    clients.push(client);
    client.on('connect', () => resolve(client));
    client.on('connect_error', reject);
  });
}

beforeAll(async () => {
  httpServer = http.createServer();
  io = createSocketServer(httpServer, env);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const address = httpServer.address();
  if (address && typeof address === 'object') baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
});

afterAll(async () => {
  io.close();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await prisma.project.deleteMany({ where: { ownerId: { in: testUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-socket-${label}-${Date.now()}@example.com`,
      username: `vitest_socket_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  testUserIds.push(user.id);
  return { user, token: signToken({ userId: user.id }, env) };
}

describe('realtime project rooms', () => {
  it('refuses a connection with no token, or a bad one', async () => {
    const bad = ioClient(baseUrl, { auth: { token: 'not-a-real-token' }, transports: ['websocket'] });
    clients.push(bad);
    await expect(
      new Promise((resolve, reject) => {
        bad.on('connect_error', resolve);
        bad.on('connect', () => reject(new Error('should not have connected')));
      })
    ).resolves.toBeTruthy();
  });

  it('only a real project member actually joins the room - a stranger\'s join is silently refused', async () => {
    const owner = await makeUser('owner');
    const stranger = await makeUser('stranger');
    const project = await prisma.project.create({ data: { name: 'Socket Project', key: 'SK1', ownerId: owner.user.id } });

    const ownerSocket = await connectClient(owner.token);
    const strangerSocket = await connectClient(stranger.token);

    ownerSocket.emit('join-project', project.id);
    strangerSocket.emit('join-project', project.id);
    await new Promise((resolve) => setTimeout(resolve, 150));

    const room = io.sockets.adapter.rooms.get(projectRoom(project.id));
    expect(room?.has(ownerSocket.id!)).toBe(true);
    expect(room?.has(strangerSocket.id!)).toBeFalsy();
  });

  it('kickFromProject removes a member\'s socket from the room at once', async () => {
    const owner = await makeUser('ownerKick');
    const member = await makeUser('memberKick');
    const project = await prisma.project.create({ data: { name: 'Kick Project', key: 'SK2', ownerId: owner.user.id } });
    await prisma.projectMember.create({ data: { userId: member.user.id, projectId: project.id, role: 'MEMBER' } });

    const memberSocket = await connectClient(member.token);
    memberSocket.emit('join-project', project.id);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(io.sockets.adapter.rooms.get(projectRoom(project.id))?.has(memberSocket.id!)).toBe(true);

    kickFromProject(io, project.id, member.user.id);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(io.sockets.adapter.rooms.get(projectRoom(project.id))?.has(memberSocket.id!)).toBeFalsy();
  });

  it('refuses to even connect with a token issued before the password was last changed', async () => {
    const user = await makeUser('stalePassword');
    const staleToken = jwt.sign({ userId: user.user.id, iat: Math.floor(Date.now() / 1000) - 10 }, env.jwtSecret, {
      expiresIn: env.jwtExpiresIn,
    } as jwt.SignOptions);
    await prisma.user.update({ where: { id: user.user.id }, data: { passwordChangedAt: new Date() } });

    const bad = ioClient(baseUrl, { auth: { token: staleToken }, transports: ['websocket'] });
    clients.push(bad);
    await expect(
      new Promise((resolve, reject) => {
        bad.on('connect_error', resolve);
        bad.on('connect', () => reject(new Error('should not have connected')));
      })
    ).resolves.toBeTruthy();
  });

  it('disconnectUserSockets actually disconnects the socket, not just removes it from rooms', async () => {
    const user = await makeUser('toDisconnect');
    const socket = await connectClient(user.token);
    const disconnected = new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));

    disconnectUserSockets(io, user.user.id);
    await disconnected;
    expect(socket.connected).toBe(false);
  });

  it("a socket is force-disconnected once its token's own expiry time arrives, even though the connection itself never re-checks", async () => {
    const user = await makeUser('expiring');
    const shortLivedToken = jwt.sign({ userId: user.user.id }, env.jwtSecret, { expiresIn: '1s' });
    const socket = await connectClient(shortLivedToken);
    const disconnected = new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));

    await Promise.race([disconnected, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), 3000))]);
    expect(socket.connected).toBe(false);
  });

  it('clears the expiry timer once the socket disconnects on its own, instead of leaking it', async () => {
    const user = await makeUser('timerCleanup');
    const longLivedToken = jwt.sign({ userId: user.user.id }, env.jwtSecret, { expiresIn: '1h' });
    const before = activeExpiryTimerCountForTests();

    const socket = await connectClient(longLivedToken);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(activeExpiryTimerCountForTests()).toBe(before + 1);

    const serverSideDisconnected = new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));
    socket.disconnect();
    await serverSideDisconnected;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(activeExpiryTimerCountForTests()).toBe(before);
  });
});

describe('scheduleSocketExpiry - token lifetimes past setTimeout\'s own ~24.8 day ceiling', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('never disconnects early just because the real remaining time overflows a single setTimeout', () => {
    vi.useFakeTimers();
    const disconnect = vi.fn();
    const fakeSocket = { data: {}, disconnect } as unknown as Parameters<typeof scheduleSocketExpiry>[0];
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    expect(THIRTY_DAYS_MS).toBeGreaterThan(MAX_SETTIMEOUT_MS);

    scheduleSocketExpiry(fakeSocket, Date.now() + THIRTY_DAYS_MS);

    // A single setTimeout can't wait this long - node would otherwise
    // overflow its internal 32-bit delay and fire almost immediately.
    vi.advanceTimersByTime(MAX_SETTIMEOUT_MS + 1000);
    expect(disconnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(THIRTY_DAYS_MS);
    expect(disconnect).toHaveBeenCalledWith(true);
  });
});
