-- Hand-written (not `prisma migrate dev`, which refuses to add a required
-- column to a table with existing rows non-interactively). Tested against a
-- local copy of the schema carrying real sample rows before being applied
-- anywhere else - see backend/ROUTE_INVENTORY.md and the Phase 2 report for
-- how.

-- 1. Project keys only have to be unique per owner from now on, not across
--    the whole system. Drop the old global constraint before touching any
--    key value - several ugly keys below derive to the same short key, and
--    the old constraint would reject that even though, once scoped to each
--    row's own owner, it isn't a collision at all.
DROP INDEX "projects_key_key";

-- Give any automated-test-looking key (two letters followed by six digits -
-- the shape every "ugly" key in this database happens to have) a short key
-- derived from its own project name instead. A name with no Latin letters
-- or digits at all (Arabic, Japanese, emoji-only, ...) strips down to
-- nothing - "PROJ" is the fallback rather than leaving the key empty.
UPDATE "projects"
SET "key" = CASE
  WHEN length(regexp_replace("name", '[^a-zA-Z0-9]', '', 'g')) > 0
    THEN upper(left(regexp_replace("name", '[^a-zA-Z0-9]', '', 'g'), 6))
  ELSE 'PROJ'
END
WHERE "key" ~ '^[A-Za-z]{2}[0-9]{6}$';

-- Deduplicate within the same owner, in the unlikely case the derivation
-- above produced the same key twice for one owner (two different owners
-- sharing a key is fine and intended).
WITH ranked AS (
  SELECT "id", "key", "ownerId",
         row_number() OVER (PARTITION BY "ownerId", "key" ORDER BY "createdAt") AS rn
  FROM "projects"
)
UPDATE "projects" p
SET "key" = ranked."key" || ranked.rn
FROM ranked
WHERE p."id" = ranked."id" AND ranked.rn > 1;

CREATE UNIQUE INDEX "projects_ownerId_key_key" ON "projects"("ownerId", "key");

-- 2. Tasks get a per-project sequential number, assigned in creation order
--    for existing rows, that is never reused - (projectId, number) is what
--    uniqueness actually rests on now, since a project key is no longer
--    guaranteed unique system-wide.
ALTER TABLE "tasks" ADD COLUMN "number" INTEGER;

WITH numbered AS (
  SELECT "id", row_number() OVER (PARTITION BY "projectId" ORDER BY "createdAt") AS rn
  FROM "tasks"
)
UPDATE "tasks" t
SET "number" = numbered.rn
FROM numbered
WHERE t."id" = numbered."id";

ALTER TABLE "tasks" ALTER COLUMN "number" SET NOT NULL;
CREATE UNIQUE INDEX "tasks_projectId_number_key" ON "tasks"("projectId", "number");

-- The stored display key ("VALEX-14") is dropped outright, not just
-- reindexed: a project's key can change after the task exists, so a copy
-- baked in at creation time goes stale. The label is now always derived
-- as `${project.key}-${number}` wherever a task is returned.
DROP INDEX "tasks_key_key";
ALTER TABLE "tasks" DROP COLUMN "key";

-- 3. One counter row per project, seeded from the highest number it has
--    right now, so the next task created picks up where the backfill left
--    off instead of starting over at 1.
CREATE TABLE "project_task_counters" (
  "projectId" TEXT NOT NULL PRIMARY KEY,
  "lastValue" INTEGER NOT NULL DEFAULT 0
);

INSERT INTO "project_task_counters" ("projectId", "lastValue")
SELECT "projectId", MAX("number") FROM "tasks" GROUP BY "projectId";
