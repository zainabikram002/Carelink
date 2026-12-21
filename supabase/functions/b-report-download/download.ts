export type DownloadAudience = 'patient' | 'doctor'
export type RequestScope = { attachmentId: string; sessionId: string | null; workplaceId: string | null }
export type PreparedDownload = {
  ticket: string; audience: DownloadAudience; expiresAt: string; sessionId: string | null; workplaceId: string | null
}
export type ConsumedDownload = {
  path: string; bucket: string; audience: DownloadAudience; expiresAt: string
  sessionId: string | null; workplaceId: string | null
}
export type DownloadConfirmation = {
  audience: DownloadAudience; expiresAt: string; sessionId: string | null; workplaceId: string | null
}
export type DownloadPorts = {
  prepare: (request: RequestScope) => Promise<PreparedDownload | null>
  consume: (ticket: string) => Promise<ConsumedDownload | null>
  sign: (bucket: string, path: string, expiresIn: number) => Promise<string | null>
  confirm: (ticket: string) => Promise<DownloadConfirmation | null>
  now?: () => number
}

export class AttachmentUnavailable extends Error {
  constructor() { super('ATTACHMENT_UNAVAILABLE') }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const buckets = new Set(['quarantine', 'medical-files', 'b-private-reports'])
const safeStoragePath = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]+\.(?:pdf|jpg|jpeg|png)$/i

export type ParsedRequest =
  | { ok: true; attachmentId: string; sessionId: string | null; workplaceId: string | null }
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
        Object.keys(input).some(key => !['attachmentId', 'sessionId', 'workplaceId'].includes(key)) ||
        typeof input.attachmentId !== 'string' || !uuid.test(input.attachmentId) ||
        (input.sessionId !== undefined && (typeof input.sessionId !== 'string' || !uuid.test(input.sessionId))) ||
        (input.workplaceId !== undefined && (typeof input.workplaceId !== 'string' || !uuid.test(input.workplaceId))) ||
        ((input.sessionId === undefined) !== (input.workplaceId === undefined))) {
      return { ok: false, status: 400 }
    }
    return { ok: true, attachmentId: input.attachmentId,
      sessionId: input.sessionId ?? null, workplaceId: input.workplaceId ?? null }
  } catch {
    return { ok: false, status: 400 }
  }
}

export async function createAttachmentDownload(
  request: RequestScope,
  ports: DownloadPorts,
  doctorDownloadsEnabled = false,
): Promise<{ url: string; expiresAt: string }> {
  const now = ports.now ?? Date.now
  const prepared = await ports.prepare(request)
  if (!prepared || !uuid.test(prepared.ticket) ||
      !['patient', 'doctor'].includes(prepared.audience) ||
      !Number.isFinite(Date.parse(prepared.expiresAt))) throw new AttachmentUnavailable()
  if (prepared.audience === 'doctor' && (!doctorDownloadsEnabled || !request.sessionId || !request.workplaceId ||
      prepared.sessionId !== request.sessionId || prepared.workplaceId !== request.workplaceId)) {
    throw new AttachmentUnavailable()
  }

  const consumed = await ports.consume(prepared.ticket)
  if (!consumed || typeof consumed.path !== 'string' || !consumed.path ||
      !safeStoragePath.test(consumed.path) ||
      !buckets.has(consumed.bucket) || consumed.audience !== prepared.audience ||
      consumed.sessionId !== prepared.sessionId || consumed.workplaceId !== prepared.workplaceId ||
      !Number.isFinite(Date.parse(consumed.expiresAt)) ||
      Date.parse(consumed.expiresAt) > Date.parse(prepared.expiresAt)) throw new AttachmentUnavailable()

  const startedAt = now()
  const remainingSeconds = Math.floor((Date.parse(consumed.expiresAt) - startedAt) / 1000)
  const lifetime = Math.min(consumed.audience === 'doctor' ? 60 : 300, remainingSeconds)
  if (lifetime < 2) throw new AttachmentUnavailable()

  const url = await ports.sign(consumed.bucket, consumed.path, lifetime)
  if (!url || !url.startsWith('https://')) throw new AttachmentUnavailable()
  const confirmation = await ports.confirm(prepared.ticket)
  if (!confirmation || confirmation.audience !== consumed.audience ||
      confirmation.sessionId !== consumed.sessionId || confirmation.workplaceId !== consumed.workplaceId ||
      !Number.isFinite(Date.parse(confirmation.expiresAt))) throw new AttachmentUnavailable()

  // Storage starts the URL lifetime when signing begins. Keep that absolute
  // deadline and discard the URL if the caller's confirmed access ends sooner.
  const expiresAt = startedAt + lifetime * 1000
  if (expiresAt > Date.parse(confirmation.expiresAt) || expiresAt - now() < 2_000) {
    throw new AttachmentUnavailable()
  }
  return { url, expiresAt: new Date(expiresAt).toISOString() }
}
