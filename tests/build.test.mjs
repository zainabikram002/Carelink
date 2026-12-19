import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

for (const [site, label] of [['portal', 'Portal'], ['admin', 'Administration']]) {
  test(`${label} builds independently without demo fixtures`, () => {
    const root = `dist/${site}`
    const read = file => readFileSync(`${root}/${file}`, 'utf8')
    assert.ok(read('index.html').includes(`<title>CareLink ${label}</title>`))
    assert.match(read('_redirects'), /\/\* \/index.html 200/)
    const headers = read('_headers')
    for (const name of ['Content-Security-Policy', 'X-Frame-Options', 'Referrer-Policy', 'Strict-Transport-Security']) {
      assert.ok(headers.includes(name))
    }
    const scripts = readdirSync(`${root}/assets`).filter(file => file.endsWith('.js'))
    assert.ok(scripts.length > 0)
    for (const file of scripts) {
      // Supabase JS includes the literal prefix in its own key-type check.
      const unsafe = /CL-DEMO-0042|Amina Yusuf|CareLink!Demo26|@carelink\.invalid|\b123456\b|sb_secret_[A-Za-z0-9_-]+/
      assert.ok(!unsafe.test(read(`assets/${file}`)), `Unexpected fixture or secret in ${file}`)
    }
  })
}
