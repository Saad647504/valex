#!/usr/bin/env node
// Run before any migration, seed or test command. Refuses to continue unless
// DATABASE_URL points at a database on this machine - the one real defense
// against ever running one of those against the live Neon database by
// mistake (wrong .env loaded, a stale shell export, a copy-paste error).

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function main() {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    console.error('assert-local-db: DATABASE_URL is not set. Refusing to continue.');
    process.exit(1);
  }

  let host;
  try {
    host = new URL(raw).hostname;
  } catch {
    console.error('assert-local-db: DATABASE_URL is not a valid URL. Refusing to continue.');
    process.exit(1);
  }

  if (!ALLOWED_HOSTS.has(host)) {
    console.error(
      `assert-local-db: DATABASE_URL points at "${host}", not a local database.\n` +
        'Refusing to run a migration, seed or test against it.\n' +
        'Local commands must load backend/.env.local-dev (see package.json scripts), ' +
        'which points at the docker-compose Postgres on localhost.'
    );
    process.exit(1);
  }

  console.log(`assert-local-db: DATABASE_URL host is "${host}" - OK.`);
}

main();
