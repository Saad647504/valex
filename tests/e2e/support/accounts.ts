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
