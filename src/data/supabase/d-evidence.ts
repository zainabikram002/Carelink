import { ApiError } from '../../contract/errors'
import type { ModuleA } from '../../contract/api'
import type { Session } from '../../contract/types'
import type { QueueRow } from './d'
import type { GetClient } from './client'

export type EvidenceKind = 'licence' | 'degree' | 'photo'
const limit = 10 * 1024 * 1024
const deny = (): never => { throw new ApiError('FORBIDDEN') }

export function requireReviewer(session: Session | null, user: string) {
  if (!session || !user || session.active.userId !== user || session.active.role !== 'main_admin' ||
      session.active.accountStatus !== 'active' || !(Date.parse(session.expiresAt) > Date.now())) deny()
}

// A decision in another tab can remove a verification while the file is in flight.
export function requireOpenCase(rows: QueueRow[], verificationId: string) {
  if (!rows.some(row => row.id === verificationId && row.kind === 'doctor' &&
      (row.status === 'pending' || row.status === 'info_requested'))) deny()
}

export function signedEvidenceUrl(value: unknown, origin: string) {
  if (!value || typeof value !== 'object' || !('url' in value) || typeof value.url !== 'string' ||
      !('expiresInSeconds' in value) || value.expiresInSeconds !== 60) return deny()
  const url = new URL(value.url)
  if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password || url.hash ||
      !/^\/storage\/v1\/object\/sign\/a-doctor-evidence\/[a-f0-9-]{36}\/[\w-]+\.(pdf|jpeg|jpg|png)$/.test(url.pathname) ||
      !url.searchParams.get('token')) deny()
  return url
}

export async function readEvidence(response: Response, signal: AbortSignal) {
  const type = response.headers.get('content-type')?.split(';')[0]
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit ||
      !type || !['image/jpeg','image/png','application/pdf'].includes(type)) return deny()
  const reader = response.body.getReader()
  const parts: ArrayBuffer[] = []
  let size = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) deny()
      parts.push(value.slice().buffer)
    }
  } finally {
    await reader.cancel()
  }
  const blob = new Blob(parts, {type})
  const bytes = new Uint8Array(await blob.slice(0,8).arrayBuffer())
  const prefix = type === 'image/png' ? [137,80,78,71,13,10,26,10] :
    type === 'image/jpeg' ? [255,216,255] : [37,80,68,70,45]
  if (!prefix.every((v,i) => bytes[i] === v)) deny()
  return blob
}

// The Edge function resolves the case and audits access. Never store or render the signed URL.
export async function loadEvidence(client: GetClient, verificationId: string, kind: EvidenceKind,
    signal: AbortSignal, user: string, auth: ModuleA['auth'], queue: () => Promise<QueueRow[]>) {
  if (import.meta.env.MODE !== 'admin') deny()
  requireReviewer(await auth.getSession(),user)
  signal.throwIfAborted()
  const { data, error } = await client().functions.invoke('a-doctor-evidence', {
    body: {verificationId, kind}, signal,
  })
  if (error) deny()
  const url = signedEvidenceUrl(data, new URL(import.meta.env.VITE_SUPABASE_URL).origin)
  signal.throwIfAborted()
  const file = await readEvidence(await fetch(url, {
    cache:'no-store', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal,
  }), signal)
  signal.throwIfAborted()
  requireOpenCase(await queue(),verificationId)
  requireReviewer(await auth.getSession(),user)
  signal.throwIfAborted()
  return file
}
