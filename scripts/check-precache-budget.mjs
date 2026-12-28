#!/usr/bin/env node
/**
 * Fail if the generated service worker's precache grows past budget.
 *
 * The precache is downloaded by every visitor on install and re-downloaded
 * (changed hashes) on every release, so regressions here are expensive and
 * silent — a single eager import of a heavy module can quietly re-inflate it.
 * Run after `vite build` in packages/web.
 *
 * Budget rationale: the all-backend rs.js/widget preview includes the Solid,
 * LWS, OneDrive and NextGraph SDKs in the offline app shell. The initial preview
 * precache was 2060 KiB (including the 1101 KiB stores chunk). The first
 * 2.25 MiB cap left about 244 KiB for shell changes, while rejecting
 * lazy transformers or MarkdownEditor chunk being accidentally precached.
 * Keep the storage shell cached so guest data and provider selection work
 * offline; do not exclude the stores chunk to satisfy this guard.
 * Upstream's own shell grew from 1.2 to 1.65 MiB up to version 2.8.0 (boards,
 * tags, saved article text). With our storage code that is 2755 KiB, so the
 * limit is 2.9 MiB, which leaves about the same margin as before.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUDGET_BYTES = 2.9 * 1024 * 1024;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const swPath = path.resolve(__dirname, '../packages/web/dist/sw.js');

let sw;
try {
  sw = readFileSync(swPath, 'utf8');
} catch {
  console.error(
    `[precache-budget] ${swPath} not found — run the web build first.`,
  );
  process.exit(1);
}

// The injected manifest is JSON: [{"revision":"...","url":"..."}]. Sum the size of
// each referenced dist file. Count each URL once: `includeAssets` and the
// glob both list the icons and web manifest, but Workbox collapses identical
// entries and fetches every URL a single time on install, so a duplicate
// costs the visitor nothing.
const urls = [
  ...new Set([...sw.matchAll(/"?url"?:\s*"([^"]+)"/g)].map((m) => m[1])),
];
if (urls.length === 0) {
  console.error(
    '[precache-budget] no precache entries found in sw.js — did the Workbox output format change?',
  );
  process.exit(1);
}

const distDir = path.resolve(__dirname, '../packages/web/dist');
let total = 0;
const sized = [];
for (const url of urls) {
  const rel = url.replace(/^\//, '').split('?')[0];
  const file = path.join(
    distDir,
    rel === '' || rel.endsWith('/') ? `${rel}index.html` : rel,
  );
  try {
    const bytes = readFileSync(file).length;
    total += bytes;
    sized.push([url, bytes]);
  } catch {
    // additionalManifestEntries like '/' may not map to a file cleanly; skip.
  }
}

const kib = (n) => `${(n / 1024).toFixed(0)} KiB`;
console.log(
  `[precache-budget] ${urls.length} entries, ${kib(total)} (budget ${kib(BUDGET_BYTES)})`,
);

if (total > BUDGET_BYTES) {
  console.error('\n[precache-budget] OVER BUDGET. Largest entries:');
  for (const [url, bytes] of sized.sort((a, b) => b[1] - a[1]).slice(0, 10)) {
    console.error(`  ${kib(bytes).padStart(9)}  ${url}`);
  }
  console.error(
    '\nIf a lazy-loaded chunk landed in the precache, add it to injectManifest.globIgnores' +
      ' in packages/web/vite.config.ts (see the transformers/MarkdownEditor entries).',
  );
  process.exit(1);
}
