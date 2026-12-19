import { resolve } from 'node:path'
import process from 'node:process'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'

// Use isolated, loopback-only dev servers and a new browser profile. Never record live accounts.
Object.assign(process.env, {
  VITE_DATA_MODE: 'mock', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_LOCAL_MAILPIT: 'false',
})
const servers = []
async function start(mode) {
  const server = await createServer({
    root: 'apps/' + mode, configFile: resolve('vite.config.ts'), mode,
    cacheDir: resolve('node_modules/.vite-record', mode),
    server: { host: '127.0.0.1', port: mode === 'portal' ? 5193 : 5194, strictPort: true },
  })
  servers.push(server)
  await server.listen()
  return server.resolvedUrls.local[0]
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
try {
  const portal = await start('portal')
  const admin = await start('admin')
  const size = { width: 1440, height: 960 }
  const context = await browser.newContext({
    viewport: size, recordVideo: { dir: 'dist/demo/raw', size }, serviceWorkers: 'block',
  })
  await context.route('**/*', route => {
    const url = route.request().url()
    return url.startsWith(portal) || url.startsWith(admin) ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  await page.clock.install()
  async function caption(text) {
    await page.evaluate(text => {
      const { document } = globalThis
      const container = document.querySelector('dialog[open]') ?? document.body
      document.querySelector('#recording-caption')?.remove()
      const bar = document.createElement('div')
      bar.id = 'recording-caption'
      bar.textContent = 'CareLink   /   Mock demo     •     ' + text
      bar.style.cssText = 'position:fixed;bottom:130px;left:10%;right:10%;padding:16px;border-radius:12px;background:#0F2744;color:white;text-align:center;font:600 24px system-ui;pointer-events:none'
      container.append(bar)
    }, text)
    await pause(3000)
  }
  async function login() {
    await page.getByRole('button', { name: /Use demo details/ }).click()
    await pause(850)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByText('Mock mode · Signed in')).toBeVisible()
  }
  await page.goto(portal)
  await expect(page.getByRole('heading', { name: 'Patient sign in' })).toBeVisible()
  await caption('The portal accepts patients, doctors and laboratory staff.')
  await login()
  await caption('Amina is signed in as a patient.')
  await page.goto(portal + 'app/doctor')
  await expect(page.getByText('403 · Access denied')).toBeVisible()
  await page.getByText('Switch access').click()
  await caption('A patient cannot open a doctor’s workspace.')
  await page.goto(admin + 'hospital')
  await expect(page.getByRole('heading', { name: 'Hospital admin sign in' })).toBeVisible()
  await caption('Administration requires a separate sign-in.')
  await login()
  await caption('A hospital administrator now has a separate staff session.')
  await page.clock.fastForward('13:01')
  await expect(page.getByRole('dialog')).toBeVisible()
  await caption('After 13 idle minutes, staff receive a warning.')
  await page.clock.fastForward('02:01')
  await expect(page.getByText(/signed out due to inactivity/)).toBeVisible()
  await caption('After 15 idle minutes, the staff session ends.')
  await context.close()
  await page.video().saveAs('dist/demo/carelink-access.webm')
} finally {
  await browser.close()
  await Promise.all(servers.map(server => server.close()))
}
