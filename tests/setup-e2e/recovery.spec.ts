import { test, expect } from '@playwright/test'

for (const site of ['portal', 'admin'] as const) {
  test(site + ' completes local setup with no mock credentials or automatic login', async ({ page }) => {
    const calls: Record<string, string>[] = []
    await page.route('http://127.0.0.1:54321/**', async route => {
      const request = route.request()
      if (!request.url().endsWith('/functions/v1/a-account-setup')) return route.abort()
      if (request.method() === 'POST') calls.push(request.postDataJSON())
      await route.fulfill({ json: { ok: true }, headers: {
        'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      } })
    })
    await page.goto('http://127.0.0.1:' + (site === 'portal' ? 5183 : 5184) + '/signin')
    await expect(page.getByText('Use demo details')).toHaveCount(0)
    if (site === 'portal') {
      await page.getByText('Forgot password?').click()
      await page.locator('#reset-email').fill('patient@carelink.invalid')
      await page.getByRole('button', { name: 'Continue' }).click()
    } else {
      await page.getByText('Use a setup code').click()
    }
    await expect(page.getByText(/Mock OTP/)).toHaveCount(0)
    const code = (site === 'portal' ? 'recovery.' : 'invite.') + 'x'.repeat(32)
    await page.locator('#code').fill(code)
    await page.locator('#new-password').fill('synthetic-test-only')
    await page.getByRole('button', { name: 'Reset password' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Password saved' })).toBeVisible()
    expect(calls.map(c => c.action)).toEqual(site === 'portal' ? ['recover', 'complete'] : ['complete'])
    expect(calls.at(-1)).toMatchObject({ code, site })
    expect(page.url()).not.toContain(code)
    await expect(page.locator('#email')).toBeVisible()
  })
}
