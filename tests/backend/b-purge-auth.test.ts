import { describe, expect, it } from 'vitest'
import { constantTimeEqual } from '../../supabase/functions/b-report-purge/auth'

describe('B report purge scheduler authentication', () => {
  it('accepts only matching non-empty secret values', () => {
    expect(constantTimeEqual('scheduled-secret', 'scheduled-secret')).toBe(true)
    expect(constantTimeEqual('scheduled-secret', 'scheduled-secret-2')).toBe(false)
    expect(constantTimeEqual('short', 'much-longer')).toBe(false)
  })
})
