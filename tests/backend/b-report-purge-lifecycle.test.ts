import { describe, expect, it, vi } from 'vitest'
import { processPurgeCandidates, type PurgeCandidate } from '../../supabase/functions/b-report-purge/purge-lifecycle'

const rows: PurgeCandidate[] = [
  { id: 'expired-1', object_path: 'p/1.pdf', storage_bucket: 'quarantine', action: 'purge' },
  { id: 'stale-2', object_path: 'p/2.pdf', storage_bucket: 'medical-files', action: 'rollback_move' },
  { id: 'accepted-3', object_path: 'p/3.pdf', storage_bucket: 'quarantine', action: 'cleanup_source' },
]

describe('B report purge lifecycle dispatch', () => {
  it('uses each candidate bucket/path and the matching marker RPC', async () => {
    const remove = vi.fn().mockResolvedValue(undefined)
    const mark = vi.fn().mockResolvedValue(undefined)
    await expect(processPurgeCandidates(rows, { remove, mark })).resolves.toEqual({ removed: ['expired-1', 'stale-2', 'accepted-3'], failures: [] })
    expect(remove.mock.calls).toEqual([
      ['quarantine', 'p/1.pdf'], ['medical-files', 'p/2.pdf'], ['quarantine', 'p/3.pdf'],
    ])
    expect(mark.mock.calls).toEqual([
      ['b_mark_report_purged', 'expired-1'], ['b_mark_lab_move_recovered', 'stale-2'], ['b_mark_lab_source_cleaned', 'accepted-3'],
    ])
  })

  it('does not mark after storage removal fails and returns the candidate for retry', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('storage unavailable'))
    const mark = vi.fn()
    await expect(processPurgeCandidates([rows[0]], { remove, mark })).resolves.toEqual({ removed: [], failures: ['expired-1'] })
    expect(mark).not.toHaveBeenCalled()
  })

  it('returns a retry when marker fails after removal, allowing idempotent removal on a later run', async () => {
    const remove = vi.fn().mockResolvedValue(undefined)
    const mark = vi.fn().mockRejectedValueOnce(new Error('database unavailable')).mockResolvedValue(undefined)
    const first = await processPurgeCandidates([rows[1]], { remove, mark })
    const second = await processPurgeCandidates([rows[1]], { remove, mark })
    expect(first.failures).toEqual(['stale-2'])
    expect(second.removed).toEqual(['stale-2'])
    expect(remove).toHaveBeenCalledTimes(2)
  })

  it('rejects invalid buckets, unknown actions, and incomplete candidates without storage calls', async () => {
    const remove = vi.fn()
    const mark = vi.fn()
    const result = await processPurgeCandidates([
      { ...rows[0], storage_bucket: 'public' }, { ...rows[0], action: 'other' }, { id: 'missing-path', action: 'purge' }, null,
    ], { remove, mark })
    expect(result.failures).toEqual(['expired-1', 'expired-1', 'missing-path', 'invalid-candidate'])
    expect(remove).not.toHaveBeenCalled()
    expect(mark).not.toHaveBeenCalled()
  })
})
