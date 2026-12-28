import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:8260';

/**
 * Tests that run on a stand-in for rs.js, without a storage server. The tests
 * in `desktop/` and `mobile/` use the real rs.js. See `rs-stub/README.md`.
 */
export default defineConfig({
  testDir: '.',
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    serviceWorkers: 'block',
  },
  webServer: {
    // RS_STUB replaces rs.js with rs-stub/, see packages/web/vite.config.ts.
    command: 'bunx vite --host 127.0.0.1 --port 8260 --strictPort',
    cwd: '../../../packages/web',
    env: { RS_STUB: '1' },
    url: origin,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
