import { describe, expect, it, vi } from 'vitest'
import { createSupabaseBEmergencyReads } from '../../src/data/supabase/b-emergency'
import type { GetClient } from '../../src/data/supabase/client'

describe('B emergency read adapter', () => {
  it('loads an emergency projection by session only', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { status: 'active', records: [] }, error: null })
    const reads = createSupabaseBEmergencyReads((() => ({ rpc })) as unknown as GetClient)

    await expect(reads.load('session-1')).resolves.toEqual({ status: 'active', records: [] })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('b_get_emergency_view', { p_session_id: 'session-1' })
  })

  it('passes only the session and record IDs for a scoped detail read', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { facts: ['Fictional fact'] }, error: null })
    const reads = createSupabaseBEmergencyReads((() => ({ rpc })) as unknown as GetClient)

    await expect(reads.recordDetail('session-1', 'record-1')).resolves.toEqual({ facts: ['Fictional fact'] })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('b_get_emergency_record_detail', {
      p_session_id: 'session-1', p_record_id: 'record-1',
    })
  })

  it('fails closed on authorization errors and empty responses', async () => {
    const denied = vi.fn().mockResolvedValue({ data: null, error: { message: 'FORBIDDEN' } })
    const reads = createSupabaseBEmergencyReads((() => ({ rpc: denied })) as unknown as GetClient)
    await expect(reads.load('session-1')).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const empty = vi.fn().mockResolvedValue({ data: null, error: null })
    await expect(createSupabaseBEmergencyReads((() => ({ rpc: empty })) as unknown as GetClient)
      .load('session-1')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})
