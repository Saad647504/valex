# E2E suite (runs against localhost by default)

Needs the backend and frontend already running locally (there's no `webServer` block in
`playwright.config.ts`) - and the frontend must itself be pointed at the *same* local backend:

```sh
cd backend  && FRONTEND_ORIGIN=http://localhost:3000 npm run dev   # :5001
cd frontend && NEXT_PUBLIC_API_BASE=http://localhost:5001 NEXT_PUBLIC_WS_URL=http://localhost:5001 npm run dev   # :3000
```

`FRONTEND_ORIGIN` is what the backend builds its one fixed GitHub OAuth callback
(`/app/github`) from (BUILD.md Phase 4 review point 1) - it must be exactly the frontend's
own origin, or `specs/github-oauth.spec.ts` below will see every authorize attempt refused
as a redirect_uri mismatch.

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

**`specs/github-live.spec.ts` and `specs/github-oauth.spec.ts`** need more than the above, since
neither ever calls the real GitHub: the backend must be started with a GitHub App "configured"
(any throwaway `GITHUB_APP_ID`/`GITHUB_APP_PRIVATE_KEY`/`GITHUB_APP_CLIENT_ID`/
`GITHUB_APP_CLIENT_SECRET`/`GITHUB_APP_SLUG`, plus a real `GITHUB_WEBHOOK_SECRET` the live spec
signs its webhook with) with **both** `GITHUB_API_BASE_URL` and `GITHUB_OAUTH_BASE_URL` pointed at
`support/github-standin-server.js` (run it separately, `node support/github-standin-server.js`,
default port 5556). That script boots the real stand-in from
`backend/src/testSupport/githubStandIn.ts` as its own process, bound to a fixed port instead of
the ephemeral one every vitest suite uses - one implementation of GitHub's whole surface (the
strict redirect_uri check at both the authorize and token steps, the human-facing authorize page a
real browser clicks through, pagination, rate limits), not a second hand-rolled copy of it. The
test process (which can't reach into that running server's memory any other way) seeds its
`world` over HTTP via `POST /__control__/merge` - a generic, one-level-deep merge, so setting
`users` or `oauthCodes` twice adds to them rather than replacing the whole dict.

`specs/github-live.spec.ts` also writes a `GithubConnection` row directly into the local database
(`support/githubconnection.js`, the same relative-require-into-backend's-Prisma-client pattern as
`cleanup.js` below) rather than going through OAuth - that exchange is covered by
`backend/src/routes/github.routes.test.ts` and by `specs/github-oauth.spec.ts`'s own three browser
tests: connecting a project end to end, linking a personal account, and cancelling partway
through.

Example full launch, in four terminals:

```sh
cd tests/e2e && node support/github-standin-server.js                                   # :5556
cd backend   && GITHUB_APP_ID=1 GITHUB_APP_PRIVATE_KEY="$(openssl genrsa 2048)" \
  GITHUB_APP_CLIENT_ID=x GITHUB_APP_CLIENT_SECRET=x GITHUB_APP_SLUG=x \
  GITHUB_WEBHOOK_SECRET=e2e-test-webhook-secret \
  GITHUB_API_BASE_URL=http://127.0.0.1:5556 GITHUB_OAUTH_BASE_URL=http://127.0.0.1:5556 \
  FRONTEND_ORIGIN=http://localhost:3000 npm run dev                                      # :5001
cd frontend  && NEXT_PUBLIC_API_BASE=http://localhost:5001 NEXT_PUBLIC_WS_URL=http://localhost:5001 npm run dev   # :3000
cd tests/e2e && npx playwright test
```

**After a run**, clean up every user this suite could have created (tracked `isDemo` users +
anything matching `valex-test.local` or `e2e-fixture-`):

```sh
node cleanup.js
```

This refuses to run unless `backend/.env.local-dev`'s `DATABASE_URL` points at a local database -
it is never safe to point this suite, or its cleanup, at the live site or the live database.
