import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/setup-e2e',
  use: { channel: process.env.PLAYWRIGHT_CHANNEL },
  webServer: ['portal', 'admin'].map((site, i) => ({
    command: 'npm run dev:' + site + ' -- --bypass-lock --port ' + (5183 + i),
    url: 'http://127.0.0.1:' + (5183 + i),
    env: {
      CARELINK_SETUP_TEST: '1',
      VITE_DATA_MODE: 'supabase', VITE_LOCAL_MAILPIT: 'true',
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: 'sb_publishable_test',
    },
    timeout: 90000,
  })),
})
