import fs from 'fs';
import path from 'path';
import { chromium } from '@playwright/test';
import { trackUser } from './support/cleanup-tracker';

// Local by default - this suite must never run against the live site or its
// live database unless BASE_URL/BACKEND_URL are explicitly overridden.
const FRONTEND_ORIGIN = process.env.BASE_URL || 'http://localhost:3000';
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';

const FIXTURE_CACHE_FILE = path.join(__dirname, '.e2e-fixture-user.json');

async function registerThrowawayUser() {
  // There's no server-side demo-account route anymore (BUILD.md Phase 2
  // point 10 removed it) - a real, disposable account does the same job
  // for a storageState fixture. Cached to disk (same idea as
  // support/accounts.ts' sharedAccounts()) so repeated local runs don't
  // each burn one of POST /api/auth/register's 10-per-15-minutes-per-IP
  // budget just for this fixture; a live check catches a wiped database.
  if (fs.existsSync(FIXTURE_CACHE_FILE)) {
    try {
      const cached = JSON.parse(fs.readFileSync(FIXTURE_CACHE_FILE, 'utf-8'));
      const probe = await fetch(`${BACKEND_URL}/api/users/me`, { headers: { Authorization: `Bearer ${cached.token}` } });
      if (probe.ok) return cached;
    } catch {
      /* fall through to registering a fresh one */
    }
  }
  const email = `e2e-fixture-${Date.now()}@example.com`;
  const password = 'e2e-fixture-password-1';
  // Retries once: a cold local backend (or a CI runner still finishing
  // its first boot) can make the first request time out.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BACKEND_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, firstName: 'E2E', lastName: 'Fixture' }),
      });
      if (!res.ok) throw new Error(`fixture registration failed: ${res.status}`);
      const fixture = await res.json();
      fs.writeFileSync(FIXTURE_CACHE_FILE, JSON.stringify(fixture, null, 2));
      return fixture;
    } catch (e) {
      if (attempt === 1) throw e;
      await new Promise((r) => setTimeout(r, 15000));
    }
  }
}

function writeStorageState(filePath: string, token: string) {
  const state = {
    cookies: [],
    origins: [
      {
        origin: FRONTEND_ORIGIN,
        localStorage: [{ name: 'auth_token', value: token }],
      },
    ],
  };
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2));
}

/**
 * BASE_URL/BACKEND_URL above only govern this file's own setup fetches -
 * the running frontend's NEXT_PUBLIC_API_BASE was baked in at its own
 * build/start time and can't be read from here. A frontend dev server
 * left pointed at the deployed backend (a normal local setup otherwise -
 * no local DB needed day to day) would make every UI-driven request in
 * the suite hit the real API, invisibly. A real page load is the only
 * reliable way to see where its own client code actually sends a
 * request - if that host isn't BACKEND_URL's, the whole run refuses to
 * start rather than quietly registering throwaway accounts for real.
 */
async function assertFrontendTargetsLocalBackend() {
  const backendHost = new URL(BACKEND_URL).host;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let seenHost: string | null = null;
    page.on('request', (req) => {
      const url = req.url();
      if (!seenHost && /\/health$/.test(url)) seenHost = new URL(url).host;
    });
    await page.goto(FRONTEND_ORIGIN, { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    if (seenHost === backendHost) return;
    throw new Error(
      `The frontend at ${FRONTEND_ORIGIN} doesn't appear to be built against ${BACKEND_URL} - ` +
        `its own first API request went to ${seenHost ?? '(none observed)'} instead. Restart it with ` +
        `NEXT_PUBLIC_API_BASE=${BACKEND_URL} NEXT_PUBLIC_WS_URL=${BACKEND_URL} before running this suite, ` +
        `or every UI-driven request below would otherwise go wherever that frontend's own .env.local points - ` +
        `possibly the real deployed backend.`
    );
  } finally {
    await browser.close();
  }
}

export default async function globalSetup() {
  // First hit /health directly so the very first real test doesn't eat a
  // cold-start penalty.
  try {
    await fetch(`${BACKEND_URL}/health`);
  } catch {}

  await assertFrontendTargetsLocalBackend();

  const fixture = await registerThrowawayUser();
  trackUser(fixture.user.id, fixture.user.email);
  writeStorageState(path.join(__dirname, 'storageState.demo.json'), fixture.token);

  console.log(`[global-setup] fixture user ready: ${fixture.user.email}`);
}
