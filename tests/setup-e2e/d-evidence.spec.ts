import { expect, test } from '@playwright/test'

test('Main Admin requests only the selected case and conceals a denied preview', async ({ page }) => {
  const userId = '00000000-0000-4000-8000-000000000001'
  const verificationId = '00000000-0000-4000-8000-000000000002'
  await page.addInitScript(id => localStorage.setItem('carelink-admin-auth', JSON.stringify({
    user: {id}, access_token: 'local-only', refresh_token: 'local-only',
    expires_at: Math.floor(Date.now()/1000)+3600,
  })), userId)
  const requests: unknown[] = []
  const unexpected: string[] = []
  await page.route('http://127.0.0.1:54321/**', async route => {
    const req = route.request()
    const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'*'}
    if (req.method()==='OPTIONS') return route.fulfill({headers,status:204})
    const name = new URL(req.url()).pathname.split('/').pop()
    if (name==='a_session_state') return route.fulfill({headers,json:{
      active:{userId,role:'main_admin',accountStatus:'active'},roles:['main_admin'],
      expiresAt:new Date(Date.now()+900000).toISOString(),
    }})
    if (name==='d_dashboard' && req.postDataJSON().section==='queue')
      return route.fulfill({headers,json:[{id:verificationId,name:'Fictional clinician',
        status:'pending',kind:'doctor',createdAt:'2026-12-01T00:00:00Z'}]})
    if (name==='a-doctor-evidence') {
      requests.push(req.postDataJSON())
      return route.fulfill({headers,status:403,json:{code:'FORBIDDEN'}})
    }
    unexpected.push(req.url())
    return route.abort()
  })
  await page.setViewportSize({width:320,height:720})
  await page.goto('http://127.0.0.1:5184/admin/verification?kind=doctor')
  const open = page.getByRole('button',{name:'Preview licence'})
  await open.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Evidence unavailable or access denied')
  await expect(dialog.locator('canvas')).toBeHidden()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
  expect(requests).toEqual([{verificationId,kind:'licence'}])
  expect(unexpected).toEqual([])
})
