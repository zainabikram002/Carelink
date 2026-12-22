// Exercise production builds entirely offline. Never use an operator's project URL or key.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { URL } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { build } from 'vite'

const backend = 'https://synthetic.supabase.invalid'
const sites = [
  ['portal', '/app/patient', 'Patient', 'patient', '/hospital'],
  ['admin', '/hospital', 'Hospital admin', 'hospital_admin', '/app/patient'],
]

for (const [site, path, role, roleId, foreign] of sites) {
  for (const configured of [false, true]) {
    test(site + (configured ? ' production guard' : ' missing configuration'), async t => {
      // Even accidentally enabled development flags must not expose mock credentials.
      Object.assign(process.env, {
        VITE_DATA_MODE: 'mock', VITE_LOCAL_MAILPIT: 'true',
        VITE_SUPABASE_URL: configured ? backend : '',
        VITE_SUPABASE_ANON_KEY: configured ? 'sb_publishable_synthetic' : '',
      })
      const outDir = resolve('dist/release-test', site, configured ? 'configured' : 'empty')
      await build({
        root: 'apps/' + site, configFile: resolve('vite.config.ts'), mode: site,
        logLevel: 'error', build: { outDir, emptyOutDir: true },
      })
      const read = name => readFileSync(resolve(outDir, name), 'utf8')
      assert.equal(read('_redirects').trim(), '/* /index.html 200')
      const headers = Object.fromEntries(read('_headers').trim().split(/\r?\n/).slice(1).map(line => {
        const at = line.indexOf(':')
        return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
      }))
      assert.equal(headers['X-Frame-Options'], 'DENY')
      assert.equal(headers['Content-Security-Policy'].includes(backend), configured)
      const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
      t.after(() => browser.close())
      const page = await browser.newPage({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' })
      const origin = 'https://' + site + '.invalid'
      const errors = []
      const calls = []
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text().slice(0, 240))
      })
      await page.route('**/*', route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === origin && request.isNavigationRequest()) {
          return route.fulfill({ headers, contentType: 'text/html', body: read('index.html') })
        }
        if (url.origin === origin && /^\/assets\/[\w.-]+$/.test(url.pathname)) {
          return route.fulfill({ path: resolve(outDir, url.pathname.slice(1)) })
        }
        if (configured && url.href === backend + '/functions/v1/a-login-guard') {
          if (request.method() === 'POST') {
            const body = request.postDataJSON()
            calls.push([body.site, body.role])
          }
          return route.fulfill({ json: { code: 'UNAUTHENTICATED' }, headers: {
            'access-control-allow-origin': origin, 'access-control-allow-headers': '*',
          } })
        }
        errors.push('Unexpected request to ' + url.origin)
        return route.abort()
      })
      await page.goto(origin + path)
      await expect(page.getByRole('heading', { name: role + ' sign in' })).toBeVisible()
      await expect(page.getByText(/Use demo details|Mock OTP|Use a setup code|Demo workspace/i)).toHaveCount(0)
      if (configured) {
        await page.locator('#email').fill('synthetic@example.invalid')
        await page.locator('#password').fill('synthetic-only')
        await page.getByRole('button', { name: 'Sign in', exact: true }).click()
        await expect(page.getByRole('alert')).toHaveText('Email, password or role is incorrect')
      } else {
        await expect(page.getByText(/Live sign-in is unavailable/)).toBeVisible()
        await expect(page.locator('input')).toHaveCount(0)
      }
      assert.deepEqual(calls, configured ? [[site, roleId]] : [])
      await page.goto(origin + foreign)
      await expect(page.getByRole('heading', { name: 'Page unavailable' })).toBeVisible()
      assert.deepEqual(errors, [])
    })
  }
}
