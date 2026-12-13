import { defineConfig } from '@playwright/test';

/**
 * End-to-end checks in a real browser. The API is mocked per test
 * (e2e/mockApi.js), so the suite needs no backend, models or recordings.
 * Uses the locally installed Chrome; set E2E_CHANNEL=msedge to use Edge.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    channel: process.env.E2E_CHANNEL || 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
  },
});
