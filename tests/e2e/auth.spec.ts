import { expect, test, type Page } from '@playwright/test'

const portal = 'http://127.0.0.1:5173'
const admin = 'http://127.0.0.1:5174'
const accounts = [
  { name: 'Patient', site: portal, path: '/app/patient', width: 360 },
  { name: 'Doctor', site: portal, path: '/app/doctor', width: 1280 },
  { name: 'Laboratory', site: portal, path: '/lab', width: 390 },
  { name: 'Hospital admin', site: admin, path: '/hospital', width: 768 },
  { name: 'CareLink Admin', site: admin, path: '/admin', width: 1280 },
]

async function login(page: Page) {
  await page.getByRole('button', { name: /Use demo details/ }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/(app\/patient|app\/doctor|lab|hospital|admin)(\/.*)?$/)
}

for (const { name, site, path, width } of accounts) {
  test(`${name} signs in, reloads and signs out`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.setViewportSize({ width, height: 900 })
    await page.goto(site + '/signin')
    const link = page.getByRole('navigation').getByRole('link', { name, exact: true })
    await link.focus()
    await page.keyboard.press('Enter')
    await expect(link).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { name: name + ' sign in' })).toBeVisible()
    await expect(page.getByText('Create account')).toHaveCount(['Patient', 'Doctor'].includes(name) ? 1 : 0)
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: info.outputPath('signin.png'), fullPage: true })
    await login(page)
    await expect(page).toHaveURL(site + path)
    await page.reload()
    const heading = path === '/app/patient' ? 'Welcome back, Amina' :
      path === '/lab' ? 'Welcome, City General Laboratory' :
        path === '/hospital' ? 'City General operations' : path === '/admin' ? 'Platform oversight' : name
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    if (path === '/hospital') await page.getByRole('button', { name: 'Open menu' }).click()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: name + ' sign in' })).toBeVisible()
    await page.goto(site + path)
    await expect(page.getByRole('heading', { name: name + ' sign in' })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('patient access cannot open a doctor screen or a second site', async ({ page }) => {
  await page.goto(portal + '/signin')
  await login(page)
  await page.goto(portal + '/app/book')
  await expect(page.getByRole('heading', { name: 'Appointments', exact: true })).toBeVisible()
  await page.goto(portal + '/app/doctor/patients/42')
  await expect(page.getByText('403 · Access denied')).toBeVisible()
  await page.getByText('Switch access').click()
  await page.getByRole('button', { name: /Doctor Sign in/ }).click()
  await expect(page.getByRole('heading', { name: 'Doctor sign in' })).toBeVisible()
  await login(page)
  await page.goto(admin + '/hospital')
  await expect(page.getByRole('heading', { name: 'Hospital admin sign in' })).toBeVisible()
  await expect(page.getByText('Health timeline')).toHaveCount(0)
})

test('rejects empty and wrong-role credentials without identifying an account', async ({ page }) => {
  await page.goto(portal + '/signin?role=doctor')
  const submit = page.getByRole('button', { name: 'Sign in', exact: true })
  await submit.click()
  await expect(page.getByText('Enter a valid email address.')).toBeVisible()
  await expect(page.getByText('Enter your password.')).toBeVisible()
  await page.getByRole('button', { name: /Use demo details/ }).click()
  await page.getByLabel('Email address').fill('amina@carelink.invalid')
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Email, password or role is incorrect')
})

test('mock recovery changes a fictional password only for this page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(portal + '/signin')
  await page.getByRole('button', { name: /Use demo details/ }).click()
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await expect(page.locator('#reset-email')).toBeFocused()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.locator('#code')).toBeFocused()
  await expect(page.locator('#code')).toHaveValue('')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByLabel(/Mock OTP/).fill('123456')
  await page.getByLabel('New password').fill('Test-recovery-2026')
  await page.getByRole('button', { name: 'Reset password' }).click()
  await expect(page.getByText(/Demo password changed/)).toBeVisible()
  await page.getByLabel('Email address').fill('amina@carelink.invalid')
  await page.getByLabel('Password', { exact: true }).fill('Test-recovery-2026')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(portal + '/app/patient')
})

test('idle warning allows renewal, then signs staff out after 15 minutes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.clock.install()
  await page.goto(admin)
  await login(page)
  await page.clock.fastForward('13:01')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveAccessibleDescription(/inactivity/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Stay signed in' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.clock.fastForward('12:59')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.clock.fastForward('02:02')
  await expect(page.getByText(/signed out due to inactivity/)).toBeVisible()
})
