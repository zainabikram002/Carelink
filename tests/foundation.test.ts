import { describe, expect, it } from 'vitest'
import { accountStatuses, adminRoles, portalRoles, requestStatuses, userRoles } from '../src/contract/enums'
import { ApiError, errorMessages } from '../src/contract/errors'
import { roleHome, publicRoutes } from '../src/contract/routes'
import { emergencyDeclaration, signInSchema, utcTimestamp, uuid, visibilityChange } from '../src/contract/schemas'
import { dataConfig } from '../src/data/config'
import { createMockApi } from '../src/data/mock'
import { createFixtures } from '../src/data/mock/fixtures'
import { AdapterPendingError, pendingC, pendingD } from '../src/data/pending'
import { createSupabaseApi } from '../src/data/supabase'

describe('shared contract', () => {
  it('partitions exactly five roles across two sites', () => {
    expect(userRoles).toEqual(['patient', 'doctor', 'lab_staff', 'hospital_admin', 'main_admin'])
    expect(Object.keys(roleHome)).toEqual([...userRoles])
    expect(accountStatuses).toEqual(['active', 'suspended', 'inactive'])
    expect(publicRoutes.admin).toEqual(['/', '/signin'])
    for (const role of userRoles) {
      const form = { email: 'demo@carelink.invalid', password: 'fictional', role }
      expect(signInSchema('portal').safeParse(form).success).toBe(portalRoles.some(r => r === role))
      expect(signInSchema('admin').safeParse(form).success).toBe(adminRoles.some(r => r === role))
    }
  })

  it('maps the 18 PRD errors to safe user messages', () => {
    expect(Object.keys(errorMessages)).toHaveLength(18)
    expect(new ApiError('SLOT_TAKEN').message).toBe('That time was just booked. Pick another.')
  })

  it('validates shared inputs without granting access', () => {
    const f = createFixtures()
    const declaration = {
      patientRef: f.amina.id, ctx: { type: 'hospital', id: f.city.id },
      category: 'other', reason: 'Fictional emergency for testing.', acknowledged: true,
    }
    expect(emergencyDeclaration.safeParse(declaration).success).toBe(true)
    expect(emergencyDeclaration.safeParse({ ...declaration, reason: 'short' }).success).toBe(false)
    expect(emergencyDeclaration.safeParse({ ...declaration, acknowledged: false }).success).toBe(false)
    expect(visibilityChange.safeParse({ id: f.amina.id, visibility: 'private_until_shared' }).success).toBe(false)
  })
})

describe('fixtures and adapters', () => {
  it('uses stable UUIDs and fresh snapshots with consistent relationships', () => {
    const f = createFixtures()
    expect(f.amina).toMatchObject({ name: 'Amina Yusuf', carelinkId: 'CL-DEMO-0042' })
    expect(f.health).toMatchObject({ bloodGroup: 'O-negative', allergy: 'penicillin', severity: 'severe' })
    expect(utcTimestamp.parse(f.now)).toBe(f.now)
    expect(f.doctors).toHaveLength(6)
    expect(f.affiliations.filter(a => a.status === 'pending')).toHaveLength(8)
    expect(new Set(f.affiliations.map(a => a.status))).toEqual(new Set(requestStatuses))
    for (const a of f.affiliations) {
      expect(f.hospitals.some(h => h.id === a.hospitalId)).toBe(true)
      expect(f.doctors.some(d => d.id === a.doctorId)).toBe(true)
    }
    const ids = f.accounts.map(a => uuid.parse(a.userId))
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(f.accounts.map(a => a.role))).toEqual(new Set(userRoles))
    expect(f.slots).toHaveLength(7)
    expect(f.privateRecordIds.every(id => f.recordIds.includes(id))).toBe(true)
    const originalId = f.amina.id
    f.amina.name = 'Changed'
    expect(createFixtures().amina).toEqual({ ...f.amina, id: originalId, name: 'Amina Yusuf' })
  })

  it('never silently succeeds on unfinished operations in either mode', async () => {
    const mock = createMockApi()
    const live = createSupabaseApi('portal')
    expect(Object.keys(mock)).toEqual(Object.keys(live))
    for (const area of ['patient', 'records', 'lab'] as const) {
      expect(Object.keys(mock[area]).sort()).toEqual(Object.keys(live[area]).sort())
    }
    await expect(mock.patient.getProfile()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    await expect(live.patient.getProfile()).rejects.toThrow(AdapterPendingError)
    for (const api of [mock, live]) {
      await expect(api.access.reviewLookupRequest(createFixtures().amina.id, 'reject', 'test')).rejects.toThrow(AdapterPendingError)
    }
    // The foundation stubs reject as pending. Installed mock adapters must check auth first.
    for (const [operation, stub] of [
      [mock.booking.searchProviders, pendingC.booking.searchProviders],
      [mock.admin.getPlatformStats, pendingD.admin.getPlatformStats],
    ] as const) {
      if (operation === stub) await expect(operation({})).rejects.toThrow(AdapterPendingError)
      else await expect(operation({})).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    }
    await expect(live.booking.searchProviders({})).rejects.toThrow(
      live.booking.searchProviders === pendingC.booking.searchProviders ? AdapterPendingError : 'The operation could not be confirmed')
    await expect(live.admin.getPlatformStats()).rejects.toThrow(
      live.admin.getPlatformStats === pendingD.admin.getPlatformStats ? AdapterPendingError : 'Supabase configuration is incomplete')
  })

  it('disallows production mocks, unknown modes and non-public keys', () => {
    expect(dataConfig({}, true).mode).toBe('mock')
    expect(dataConfig({ VITE_DATA_MODE: 'mock' }, false)).toEqual({ mode: 'supabase', configured: false })
    expect(() => dataConfig({ VITE_DATA_MODE: 'typo' }, true)).toThrow()
    const key = (role: string) => 'header.' + btoa(JSON.stringify({ role })) + '.signature'
    const config = { VITE_SUPABASE_URL: 'https://demo.supabase.co', VITE_SUPABASE_ANON_KEY: key('anon') }
    expect(dataConfig(config, false).configured).toBe(true)
    for (const invalid of ['sb_secret_test', key('service_role'), 'bad']) {
      expect(() => dataConfig({ ...config, VITE_SUPABASE_ANON_KEY: invalid }, false)).toThrow()
    }
  })
})
