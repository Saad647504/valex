# E2E suite (runs against localhost by default)

Needs the backend and frontend already running locally (there's no `webServer` block in
`playwright.config.ts`) - and the frontend must itself be pointed at the *same* local backend:

```sh
cd backend  && npm run dev   # :5001
cd frontend && NEXT_PUBLIC_API_BASE=http://localhost:5001 NEXT_PUBLIC_WS_URL=http://localhost:5001 npm run dev   # :3000
```

`frontend/.env.local` normally points `NEXT_PUBLIC_API_BASE`/`NEXT_PUBLIC_WS_URL` at the deployed
backend (the usual way to develop the frontend locally without running a local DB) - without the
override above, every UI-driven request this suite makes would go there instead, invisibly.
`global-setup.ts` checks for exactly this and refuses to run otherwise.

```sh
cd tests/e2e
npm install
npx playwright test                                # full suite
BASE_URL=... BACKEND_URL=... npx playwright test   # against something else instead
npx playwright test --grep "wrong password"         # one test
```

Needs the cached Playwright 1.49.1 + chromium (`~/Library/Caches/ms-playwright/chromium-1148`) -
`package.json` pins `@playwright/test` to the same version. `npx playwright install chromium`
fetches it if it's missing.

`global-setup.ts` registers one throwaway account directly against the backend (not through the
UI) and saves its session to `storageState.demo.json` - not currently used by any spec (nothing
left needs a pre-authenticated default session), but still created for whatever needs it next.
`specs/accounts-realtime.spec.ts` registers its own two accounts directly against the backend
too, reused across all its tests (one fresh project per test) to stay well under
`POST /api/auth/register`'s 10-per-15-minutes-per-IP limit - `support/accounts.ts` has the
helpers (`registerAccount`, `contextSignedInAs`, `createProject`, `inviteByEmail`,
`acceptInviteByToken`).

**Not wired into CI.** Doing that properly means a Postgres service, the backend built and
migrated, and the frontend built *with* `NEXT_PUBLIC_API_BASE` pointed at that backend's own CI
port (baked in at build time, so it can't just be set at start) all orchestrated in the same job -
a real workflow of its own, not a few extra steps tacked onto the existing one. Run it locally for
now.

**`specs/github-live.spec.ts`** needs more than the above, since it proves a GitHub webhook moves
a task live for two browsers without ever calling the real GitHub: the backend must be started
with a GitHub App "configured" (any throwaway `GITHUB_APP_ID`/`GITHUB_APP_PRIVATE_KEY`/
`GITHUB_APP_CLIENT_ID`/`GITHUB_APP_CLIENT_SECRET`/`GITHUB_APP_SLUG`, plus a real
`GITHUB_WEBHOOK_SECRET` this spec signs its webhook with) and `GITHUB_API_BASE_URL` pointed at
`support/github-standin-server.js` (run it separately, `node support/github-standin-server.js`,
default port 5556 - a tiny stand-in just for this one spec's commit re-fetch, seeded over HTTP via
`POST /__seed__` from the test itself, since the richer stand-in in
`backend/src/testSupport/githubStandIn.ts` runs in the backend's own process and the test can't
reach into it from outside). The spec also writes a `GithubConnection` row directly into the local
database (`support/githubconnection.js`, the same relative-require-into-backend's-Prisma-client
pattern as `cleanup.js` below) rather than going through OAuth - that exchange is already covered
by `backend/src/routes/github.routes.test.ts`.

**After a run**, clean up every user this suite could have created (tracked `isDemo` users +
anything matching `valex-test.local` or `e2e-fixture-`):

```sh
node cleanup.js
```

This refuses to run unless `backend/.env.local-dev`'s `DATABASE_URL` points at a local database -
it is never safe to point this suite, or its cleanup, at the live site or the live database.
