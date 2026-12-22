import { expect, test } from '@playwright/test'

test('hospital RPC schedule masks bookings, confirms cancellation and refreshes counts', async ({
  page,
  context,
}) => {
  test.setTimeout(60000)
  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const session = {
    user: { id: id(1) },
    access_token: 'test-only',
    refresh_token: 'test-only',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }
  const active = {
    userId: id(1),
    role: 'hospital_admin',
    accountStatus: 'active',
    ctxType: 'hospital',
    ctxId: id(2),
  }
  const slot = {
    id: id(3),
    locationId: id(2),
    doctorId: id(4),
    startsAt: '2099-01-02T04:00:00Z',
    endsAt: '2099-01-02T04:30:00Z',
  }
  const booking = {
    ...slot,
    id: id(5),
    slotId: slot.id,
    status: 'booked',
    patientId: 'Masked',
    purpose: '',
    visitType: '',
  }
  // Simulate status changes supplied by C, with extra fields to exercise the D allow-list.
  const other = { ...booking, id: id(7), slotId: id(8), purpose: 'Private fixture detail', patientId: id(9) }
  const writes: unknown[] = []
  const unexpected: string[] = []
  await context.route('http://127.0.0.1:54321/**', async (route) => {
    const req = route.request()
    const rpc = req.url().split('/').pop()
    let json: unknown
    switch (rpc) {
      case 'a_session_state':
        json = { active, roles: [active.role], expiresAt: new Date(Date.now() + 900000).toISOString() }
        break
      case 'd_dashboard':
        json =
          req.postDataJSON().section === 'queue'
            ? [
                {
                  id: id(6),
                  doctorId: id(4),
                  name: 'Demo clinician',
                  kind: 'affiliation',
                  status: 'approved',
                  licence: 'approved',
                },
              ]
            : { affiliated: 1, emergencies: 99, patientName: 'Hidden patient' }
        break
      case 'a_list_hospital_emergency_updates':
        expect(process.env.VITE_D_LOCAL_EMERGENCY_UPDATES).toBe('true')
        expect(new URL(page.url()).pathname).toBe('/hospital')
        expect(req.postDataJSON()).toEqual({p_before:null})
        json = {hospitalId:active.ctxId,updates:[],hasMore:false}
        break
      case 'list_appointment_slots':
        // Queue row id(6) is the affiliation. Booking requires doctors.id and hospitals.id.
        expect(req.postDataJSON()).toEqual({doctor_id:slot.doctorId,location_id:active.ctxId})
        json = [slot]
        break
      case 'list_appointments':
        json = [booking, other]
        break
      case 'cancel_appointment':
        writes.push(req.postDataJSON())
        booking.status = 'cancelled'
        json = booking
        break
      default:
        unexpected.push(req.url())
        return route.abort()
    }
    await route.fulfill({
      json,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    })
  })
  await page.addInitScript((s) => localStorage.setItem('carelink-admin-auth', JSON.stringify(s)), session)
  await page.goto('http://127.0.0.1:5184/hospital/schedules')
  await expect(page.getByText('Patient masked · booked')).toHaveCount(2)
  await expect(page.getByRole('button', {name:/Preview (licence|degree|photo)/})).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(other.purpose)
  await expect(page.locator('main')).not.toContainText(other.patientId)
  other.status = 'completed'
  // No click or navigation. The active hospital must see C's change via polling.
  await expect(page.getByText('Patient masked · completed')).toBeVisible({ timeout: 25000 })
  await expect(page.getByText('Hospital bookings updated.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: /complete|no.show/i })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  const reason = page.getByLabel(/Cancellation reason/)
  await reason.fill('   ')
  const confirm = page.getByRole('button', { name: 'Confirm cancel booking' })
  await confirm.click()
  await expect(page.getByText(/Enter a reason/)).toBeVisible()
  expect(writes).toEqual([])
  await reason.fill('  Hospital closed  ')
  await confirm.click()
  await expect(page.getByText('Patient masked · cancelled')).toBeVisible()
  expect(writes).toEqual([{ id: booking.id, reason: 'Hospital closed' }])
  await expect(page.getByRole('button', { name: /^Delete / })).toBeVisible()
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByRole('region',{name:'Emergency updates'}))
    .toHaveCount(process.env.VITE_D_LOCAL_EMERGENCY_UPDATES === 'true' ? 1 : 0)
  await expect(page.getByText('Open slots').locator('..')).toHaveText('Open slots1')
  await expect(page.locator('main')).not.toContainText('Hidden patient')
  await expect(page.locator('main')).not.toContainText('emergencies')
  await page.goto('http://127.0.0.1:5184/admin/verification?kind=doctor')
  await expect(page.getByText('403 · Access denied')).toBeVisible()
  await expect(page.getByRole('group', {name:'Verification type'})).toHaveCount(0)
  expect(unexpected).toEqual([])
})
