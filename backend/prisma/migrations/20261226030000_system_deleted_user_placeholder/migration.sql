-- Creates the one "Deleted User" placeholder account that account
-- deletion (lib/accountDeletion.ts) reattributes other people's content
-- to, with a fixed id so it never has to be looked up or created on
-- demand (which was racy - several first deletions at once all tried to
-- create it and only one could win) and never collides with a real
-- account (which was possible: a real signup for "deleted_user" or for
-- deleted-user@system.internal would have been found or blocked by the
-- old lazy lookup instead of this fixed row).
--
-- Its username contains a hyphen, which registerSchema's username regex
-- (^[a-z0-9_]+$) can never produce, and auth.routes.ts/users.routes.ts
-- now refuse any @system.internal email outright - so no sign-up or
-- profile change can ever collide with this row.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "users" WHERE "id" = 'system-deleted-user') THEN
    -- Already in place (a second deploy, or this migration replaying).
    RETURN;
  ELSIF EXISTS (SELECT 1 FROM "users" WHERE "email" = 'deleted-user@system.internal') THEN
    -- The old lib/accountDeletion.ts created this row on demand, under
    -- a random id, the first time anyone ever deleted their account -
    -- move it onto the fixed id instead of inserting a second one.
    -- Every FK pointing at users(id) is ON UPDATE CASCADE, so whatever
    -- it already reattributed carries over automatically.
    UPDATE "users" SET "id" = 'system-deleted-user', "username" = 'deleted-user' WHERE "email" = 'deleted-user@system.internal';
  ELSE
    INSERT INTO "users" (
      "id", "email", "username", "firstName", "lastName", "password",
      "isActive", "updatedAt"
    )
    VALUES (
      'system-deleted-user',
      'deleted-user@system.internal',
      'deleted-user',
      'Deleted',
      'User',
      'not-a-real-hash-this-account-can-never-log-in',
      false,
      CURRENT_TIMESTAMP
    );
  END IF;
END $$;
