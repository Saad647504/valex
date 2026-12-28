import http from 'http';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import type { Server as SocketIOServer } from 'socket.io';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { hashPassword, signToken } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createSocketServer } from '@/realtime/socket';

const env = loadEnv();
let httpServer: http.Server;
let io: SocketIOServer;
let app: ReturnType<typeof createApp>;
let baseUrl: string;

const testUserIds: string[] = [];
const clients: ClientSocket[] = [];

beforeAll(async () => {
  httpServer = http.createServer();
  io = createSocketServer(httpServer, env);
  app = createApp(env, io);
  httpServer.on('request', app);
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
  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
  await prisma.$disconnect();
});

async function makeUser(label: string) {
  const user = await prisma.user.create({
    data: {
      email: `vitest-userssocket-${label}-${Date.now()}@example.com`,
      username: `vitest_userssocket_${label}_${Date.now()}`,
      firstName: label,
      lastName: 'Tester',
      password: await hashPassword('irrelevant-password-1'),
    },
  });
  testUserIds.push(user.id);
  return { user, token: signToken({ userId: user.id }, env) };
}

describe('password change disconnects live sockets', () => {
  it('a socket open before the password changes is disconnected at once, not left receiving updates', async () => {
    const owner = await makeUser('liveSocket');
    const socket = ioClient(baseUrl, { auth: { token: owner.token }, transports: ['websocket'] });
    clients.push(socket);
    await new Promise<void>((resolve) => socket.on('connect', () => resolve()));

    const disconnected = new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));

    const res = await request(app)
      .put('/api/users/password')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ currentPassword: 'irrelevant-password-1', newPassword: 'brand-new-password-1' });
    expect(res.status).toBe(200);

    await Promise.race([disconnected, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for disconnect')), 3000))]);
    expect(socket.connected).toBe(false);
  });
});
