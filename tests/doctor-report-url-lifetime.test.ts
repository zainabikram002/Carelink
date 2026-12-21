import { describe, expect, it } from 'vitest'
import { doctorUrlLifetime, hasDoctorUrlBudget } from '../supabase/functions/b-report-download/url-lifetime'

describe('doctor report signed URL lifetime', () => {
  it('caps a long appointment at 60 seconds', () => {
    const now = Date.parse('2026-12-22T12:00:00Z')
    expect(doctorUrlLifetime('2026-12-22T13:00:00Z', now)).toEqual({
      ttlSeconds: 60,
      authorizedUntil: Date.parse('2026-12-22T13:00:00Z'),
    })
  })

  it('bounds the URL to the remaining appointment time', () => {
    const now = Date.parse('2026-12-22T12:00:00Z')
    const lifetime = doctorUrlLifetime('2026-12-22T12:00:45Z', now)
    expect(lifetime?.ttlSeconds).toBe(44)
    expect(hasDoctorUrlBudget(lifetime!, now)).toBe(true)
    expect(hasDoctorUrlBudget(lifetime!, now + 2_000)).toBe(false)
  })

  it('fails closed for invalid or subsecond remaining grants', () => {
    const now = Date.parse('2026-12-22T12:00:00Z')
    expect(doctorUrlLifetime('invalid', now)).toBeUndefined()
    expect(doctorUrlLifetime('2026-12-22T12:00:00.999Z', now)).toBeUndefined()
  })
})
