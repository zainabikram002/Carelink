import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { createFixtures } from '../src/data/mock/fixtures'

function prepareSeed() {
  return execFileSync(process.execPath, ['--experimental-strip-types', 'supabase/seed/prepare-a.mts'], {
    encoding: 'utf8', windowsHide: true,
  })
}

describe('local seed preparation', () => {
  it('uses the shared identity namespace without credentials or direct Auth writes', () => {
    const f = createFixtures()
    const sql = prepareSeed()
    expect(sql).toEqual(prepareSeed())
    expect(sql).not.toContain(f.mockPassword)
    expect(sql).not.toContain(f.mockOtp)
    expect(sql).not.toMatch(/auth\.users|auth\.sessions|service_role|\b(truncate|delete|drop)\b/i)
    expect(sql).toContain('carelink_test.add_fictional_user')
    for (const a of f.accounts) {
      expect(sql).toContain(a.userId)
      expect(sql).toContain(a.email)
    }
    for (const link of f.affiliations) expect(sql).toContain(link.id)
    for (const e of f.emergencyEvents) {
      expect(sql).toContain(e.sessionId)
      expect(sql).toContain(e.id)
    }
    expect(sql).not.toContain(f.appointmentSessionId)
    expect(sql).not.toContain(f.health.allergy)
  }, 30_000)
})
