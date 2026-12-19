import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  use: { channel: process.env.PLAYWRIGHT_CHANNEL, trace: 'retain-on-failure' },
  webServer: ['portal', 'admin'].map((site, i) => ({
    command: `npm run dev:${site}`,
    url: `http://127.0.0.1:${5173 + i}`,
    env: { VITE_DATA_MODE: 'mock' },
    reuseExistingServer: process.env.CARELINK_REUSE_SERVERS === '1',
    timeout: 90_000,
  })),
})
