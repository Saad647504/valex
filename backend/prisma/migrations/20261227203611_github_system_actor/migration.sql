-- Creates the one "GitHub" placeholder account that a commit-finished
-- task's activity is attributed to when its GitHub author isn't (or
-- isn't yet) linked to a project member (lib/github/linkCommits.ts) -
-- same reasoning and shape as system_deleted_user_placeholder: a fixed
-- id so it's never looked up or raced into existing, and an
-- @system.internal email auth.routes.ts/users.routes.ts already refuse
-- outright for any real sign-up or profile change.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "users" WHERE "id" = 'system-github-actor') THEN
    RETURN;
  END IF;

  INSERT INTO "users" (
    "id", "email", "username", "firstName", "lastName", "password",
    "isActive", "updatedAt"
  )
  VALUES (
    'system-github-actor',
    'github-integration@system.internal',
    'github-integration',
    'GitHub',
    '',
    'not-a-real-hash-this-account-can-never-log-in',
    false,
    CURRENT_TIMESTAMP
  );
END $$;
