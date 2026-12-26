-- Enforces "at most one running session per person" in the database
-- itself, not just by checking-then-creating in application code (which
-- four simultaneous /start requests could all pass, leaving several
-- ACTIVE rows). A partial unique index, since the rule only applies
-- while a session is still live - a person can have any number of
-- COMPLETED/INTERRUPTED rows.
CREATE UNIQUE INDEX "focus_sessions_one_live_per_user" ON "focus_sessions" ("userId") WHERE status IN ('ACTIVE', 'PAUSED');
