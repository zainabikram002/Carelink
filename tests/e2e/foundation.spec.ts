import { expect, test } from '@playwright/test'

const sites = [
  {
    name: 'CareLink Portal', port: 5173, width: 360,
    roles: ['Patient', 'Doctor', 'Laboratory'], other: 'main_admin', invalid: '/hospital',
  },
  {
    name: 'CareLink Administration', port: 5174, width: 768,
    roles: ['Hospital admin', 'CareLink Admin'], other: 'patient', invalid: '/app/patient',
  },
]

for (const site of sites) {
  const url = `http://127.0.0.1:${site.port}`
  test(`${site.name} shows only its preview roles and supports keyboard navigation`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.setViewportSize({ width: site.width, height: 800 })
    await page.goto(url)
    await expect(page.getByRole('heading', { name: site.name })).toBeVisible()
    await expect(page.getByText('Demo workspace · fictional data')).toBeVisible()
    await expect(page.getByText('Mock mode')).toBeVisible()
    const links = page.getByRole('navigation').getByRole('link')
    await expect(links).toHaveText(site.roles)
    await links.first().focus()
    await page.keyboard.press('Enter')
    await expect(links.first()).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('status')).toContainText('still in development')
    await expect(page.locator('input')).toHaveCount(0)
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(site.width)
    expect(errors).toEqual([])
  })

  test(`${site.name} rejects foreign preview links and unknown routes`, async ({ page }) => {
    for (const path of [site.invalid, '/signin?role=' + site.other]) {
      await page.goto(url + path)
      await expect(page.getByRole('heading', { name: 'Page unavailable' })).toBeVisible()
      await expect(page.getByRole('navigation')).toHaveCount(0)
      await page.getByRole('link', { name: 'Back to home' }).click()
      await expect(page.getByRole('navigation')).toBeVisible()
    }
  })
}
