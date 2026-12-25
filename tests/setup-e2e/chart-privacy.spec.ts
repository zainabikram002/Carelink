import { expect, test } from '@playwright/test'

// The real Portal and Supabase client run locally. The HTTP and Phoenix v2
// WebSocket replies below are synthetic and do not measure hosted delivery.
test('an open appointment drops its preview on a signal and on a missed signal', async ({ page }) => {
  const doctor = '00000000-0000-4000-8000-000000000003'
  const marker = '00000000-0000-4000-8000-000000000011'
  const changed = '00000000-0000-4000-8000-000000000012'
  const expiresAt = new Date(Date.now() + 900_000).toISOString()
  const ctx = { type: 'hospital', id: '00000000-0000-4000-8000-000000000020' }
  const route = { id: 'grant', patientId: 'patient', active: true, workplaceId: ctx.id,
    label: 'Fictional patient', maskedRef: 'CL-**', visit: 'Consultation', expiresAt }
  const record = { id: 'example', sessionId: route.id, patientId: route.patientId, title: 'Fictional consultation',
    visibility: 'shared', status: 'active', kind: 'consultation', source: 'hospital_verified', date: '2026-12-01' }
  let shared = true
  let revision = marker
  let invalidate!: () => void
  await page.addInitScript(id => {
    localStorage.setItem('carelink-portal-auth', JSON.stringify({
      user: { id }, access_token: 'test-only', refresh_token: 'test-only', expires_at: Date.now() / 1000 + 3600,
    }))
  }, doctor)
  await page.route('http://127.0.0.1:54321/**', async request => {
    const rpc = request.request().url().split('/').pop()!
    const responses: Record<string, unknown> = {
      a_session_state: { active: { userId: doctor, role: 'doctor', ctxId: ctx.id, ctxType: ctx.type,
        accountStatus: 'active' }, roles: ['doctor'], expiresAt },
      c_get_my_doctor_workspace: { doctorId: doctor, userId: doctor,
        profile: { fullName: 'Fictional doctor', email: 'doctor@carelink.invalid', registrationNumber: 'TEST-ONLY',
          phone: null, qualification: null, specialty: null, yearsExperience: null, licenceStatus: 'approved',
          accountActive: true, requests: [{ id: '00000000-0000-4000-8000-000000000021', kind: 'affiliation',
            status: 'approved', locationName: 'Fictional hospital', workplaceId: ctx.id }] },
        locations: [{ ...ctx, name: 'Fictional hospital' }], hospitals: [{ id: ctx.id, name: 'Fictional hospital' }] },
      list_appointments: [{ id: 'visit', patientId: route.patientId, doctorId: doctor, locationId: ctx.id,
        status: 'booked', slotId: 'slot', purpose: 'Test', visitType: route.visit,
        startsAt: new Date().toISOString(), endsAt: expiresAt }],
      request_access: { ...route, ctx, doctorUserId: doctor, scope: 'shared', type: 'appointment' },
      a_chart_revision: { id: marker, revision },
      c_get_patient_chart: { route, records: shared ? [record] : [] },
      c_get_record_detail: { record, facts: [{ section: 'notes', text: 'Fictional finding' }] },
    }
    if (!Object.hasOwn(responses, rpc)) return request.abort()
    await request.fulfill({ json: responses[rpc], headers: {
      'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
    } })
  })
  await page.routeWebSocket('ws://127.0.0.1:54321/**', socket => {
    socket.onMessage(raw => {
      const [join, ref, topic, event, payload] = JSON.parse(raw.toString())
      if (event !== 'phx_join') return
      const changes = payload.config.postgres_changes.map((filter: object, index: number) => ({ ...filter, id: index + 1 }))
      expect(changes[0].filter).toBe('id=eq.' + marker)
      expect(payload.config.postgres_changes_options.wait).toBe(true)
      invalidate = () => socket.send(JSON.stringify([join, null, topic, 'postgres_changes', {
        ids: [1], data: { type: 'INSERT', schema: 'public', table: 'a_chart_signal',
          columns: [], record: { id: marker, revision }, old_record: {} },
      }]))
      socket.send(JSON.stringify([join, ref, topic, 'phx_reply',
        { status: 'ok', response: { postgres_changes: changes } }]))
    })
  })
  await page.goto('http://127.0.0.1:5183/app/doctor/patients/visit')
  await page.getByRole('button', { name: 'Request appointment access' }).click()
  const preview = page.getByText('Fictional finding')
  const title = page.getByText(record.title)
  const open = page.getByRole('button', { name: 'View record' })
  await open.click()
  await expect(preview).toBeVisible()
  // Keep the probe response constant so only the event can remove the preview.
  shared = false
  invalidate()
  await expect(preview).toHaveCount(0, { timeout: 950 })
  await expect(title).toHaveCount(0)
  await expect(page.getByText('Shared records and reports (0)')).toBeVisible()
  shared = true
  revision = changed
  await open.click()
  await expect(preview).toBeVisible()
  shared = false
  revision = marker
  await expect(preview).toHaveCount(0, { timeout: 950 })
  await expect(title).toHaveCount(0)
  await expect(page.getByText('Shared records and reports (0)')).toBeVisible()
})
