-- Enforces "at most one running session per person" in the database
-- itself, not just by checking-then-creating in application code (which
-- four simultaneous /start requests could all pass, leaving several
-- ACTIVE rows). A partial unique index, since the rule only applies
-- while a session is still live - a person can have any number of
-- COMPLETED/INTERRUPTED rows.
--
-- Building that index fails outright if anyone already has more than
-- one live (ACTIVE/PAUSED) row - exactly the state the old racy
-- check-then-create /start could leave behind. Before creating it, the
-- newest live session per user (by startedAt) is kept; every other one
-- is marked INTERRUPTED, the same resolution /start's own "interrupt
-- whatever's still live" step already applies going forward.
WITH ranked_live_sessions AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "startedAt" DESC) AS rn
  FROM "focus_sessions"
  WHERE status IN ('ACTIVE', 'PAUSED')
)
UPDATE "focus_sessions"
SET status = 'INTERRUPTED', "endedAt" = CURRENT_TIMESTAMP
WHERE "id" IN (SELECT "id" FROM ranked_live_sessions WHERE rn > 1);

CREATE UNIQUE INDEX "focus_sessions_one_live_per_user" ON "focus_sessions" ("userId") WHERE status IN ('ACTIVE', 'PAUSED');
