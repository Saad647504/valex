import fs from 'fs';
import path from 'path';
import { trackUser } from './support/cleanup-tracker';

const FRONTEND_ORIGIN = process.env.BASE_URL || 'https://valex-delta.vercel.app';
const BACKEND_URL = process.env.BACKEND_URL || 'https://valex-backend-n3w0.onrender.com';

async function demoLogin() {
  // Direct backend call (no browser) - faster and avoids CORS entirely since
  // this isn't a browser-origin request. Retries once: the Render free-tier
  // backend can be cold (spun down) and the first request sometimes times
  // out while it wakes.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BACKEND_URL}/api/auth/demo`, { method: 'POST' });
      if (!res.ok) throw new Error(`demo login failed: ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt === 1) throw e;
      await new Promise(r => setTimeout(r, 15000));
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
  // First hit /health directly so the very first real test doesn't eat the
  // ~60s cold-start penalty.
  try {
    await fetch(`${BACKEND_URL}/health`);
  } catch {}

  const demo = await demoLogin();
  trackUser(demo.user.id, demo.user.email);
  writeStorageState(path.join(__dirname, 'storageState.demo.json'), demo.token);

  console.log(`[global-setup] demo user ready: ${demo.user.email}`);
}
