// Deletes every user this suite could plausibly have created (tracked
// isDemo users from global-setup + any run, plus anything matching the
// @valex-test.local or e2e-fixture- patterns used by the fixtures and the
// signup/login specs), owned projects first to satisfy the owner/creator
// RESTRICT FK constraints.
// Run with: node cleanup.js  (from tests/e2e, needs ../../backend/.env.local-dev)
const path = require('path');
// Loaded before @prisma/client, not after: requiring the client triggers
// Prisma's own internal .env auto-load (from backend/.env, the live one),
// and dotenv never overrides an already-set process.env var - so loading
// ours second would silently lose to it.
require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'dotenv')).config({
  path: path.join(__dirname, '..', '..', 'backend', '.env.local-dev'),
});
const { PrismaClient } = require(path.join(__dirname, '..', '..', 'backend', 'node_modules', '@prisma/client'));

// The one real defense against ever running this against the live Neon
// database by mistake - same check as backend/scripts/assert-local-db.js.
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const databaseUrl = process.env.DATABASE_URL;
let host;
try {
  host = databaseUrl ? new URL(databaseUrl).hostname : undefined;
} catch {
  host = undefined;
}
if (!host || !ALLOWED_HOSTS.has(host)) {
  console.error(
    `[cleanup] DATABASE_URL points at "${host ?? 'nothing'}", not a local database. Refusing to run.`
  );
  process.exit(1);
}

const prisma = new PrismaClient();

(async () => {
  const demoUsers = await prisma.user.findMany({ where: { isDemo: true }, select: { id: true, email: true } });
  const testEmailUsers = await prisma.user.findMany({
    where: { OR: [{ email: { contains: 'valex-test.local' } }, { email: { contains: 'e2e-fixture-' } }] },
    select: { id: true, email: true },
  });

  const all = [...demoUsers, ...testEmailUsers];
  const ids = Array.from(new Set(all.map((u) => u.id)));

  if (ids.length) {
    await prisma.project.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  console.log(`[cleanup] removed ${ids.length} users (${demoUsers.length} isDemo, ${testEmailUsers.length} test-pattern)`);
  await prisma.$disconnect();
})().catch((e) => {
  console.error('[cleanup] failed:', e);
  process.exit(1);
});
