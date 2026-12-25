import { createServer } from 'http';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { startDemoCleanupJob } from '@/jobs/demoCleanup';
import { createSocketServer } from '@/realtime/socket';

const env = loadEnv();

// The HTTP server has to exist before Socket.IO can attach to it, and
// routes need `io` to broadcast board changes - so the server is created
// bare, Socket.IO attaches to it, and only then does the Express app (built
// with that `io`) become its request handler.
const httpServer = createServer();
const io = createSocketServer(httpServer, env);
const app = createApp(env, io);
httpServer.on('request', app);

startDemoCleanupJob();

// Never runs a migration itself - Render's deploy step (prisma migrate
// deploy, before this process starts) is the only place that happens.
httpServer.listen(env.port, () => {
  console.log(`valex backend listening on port ${env.port} (${env.nodeEnv})`);
});
