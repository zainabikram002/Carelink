import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'

// Vite serves apps/portal as its root. Resolve the allowlisted sibling source explicitly.
const previewUrl = '/@fs/' + resolve('src/areas/patient/__preview/main.tsx').replaceAll('\\', '/')

test.beforeEach(async ({ page }) => {
  await page.route('**/main.tsx', route => {
    if (new URL(route.request().url()).pathname !== '/main.tsx') return route.continue()
    return route.fulfill({ contentType: 'application/javascript', body: 'import ' + JSON.stringify(previewUrl) })
  })
})

test('laboratory confirmation dialogs manage focus, Escape, and background access', async ({ page }) => {
  await page.goto('http://127.0.0.1:5193')
  await page.getByRole('link', { name: 'Laboratory workspace' }).click()
  await page.getByRole('navigation', { name: 'Laboratory workspace' }).getByRole('link', { name: 'Submit a report' }).click()
  await page.getByLabel('CareLink ID').fill('CL-DEMO-0042')
  await page.getByLabel('Date of birth or last 4 ID digits').fill('1998-05-14')
  await page.getByRole('button', { name: 'Verify identity' }).click()
  await expect(page.getByText(/Identity match/)).toBeVisible()
  await page.getByLabel('Test name').fill('Accessibility check')
  await page.getByLabel('Test date').fill('2026-12-18')

  const pdf = { name: 'report.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nCareLink test') }
  await page.getByLabel(/Report file/).setInputFiles(pdf)
  await expect(page.getByTitle('PDF preview of report.pdf')).toBeVisible()
  const submit = page.getByRole('button', { name: 'Submit report for patient decision' })
  await submit.click()

  const confirmation = page.getByRole('dialog', { name: 'Confirm the patient before submitting' })
  await expect(confirmation).toBeVisible()
  const goBack = confirmation.getByRole('button', { name: 'Go back' })
  await expect(goBack).toBeFocused()
  await expect(page.locator('#root')).toHaveAttribute('inert', '')
  await page.keyboard.press('Escape')
  await expect(confirmation).toHaveCount(0)
  await expect(submit).toBeFocused()
  await page.getByRole('button', { name: 'Show PDF preview' }).click()
  await expect(page.getByTitle('PDF preview of report.pdf')).toBeVisible()
  await expect(page.locator('#root')).not.toHaveAttribute('inert', '')

  await submit.click()
  await page.getByRole('button', { name: 'Confirm and submit report' }).click()
  await expect(page.getByText(/Report submitted/)).toBeVisible()

  await page.getByLabel('CareLink ID').fill('CL-DEMO-0042')
  await page.getByLabel('Date of birth or last 4 ID digits').fill('1998-05-14')
  await page.getByRole('button', { name: 'Verify identity' }).click()
  await expect(page.getByText(/Identity match/)).toBeVisible()
  await page.getByLabel('Test name').fill('Accessibility check')
  await page.getByLabel('Test date').fill('2026-12-18')
  await page.getByLabel(/Report file/).setInputFiles(pdf)
  await submit.click()

  const duplicate = page.getByRole('dialog', { name: 'This looks like a duplicate' })
  await expect(duplicate).toBeVisible()
  const review = duplicate.getByRole('button', { name: 'Review details' })
  await expect(review).toBeFocused()
  await expect(page.locator('#root')).toHaveAttribute('inert', '')
  await page.keyboard.press('Tab')
  await expect(duplicate.getByRole('button', { name: 'Review patient and continue' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(review).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(duplicate).toHaveCount(0)
  await expect(submit).toBeFocused()
  await expect(page.locator('#root')).not.toHaveAttribute('inert', '')
})

test('patient correction dialog traps focus, blocks the background, and restores focus on Escape', async ({ page }) => {
  await page.goto('http://127.0.0.1:5193')
  await page.getByRole('link', { name: 'Medical records' }).click()
  await page.getByRole('button', { name: 'Complete blood count' }).click()
  const opener = page.getByRole('button', { name: 'Request a correction' })
  await opener.click()

  const dialog = page.getByRole('dialog', { name: 'Request a record correction' })
  const reason = dialog.getByRole('textbox', { name: 'Reason' })
  await expect(reason).toBeFocused()
  await expect(page.locator('#root')).toHaveAttribute('inert', '')
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(reason).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
  await expect(page.locator('#root')).not.toHaveAttribute('inert', '')
})
