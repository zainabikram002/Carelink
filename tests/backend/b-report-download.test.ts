import { describe, expect, it, vi } from 'vitest'
import {
  AttachmentUnavailable, createAttachmentDownload, parseDownloadRequest, SIGNING_CLOCK_SKEW_MS, type DownloadPorts,
} from '../../supabase/functions/b-report-download/download'

const attachment = '10000000-0000-4000-8000-000000000001'
const ticket = '20000000-0000-4000-8000-000000000002'
const fixedNow = Date.parse('2026-12-22T10:00:00.000Z')

function request(body: string, headers: Record<string, string> = { 'content-type': 'application/json' }) {
  return new Request('https://edge.example/download', { method: 'POST', headers, body })
}

function ports(overrides: Partial<DownloadPorts> = {}) {
  const calls: unknown[][] = []
  const value: DownloadPorts = {
    prepare: async id => {
      calls.push(['prepare', id])
      return { ticket, audience: 'doctor', expiresAt: new Date(fixedNow + 90_000).toISOString(),
        sessionId: id.sessionId, workplaceId: id.workplaceId }
    },
    consume: async id => {
      calls.push(['consume', id])
      return {
        path: '30000000-0000-4000-8000-000000000003/report.pdf',
        bucket: 'medical-files', audience: 'doctor',
        expiresAt: new Date(fixedNow + 90_000).toISOString(),
        sessionId: '40000000-0000-4000-8000-000000000004', workplaceId: '50000000-0000-4000-8000-000000000005',
      }
    },
    sign: async (bucket, path, seconds) => {
      calls.push(['sign', bucket, path, seconds])
      return 'https://storage.example/private-signed'
    },
    confirm: async id => {
      calls.push(['confirm', id])
      return { audience: 'doctor', expiresAt: new Date(fixedNow + 90_000).toISOString(),
        sessionId: '40000000-0000-4000-8000-000000000004', workplaceId: '50000000-0000-4000-8000-000000000005' }
    },
    now: () => fixedNow,
    ...overrides,
  }
  return { value, calls }
}

