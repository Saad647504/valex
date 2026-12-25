import { createServer } from 'http';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { startDemoCleanupJob } from '@/jobs/demoCleanup';
import { createSocketServer } from '@/realtime/socket';

const env = loadEnv();
const app = createApp(env);
const httpServer = createServer(app);
createSocketServer(httpServer, env);
startDemoCleanupJob();

// Never runs a migration itself - Render's deploy step (prisma migrate
// deploy, before this process starts) is the only place that happens.
httpServer.listen(env.port, () => {
  console.log(`valex backend listening on port ${env.port} (${env.nodeEnv})`);
});
