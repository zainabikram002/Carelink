import { describe, expect, it, vi } from 'vitest'
import { acceptWithStorage, type StorageDecisionPorts } from '../../supabase/functions/b-lab-decision/storage-orchestration'

const bytes = new TextEncoder().encode('approved report bytes')
const hash = 'ed1ee2df901fe5d569b37dad4e07f8ad2dffaa5c93006cc5c553dd0aeecb126f'
function ports(overrides: Partial<StorageDecisionPorts> = {}): StorageDecisionPorts {
  return {
    begin: vi.fn().mockResolvedValue({ alreadyAccepted: false, token: 'token-1', path: 'patient/report.pdf', sourceBucket: 'quarantine', mimeType: 'application/pdf', fileBytes: bytes.length, sha256: hash }),
    download: vi.fn().mockResolvedValue(bytes), upload: vi.fn().mockResolvedValue('uploaded'),
    readExisting: vi.fn().mockResolvedValue(bytes), remove: vi.fn().mockResolvedValue(undefined),
    finalize: vi.fn().mockResolvedValue({ status: 'accepted' }), abort: vi.fn().mockResolvedValue(undefined),
    markSourceCleaned: vi.fn().mockResolvedValue(undefined), ...overrides,
  }
}

describe('B report storage acceptance orchestration', () => {
  it('copies and verifies the quarantine object before finalizing, then removes the source', async () => {
    const p = ports()
    await expect(acceptWithStorage(p)).resolves.toMatchObject({ result: { status: 'accepted' }, cleanupPending: false })
    expect(p.upload).toHaveBeenCalledWith('medical-files', 'patient/report.pdf', bytes, 'application/pdf')
    expect(p.finalize).toHaveBeenCalledWith('token-1')
    expect(p.remove).toHaveBeenCalledWith('quarantine', 'patient/report.pdf')
    expect(p.markSourceCleaned).toHaveBeenCalledOnce()
  })

  it('aborts and removes a newly copied destination when upload fails', async () => {
    const p = ports({ upload: vi.fn().mockRejectedValue(new Error('upload failed')) })
    await expect(acceptWithStorage(p)).rejects.toThrow('upload failed')
    expect(p.remove).toHaveBeenCalledWith('medical-files', 'patient/report.pdf')
    expect(p.abort).toHaveBeenCalledWith('token-1')
    expect(p.finalize).not.toHaveBeenCalled()
  })

  it('does not remove either object when finalization outcome is unknown', async () => {
    const p = ports({ finalize: vi.fn().mockRejectedValue(new Error('network failure')) })
    await expect(acceptWithStorage(p)).rejects.toThrow('network failure')
    expect(p.remove).not.toHaveBeenCalled()
    expect(p.abort).not.toHaveBeenCalled()
  })

  it('reports source cleanup failure after acceptance for scheduled retry', async () => {
    const p = ports({ remove: vi.fn().mockRejectedValue(new Error('cleanup failed')) })
    await expect(acceptWithStorage(p)).resolves.toMatchObject({ result: { status: 'accepted' }, cleanupPending: true })
    expect(p.finalize).toHaveBeenCalledOnce()
    expect(p.markSourceCleaned).not.toHaveBeenCalled()
  })

  it('does not perform storage work for an already accepted report', async () => {
    const p = ports({ begin: vi.fn().mockResolvedValue({ alreadyAccepted: true }) })
    await expect(acceptWithStorage(p)).resolves.toEqual({ result: { status: 'accepted' }, cleanupPending: false })
    expect(p.download).not.toHaveBeenCalled()
    expect(p.upload).not.toHaveBeenCalled()
  })
})
