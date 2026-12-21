import { test, expect, filterErrors } from '../support/fixtures';
import { DEMO_STORAGE_STATE } from '../support/constants';

test.use({ storageState: DEMO_STORAGE_STATE });

function cardFor(page: import('@playwright/test').Page, title: string) {
  return page.locator('h3', { hasText: title }).first()
    .locator('xpath=ancestor::div[contains(@class,"rounded-card")][1]');
}

test.describe('Notes', () => {
  test('create, edit, delete, and persistence after refresh', async ({ page, consoleErrors }) => {
    await page.goto('/app/notes', { waitUntil: 'load' });
    await page.waitForTimeout(1500);

    const title = `E2E Note ${Date.now()}`;
    await page.getByRole('button', { name: /new note/i }).click();
    await page.waitForTimeout(400);
    await page.getByPlaceholder('Note title (optional)').fill(title);
    await page.getByPlaceholder('Start writing your note...').fill('Created by the e2e suite.');
    await page.getByRole('button', { name: /^save note$/i }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByText(title)).toBeVisible();

    // Edit.
    const card = cardFor(page, title);
    await card.hover();
    await card.getByLabel('Edit note').click();
    await page.waitForTimeout(400);
    const editedTitle = `${title} (edited)`;
    await page.getByPlaceholder('Note title (optional)').fill(editedTitle);
    await page.getByRole('button', { name: /update note/i }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByText(editedTitle)).toBeVisible();

    // Persists after refresh.
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await expect(page.getByText(editedTitle)).toBeVisible();

    // Delete.
    const editedCard = cardFor(page, editedTitle);
    await editedCard.hover();
    await editedCard.getByLabel('Delete note').click();
    await page.waitForTimeout(1200);
    await expect(page.getByText(editedTitle)).not.toBeVisible();

    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await expect(page.getByText(editedTitle)).not.toBeVisible();

    expect(filterErrors(consoleErrors, [/Failed to fetch/i])).toEqual([]);
  });
});
