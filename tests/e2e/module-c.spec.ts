import { expect, test, type Page } from '@playwright/test'

const portal = 'http://127.0.0.1:5173'
async function login(page: Page, role: 'doctor' | 'patient') {
  await page.goto(portal + '/signin?role=' + role)
  await page.getByRole('button', { name: /Use demo details/ }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(portal + '/app/' + role)
}

test('doctor workplace selection scopes schedules and denies guessed charts', async ({ page }) => {
  await login(page, 'doctor')
  await expect(page.getByText(/Choose an approved workplace/)).toBeVisible()
  await page.getByRole('button', { name: 'City General' }).click()
  await expect(page.getByText('Care at City General')).toBeVisible()
  await page.getByRole('navigation', { name: 'Doctor workspace' }).getByRole('button', { name: /schedule/i }).click()
  await expect(page.getByRole('heading', { name: /today.s schedule/i })).toBeVisible()
  await page.goto(portal + '/app/doctor/patients/fictional')
  await expect(page.getByText('No eligible appointment at this workplace.')).toBeVisible()
  await page.getByRole('button', { name: 'West End Clinic' }).click()
  await expect(page.getByText('Care at West End Clinic')).toBeVisible()
  await page.getByRole('button', { name: 'Private clinic' }).click()
  await expect(page.getByRole('heading', { name: /Appointment times/i }).first()).toBeVisible()
})

test('patient books a fixture slot without access to doctor controls', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T05:00:00Z'))
  await login(page, 'patient')
  await page.getByRole('link', { name: 'View appointments' }).click()
  await expect(page).toHaveURL(portal + '/app/patient/appointments')
  // The first slot is only one hour away. Check the two-hour cancellation cutoff
  // before booking the next day's slot and exercising the allowed cancellation.
  async function bookFirstAvailable() {
    await page.getByRole('button', { name: /Book appointment/ }).click()
    await page.getByRole('button', { name: /Samira Khan.*City General/ }).click()
    await page.getByRole('radio').first().check()
    await page.getByLabel('Purpose of visit').fill('Fictional follow-up')
    await page.getByRole('button', { name: /^Review/ }).click()
    await page.getByRole('button', { name: 'Confirm booking' }).click()
    await expect(page.getByText('Appointment confirmed.')).toBeVisible()
  }
  await bookFirstAvailable()
  await expect(page.getByText('Cancellation unavailable')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0)
  await bookFirstAvailable()
  await expect(page.getByRole('button', { name: 'Reschedule' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByLabel('Cancellation reason').fill('Fictional change of plans')
  await page.getByRole('button', { name: 'Confirm cancellation' }).click()
  await expect(page.getByText('Appointment cancelled.')).toBeVisible()
  await page.getByRole('link', { name: 'Patient dashboard' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back, Amina' })).toBeVisible()
  await page.goto(portal + '/app/doctor/schedule')
  await expect(page.getByText('403 · Access denied')).toBeVisible()
})

test('a doctor request goes through D and does not grant a workplace', async ({ page }) => {
  await login(page, 'doctor')
  await page.getByRole('button', { name: 'Professional profile' }).click()
  await page.getByRole('button', { name: /Request affiliation/ }).click()
  await page.getByRole('combobox').selectOption({ label: 'North District' })
  await page.getByLabel('Department').fill('Fictional department')
  await page.getByRole('button', { name: 'Submit request' }).click()
  await expect(page.getByText('Pending review', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'North District' })).toHaveCount(0)
})

test('public demo onboarding produces only a pending receipt and no doctor session', async ({ page }) => {
  await page.goto(portal + '/signup/doctor')
  for (const [label, value] of Object.entries({
    'Full legal name': 'Fictional Clinician', 'Professional registration number': 'DEMO-104',
    Qualification: 'Demo qualification', Specialisation: 'Orthopaedics', 'Years of experience': '4',
    'Professional email': 'fictional@carelink.invalid', Phone: '03000000000',
    'Create password': 'ExampleOnly123!', 'Confirm password': 'ExampleOnly123!',
  })) await page.getByLabel(label).fill(value)
  const sample = { name: 'fictional.png', mimeType: 'image/png', buffer: Buffer.from('fictional demo only') }
  for (const label of ['Upload picture', 'Licence evidence', 'Degree evidence']) await page.getByLabel(label).setInputFiles(sample)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Submit registration' }).click()
  await expect(page.getByRole('heading', { name: 'Registration submitted' })).toBeVisible()
  await expect(page.getByText(/no real account created/i)).toBeVisible()
  await page.goto(portal + '/app/doctor')
  await expect(page).toHaveURL(/signin.*role=doctor/)
})

test('doctor inbox and history show a cancelled booking only at its workplace', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T05:00:00Z'))
  await login(page, 'patient')
  await page.getByRole('link', { name: 'View appointments' }).click()
  await page.getByRole('button', { name: /Book appointment/ }).click()
  await page.getByRole('button', { name: /Samira Khan.*City General/ }).click()
  await page.getByRole('radio').last().check()
  await page.getByLabel('Purpose of visit').fill('Fictional private purpose')
  await page.getByRole('button', { name: /^Review/ }).click()
  await page.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(page.getByText('Appointment confirmed.')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByLabel('Cancellation reason').fill('Fictional change of plans')
  await page.getByRole('button', { name: 'Confirm cancellation' }).click()
  await expect(page.getByText('Appointment cancelled.')).toBeVisible()

  // SPA navigation retains the one local mock workspace; a reload would reset it.
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'Doctor', exact: true }).click()
  await page.getByRole('button', { name: /Use demo details/ }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button', { name: 'City General' }).click()
  await page.getByRole('button', { name: 'Open notifications (2 unread)', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Appointment cancelled' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'New appointment' })).toBeVisible()
  await expect(page.getByText('Fictional private purpose')).toHaveCount(0)
  await expect(page.getByText('Fictional change of plans')).toHaveCount(0)
  await page.getByRole('button', { name: 'Mark all read' }).click()
  await expect(page.getByRole('button', { name: 'Open notifications', exact: true })).toBeVisible()
  await page.getByRole('navigation', { name: 'Doctor workspace' }).getByRole('button', { name: /schedule/i }).click()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Appointment history' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Cancelled', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Cancel appointment', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Central Hospital' }).click()
  await page.getByRole('button', { name: 'Open notifications', exact: true }).click()
  await expect(page.getByText('No notifications yet.')).toBeVisible()
})
