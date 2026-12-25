import { readBoundedJson } from '../a-shared/bounded-json.ts'

const idPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const kinds = new Set(['licence', 'degree', 'photo'])

type Config = { admin: string; enabled: boolean }
type Dependencies = {
  authenticate(token: string): Promise<boolean>
  resolvePath(token: string, verificationId: string, kind: string): Promise<string | null>
  sign(path: string): Promise<string | null>
  confirmPath(token: string, verificationId: string, kind: string, expectedPath: string): Promise<boolean>
}

function respond(origin: string, status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: {
    'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store',
    'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  } })
}

export function doctorEvidenceViewer(config: Config, deps: Dependencies) {
  return async (request: Request) => {
    const origin = request.headers.get('origin')
    if (!config.enabled || !config.admin || origin !== config.admin) return new Response(null, { status: 403 })
    if (request.method === 'OPTIONS') return respond(origin, 204)
    if (request.method !== 'POST') return respond(origin, 405, { code: 'VALIDATION_FAILED' })
    const token = request.headers.get('authorization')?.match(/^Bearer\s+([^\s]+)$/i)?.[1]
    if (!token) return respond(origin, 401, { code: 'UNAUTHENTICATED' })
    try {
      const parsed = await readBoundedJson(request, 2048)
      if (!parsed.ok) return respond(origin, parsed.status, { code: 'VALIDATION_FAILED' })
      if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
        return respond(origin, 400, { code: 'VALIDATION_FAILED' })
      }
      const payload = parsed.value as Record<string, unknown>
      if (
          Object.keys(payload).some(key => !['verificationId', 'kind'].includes(key)) ||
          typeof payload.verificationId !== 'string' || !idPattern.test(payload.verificationId) ||
          typeof payload.kind !== 'string' || !kinds.has(payload.kind)) {
        return respond(origin, 400, { code: 'VALIDATION_FAILED' })
      }
      if (!await deps.authenticate(token)) return respond(origin, 401, { code: 'UNAUTHENTICATED' })
      const path = await deps.resolvePath(token, payload.verificationId, payload.kind)
      if (!path) return respond(origin, 403, { code: 'FORBIDDEN' })
      const url = await deps.sign(path)
      if (!url || !url.startsWith('https://')) return respond(origin, 503, { code: 'VALIDATION_FAILED' })
      // Storage URLs cannot be revoked after issue. Recheck the current Admin
      // login and exact evidence object after signing, before releasing the URL.
      if (!await deps.confirmPath(token, payload.verificationId, payload.kind, path)) {
        return respond(origin, 403, { code: 'FORBIDDEN' })
      }
      return respond(origin, 200, { url, expiresInSeconds: 60 })
    } catch {
      return respond(origin, 503, { code: 'VALIDATION_FAILED' })
    }
  }
}
