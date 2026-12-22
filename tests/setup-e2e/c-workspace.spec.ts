import { expect, test } from '@playwright/test'

test('confirmed doctor sees own pending professional status and can request affiliation without gaining workplace access', async ({ page }) => {
  const userId = '38000000-0000-4000-8000-000000000001'
  const doctorId = '38000000-0000-4000-8000-000000000002'
  const hospitalId = '38000000-0000-4000-8000-000000000003'
  const requestId = '38000000-0000-4000-8000-000000000004'
  const expiresAt = new Date(Date.now() + 900_000).toISOString()
  let submitted = false
  let readCount = 0
  let scheduleCalls = 0
  await page.addInitScript(id => localStorage.setItem('carelink-portal-auth', JSON.stringify({
    user: { id }, access_token: 'test-only', refresh_token: 'test-only', expires_at: Date.now() / 1000 + 3600,
  })), userId)
  await page.route('http://127.0.0.1:54321/**', async route => {
    const method = route.request().url().split('/').pop()
    let response: unknown
    if (method === 'a_session_state') response = {
      active: { userId, accountStatus: 'active', role: 'doctor', ctxType: null, ctxId: null },
      roles: ['doctor'], expiresAt,
    }
    else if (method === 'c_get_my_doctor_workspace') {
      readCount++
      expect(route.request().postDataJSON()).toEqual({})
      response = { userId, doctorId,
        profile: { fullName: 'Fictional clinician', email: 'doctor@carelink.invalid', registrationNumber: 'TEST-ONLY',
          qualification: 'Fictional qualification', phone: null, specialty: null, yearsExperience: null,
          licenceStatus: 'pending', accountActive: true,
          requests: submitted ? [{ id: requestId, kind: 'affiliation', status: 'pending', locationName: 'Approved organisation',
            workplaceId: hospitalId, requestedBy: 'doctor' }] : [] },
        locations: [], hospitals: [{ id: hospitalId, name: 'Approved organisation' }] }
    }
    else if (method === 'submit_affiliation_request') {
      expect(route.request().postDataJSON()).toEqual({ hospital_id: hospitalId, info: { department: 'Fictional department' } })
      submitted = true
      response = { id: requestId, status: 'pending' }
    } else {
      if (method === 'list_appointments') scheduleCalls++
      return route.abort()
    }
    await route.fulfill({ json: response, headers: {
      'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
    } })
  })
  await page.goto('http://127.0.0.1:5183/app/doctor/profile')
  await expect(page.getByText('Professional verification pending', { exact: true })).toBeVisible()
  await expect(page.getByText('TEST-ONLY', { exact: true })).toBeVisible()
  await expect(page.getByText('Fictional qualification', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Request affiliation/ }).click()
  await page.getByRole('combobox').selectOption(hospitalId)
  await page.getByLabel('Department').fill('Fictional department')
  await page.getByRole('button', { name: 'Submit request' }).click()
  await expect(page.getByText('Pending review', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approved organisation', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Private clinic', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Today.s schedule/ })).toBeVisible()
  await page.getByRole('button', { name: /Today.s schedule/ }).click()
  await expect(page.getByText('Choose an approved workplace to view your schedule and patients.')).toBeVisible()
  expect(scheduleCalls).toBe(0)
  expect(readCount).toBeGreaterThan(1)
})
