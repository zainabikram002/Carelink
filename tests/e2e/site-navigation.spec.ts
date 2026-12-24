import { expect, test } from '@playwright/test'

const portal = 'http://127.0.0.1:5173'
const admin = 'http://127.0.0.1:5174'

for (const width of [320, 1280]) {
  test(`separate sign-in destinations at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    for (const [name, role] of [['Patient', 'patient'], ['Doctor', 'doctor'], ['Laboratory', 'lab_staff']]) {
      await page.goto(portal)
      await page.getByRole('navigation', { name: 'Sign in by role' }).getByRole('link', { name, exact: true }).click()
      await expect(page).toHaveURL(portal + '/signin?role=' + role)
      await expect(page.getByRole('heading', { name: name + ' sign in' })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Hospital admin' })).toHaveCount(0)
    }
    await page.goto(portal + '/?from=demo#how')
    const access = page.getByRole('link', { name: 'Administration Access' })
    await expect(access).toHaveAttribute('href', 'https://carelink-administration.netlify.app/signin')
    await expect(access).toHaveAttribute('referrerpolicy', 'no-referrer')
    await page.goto(admin + '/signin')
    for (const name of ['Hospital admin', 'CareLink Admin']) {
      await page.getByRole('link', { name, exact: true }).click()
      await expect(page.getByRole('heading', { name: name + ' sign in' })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Patient', exact: true })).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    const back = page.getByRole('link', { name: 'Return to CareLink' })
    await expect(back).toHaveAttribute('href', 'https://carelink-portal.netlify.app/')
    await expect(back).toHaveAttribute('referrerpolicy', 'no-referrer')
  })
}
