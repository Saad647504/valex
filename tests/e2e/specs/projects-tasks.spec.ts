import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

function taskCard(page: import('@playwright/test').Page, title: string) {
  return page.locator('h3', { hasText: title }).first()
    .locator('xpath=ancestor::div[contains(@class,"rounded-card")][1]');
}

test.describe('Projects and tasks (demo user)', () => {
  test('create, rename, and delete a project', async ({ page, consoleErrors }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);

    const name = `E2E Project ${Date.now()}`;
    await page.getByRole('button', { name: /new project/i }).click();
    await page.waitForTimeout(400);
    await page.getByPlaceholder('Enter project name').fill(name);
    await page.getByRole('button', { name: /^create project$/i }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByText(name)).toBeVisible();

    // Rename (hover reveals the pencil icon).
    const card = page.locator('div.group', { hasText: name }).first();
    await card.hover();
    await card.getByLabel(`Rename ${name}`).click();
    const renamedName = `${name} Renamed`;
    await page.waitForTimeout(300);
    const input = page.locator('input[type="text"]').last();
    await input.fill(renamedName);
    await page.getByRole('button', { name: /^save$/i }).click();
    await page.waitForTimeout(1200);
    await expect(page.getByText(renamedName)).toBeVisible();

    // Delete.
    const renamedCard = page.locator('div.group', { hasText: renamedName }).first();
    await renamedCard.hover();
    await renamedCard.getByLabel(`Delete ${renamedName}`).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /^delete$/i }).click();
    await page.waitForTimeout(1200);
    await expect(page.getByText(renamedName)).not.toBeVisible();

    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });

  test('open a seeded project board', async ({ page }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.getByText('Product Launch').click();
    await page.waitForURL('**/app/board/*', { timeout: 15000 });
    await expect(page.getByText('Product Launch')).toBeVisible();
  });

  test('create, edit, drag, and delete a task', async ({ page, consoleErrors }) => {
    await page.goto('/app/board', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.getByText('Product Launch').click();
    await page.waitForURL('**/app/board/*', { timeout: 15000 });
    await page.waitForTimeout(1500);

    // Create, in the first column.
    const title = `E2E Task ${Date.now()}`;
    await page.locator('button[aria-label^="Add task to"]').first().click();
    await page.waitForTimeout(400);
    await page.locator('input[placeholder="Task title (optional)"]').fill(title);
    await page.getByRole('button', { name: /^create task$/i }).click();
    await page.waitForTimeout(1500);
    const card = taskCard(page, title);
    await expect(card).toBeVisible();

    // Edit: title, priority, due date (assignee left as-is - demo account
    // may be the project's only member).
    await card.hover();
    await card.getByLabel('Edit task').click();
    await page.waitForTimeout(400);
    const editedTitle = `${title} (edited)`;
    await page.locator('input[placeholder="Task title"]').fill(editedTitle);
    await page.getByRole('button', { name: /^high$/i }).click();
    await page.locator('input[type="date"]').fill('2027-01-15');
    await page.getByRole('button', { name: /save changes/i }).click();
    await page.waitForTimeout(1500);
    // Scope to the h3 specifically - the success toast also quotes the title,
    // which would otherwise make this match ambiguous.
    await expect(page.locator('h3', { hasText: editedTitle })).toBeVisible();

    // Drag the edited card from "To Do" into "In Progress".
    const editedCard = page.locator('h3', { hasText: editedTitle }).first();
    const inProgressColumn = page.locator('h3', { hasText: 'In Progress' }).first()
      .locator('xpath=ancestor::div[contains(@class,"rounded-card")][1]');
    const sourceBox = await editedCard.boundingBox();
    const targetBox = await inProgressColumn.boundingBox();
    expect(sourceBox && targetBox).toBeTruthy();
    if (sourceBox && targetBox) {
      await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 });
      await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2 + 5, { steps: 4 });
      await page.mouse.up();
    }
    await page.waitForTimeout(1500);
    // Confirm it actually moved (visible inside the In Progress column's subtree).
    await expect(inProgressColumn.getByText(editedTitle)).toBeVisible();

    // Delete it (wherever it landed).
    const movedCard = taskCard(page, editedTitle);
    await movedCard.hover();
    await movedCard.getByLabel('Delete task').click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /^delete$/i }).click();
    await page.waitForTimeout(1200);
    await expect(page.getByText(editedTitle)).not.toBeVisible();

    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });

  test.fixme('task comments', async () => {
    // Not implemented anywhere (no backend route, no UI) - flagged in the
    // final report rather than silently skipped.
  });
});
