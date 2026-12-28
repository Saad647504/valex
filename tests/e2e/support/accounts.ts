import fs from 'fs';
import path from 'path';
import type { Browser, BrowserContext } from '@playwright/test';
import { trackUser } from './cleanup-tracker';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5001';

export interface TestAccount {
  email: string;
  password: string;
  token: string;
  userId: string;
}

/** Registers a real, disposable account through the API directly - setup for a test, not the behavior under test. */
export async function registerAccount(label: string): Promise<TestAccount> {
  const email = `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@valex-test.local`;
  const password = 'TestPass123!';
  const res = await fetch(`${BACKEND_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, firstName: label, lastName: 'Tester' }),
  });
  if (!res.ok) throw new Error(`register failed for ${label}: ${res.status} ${await res.text()}`);
  const data = await res.json();
  trackUser(data.user.id, email);
  return { email, password, token: data.token as string, userId: data.user.id as string };
}

const POOL_NAMES = ['anna', 'ben', 'clara', 'dev'] as const;
type PoolName = (typeof POOL_NAMES)[number];
const POOL_FILE = path.join(__dirname, '..', '.e2e-account-pool.json');

/**
 * A handful of accounts shared across every spec in this directory, not
 * just one file's own beforeAll - POST /api/auth/register is capped at
 * 10 per 15 minutes per IP (backend/src/middleware/rateLimit.ts, a real
 * production control, left untouched), and registering a fresh pair per
 * spec file burns through that fast once there are several files. Cached
 * to disk so repeated local `playwright test` runs during development
 * reuse the same accounts instead of registering new ones every time;
 * one live check against whichever token is cached catches a wiped or
 * freshly-migrated database and re-registers everyone in that case.
 */
export async function sharedAccounts(): Promise<Record<PoolName, TestAccount>> {
  if (fs.existsSync(POOL_FILE)) {
    try {
      const cached = JSON.parse(fs.readFileSync(POOL_FILE, 'utf-8')) as Record<PoolName, TestAccount>;
      if (POOL_NAMES.every((n) => cached[n]?.token)) {
        const probe = await fetch(`${BACKEND_URL}/api/users/me`, {
          headers: { Authorization: `Bearer ${cached.anna.token}` },
        });
        if (probe.ok) return cached;
      }
    } catch {
      /* fall through to re-registering */
    }
  }
  const accounts = {} as Record<PoolName, TestAccount>;
  for (const name of POOL_NAMES) accounts[name] = await registerAccount(name);
  fs.writeFileSync(POOL_FILE, JSON.stringify(accounts, null, 2));
  return accounts;
}

/** A browser context that's already signed in as `account`, without going through the login UI. */
export async function contextSignedInAs(browser: Browser, account: TestAccount, baseURL: string): Promise<BrowserContext> {
  const context = await browser.newContext();
  await context.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    ['auth_token', account.token]
  );
  // addInitScript only runs on navigation within this context, and
  // localStorage is origin-scoped - one cheap navigation primes it before
  // a test's real first page.goto().
  const primer = await context.newPage();
  await primer.goto(baseURL);
  await primer.close();
  return context;
}

export async function createProject(account: TestAccount, name: string, key: string) {
  const res = await fetch(`${BACKEND_URL}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
    body: JSON.stringify({ name, key }),
  });
  if (!res.ok) throw new Error(`createProject failed: ${res.status} ${await res.text()}`);
  const { project } = await res.json();
  return project as { id: string; columns: Array<{ id: string; position: number }> };
}

export async function inviteByEmail(account: TestAccount, projectId: string, email: string, role: 'MEMBER' | 'ADMIN' | 'VIEWER') {
  const res = await fetch(`${BACKEND_URL}/api/team/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
    body: JSON.stringify({ projectId, email, role }),
  });
  if (!res.ok) throw new Error(`invite failed: ${res.status} ${await res.text()}`);
  const { token } = await res.json();
  return token as string;
}

export async function acceptInviteByToken(account: TestAccount, token: string) {
  const res = await fetch(`${BACKEND_URL}/api/team/invitations/by-token/${token}/accept`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${account.token}` },
  });
  if (!res.ok) throw new Error(`accept failed: ${res.status} ${await res.text()}`);
}
