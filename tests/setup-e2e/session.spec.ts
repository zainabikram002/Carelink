import { expect, test } from '@playwright/test'

for (const site of ['portal', 'admin'] as const) {
  test(site + ' clears protected content after logout in another tab', async ({ page, context }) => {
    const portal = site === 'portal'
    const origin = 'http://127.0.0.1:' + (portal ? 5183 : 5184)
    const role = portal ? 'patient' : 'hospital_admin'
    const name = portal ? 'Patient' : 'Hospital admin'
    const key = 'carelink-' + site + '-auth'
    const id = '00000000-0000-4000-8000-000000000042'
    const session = {
      user: { id }, access_token: 'test-only', refresh_token: 'test-only',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    }
    await context.route('http://127.0.0.1:54321/**', async route => {
      if (!route.request().url().endsWith('/rpc/a_session_state')) return route.abort()
      await route.fulfill({ json: {
        active: { userId: id, role, accountStatus: 'active' }, roles: [role],
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
    })
    const peer = await context.newPage()
    await peer.goto(origin)
    await peer.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key, session })
    await page.goto(origin + (portal ? '/app/patient' : '/hospital'))
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true })
    await expect(signOut).toBeVisible()
    const protectedView = portal
      ? page.getByRole('navigation', { name: 'Patient workspace' })
      : page.getByRole('heading', { name: 'Overview', exact: true })
    await expect(protectedView).toBeVisible()
    // Wait for the other tab's storage event before asserting that renewal kept this screen.
    await page.evaluate(key => {
      function onChange(event: StorageEvent) {
        if (event.key !== key) return
        window.removeEventListener('storage', onChange)
        document.documentElement.dataset.renewed = 'true'
      }
      window.addEventListener('storage', onChange)
    }, key)
    await peer.evaluate(({ key, session }) => {
      localStorage.setItem(key, JSON.stringify({ ...session, access_token: 'renewed-test-only' }))
    }, { key, session })
    await expect(page.locator('html')).toHaveAttribute('data-renewed', 'true')
    await expect(signOut).toBeVisible()
    await expect(protectedView).toBeVisible()
    await peer.evaluate(key => localStorage.removeItem(key), key)
    await expect(page.getByRole('heading', { name: name + ' sign in' })).toBeVisible()
    await expect(signOut).toHaveCount(0)
    await expect(protectedView).toHaveCount(0)
    await peer.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key, session })
    await page.goto(origin + (portal ? '/app/patient' : '/hospital'))
    await expect(signOut).toBeVisible()
    await expect(protectedView).toBeVisible()
    await peer.evaluate(({ key, session }) => {
      localStorage.setItem(key, JSON.stringify({ ...session, user: { id: 'different-test-user' } }))
    }, { key, session })
    await expect(page.getByRole('heading', { name: name + ' sign in' })).toBeVisible()
    await expect(signOut).toHaveCount(0)
    await expect(protectedView).toHaveCount(0)
  })
}
