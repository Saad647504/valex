import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import type { AppEnv } from '@/config/env';
import { getProjectRole } from '@/lib/projectAccess';
import { authenticateToken, SessionInvalidError } from '@/lib/session';

interface SocketData {
  userId: string;
  expiryTimer?: NodeJS.Timeout;
}

export function projectRoom(projectId: string): string {
  return `project:${projectId}`;
}

/** Delivers to one person directly - notifications, which don't depend on which project room they happen to be in. */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

// setTimeout's delay is a 32-bit signed int internally - anything past
// this overflows and fires almost immediately instead of waiting, which
// a token with a lifetime past ~24.8 days (ours are shorter today, but
// nothing stops that from changing) would hit silently.
export const MAX_SETTIMEOUT_MS = 2 ** 31 - 1;

let activeExpiryTimers = 0;
/** Test-only instrumentation - there's no public API to list a process's pending timers. */
export function activeExpiryTimerCountForTests(): number {
  return activeExpiryTimers;
}

/**
 * Disconnects `socket` once its token's real exp arrives, however far off
 * that is - chunking the wait into MAX_SETTIMEOUT_MS-sized pieces and
 * rescheduling itself rather than handing a too-large delay to a single
 * setTimeout. The pending timer is kept on socket.data so the
 * 'disconnect' handler below can clear it if the socket closes first,
 * instead of leaking a timer for however long the token had left to live.
 */
export function scheduleSocketExpiry(socket: Pick<Socket, 'data' | 'disconnect'>, expiresAtMs: number): void {
  const data = socket.data as SocketData;
  const delay = Math.max(0, Math.min(expiresAtMs - Date.now(), MAX_SETTIMEOUT_MS));
  activeExpiryTimers++;
  data.expiryTimer = setTimeout(() => {
    activeExpiryTimers--;
    data.expiryTimer = undefined;
    if (Date.now() >= expiresAtMs) {
      socket.disconnect(true);
    } else {
      scheduleSocketExpiry(socket, expiresAtMs);
    }
  }, delay);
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
    // engine.io's HTTP long-polling transport has a known crash: a client
    // going offline mid-poll (a dropped connection, a tab closing, this
    // app's own "lost connection" path) can make it call writeHead() on a
    // response it already finished, which throws ERR_HTTP_HEADERS_SENT
    // from deep inside engine.io/on-headers - uncaught, since it happens
    // off the request's own call stack, which takes down the whole
    // process for every connected user, not just the one that dropped.
    // Skipping polling (the client is WebSocket-only too, below) avoids
    // that code path entirely rather than trying to catch it after the
    // fact.
    transports: ['websocket'],
  });

  io.use((socket, next) => {
    void (async () => {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) {
        next(new Error('unauthorized'));
        return;
      }
      try {
        // Same check requireAuth() uses for REST - isActive and
        // passwordChangedAt included, so a password change or a
        // deactivated/deleted account can't connect a new socket either.
        const { user, payload } = await authenticateToken(token, env);
        (socket.data as SocketData).userId = user.id;
        await socket.join(userRoom(user.id));
        next();

        // The connection itself never re-checks the token once open, so
        // without this a session could keep receiving live updates well
        // past its own expiry. Scheduled here, not derived from
        // env.jwtExpiresIn, so it tracks this exact token's real exp.
        if (typeof payload.exp === 'number') {
          scheduleSocketExpiry(socket, payload.exp * 1000);
        }
      } catch (err) {
        if (err instanceof SessionInvalidError) {
          next(new Error('unauthorized'));
          return;
        }
        next(err instanceof Error ? err : new Error('unauthorized'));
      }
    })();
  });

  io.on('connection', (socket: Socket) => {
    socket.on('disconnect', () => {
      const data = socket.data as SocketData;
      if (data.expiryTimer) {
        clearTimeout(data.expiryTimer);
        activeExpiryTimers--;
        data.expiryTimer = undefined;
      }
    });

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

/**
 * Forcibly disconnects every open socket for a user - not just removed
 * from rooms, the connection itself is closed. Called when their
 * password changes or their account is deleted, so an already-open tab
 * can't keep receiving live updates on a session that should be over.
 */
export function disconnectUserSockets(io: SocketIOServer, userId: string): void {
  for (const [, socket] of io.sockets.sockets) {
    if ((socket.data as SocketData).userId === userId) {
      socket.disconnect(true);
    }
  }
}

/** `io` is optional (see app.ts) - routes call this unconditionally and it's simply a no-op without a real socket server. */
export function emitToProject(io: SocketIOServer | undefined, projectId: string, event: string, payload: unknown): void {
  io?.to(projectRoom(projectId)).emit(event, payload);
}

/** Same as emitToProject, but straight to one person - for notifications, which aren't about any one project room. */
export function emitToUser(io: SocketIOServer | undefined, userId: string, event: string, payload: unknown): void {
  io?.to(userRoom(userId)).emit(event, payload);
}
