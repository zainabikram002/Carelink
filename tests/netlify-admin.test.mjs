// Run after npm run test:release. Use its offline Admin artifact and generated CSP.
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { URL } from 'node:url'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { jsPDF } from 'jspdf'

const backend = 'https://synthetic.supabase.invalid'
const origin = 'https://admin.invalid'
const root = 'dist/release-test/admin/configured'
const userId = '00000000-0000-4000-8000-000000000001'
const verificationId = '00000000-0000-4000-8000-000000000002'

for (const site of ['portal', 'admin']) {
  test(site + ' deployment guard rejects missing credentials and rehearsal settings', () => {
    const check = overrides => {
      const result = spawnSync(process.execPath, ['scripts/netlify-env.mjs',site], {
        env: {VITE_DATA_MODE:'supabase', VITE_LOCAL_MAILPIT:'false', VITE_SUPABASE_URL:backend,
          VITE_SUPABASE_ANON_KEY:'sb_publishable_fixture', ...overrides},
      })
      assert.ifError(result.error)
      return result.status
    }
    assert.equal(check({}),0)
    for (const invalid of [{VITE_SUPABASE_ANON_KEY:''},{VITE_SUPABASE_URL:''},
      {VITE_SUPABASE_ANON_KEY:'sb_secret_fixture'},{VITE_DATA_MODE:'mock'},
      {VITE_LOCAL_MAILPIT:'true'},{VITE_D_LOCAL_ADMIN_REHEARSAL:'true'},
      {VITE_D_LOCAL_EMERGENCY_UPDATES:'true'},{VITE_D_LOCAL_BOOKING_UPDATES:'true'}]) {
      assert.equal(check(invalid),1)
    }
  })
}

test('Main Admin previews a case-bound PDF under the production CSP without exposing its URL', async t => {
  const headers = readFileSync(root+'/_headers','utf8')
  const csp = headers.match(/Content-Security-Policy: (.+)/)?.[1]
  assert.ok(csp?.includes(backend))
  const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL})
  t.after(()=>browser.close())
  const page = await browser.newPage({serviceWorkers:'block'})
  const pdf = new jsPDF()
  pdf.rect(20,20,20,20,'F')
  pdf.addPage()
  pdf.rect(30,30,35,35,'F')
  const signed = backend+'/storage/v1/object/sign/a-doctor-evidence/'+verificationId+'/degree.pdf?token=fixture'
  const requests = []
  const unexpected = []
  await page.addInitScript(id=>globalThis.localStorage.setItem('carelink-admin-auth',JSON.stringify({
    user:{id}, access_token:'test-only',refresh_token:'test-only',expires_at:Date.now()/1000+3600,
  })),userId)
  await page.route('**/*',async route=>{
    const request = route.request()
    const url = new URL(request.url())
    if(url.origin===origin && request.isNavigationRequest())
      return route.fulfill({path:root+'/index.html',headers:{'content-security-policy':csp}})
    if(url.origin===origin && /^\/assets\/[\w.-]+$/.test(url.pathname))
      return route.fulfill({path:root+url.pathname})
    if(url.origin===backend){
      const headers = {'access-control-allow-origin':origin,'access-control-allow-headers':'*'}
      if(request.method()==='OPTIONS') return route.fulfill({status:204,headers})
      if(url.pathname.endsWith('/a_session_state')) return route.fulfill({headers,json:{
        active:{userId,role:'main_admin',accountStatus:'active'},roles:['main_admin'],
        expiresAt:new Date(Date.now()+600000).toISOString(),
      }})
      if(url.pathname.endsWith('/d_dashboard') && request.postDataJSON().section==='queue')
        return route.fulfill({headers,json:[{id:verificationId,kind:'doctor',status:'pending',
          name:'Fictional applicant',createdAt:'2026-12-01T00:00:00Z'}]})
      if(url.pathname.endsWith('/a-doctor-evidence')){
        requests.push(request.postDataJSON())
        return route.fulfill({headers,json:{url:signed,expiresInSeconds:60}})
      }
      if(url.href===signed) return route.fulfill({headers,contentType:'application/pdf',body:Buffer.from(pdf.output('arraybuffer'))})
    }
    unexpected.push(url.pathname)
    return route.abort()
  })
  await page.goto(origin+'/admin/verification?kind=doctor')
  const button = name=>page.getByRole('button',{name,exact:true})
  const open = button('Preview degree')
  await open.press('Enter')
  await expect(page.getByRole('img',{name:'degree page 1'})).toBeVisible()
  await button('Enlarge document').click()
  await button('Next').click()
  await expect(page.getByRole('img',{name:'degree page 2'})).toBeVisible()
  for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:780})
    expect(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  assert.ok(!(await page.content()).includes('token=fixture'))
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(open).toBeFocused()
  assert.deepEqual(requests,[{verificationId,kind:'degree'}])
  assert.deepEqual(unexpected,[])
})
