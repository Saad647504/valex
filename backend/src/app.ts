import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import type { Server as SocketIOServer } from 'socket.io';
import type { AppEnv } from '@/config/env';
import { errorHandler } from '@/lib/errors';
import { aiRoutes } from '@/routes/ai.routes';
import { analyticsRoutes } from '@/routes/analytics.routes';
import { authRoutes } from '@/routes/auth.routes';
import { githubRoutes } from '@/routes/github.routes';
import { focusRoutes } from '@/routes/focus.routes';
import { notesRoutes } from '@/routes/notes.routes';
import { notificationsRoutes } from '@/routes/notifications.routes';
import { projectsRoutes } from '@/routes/projects.routes';
import { searchRoutes } from '@/routes/search.routes';
import { tasksRoutes } from '@/routes/tasks.routes';
import { teamRoutes } from '@/routes/team.routes';
import { usersRoutes } from '@/routes/users.routes';
import type { RawBodyRequest } from '@/lib/rawBody';

/** `io` is optional so tests that don't care about realtime broadcasts don't need a real Socket.IO server. */
export function createApp(env: AppEnv, io?: SocketIOServer): Express {
  const app = express();

  // Required for req.ip (and anything keyed on it, like rate limiting)
  // to reflect the real client address instead of the proxy's own -
  // see AppEnv.trustProxyHops for why this number matters.
  app.set('trust proxy', env.trustProxyHops);

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(
    express.json({
      limit: '1mb',
      // The GitHub webhook route verifies its signature against these
      // exact bytes, before trusting anything express.json() parsed
      // from them (BUILD.md Phase 4 point 3/7) - captured here, for
      // every request, rather than with a second body parser mounted
      // only on that route, which would have to run strictly before
      // this one ever touches the stream.
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      },
    })
  );
  app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));

  app.get('/health', (req, res) => res.json({ ok: true }));

  app.use('/api/auth', authRoutes(env));
  app.use('/api/projects', projectsRoutes(env, io));
  app.use('/api/tasks', tasksRoutes(env, io));
  app.use('/api/notes', notesRoutes(env));
  app.use('/api/sessions', focusRoutes(env));
  app.use('/api/analytics', analyticsRoutes(env));
  app.use('/api/users', usersRoutes(env, io));
  app.use('/api/team', teamRoutes(env, io));
  app.use('/api/notifications', notificationsRoutes(env));
  app.use('/api/search', searchRoutes(env));
  app.use('/api/ai', aiRoutes(env, io));
  app.use('/api/github', githubRoutes(env, io));

  // Must be the last app.use() - only routes registered before this one
  // can have their errors reach it. The old server registered its
  // equivalent before any route, so it never ran.
  app.use(errorHandler);

  return app;
}
