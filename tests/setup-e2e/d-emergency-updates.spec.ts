import { expect, test } from '@playwright/test'

// Run with VITE_D_LOCAL_EMERGENCY_UPDATES=true on the local setup server.
test('hospital dashboard shows scoped metadata and acknowledges through A only', async ({ page, context }) => {
  test.skip(process.env.VITE_D_LOCAL_EMERGENCY_UPDATES !== 'true', 'Requires local emergency rehearsal')
  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const session = { user: { id: id(1) }, access_token: 'test-only', refresh_token: 'test-only',
    expires_at: Math.floor(Date.now() / 1000) + 3600 }
  const active = { userId: id(1), role: 'hospital_admin', accountStatus: 'active', ctxType: 'hospital', ctxId: id(2) }
  const row = { id:id(3), type:'emergency.open', createdAt:'2026-12-22T10:00:00Z', read:false }
  const calls: unknown[] = []
  const unexpected: string[] = []
  await context.route('http://127.0.0.1:54321/**', async route => {
    const req = route.request()
    const rpc = req.url().split('/').pop()
    let json: unknown
    switch (rpc) {
      case 'a_session_state':
        json = { active, roles:[active.role], expiresAt:new Date(Date.now()+900000).toISOString() }
        break
      case 'd_dashboard':
        json = req.postDataJSON().section === 'queue' ? [] : {affiliated:0, emergencies:99}
        break
      case 'list_appointments':
        json=[]
        break
      case 'a_list_hospital_emergency_updates':
        calls.push(req.postDataJSON())
        json = {hospitalId:active.ctxId, updates:[row], hasMore:false}
        break
      case 'a_mark_hospital_emergency_update_read':
        calls.push(req.postDataJSON())
        row.read=true
        json=true
        break
      default:
        unexpected.push(req.url())
        return route.abort()
    }
    await route.fulfill({json, headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}})
  })
  await page.addInitScript(s=>localStorage.setItem('carelink-admin-auth',JSON.stringify(s)),session)
  await page.goto('http://127.0.0.1:5184/hospital')
  const feed = page.getByRole('region',{name:'Emergency updates'})
  await expect(feed.getByText(/Emergency access opened/)).toBeVisible()
  await expect(feed).not.toContainText(row.id)
  await expect(feed.getByRole('link')).toHaveCount(0)
  await feed.getByRole('button',{name:'Mark read'}).click()
  await expect(feed.getByText('Read',{exact:true})).toBeVisible()
  // Development remounts and polling can issue additional read-only requests.
  expect(calls[0]).toEqual({p_before:null})
  expect(calls.at(-1)).toEqual({p_before:null})
  expect(calls.filter(call=>JSON.stringify(call)!==JSON.stringify({p_before:null}))).toEqual([{p_id:row.id}])
  expect(unexpected).toEqual([])
})
