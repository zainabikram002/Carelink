import { expect, test } from '@playwright/test'

const portal = `http://127.0.0.1:${process.env.CARELINK_E2E_PORTAL_PORT ?? 5173}`

test('public patient registration mounts B while preserving the A sign-in route', async ({ page }) => {
  await page.goto(portal + '/signup/patient')
  await expect(page.getByRole('heading', { name: 'Create your patient account' })).toBeVisible()
  await expect(page.getByLabel('Full name *')).toBeVisible()
  await page.goto(portal + '/signin?role=patient')
  await expect(page.getByRole('heading', { name: 'Patient sign in' })).toBeVisible()
})

test('patient and laboratory routes mount their guarded B workspaces and sign out through A', async ({ page }) => {
  await page.goto(portal + '/signin?role=lab_staff')
  await page.getByRole('button', { name: /Use demo details/ }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(portal + '/lab')
  await expect(page.getByRole('heading', { name: 'Welcome, City General Laboratory' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Laboratory workspace' }).getByRole('link', { name: 'Submit a report' }).click()
  await expect(page.getByRole('heading', { name: 'Submit a report' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Laboratory sign in' })).toBeVisible()

  await page.goto(portal + '/signin?role=patient')
  await page.getByRole('button', { name: /Use demo details/ }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(portal + '/app/patient')
  await expect(page.getByRole('heading', { name: 'Welcome back, Amina' })).toBeVisible()
  await page.goto(portal + '/app/patient/incoming')
  await expect(page.getByRole('heading', { name: 'Incoming lab reports' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Patient sign in' })).toBeVisible()
})
