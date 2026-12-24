import { sessionId } from '../a-shared/verified-session.ts'

const maxFileBytes = 3_500_000 // 3.5 MB; keep aligned with a-evidence-scan
const maxRequestBytes = 3 * maxFileBytes + 64 * 1024
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const evidenceKinds = ['licence', 'degree', 'photo'] as const
type EvidenceKind = typeof evidenceKinds[number]
type Config = {
  url: string; publicKey: string; serviceKey: string; portal: string; enabled: boolean
  consentRevision: string
}
type EvidenceFile = { bytes: Uint8Array; mime: string; extension: 'pdf' | 'jpg' | 'png' }
const textFields = new Set(['professionalNumber', 'professionalName', 'phone', 'qualification',
  'specialty', 'yearsExperience', 'consentVersion', 'expectedLoginId', 'verificationConsent', 'workplace', 'hospitalId', 'department'])

function bodyBuffer(bytes: Uint8Array): ArrayBuffer {
  const result = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(result).set(bytes)
  return result
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': origin ?? '', Vary: 'Origin', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'X-Content-Type-Options': 'nosniff',
  } })
}

async function boundedBody(request: Request): Promise<Uint8Array | null> {
  if (!request.body) return null
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxRequestBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength }
  return body
}

async function inspectFile(kind: EvidenceKind, file: File): Promise<EvidenceFile | null> {
  if (file.size < 1 || file.size > maxFileBytes) return null
  const allowed = kind === 'photo'
    ? new Set(['image/jpeg', 'image/png'])
    : new Set(['application/pdf', 'image/jpeg', 'image/png'])
  if (!allowed.has(file.type)) return null
  const bytes = new Uint8Array(await file.arrayBuffer())
  const signatures: Record<string, number[]> = {
    'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
    'image/jpeg': [0xff, 0xd8, 0xff],
    'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  }
  const signature = signatures[file.type]
  if (!signature || signature.some((byte, i) => bytes[i] !== byte)) return null
  const extension = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/jpeg' ? 'jpg' : 'png'
  const suppliedExtension = file.name.toLowerCase().match(/[.]([a-z0-9]+)$/)?.[1]
  if (extension === 'jpg' ? !['jpg', 'jpeg'].includes(suppliedExtension ?? '') : suppliedExtension !== extension) {
    return null
  }
  return { bytes, mime: file.type, extension }
}

export async function removeObjects(config: Pick<Config, 'url' | 'serviceKey'>, paths: string[], send: typeof fetch) {
  if (!paths.length) return false
  const response = await send(`${config.url.replace(/\/$/, '')}/storage/v1/object/a-doctor-evidence`, {
    method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { apikey: config.serviceKey, Authorization: `Bearer ${config.serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  }).catch(() => undefined)
  return response?.ok === true
}

export function stageEnrollment(config: Config, send: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin')
    if (!config.enabled || !config.serviceKey || !config.publicKey || !config.consentRevision ||
        !config.portal || !config.url.startsWith('https://') || origin !== config.portal) {
      return new Response(null, { status: 403 })
    }
    if (request.method === 'OPTIONS') return json(null, 204, origin)
    if (request.method !== 'POST') return json({ code: 'VALIDATION_FAILED' }, 405, origin)
    const authorization = request.headers.get('authorization')
    if (!authorization || !/^Bearer\s+[^\s]+$/i.test(authorization)) return json({ code: 'UNAUTHENTICATED' }, 401, origin)
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
      return json({ code: 'VALIDATION_FAILED' }, 415, origin)
    }
    const contentLength = request.headers.get('content-length')
    if (contentLength !== null && (!/^\d+$/.test(contentLength) || Number(contentLength) > maxRequestBytes)) {
      return json({ code: 'FILE_TOO_LARGE' }, 413, origin)
    }
    const bytes = await boundedBody(request)
    if (!bytes) return json({ code: 'FILE_TOO_LARGE' }, 413, origin)
    const form = await new Request(request.url, { method: 'POST', headers: request.headers,
      body: new Blob([bodyBuffer(bytes)]) }).formData().catch(() => null)
    if (!form) return json({ code: 'VALIDATION_FAILED' }, 400, origin)
    const allowed = new Set([...textFields, ...evidenceKinds])
    const counts = new Map<string, number>()
    for (const key of form.keys()) counts.set(key, (counts.get(key) ?? 0) + 1)
    if ([...form.keys()].some(key => !allowed.has(key)) ||
        [...counts.values()].some(count => count !== 1) ||
        [...allowed].some(key => !counts.has(key)) ||
        [...textFields].some(key => typeof form.get(key) !== 'string')) {
      return json({ code: 'VALIDATION_FAILED' }, 400, origin)
    }
    const value = (key: string) => String(form.get(key) ?? '')
    const professionalNumber = value('professionalNumber').trim().toUpperCase()
    const professionalName = value('professionalName').trim()
    const phone = value('phone').trim()
    const qualification = value('qualification').trim()
    const specialty = value('specialty').trim()
    const workplace = value('workplace')
    const yearsExperience = Number(value('yearsExperience'))
    const hospitalId = value('hospitalId')
    const department = value('department').trim()
    if (!/^[A-Z0-9][A-Z0-9/-]{0,63}$/.test(professionalNumber) ||
        !professionalName || professionalName.length > 150 || !/^\+[1-9]\d{7,14}$/.test(phone) ||
        !qualification || qualification.length > 150 || !specialty || specialty.length > 100 ||
        !Number.isInteger(yearsExperience) || yearsExperience < 0 || yearsExperience > 80 ||
        value('consentVersion') !== config.consentRevision || value('verificationConsent') !== 'true' ||
        !['independent', 'hospital'].includes(workplace) ||
        (workplace === 'hospital' && (!uuid.test(hospitalId) || !department || department.length > 120)) ||
        (workplace === 'independent' && (hospitalId || department))) {
      return json({ code: 'VALIDATION_FAILED' }, 400, origin)
    }

    const files = {} as Record<EvidenceKind, EvidenceFile>
    for (const kind of evidenceKinds) {
      const entry = form.get(kind)
      if (!(entry instanceof File)) return json({ code: 'VALIDATION_FAILED' }, 400, origin)
      const inspected = await inspectFile(kind, entry)
      if (!inspected) return json({ code: entry.size > maxFileBytes ? 'FILE_TOO_LARGE' : 'FILE_TYPE_NOT_ALLOWED' },
        entry.size > maxFileBytes ? 413 : 415, origin)
      files[kind] = inspected
    }

    const base = config.url.replace(/\/$/, '')
    const uploaded: string[] = []
    try {
      const authResponse = await send(`${base}/auth/v1/user`, {
        headers: { apikey: config.publicKey, Authorization: authorization }, redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      })
      if (!authResponse.ok) return json({ code: 'UNAUTHENTICATED' }, 401, origin)
      const user = await authResponse.json()
      if (!uuid.test(user?.id) || !user?.email_confirmed_at || !user?.phone_confirmed_at ||
          typeof user?.email !== 'string' || user?.phone !== phone || user?.is_anonymous) {
        return json({ code: 'REGISTRATION_NOT_CONFIRMED' }, 403, origin)
      }

      const login = sessionId(authorization.split(/\s+/)[1] ?? '')
      if (!uuid.test(login) || login !== value('expectedLoginId')) return json({ code: 'UNAUTHENTICATED' }, 401, origin)
      const paths = {} as Record<EvidenceKind, string>
      for (const kind of evidenceKinds) {
        paths[kind] = user.id + '/' + crypto.randomUUID() + '.' + files[kind].extension
      }
      const trusted = { apikey: config.serviceKey, Authorization: 'Bearer ' + config.serviceKey }
      const reservation = await send(base + '/rest/v1/rpc/a_reserve_doctor_evidence', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { ...trusted, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_owner: user.id, p_login: login, p_revision: config.consentRevision,
          p_paths: evidenceKinds.map(kind => paths[kind]) }),
      })
      if (!reservation.ok) return json({ code: 'REGISTRATION_NOT_CONFIRMED' }, 409, origin)
      if (await reservation.json() !== true) return json({ code: 'RATE_LIMITED' }, 429, origin)
      // Hold every file in memory until all three receive digest-bound clean
      // verdicts from the project's trusted scanner. No signature-only fallback.
      for (const kind of evidenceKinds) {
        const bytes = bodyBuffer(files[kind].bytes)
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
        const hex = Array.from(digest, b => b.toString(16).padStart(2,'0')).join('')
        const scan = await send(base + '/functions/v1/a-evidence-scan', {
          // The managed scan provider is called by the Edge Function directly.
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45_000),
          headers: { ...trusted, 'Content-Type': files[kind].mime }, body: bytes,
        })
        const verdict = scan.ok ? await scan.json() : null
        if (verdict?.clean !== true || verdict.sha256 !== hex) {
          return json({ code: 'EVIDENCE_UNAVAILABLE' }, 503, origin)
        }
      }
      for (const kind of evidenceKinds) {
        const path = paths[kind]
        const upload = await send(`${base}/storage/v1/object/a-doctor-evidence/${path}`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
          headers: { apikey: config.serviceKey, Authorization: `Bearer ${config.serviceKey}`,
            'Content-Type': files[kind].mime, 'x-upsert': 'false', 'Cache-Control': 'no-store' },
          body: bodyBuffer(files[kind].bytes),
        })
        if (!upload.ok) {
          await removeObjects(config, uploaded, send)
          return json({ code: 'VALIDATION_FAILED' }, 503, origin)
        }
        uploaded.push(path)
      }
      const details = {
        qualification, specialty, yearsExperience, verificationConsent: true,
        workplace, ...(workplace === 'hospital' ? { hospitalId, department } : {}),
      }
      const staged = await send(`${base}/rest/v1/rpc/a_stage_doctor_enrollment`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { apikey: config.serviceKey, Authorization: `Bearer ${config.serviceKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner_id: user.id, verified_email: user.email.toLowerCase(), verified_phone: phone,
          professional_name: professionalName, professional_number: professionalNumber,
          licence_key: paths.licence, degree_key: paths.degree, photo_key: paths.photo,
          consent_revision: config.consentRevision, details }),
      })
      const enrollmentId = staged.ok ? await staged.json().catch(() => null) : null
      if (!uuid.test(enrollmentId)) {
        await removeObjects(config, uploaded, send)
        return json({ code: 'REGISTRATION_NOT_CONFIRMED' }, 409, origin)
      }
      return json({ enrollmentId }, 201, origin)
    } catch {
      await removeObjects(config, uploaded, send)
      return json({ code: 'VALIDATION_FAILED' }, 503, origin)
    }
  }
}
