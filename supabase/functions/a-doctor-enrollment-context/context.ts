const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const e164 = /^\+[1-9]\d{7,14}$/

type Config = { portal: string; enabled: boolean; consentVersion: string }
type Identity = { id: string; email: string; email_confirmed_at: string | null; phone: string | null;
  phone_confirmed_at: string | null; is_anonymous?: boolean }
type Hospital = { id: string; name: string }
type Dependencies = {
  authenticate(token: string): Promise<{ user: Identity; sessionId: string } | null>
  listHospitals(ownerId: string, loginId: string): Promise<Hospital[] | null>
}

function respond(origin: string, status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: {
    'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store',
    'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
  } })
}

export function doctorEnrollmentContext(config: Config, deps: Dependencies) {
  return async (request: Request) => {
    const origin = request.headers.get('origin')
    if (!config.enabled || !config.portal || !config.consentVersion || config.consentVersion.length>64 ||
        origin !== config.portal) return new Response(null, { status: 403 })
    if (request.method === 'OPTIONS') return respond(origin, 204)
    if (request.method !== 'GET') return respond(origin, 405, { code: 'VALIDATION_FAILED' })
    const token = request.headers.get('authorization')?.match(/^Bearer\s+([^\s]+)$/i)?.[1]
    if (!token) return respond(origin, 401, { code: 'UNAUTHENTICATED' })
    try {
      const verified = await deps.authenticate(token)
      const user = verified?.user
      if (!user || !uuid.test(user.id) || !uuid.test(verified.sessionId) ||
          !user.email_confirmed_at || !user.phone_confirmed_at || user.is_anonymous ||
          typeof user.email !== 'string' || user.email.length > 254 ||
          typeof user.phone !== 'string' || !e164.test(user.phone)) {
        return respond(origin, 403, { code: 'REGISTRATION_NOT_CONFIRMED' })
      }
      const hospitals = await deps.listHospitals(user.id, verified.sessionId)
      if (!hospitals || hospitals.some(h => !uuid.test(h.id) || typeof h.name !== 'string' ||
          !h.name.trim() || h.name.length > 150)) {
        return respond(origin, 503, { code: 'DIRECTORY_UNAVAILABLE' })
      }
      return respond(origin, 200, {
        identity: { userId: user.id, loginId: verified.sessionId,
          email: user.email.trim().toLowerCase(), phone: user.phone },
        hospitals: hospitals.map(h => ({ id: h.id, name: h.name.trim() })),
        consentVersion: config.consentVersion,
      })
    } catch {
      return respond(origin, 503, { code: 'VALIDATION_FAILED' })
    }
  }
}
