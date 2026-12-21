// Deletes every user this suite could plausibly have created (tracked
// isDemo users from global-setup + any run, plus anything matching the
// @valex-test.local pattern used by the signup/login specs), owned
// projects first to satisfy the owner/creator RESTRICT FK constraints.
// Run with: node cleanup.js  (from tests/e2e, needs ../../backend/.env)
const path = require('path');
const { PrismaClient } = require(path.join(__dirname, '..', '..', 'backend', 'node_modules', '@prisma/client'));
require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'dotenv')).config({ path: path.join(__dirname, '..', '..', 'backend', '.env') });

const prisma = new PrismaClient();

(async () => {
  const demoUsers = await prisma.user.findMany({ where: { isDemo: true }, select: { id: true, email: true } });
  const testEmailUsers = await prisma.user.findMany({
    where: { email: { contains: 'valex-test.local' } },
    select: { id: true, email: true },
  });

  const all = [...demoUsers, ...testEmailUsers];
  const ids = Array.from(new Set(all.map((u) => u.id)));

  if (ids.length) {
    await prisma.project.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  console.log(`[cleanup] removed ${ids.length} users (${demoUsers.length} isDemo, ${testEmailUsers.length} @valex-test.local)`);
  await prisma.$disconnect();
})().catch((e) => {
  console.error('[cleanup] failed:', e);
  process.exit(1);
});
