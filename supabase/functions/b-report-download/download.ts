export type DownloadAudience = 'patient' | 'doctor'
export type PreparedDownload = { ticket: string; audience: DownloadAudience; expiresAt: string }
export type ConsumedDownload = { path: string; bucket: string; audience: DownloadAudience; expiresAt: string }
export type DownloadPorts = {
  prepare: (attachmentId: string) => Promise<PreparedDownload | null>
  consume: (ticket: string) => Promise<ConsumedDownload | null>
  sign: (bucket: string, path: string, expiresIn: number) => Promise<string | null>
  confirm: (ticket: string) => Promise<boolean>
  now?: () => number
}

export class AttachmentUnavailable extends Error {
  constructor() { super('ATTACHMENT_UNAVAILABLE') }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const buckets = new Set(['quarantine', 'medical-files', 'b-private-reports'])
const safeStoragePath = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]+\.(?:pdf|jpg|jpeg|png)$/i

export type ParsedRequest =
  | { ok: true; attachmentId: string }
  | { ok: false; status: 400 | 413 | 415 }

export async function parseDownloadRequest(request: Request, maxBytes = 1024): Promise<ParsedRequest> {
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
    return { ok: false, status: 415 }
  }
  if (!request.body) return { ok: false, status: 400 }
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel()
        return { ok: false, status: 413 }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, status: 400 }
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(key => key !== 'attachmentId') ||
        typeof input.attachmentId !== 'string' || !uuid.test(input.attachmentId)) {
      return { ok: false, status: 400 }
    }
    return { ok: true, attachmentId: input.attachmentId }
  } catch {
    return { ok: false, status: 400 }
  }
}

export async function createAttachmentDownload(
  attachmentId: string,
  ports: DownloadPorts,
): Promise<{ url: string; expiresAt: string }> {
  const now = ports.now ?? Date.now
  const prepared = await ports.prepare(attachmentId)
  if (!prepared || !uuid.test(prepared.ticket) ||
      !['patient', 'doctor'].includes(prepared.audience) ||
      !Number.isFinite(Date.parse(prepared.expiresAt))) throw new AttachmentUnavailable()

  const consumed = await ports.consume(prepared.ticket)
  if (!consumed || typeof consumed.path !== 'string' || !consumed.path ||
      !safeStoragePath.test(consumed.path) ||
      !buckets.has(consumed.bucket) || consumed.audience !== prepared.audience ||
      !Number.isFinite(Date.parse(consumed.expiresAt)) ||
      Date.parse(consumed.expiresAt) > Date.parse(prepared.expiresAt)) throw new AttachmentUnavailable()

  const startedAt = now()
  const remainingSeconds = Math.floor((Date.parse(consumed.expiresAt) - startedAt) / 1000)
  const lifetime = Math.min(consumed.audience === 'doctor' ? 60 : 300, remainingSeconds)
  if (lifetime < 2) throw new AttachmentUnavailable()

  const url = await ports.sign(consumed.bucket, consumed.path, lifetime)
  if (!url || !url.startsWith('https://')) throw new AttachmentUnavailable()
  if (!await ports.confirm(prepared.ticket)) throw new AttachmentUnavailable()

  const expiresAt = startedAt + lifetime * 1000
  if (expiresAt - now() < 2_000) throw new AttachmentUnavailable()
  return { url, expiresAt: new Date(expiresAt).toISOString() }
}