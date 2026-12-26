import fs from 'fs';
import path from 'path';
import { trackUser } from './support/cleanup-tracker';

// Local by default - this suite must never run against the live site or its
// live database unless BASE_URL/BACKEND_URL are explicitly overridden.
const FRONTEND_ORIGIN = process.env.BASE_URL || 'http://localhost:3000';
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';

async function registerThrowawayUser() {
  // There's no server-side demo-account route anymore (BUILD.md Phase 2
  // point 10 removed it) - a real, disposable account does the same job
  // for a storageState fixture. Retries once: a cold local backend (or a
  // CI runner still finishing its first boot) can make the first request
  // time out.
  const email = `e2e-fixture-${Date.now()}@example.com`;
  const password = 'e2e-fixture-password-1';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BACKEND_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, firstName: 'E2E', lastName: 'Fixture' }),
      });
      if (!res.ok) throw new Error(`fixture registration failed: ${res.status}`);
      return await res.json();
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

export default async function globalSetup() {
  // First hit /health directly so the very first real test doesn't eat a
  // cold-start penalty.
  try {
    await fetch(`${BACKEND_URL}/health`);
  } catch {}

  const fixture = await registerThrowawayUser();
  trackUser(fixture.user.id, fixture.user.email);
  writeStorageState(path.join(__dirname, 'storageState.demo.json'), fixture.token);

  console.log(`[global-setup] fixture user ready: ${fixture.user.email}`);
}
