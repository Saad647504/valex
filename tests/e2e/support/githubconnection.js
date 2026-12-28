// Seeds a GithubConnection row directly in the local-dev database, the
// same way backend/src/routes/github.routes.test.ts's own `connect()`
// helper does - the OAuth exchange that would normally create this row is
// already covered there; this spec only needs the row to already exist so
// it can prove the webhook-to-socket path moves a task live for both
// browsers watching. Mirrors cleanup.js's own relative-require pattern,
// including its localhost-only guard - never the live Neon database.
const path = require('path');
require(path.join(__dirname, '..', '..', '..', 'backend', 'node_modules', 'dotenv')).config({
  path: path.join(__dirname, '..', '..', '..', 'backend', '.env.local-dev'),
});
const { PrismaClient } = require(path.join(__dirname, '..', '..', '..', 'backend', 'node_modules', '@prisma/client'));

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

async function seedGithubConnection({ projectId, repositoryId, repositoryFullName, installationId, connectedById }) {
  const databaseUrl = process.env.DATABASE_URL;
  const host = databaseUrl ? new URL(databaseUrl).hostname : undefined;
  if (!host || !ALLOWED_HOSTS.has(host)) {
    throw new Error(`[githubconnection] DATABASE_URL points at "${host ?? 'nothing'}", not a local database. Refusing to seed.`);
  }
  const prisma = new PrismaClient();
  try {
    await prisma.githubConnection.upsert({
      where: { projectId },
      update: { installationId, repositoryId, repositoryFullName, connectedById, accessLost: false },
      create: { projectId, installationId, repositoryId, repositoryFullName, connectedById },
    });
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = { seedGithubConnection };
