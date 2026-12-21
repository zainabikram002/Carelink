import { defineConfig } from '@playwright/test'
import base from '../../playwright.config.ts'

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: 'lab-dialogs.e2e.ts',
  webServer: [{
    command: 'npm run dev:portal -- --port 5193 --bypass-lock',
    url: 'http://127.0.0.1:5193',
    env: { VITE_DATA_MODE: 'mock' },
    timeout: 90_000,
  }],
  workers: 1,
})
