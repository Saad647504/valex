import { defineConfig, devices } from '@playwright/test';

// Local by default - this suite must never run against the live site or
// its live database unless BASE_URL/BACKEND_URL are explicitly overridden.
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

export default defineConfig({
  testDir: './specs',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  globalSetup: require.resolve('./global-setup.ts'),
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
      testIgnore: /mobile-smoke\.spec\.ts/,
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } },
      testIgnore: /mobile-smoke\.spec\.ts/,
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } },
      testIgnore: /mobile-smoke\.spec\.ts/,
    },
    // Only the main flows, at phone size - every other spec stays desktop-only.
    {
      name: 'phone',
      use: { ...devices['Pixel 5'] },
      testMatch: /mobile-smoke\.spec\.ts/,
    },
  ],
});
