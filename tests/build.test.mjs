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

const javascript = site => readdirSync(`dist/${site}/assets`)
  .filter(file => file.endsWith('.js'))
  .map(file => readFileSync(`dist/${site}/assets/${file}`, 'utf8'))
  .join('\n')

test('Portal production composition retains A chart invalidation and doctor enrollment', () => {
  const output = javascript('portal')
  assert.ok(output.includes('a_chart_revision'))
  assert.ok(output.includes('chart-refresh-'))
  assert.ok(output.includes('a-doctor-enrollment'))
  assert.ok(output.includes('b_list_doctor_timeline'))
  assert.ok(output.includes('a_get_my_access_activity'))
  assert.ok(output.includes('c_get_my_doctor_workspace'))
})

test('Administration production composition excludes Portal-only clinical adapters', () => {
  const output = javascript('admin')
  for (const marker of ['a_chart_revision', 'chart-refresh-', 'a-doctor-enrollment',
    'b-report-download', 'b_list_doctor_timeline', 'a_get_my_access_activity', 'c_get_my_doctor_workspace']) {
    assert.ok(!output.includes(marker), `Portal-only adapter leaked into Administration: ${marker}`)
  }
})
