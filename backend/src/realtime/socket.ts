import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import type { AppEnv } from '@/config/env';
import { verifyToken } from '@/lib/auth';
import { getProjectRole } from '@/lib/projectAccess';
import { prisma } from '@/lib/prisma';

interface SocketData {
  userId: string;
}

export function projectRoom(projectId: string): string {
  return `project:${projectId}`;
}

/**
 * Every socket authenticates with the same JWT the REST API uses, and every
 * room join is checked against real project membership - the old server
 * joined whatever room a client asked for with no check at all, so anyone
 * logged in could listen to any project's live updates.
 */
export function createSocketServer(
  httpServer: HttpServer,
  env: Pick<AppEnv, 'jwtSecret' | 'corsOrigins'>
): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: { origin: env.corsOrigins, credentials: true },
  });

  io.use((socket, next) => {
    void (async () => {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) {
        next(new Error('unauthorized'));
        return;
      }
      try {
        const payload = verifyToken(token, env);
        const user = await prisma.user.findUnique({ where: { id: payload.userId } });
        if (!user || !user.isActive) {
          next(new Error('unauthorized'));
          return;
        }
        (socket.data as SocketData).userId = user.id;
        next();
      } catch {
        next(new Error('unauthorized'));
      }
    })();
  });

  io.on('connection', (socket: Socket) => {
    socket.on('join-project', (projectId: unknown) => {
      void (async () => {
        if (typeof projectId !== 'string' || !projectId) return;
        const role = await getProjectRole((socket.data as SocketData).userId, projectId);
        // Not a member: refuse without confirming whether the project
        // exists either way.
        if (!role) return;
        await socket.join(projectRoom(projectId));
      })();
    });

    socket.on('leave-project', (projectId: unknown) => {
      if (typeof projectId !== 'string' || !projectId) return;
      void socket.leave(projectRoom(projectId));
    });
  });

  return io;
}

/** Called right after removing someone from a project, so their open tab stops receiving its updates immediately. */
export function kickFromProject(io: SocketIOServer, projectId: string, userId: string): void {
  for (const [, socket] of io.sockets.sockets) {
    if ((socket.data as SocketData).userId === userId) {
      void socket.leave(projectRoom(projectId));
    }
  }
}

/** `io` is optional (see app.ts) - routes call this unconditionally and it's simply a no-op without a real socket server. */
export function emitToProject(io: SocketIOServer | undefined, projectId: string, event: string, payload: unknown): void {
  io?.to(projectRoom(projectId)).emit(event, payload);
}
