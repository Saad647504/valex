import { test as base, expect, type Page } from '@playwright/test';

// Collects console errors + uncaught page errors for the duration of a test
// so specs can assert "0 console errors" without wiring listeners by hand
// each time. Network-level noise that's expected in this app (the demo
// backend occasionally cold-starting) is filtered out explicitly per-spec
// via `ignoreConsolePatterns`, not silently here.
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });
    await use(errors);
  },
});

export { expect };

export function filterErrors(errors: string[], ignorePatterns: RegExp[] = []): string[] {
  return errors.filter((e) => !ignorePatterns.some((p) => p.test(e)));
}

export async function waitForNoOverflow(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
}
