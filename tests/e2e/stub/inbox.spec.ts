import { test as base, expect, type Page } from '@playwright/test';
// @ts-expect-error The shared fixtures have no types.
import { fixtures } from './rs-stub/playwright.cjs';

type Item = { filePath?: string; completed?: boolean; body?: string };

/** The parts of rs-stub/playwright.cjs that the tests here use. */
type StubFixtures = {
  connected: boolean;
  storage: {
    userAddress: string;
    offline: boolean;
    paths(folder: string): string[];
    read(path: string): string | Buffer | undefined;
    json(path: string): Item;
    contentType(path: string): string | undefined;
    write(path: string, body: object): Promise<void>;
    remove(path: string): Promise<void>;
    notify(): Promise<void>;
  };
  newDevice: () => Promise<Page>;
};

const test = base.extend<StubFixtures>(fixtures);

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test.beforeEach(async ({ context }) => {
  // Nothing outside this computer, such as link previews.
  await context.route(
    (url) =>
      url.protocol.startsWith('http') &&
      !['127.0.0.1', 'storage.test'].includes(url.hostname),
    (route) => route.abort(),
  );
});

/** Type something in the bar at the top of the inbox and keep it. */
async function capture(page: Page, text: string): Promise<void> {
  const bar = page.getByPlaceholder(/Paste a link/);
  await bar.fill(text);
  await bar.press('Enter');
  await expect(card(page, text)).toBeVisible();
}

function card(page: Page, title: string) {
  return page.getByRole('button', { name: `Open ${title}` });
}

/** Wait until there is one card in the storage, and give its path. */
async function savedItem(storage: StubFixtures['storage']): Promise<string> {
  await expect.poll(() => storage.paths('/inbox/items/')).toHaveLength(1);
  return storage.paths('/inbox/items/')[0] ?? '';
}

const note = (id: string, title: string) => ({
  '@context': 'http://remotestorage.io/spec/modules/inbox/note',
  id,
  type: 'note',
  title,
  body: title,
  createdAt: '2026-01-01T00:00:00.000Z',
});

test('a note is saved, edited and deleted', async ({ page, storage }) => {
  await page.goto('/');
  await capture(page, 'Buy oat milk');
  const path = await savedItem(storage);
  expect(storage.contentType(path)).toContain('application/json');
  expect(storage.json(path)).toMatchObject({
    id: path.split('/').pop(),
    type: 'note',
    body: 'Buy oat milk',
  });

  await page.reload();
  await card(page, 'Buy oat milk').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Visual' }).click();
  await dialog.locator('.tiptap-editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' and bread');
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await expect
    .poll(() => storage.json(path).body)
    .toContain('Buy oat milk and bread');

  await card(page, 'Buy oat milk').click();
  await page.getByRole('button', { name: 'Card actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete card' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(card(page, 'Buy oat milk')).toHaveCount(0);
  await expect.poll(() => storage.paths('/inbox/items/')).toEqual([]);
});

test('a todo that is done on one device is done on the other', async ({
  page,
  storage,
  newDevice,
}) => {
  await page.goto('/#/todos');
  await page.getByPlaceholder('What needs doing?').fill('Water the plants');
  await page.keyboard.press('Enter');
  const path = await savedItem(storage);
  expect(storage.json(path)).toMatchObject({
    type: 'todo',
    title: 'Water the plants',
    completed: false,
  });

  const other = await newDevice();
  await other.goto('/#/todos');
  const done = { name: 'Mark Water the plants as complete' };
  await expect(page.getByRole('checkbox', done)).toBeVisible();
  await other.getByRole('checkbox', done).click();
  await expect.poll(() => storage.json(path).completed).toBe(true);
  await expect(page.getByRole('checkbox', done)).toHaveCount(0);
});

test('cards that another app adds, changes and removes show up at once', async ({
  page,
  storage,
}) => {
  await page.goto('/');
  await expect(page.getByText('Inbox zero')).toBeVisible();
  const path = '/inbox/items/from-elsewhere';
  await storage.write(path, note('from-elsewhere', 'Call the plumber'));
  await expect(card(page, 'Call the plumber')).toBeVisible();
  await storage.write(path, note('from-elsewhere', 'Call the painter'));
  await expect(card(page, 'Call the painter')).toBeVisible();
  await expect(card(page, 'Call the plumber')).toHaveCount(0);
  await storage.remove(path);
  await expect(card(page, 'Call the painter')).toHaveCount(0);
});

test('a picture is saved with its card and shows on another device', async ({
  page,
  storage,
  newDevice,
}) => {
  await page.goto('/');
  await page.locator('.file-input').setInputFiles({
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: PIXEL,
  });
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Add Image' }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: /^(Save|Add)/ })
    .last()
    .click();
  const item = storage.json(await savedItem(storage));
  expect(item).toMatchObject({ type: 'image', mimeType: 'image/png' });
  const file = `/inbox/${item.filePath}`;
  expect(storage.contentType(file)).toBe('image/png');
  expect(storage.read(file)).toEqual(PIXEL);

  const other = await newDevice();
  await other.goto('/');
  await expect
    .poll(() =>
      other
        .locator('.image-card img')
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth)
        .catch(() => 0),
    )
    .toBeGreaterThan(0);
});

test('a note made without a network is saved when it is back', async ({
  page,
  storage,
}) => {
  await page.goto('/');
  await expect(page.getByText('Inbox zero')).toBeVisible();
  storage.offline = true;
  await capture(page, 'Written on the train');
  await page.reload();
  await expect(card(page, 'Written on the train')).toBeVisible();
  expect(storage.paths('/inbox/items/')).toEqual([]);
  storage.offline = false;
  await storage.notify();
  await expect.poll(() => storage.paths('/inbox/items/')).toHaveLength(1);
});

test.describe('without a connection', () => {
  test.use({ connected: false });

  test('a note made before connecting goes to the storage', async ({
    page,
    storage,
  }) => {
    await storage.write('/inbox/items/older', note('older', 'Already stored'));
    await page.goto('/');
    await capture(page, 'Written before connecting');

    await page
      .getByRole('button', { name: 'User menu — disconnected' })
      .click();
    await page
      .getByRole('button', { name: /^Account — Not connected/ })
      .click();
    await page.locator('.rs-choose-rs').click();
    await page.locator('[name=rs-user-address]').fill(storage.userAddress);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();

    await expect.poll(() => storage.paths('/inbox/items/')).toHaveLength(2);
    await page.reload();
    await expect(card(page, 'Written before connecting')).toBeVisible();
    await expect(card(page, 'Already stored')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'User menu — connected' }),
    ).toBeVisible();
  });
});
