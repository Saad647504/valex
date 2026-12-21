# E2E suite (runs against production)

```sh
cd tests/e2e
npm install
npx playwright test                      # full suite, against https://valex-delta.vercel.app
BASE_URL=http://localhost:3000 npx playwright test   # against a local dev server instead
npx playwright test specs/auth.spec.ts    # one file
```

Needs the cached Playwright 1.44.0 + chromium-1117 (`~/Library/Caches/ms-playwright/chromium-1117`) -
`package.json` pins `@playwright/test` to the same version so it resolves that existing browser
instead of attempting a fresh download.

`global-setup.ts` creates one demo account directly against the backend (not through the UI) and
saves its session to `storageState.demo.json`, reused by every spec that needs to be logged in
(`test.use({ storageState: DEMO_STORAGE_STATE })`). Specs that test signup/login themselves create
their own accounts with `@valex-test.local` emails.

**After a run**, clean up every user this suite could have created (tracked `isDemo` users +
anything `@valex-test.local`):

```sh
node cleanup.js
```
