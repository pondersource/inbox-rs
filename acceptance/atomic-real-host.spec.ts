import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { before, createFromCatalog, waitForSynced } from './test-utils';

// Executed by the shared unhosted-app-test-suite Atomic workflow.
// No mocked store, frame, RPC, or server responses.
test('Inbox RS captures and deletes notes in a real Atomic drive', async ({ page }) => {
  test.setTimeout(240_000);
  await before({ page });
  await createFromCatalog(page, 'App');
  const frame = page.frameLocator('iframe[title="App"]');
  await expect(frame.getByRole('button', { name: 'Add an item' })).toBeVisible({ timeout: 60_000 });
  await frame.getByRole('button', { name: 'Add an item' }).click();
  await expect(frame.getByRole('listitem')).toHaveCount(1, { timeout: 30_000 });
  await waitForSynced(page);

  const bundlePath = process.env.APP_BUNDLE;
  if (!bundlePath) throw new Error('APP_BUNDLE is required');
  const bundle = readFileSync(bundlePath, 'utf8');
  // Same source replacement mechanism as Atomic's apps.spec.ts.
  await page.evaluate(async (source) => {
    const store = window.store;
    const subject = new URL(location.href).searchParams.get('subject');
    if (!subject) throw new Error('Missing app subject');
    const app = await store.getResource(subject);
    for (const value of Object.values(app.getPropVals())) {
      if (typeof value !== 'string' || !value.includes(':')) continue;
      const child = await store.getResource(value).catch(() => undefined);
      if (!child) continue;
      const property = Object.entries(child.getPropVals()).find(
        ([, v]) => typeof v === 'string' && v.includes('export async function view'),
      )?.[0];
      if (!property) continue;
      await child.set(property, source);
      await child.save();
      return;
    }
    throw new Error('Could not find app entry point');
  }, bundle);
  await waitForSynced(page);
  await page.reload();
  const capture = frame.getByPlaceholder('Paste a link, jot a note, or drop a file…');
  await expect(capture).toBeVisible({ timeout: 90_000 });
  await expect(frame.locator('#remotestorage-widget')).toHaveCount(0);
  const notes = ['atomic acceptance note alpha', 'atomic acceptance note beta'];
  for (const note of notes) {
    await capture.fill(note);
    await capture.press('Enter');
  }
  for (const note of notes) {
    await expect(frame.locator('article.card').filter({ hasText: note })).toHaveCount(1, { timeout: 30_000 });
  }
  await waitForSynced(page);
  await page.reload();
  for (const note of notes) {
    await expect(frame.locator('article.card').filter({ hasText: note })).toHaveCount(1, { timeout: 90_000 });
  }
  const card = frame.locator('article.card').filter({ hasText: notes[0] });
  await card.click();
  await frame.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = frame.getByRole('dialog').filter({ hasText: 'Delete this item?' });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await frame.getByRole('button', { name: 'Delete', exact: true }).click();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(card).toHaveCount(0);
  await waitForSynced(page);
  await page.reload();
  await expect(frame.locator('article.card').filter({ hasText: notes[1] })).toHaveCount(1, { timeout: 90_000 });
  await expect(card).toHaveCount(0);
});
