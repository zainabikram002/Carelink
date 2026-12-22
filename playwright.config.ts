import { defineConfig } from '@playwright/test'

const portalPort = Number(process.env.CARELINK_E2E_PORTAL_PORT ?? 5173)

export default defineConfig({
  testDir: './tests/e2e',
  use: { channel: process.env.PLAYWRIGHT_CHANNEL, trace: 'retain-on-failure' },
  webServer: ['portal', 'admin'].map((site, i) => ({
    command: `npm run dev:${site} -- --port ${portalPort + i}`,
    url: `http://127.0.0.1:${portalPort + i}`,
    // Use the same per-site Vite caches as the auth setup suite.
    env: { VITE_DATA_MODE: 'mock', CARELINK_SETUP_TEST: '1' },
    reuseExistingServer: process.env.CARELINK_REUSE_SERVERS === '1',
    timeout: 90_000,
  })),
})
