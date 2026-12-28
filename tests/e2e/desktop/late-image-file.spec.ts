/**
 * An item can reach a device before the image it points at, because another
 * device uploads the two separately. The card then has to show the image once
 * it is there, without a reload.
 *
 * Service workers are blocked so that no cache stands between the page and
 * the server.
 */

import { putInboxFile, putInboxItem } from '../helpers/armadietto';
import { expect, test } from '../helpers/fixtures';
import { seedRsSession } from '../helpers/pwa';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test.use({ serviceWorkers: 'block' });

test('an image that arrives after its item appears without a reload', async ({
  context,
  freshRsUser,
  freshRsToken,
  webOrigin,
}) => {
  await putInboxItem(freshRsUser, freshRsToken, {
    item: {
      id: 'late',
      type: 'image',
      title: 'A picture still on its way',
      filePath: 'files/late.png',
      mimeType: 'image/png',
      createdAt: new Date().toISOString(),
    },
  });
  await seedRsSession(context, freshRsUser, freshRsToken, {
    clientOrigin: webOrigin,
  });
  const page = await context.newPage();
  const missing = page.waitForResponse(
    (response) =>
      response.url().endsWith('/files/late.png') && response.status() === 404,
  );
  await page.goto(webOrigin);
  await expect(page.locator('[data-item-id="late"]').first()).toBeVisible();
  await missing;

  await putInboxFile(freshRsUser, freshRsToken, {
    path: 'files/late.png',
    body: new Uint8Array(PNG),
    contentType: 'image/png',
  });
  await expect(
    page.locator('[data-item-id="late"] img[src^="blob:"]').first(),
  ).toBeVisible({ timeout: 15_000 });
});
