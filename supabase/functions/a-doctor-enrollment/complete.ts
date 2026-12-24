import { sessionId } from '../a-shared/verified-session.ts'
import { readBoundedJson } from '../a-shared/bounded-json.ts'
type Config = { url: string; publicKey: string; serviceKey: string; portal: string; enabled: boolean; emailOnlyEnabled?: boolean }
const fields = new Set(['enrollmentId', 'qualification', 'specialty', 'yearsExperience',
  'verificationConsent', 'workplace', 'hospitalId', 'department'])
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Completion only. Never accept grant-issuance data on this public boundary.
export function completeEnrollment(config: Config, send: typeof fetch = fetch) {
  return async (request: Request) => {
    if (!config.enabled || config.emailOnlyEnabled !== true || !config.serviceKey || !config.publicKey || !config.portal ||
        !config.url.startsWith('https://') || request.headers.get('origin') !== config.portal) {
      return new Response(null, { status: 403 })
    }
    const headers = {
      'Access-Control-Allow-Origin': config.portal, 'Vary': 'Origin', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }
    const reject = (status: number) => new Response(null, { status, headers })
    if (request.method === 'OPTIONS') return reject(204)
    if (request.method !== 'POST') return reject(405)
    const authorization = request.headers.get('authorization')
    if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return reject(401)
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reject(415)
    const parsed = await readBoundedJson(request, 4096)
    if (!parsed.ok) return reject(parsed.status)
    const payload = parsed.value as Record<string, unknown>
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        Object.keys(payload).some(key => !fields.has(key)) ||
        typeof payload.enrollmentId !== 'string' || !uuid.test(payload.enrollmentId) ||
        payload.verificationConsent !== true || !Number.isInteger(payload.yearsExperience) ||
        typeof payload.specialty !== 'string' || typeof payload.qualification !== 'string' ||
        typeof payload.workplace !== 'string' || !['independent', 'hospital'].includes(payload.workplace) ||
        (payload.workplace === 'hospital'
          ? typeof payload.hospitalId !== 'string' || !uuid.test(payload.hospitalId) || typeof payload.department !== 'string'
          : 'hospitalId' in payload || 'department' in payload)) return reject(400)
    try {
      const auth = await send(config.url + '/auth/v1/user', {
        headers: { authorization, apikey: config.publicKey }, redirect: 'error',
      })
      if (!auth.ok) return reject(401)
      const user = await auth.json()
      if (typeof user?.id !== 'string' || !uuid.test(user.id) || !user.email_confirmed_at || user.is_anonymous) return reject(403)
      const login = sessionId(authorization.slice(7))
      if (!uuid.test(login)) return reject(401)
      const result = await send(config.url + '/rest/v1/rpc/a_complete_doctor_enrollment', {
        method: 'POST', redirect: 'error',
        headers: { apikey: config.serviceKey, authorization: 'Bearer ' + config.serviceKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner_id: user.id, payload, p_login: login }),
      })
      if (!result.ok) return reject(409)
      const receipt = await result.json()
      const affiliationStatus = payload.workplace === 'hospital' ? 'pending' : 'not_requested'
      if (receipt?.licenceStatus !== 'pending' || receipt.affiliationStatus !== affiliationStatus) return reject(409)
      return Response.json({ licenceStatus: 'pending', affiliationStatus }, { headers })
    } catch { return reject(503) }
  }
}
