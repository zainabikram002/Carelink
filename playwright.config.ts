import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  use: { channel: process.env.PLAYWRIGHT_CHANNEL, trace: 'retain-on-failure' },
  webServer: ['portal', 'admin'].map((site, i) => ({
    command: `npm run dev:${site}`,
    url: `http://127.0.0.1:${5173 + i}`,
    // Use the same per-site Vite caches as the auth setup suite.
    env: { VITE_DATA_MODE: 'mock', CARELINK_SETUP_TEST: '1' },
    reuseExistingServer: process.env.CARELINK_REUSE_SERVERS === '1',
    timeout: 90_000,
  })),
})
