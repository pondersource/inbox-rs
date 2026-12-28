/**
 * A card that was edited here without a connection, and changed or deleted
 * by another device in the meantime. The version on the server wins, the
 * screen shows it at once, and a notice offers to put the edit back.
 *
 * `stub/inbox.spec.ts` has more cases, on a stand-in for rs.js.
 */

import type { NoteItem } from '@inbox-rs/rs-module';
import type { BrowserContext, Page } from '@playwright/test';
import {
  ARMADIETTO_ORIGIN,
  getInboxFolder,
  putInboxItem,
  type RsUser,
} from '../helpers/armadietto';
import { expect, test } from '../helpers/fixtures';
import { seedRsSession } from '../helpers/pwa';

const note: NoteItem = {
  id: 'shared-note',
  type: 'note',
  title: 'Dentist',
  body: 'Call the dentist',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const card = (page: Page) =>
  page.getByRole('button', { name: 'Open Dentist', exact: true });

/** Open the app with the note in it, and edit the note without a connection. */
async function editOffline(
  context: BrowserContext,
  user: RsUser,
  token: string,
  webOrigin: string,
): Promise<Page> {
  await putInboxItem(user, token, { item: note });
  await seedRsSession(context, user, token, { clientOrigin: webOrigin });
  const page = await context.newPage();
  await page.goto(webOrigin);
  await card(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Visual' }).click();
  await context.setOffline(true);
  await dialog.locator('.tiptap-editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' on Monday');
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible();
  return page;
}

async function reconnect(context: BrowserContext, page: Page) {
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
}

const bodies = async (user: RsUser, token: string) =>
  (await getInboxFolder<NoteItem>(user, token, 'items')).map((i) => i.body);

test('an edit that another device overtook can be put back', async ({
  context,
  freshRsUser: user,
  freshRsToken: token,
  webOrigin,
}) => {
  test.setTimeout(90_000);
  const page = await editOffline(context, user, token, webOrigin);
  await putInboxItem(user, token, {
    item: { ...note, body: 'Went on Friday' },
  });
  await reconnect(context, page);

  const editor = page.getByRole('dialog').locator('.tiptap-editor');
  await expect(editor).toHaveText('Went on Friday', { timeout: 45_000 });
  await expect(
    page.getByText(
      '“Dentist” was also changed on another device. That version is shown now.',
    ),
  ).toBeVisible();
  expect(await bodies(user, token)).toEqual(['Went on Friday']);

  await page.getByRole('button', { name: 'Use my version' }).click();
  await expect(editor).toHaveText('Call the dentist on Monday');
  await expect
    .poll(() => bodies(user, token), { timeout: 45_000 })
    .toEqual(['Call the dentist on Monday']);
});

test('a card deleted on another device closes, and can come back', async ({
  context,
  freshRsUser: user,
  freshRsToken: token,
  webOrigin,
}) => {
  test.setTimeout(90_000);
  const page = await editOffline(context, user, token, webOrigin);
  const removed = await fetch(
    `${ARMADIETTO_ORIGIN}/storage/${user.username}/inbox/items/${note.id}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
  );
  expect(removed.ok).toBe(true);
  await reconnect(context, page);

  await expect(
    page.getByText('“Dentist” was deleted on another device.'),
  ).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Use my version' }).click();
  await expect(card(page)).toBeVisible();
  await expect
    .poll(() => bodies(user, token), { timeout: 45_000 })
    .toEqual(['Call the dentist on Monday']);
});

test('a card deleted here but changed on another device comes back', async ({
  context,
  freshRsUser: user,
  freshRsToken: token,
  webOrigin,
}) => {
  test.setTimeout(120_000);
  await putInboxItem(user, token, { item: note });
  await seedRsSession(context, user, token, { clientOrigin: webOrigin });
  const page = await context.newPage();
  await page.goto(webOrigin);
  await card(page).click();
  await page.getByRole('button', { name: 'Card actions', exact: true }).click();
  await context.setOffline(true);
  await page.getByRole('menuitem', { name: 'Delete card' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await putInboxItem(user, token, {
    item: { ...note, body: 'Went on Friday' },
  });
  await reconnect(context, page);

  await expect(
    page.getByText(
      '“Dentist” was changed on another device, so it was not deleted.',
    ),
  ).toBeVisible({ timeout: 45_000 });
  await expect(card(page)).toBeVisible();

  // It has to be there after the next sync too, not only from the cache.
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'User menu — connected' }),
  ).toBeVisible({ timeout: 45_000 });
  await card(page).click();
  await expect(page.getByRole('dialog')).toContainText('Went on Friday');
  expect(await bodies(user, token)).toEqual(['Went on Friday']);
});