describe('private attachment signing flow', () => {
  it('accepts only a bounded, strict JSON attachment request', async () => {
    await expect(parseDownloadRequest(request(JSON.stringify({ attachmentId: attachment }))))
      .resolves.toEqual({ ok: true, attachmentId: attachment, sessionId: null, workplaceId: null })
    await expect(parseDownloadRequest(request(JSON.stringify({ attachmentId: attachment,
      sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }))))
      .resolves.toMatchObject({ ok: true, sessionId: '40000000-0000-4000-8000-000000000004' })
    await expect(parseDownloadRequest(request(JSON.stringify({ attachmentId: attachment, path: 'x' }))))
      .resolves.toEqual({ ok: false, status: 400 })
    await expect(parseDownloadRequest(request('not json')))
      .resolves.toEqual({ ok: false, status: 400 })
    await expect(parseDownloadRequest(request(JSON.stringify({ attachmentId: attachment }), {
      'content-type': 'text/plain',
    }))).resolves.toEqual({ ok: false, status: 415 })
  })

  it('counts streamed bytes instead of trusting Content-Length', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1024).fill(0x20))
        controller.enqueue(new Uint8Array([0x20]))
        controller.close()
      },
    })
    const response = new Request('https://edge.example/download', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half',
    } as RequestInit)
    await expect(parseDownloadRequest(response)).resolves.toEqual({ ok: false, status: 413 })
  })

  it('keeps the Storage path internal and caps doctor URLs at 60 seconds', async () => {
    const { value, calls } = ports()
    const requestScope = { attachmentId: attachment,
      sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }
    await expect(createAttachmentDownload(requestScope, value, true)).resolves.toEqual({
      url: 'https://storage.example/private-signed',
      expiresAt: new Date(fixedNow + 60_000 - SIGNING_CLOCK_SKEW_MS).toISOString(),
    })
    expect(calls).toEqual([
      ['prepare', requestScope],
      ['consume', ticket],
      ['sign', 'medical-files', '30000000-0000-4000-8000-000000000003/report.pdf', 60],
      ['confirm', ticket],
    ])
  })

  it('caps signing lifetime at the remaining active access window', async () => {
    const { value, calls } = ports({
      prepare: async requestScope => ({ ticket, audience: 'doctor', expiresAt: new Date(fixedNow + 17_000).toISOString(),
        sessionId: requestScope.sessionId, workplaceId: requestScope.workplaceId }),
      consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/report.pdf',
        bucket: 'medical-files', audience: 'doctor',
        expiresAt: new Date(fixedNow + 17_000).toISOString(),
        sessionId: '40000000-0000-4000-8000-000000000004', workplaceId: '50000000-0000-4000-8000-000000000005',
      }),
    })
    await createAttachmentDownload({ attachmentId: attachment, sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }, value, true)
    expect(calls.find(call => call[0] === 'sign')?.[3]).toBe(12)
  })

  it('preserves patient downloads with a maximum five-minute URL lifetime', async () => {
    const { value, calls } = ports({
      prepare: async () => ({ ticket, audience: 'patient', expiresAt: new Date(fixedNow + 600_000).toISOString(),
        sessionId: null, workplaceId: null }),
      consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/report.pdf',
        bucket: 'quarantine', audience: 'patient',
        expiresAt: new Date(fixedNow + 600_000).toISOString(),
        sessionId: null, workplaceId: null,
      }),
      confirm: async () => ({ audience: 'patient', expiresAt: new Date(fixedNow + 600_000).toISOString(),
        sessionId: null, workplaceId: null }),
    })
    await createAttachmentDownload({ attachmentId: attachment, sessionId: null, workplaceId: null }, value)
    expect(calls.find(call => call[0] === 'sign')?.[3]).toBe(300)
  })

  it('does not return a URL when post-sign authorization or audit fails', async () => {
    const { value } = ports({ confirm: async () => null })
    await expect(createAttachmentDownload({ attachmentId: attachment,
      sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }, value, true))
      .rejects.toBeInstanceOf(AttachmentUnavailable)
  })

  it('rejects disabled doctor requests before preparing a ticket', async () => {
    const { value, calls } = ports()
    const scope = { attachmentId: attachment, sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }
    await expect(createAttachmentDownload(scope, value)).rejects.toBeInstanceOf(AttachmentUnavailable)
    expect(calls).toEqual([])
    const wrongScope = { ...scope, sessionId: '60000000-0000-4000-8000-000000000006' }
    await expect(createAttachmentDownload(wrongScope, value, true)).rejects.toBeInstanceOf(AttachmentUnavailable)
  })

  it('rejects cross-audience tickets and non-promoted doctor attachments before signing', async () => {
    const scope = { attachmentId: attachment, sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }
    const cross = ports({ prepare: async () => ({ ticket, audience: 'patient', sessionId: null,
      workplaceId: null, expiresAt: new Date(fixedNow + 90_000).toISOString() }) })
    await expect(createAttachmentDownload(scope, cross.value, true)).rejects.toBeInstanceOf(AttachmentUnavailable)
    expect(cross.calls.some(call => call[0] === 'consume' || call[0] === 'sign')).toBe(false)
    for (const bucket of ['quarantine', 'b-private-reports']) {
      const bad = ports({ consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/report.pdf', bucket, audience: 'doctor',
        sessionId: scope.sessionId, workplaceId: scope.workplaceId,
        expiresAt: new Date(fixedNow + 90_000).toISOString(),
      }) })
      await expect(createAttachmentDownload(scope, bad.value, true)).rejects.toBeInstanceOf(AttachmentUnavailable)
      expect(bad.calls.some(call => call[0] === 'sign')).toBe(false)
    }
  })

  it('rejects expired, inconsistent, or unsafe signer results', async () => {
    const cases: Partial<DownloadPorts>[] = [
      { consume: async () => null },
      { consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/../../secret.pdf',
        bucket: 'medical-files', audience: 'doctor', expiresAt: new Date(fixedNow + 30_000).toISOString(),
        sessionId: '40000000-0000-4000-8000-000000000004', workplaceId: '50000000-0000-4000-8000-000000000005',
      }) },
      { consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/report.pdf',
        bucket: 'medical-files', audience: 'doctor', expiresAt: new Date(fixedNow + 100_000).toISOString(),
        sessionId: '40000000-0000-4000-8000-000000000004', workplaceId: '50000000-0000-4000-8000-000000000005',
      }) },
      { consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/report.pdf',
        bucket: 'public', audience: 'doctor', expiresAt: new Date(fixedNow + 30_000).toISOString(),
        sessionId: '40000000-0000-4000-8000-000000000004', workplaceId: '50000000-0000-4000-8000-000000000005',
      }) },
    ]
    for (const override of cases) {
      const { value } = ports(override)
      await expect(createAttachmentDownload({ attachmentId: attachment,
        sessionId: '40000000-0000-4000-8000-000000000004',
        workplaceId: '50000000-0000-4000-8000-000000000005' }, value, true))
        .rejects.toBeInstanceOf(AttachmentUnavailable)
    }
  })

  it('rejects a signing result that leaves too little time to return safely', async () => {
    const now = vi.fn().mockReturnValueOnce(fixedNow).mockReturnValueOnce(fixedNow + 59_000)
    const { value } = ports({ now })
    await expect(createAttachmentDownload({ attachmentId: attachment,
      sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }, value, true))
      .rejects.toBeInstanceOf(AttachmentUnavailable)
  })

  it('reports a conservative URL expiry while accounting for signing latency and clock skew', async () => {
    const now = vi.fn().mockReturnValueOnce(fixedNow)
      .mockReturnValueOnce(fixedNow + 1_000)
      .mockReturnValueOnce(fixedNow + 1_001)
    const { value } = ports({
      now,
      prepare: async () => ({ ticket, audience: 'patient', expiresAt: new Date(fixedNow + 306_000).toISOString(),
        sessionId: null, workplaceId: null }),
      consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/report.pdf',
        bucket: 'medical-files', audience: 'patient', expiresAt: new Date(fixedNow + 306_000).toISOString(),
        sessionId: null, workplaceId: null,
      }),
      confirm: async () => ({ audience: 'patient', expiresAt: new Date(fixedNow + 306_000).toISOString(),
        sessionId: null, workplaceId: null }),
    })
    await expect(createAttachmentDownload({ attachmentId: attachment, sessionId: null, workplaceId: null }, value))
      .resolves.toEqual({ url: 'https://storage.example/private-signed',
        expiresAt: new Date(fixedNow + 295_000).toISOString() })
  })

  it('discards a signed URL when signing latency plus clock skew exceeds access expiry', async () => {
    const now = vi.fn().mockReturnValueOnce(fixedNow)
      .mockReturnValueOnce(fixedNow + 2_000)
      .mockReturnValueOnce(fixedNow + 2_001)
    const { value } = ports({
      now,
      prepare: async () => ({ ticket, audience: 'patient', expiresAt: new Date(fixedNow + 306_000).toISOString(),
        sessionId: null, workplaceId: null }),
      consume: async () => ({
        path: '30000000-0000-4000-8000-000000000003/report.pdf',
        bucket: 'medical-files', audience: 'patient', expiresAt: new Date(fixedNow + 306_000).toISOString(),
        sessionId: null, workplaceId: null,
      }),
      confirm: async () => ({ audience: 'patient', expiresAt: new Date(fixedNow + 306_000).toISOString(),
        sessionId: null, workplaceId: null }),
    })
    await expect(createAttachmentDownload({ attachmentId: attachment, sessionId: null, workplaceId: null }, value))
      .rejects.toBeInstanceOf(AttachmentUnavailable)
  })

  it('rejects a URL whose actual expiration exceeds the latest confirmed session deadline', async () => {
    const now = vi.fn().mockReturnValueOnce(fixedNow).mockReturnValueOnce(fixedNow + 1_000).mockReturnValue(fixedNow + 1_001)
    const { value } = ports({
      now,
      confirm: async () => ({ audience: 'doctor', expiresAt: new Date(fixedNow + 59_000).toISOString(),
        sessionId: '40000000-0000-4000-8000-000000000004', workplaceId: '50000000-0000-4000-8000-000000000005' }),
    })
    await expect(createAttachmentDownload({ attachmentId: attachment,
      sessionId: '40000000-0000-4000-8000-000000000004',
      workplaceId: '50000000-0000-4000-8000-000000000005' }, value, true))
      .rejects.toBeInstanceOf(AttachmentUnavailable)
  })
})
