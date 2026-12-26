# E2E suite (runs against localhost by default)

```sh
cd tests/e2e
npm install
npx playwright test                        # full suite, against http://localhost:3000 + http://localhost:5001
BASE_URL=... BACKEND_URL=... npx playwright test   # against something else instead
npx playwright test specs/auth.spec.ts      # one file
```

Needs the cached Playwright 1.44.0 + chromium-1117 (`~/Library/Caches/ms-playwright/chromium-1117`) -
`package.json` pins `@playwright/test` to the same version so it resolves that existing browser
instead of attempting a fresh download.

`global-setup.ts` registers one throwaway account directly against the backend (not through the
UI) and saves its session to `storageState.demo.json`, reused by every spec that needs to be
logged in (`test.use({ storageState: DEMO_STORAGE_STATE })`). Specs that test signup/login
themselves create their own accounts with `@valex-test.local` emails.

**After a run**, clean up every user this suite could have created (tracked `isDemo` users +
anything matching `valex-test.local` or `e2e-fixture-`):

```sh
node cleanup.js
```

This refuses to run unless `backend/.env.local-dev`'s `DATABASE_URL` points at a local database -
it is never safe to point this suite, or its cleanup, at the live site or the live database.
