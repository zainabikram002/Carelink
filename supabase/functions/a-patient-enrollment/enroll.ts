import { readBoundedJson } from '../a-shared/bounded-json.ts'

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const e164 = /^\+[1-9]\d{7,14}$/
const errorCodes = new Set(['VALIDATION_FAILED','UNAUTHENTICATED','REGISTRATION_NOT_CONFIRMED',
  'ADULT_ENROLLMENT_REQUIRED','CONSENT_POLICY_UNAVAILABLE','CONSENT_POLICY_CHANGED',
  'RATE_LIMITED','REGISTRATION_UNAVAILABLE','IDEMPOTENCY_CONFLICT'])

type Config = { portal: string; enabled: boolean; hmacKey: string; allowedUserIds: ReadonlySet<string>;
  emailOnlyUserIds?: ReadonlySet<string> }
type User = { id: string; email: string; email_confirmed_at: string | null; phone: string | null;
  phone_confirmed_at: string | null; is_anonymous?: boolean }
type Registration = {
  fullName: string; dateOfBirth: string; gender: string; identityType: 'cnic'|'passport';
  phone: string; email: string; address: string;
  emergencyContact: { name: string; relation: string; phone: string }
}
type ConsentVersions = { terms: string; privacy: string; emergency: string }
type Dependencies = {
  authenticate(token: string): Promise<User | null>
  policyVersions(dateOfBirth: string): Promise<Record<string,string> | null>
  checkRate(ownerId: string, requestId: string): Promise<boolean>
  register(args: { ownerId: string; requestId: string; identityHash: Uint8Array;
    requestFingerprint: Uint8Array; registration: Registration; consentVersions: Record<string,string> }):
      Promise<{ patientId: string; carelinkId: string } | { code: string } | null>
}

function reply(origin: string, status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: {
    'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store',
    'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, idempotency-key',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  } })
}

export function normalizePatientIdentity(type: string, value: string): string | null {
  if (typeof value !== 'string') return null
  if (type === 'cnic') {
    const normalized = value.normalize('NFKC').trim().replace(/[\s-]/g, '')
    return /^\d{13}$/.test(normalized) ? normalized : null
  }
  if (type === 'passport') {
    const normalized = value.normalize('NFKC').trim().toUpperCase().replace(/[\s-]/g, '')
    return /^[A-Z0-9]{6,20}$/.test(normalized) ? normalized : null
  }
  return null
}

export function parsePatientEnrollmentAllowlist(value: string | undefined): ReadonlySet<string> {
  const entries = (value ?? '').split(',').map(entry => entry.trim()).filter(Boolean)
  if (entries.length === 0 || entries.some(entry => !uuid.test(entry))) return new Set()
  return new Set(entries.map(entry => entry.toLowerCase()))
}

async function hmac(keyText: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(keyText),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)))
}

function hex(bytes: Uint8Array) { return [...bytes].map(byte => byte.toString(16).padStart(2,'0')).join('') }
export function registrationArguments(input: Parameters<Dependencies['register']>[0]) {
  return {
    p_owner_id: input.ownerId, p_request_id: input.requestId,
    p_identity_hash: '\\x'+hex(input.identityHash), p_identity_hash_version: 'v1',
    p_request_fingerprint: '\\x'+hex(input.requestFingerprint),
    p_registration: input.registration, p_consent_versions: input.consentVersions,
  }
}

function exactObject(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === allowed.length && Object.keys(value).every(key => allowed.includes(key))
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value
}
function validVersions(value: unknown): value is ConsentVersions {
  if (!exactObject(value, ['terms','privacy','emergency'])) return false
  const versions = value as Record<string,unknown>
  return ['terms','privacy','emergency'].every(key =>
    typeof versions[key] === 'string' && versions[key].length > 0 && versions[key].length <= 64)
}
function mapError(code: string): string { return errorCodes.has(code) ? code : 'REGISTRATION_UNAVAILABLE' }

export function patientEnrollment(config: Config, deps: Dependencies) {
  return async (request: Request) => {
    const origin = request.headers.get('origin')
    if (!config.enabled || config.allowedUserIds.size === 0 || !config.portal ||
        origin !== config.portal || !config.hmacKey) {
      return new Response(null, { status: 403 })
    }
    if (request.method === 'OPTIONS') return reply(origin, 204)
    if (request.method !== 'POST') return reply(origin, 405, { code: 'VALIDATION_FAILED' })
    const token = request.headers.get('authorization')?.match(/^Bearer\s+([^\s]+)$/i)?.[1]
    const requestId = request.headers.get('idempotency-key') ?? ''
    if (!token) return reply(origin, 401, { code: 'UNAUTHENTICATED' })
    if (!uuid.test(requestId)) return reply(origin, 400, { code: 'VALIDATION_FAILED' })
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      return reply(origin, 415, { code: 'VALIDATION_FAILED' })
    }
    try {
      const parsed = await readBoundedJson(request, 16_384)
      if (!parsed.ok) return reply(origin, parsed.status, { code: 'VALIDATION_FAILED' })
      const body = parsed.value as Record<string, unknown>
      const keys = ['fullName','dateOfBirth','gender','identityType','identityNumber','phone','address','emergencyContact','consents','consentVersions']
      if (!body) return reply(origin, 400, { code: 'VALIDATION_FAILED' })
      const emergency = body.emergencyContact as Record<string, unknown> | null
      const consents = body.consents as Record<string, unknown> | null
      const displayedVersions = body.consentVersions as Record<string, string> | null
      if (!exactObject(body, keys) || !validDate(body.dateOfBirth) ||
          typeof body.fullName !== 'string' || body.fullName.trim().length<2 || body.fullName.length>150 ||
          typeof body.gender !== 'string' || !['female','male','other','prefer_not_to_say'].includes(body.gender.trim().toLowerCase()) ||
          typeof body.identityType!=='string' || !['cnic','passport'].includes(body.identityType) || typeof body.identityNumber!=='string' ||
          typeof body.phone!=='string' || !e164.test(body.phone) ||
          typeof body.address!=='string' || body.address.trim().length<4 || body.address.length>500 ||
          !exactObject(emergency,['name','relation','phone']) ||
          typeof emergency?.name!=='string' || emergency.name.trim().length<2 || emergency.name.length>160 ||
          typeof emergency?.relation!=='string' || !emergency.relation.trim() || emergency.relation.length>80 ||
          typeof emergency?.phone!=='string' || !e164.test(emergency.phone) ||
          !exactObject(consents,['terms','privacy','emergency']) || consents?.terms!==true ||
          consents?.privacy!==true || consents?.emergency!==true || !validVersions(displayedVersions)) {
        return reply(origin, 400, { code: 'VALIDATION_FAILED' })
      }
      const normalized = normalizePatientIdentity(String(body.identityType), body.identityNumber)
      if (!normalized) return reply(origin, 400, { code: 'VALIDATION_FAILED' })
      const user = await deps.authenticate(token)
      if (!user || !uuid.test(user.id)) return reply(origin, 401, { code: 'UNAUTHENTICATED' })
      if (!config.allowedUserIds.has(user.id.toLowerCase())) {
        return reply(origin, 403, { code: 'REGISTRATION_NOT_CONFIRMED' })
      }
      const emailOnly = config.emailOnlyUserIds?.has(user.id.toLowerCase()) === true
      if (!user.email_confirmed_at || (!user.phone_confirmed_at && !emailOnly) || user.is_anonymous ||
          typeof user.email!=='string' || !user.email.trim() ||
          (user.phone_confirmed_at && user.phone !== body.phone) ||
          (!user.phone_confirmed_at && user.phone !== null && user.phone !== '' && user.phone !== body.phone)) {
        return reply(origin, 403, { code: 'REGISTRATION_NOT_CONFIRMED' })
      }
      if (!await deps.checkRate(user.id, requestId)) return reply(origin, 429, { code: 'RATE_LIMITED' })
      const policy = await deps.policyVersions(body.dateOfBirth)
      if (!validVersions(policy)) return reply(origin, 503, { code: 'CONSENT_POLICY_UNAVAILABLE' })
      const versions = { terms: policy.terms!, privacy: policy.privacy!, emergency: policy.emergency! }
      if (displayedVersions.terms !== versions.terms || displayedVersions.privacy !== versions.privacy ||
          displayedVersions.emergency !== versions.emergency) {
        return reply(origin, 409, { code: 'CONSENT_POLICY_CHANGED' })
      }
      const identityHash = await hmac(config.hmacKey,
        `carelink:patient-identity:v1:${body.identityType}:${normalized}`)
      const registration: Registration = {
        fullName: body.fullName.trim(), dateOfBirth: body.dateOfBirth, gender: body.gender.trim().toLowerCase(),
        identityType: body.identityType as Registration['identityType'], phone: body.phone,
        email: user.email.trim().toLowerCase(), address: body.address.trim(),
        emergencyContact: { name: emergency.name.trim(), relation: emergency.relation.trim(), phone: emergency.phone },
      }
      const requestFingerprint = await hmac(config.hmacKey, JSON.stringify({
        identityHash: hex(identityHash), registration, consentVersions: versions,
      }))
      const result = await deps.register({ ownerId: user.id, requestId, identityHash,
        requestFingerprint, registration, consentVersions: versions })
      if (!result || 'code' in result) return reply(origin, 409,
        { code: result?.code ? mapError(result.code) : 'REGISTRATION_UNAVAILABLE' })
      if (!uuid.test(result.patientId) || typeof result.carelinkId !== 'string' ||
          !/^CL-[A-Z0-9-]{4,64}$/.test(result.carelinkId)) {
        return reply(origin, 503, { code: 'REGISTRATION_UNAVAILABLE' })
      }
      return reply(origin, 201, { patientId: result.patientId, carelinkId: result.carelinkId })
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      const safeCode = mapError(code)
      const status = safeCode === 'RATE_LIMITED' ? 429 : safeCode === 'UNAUTHENTICATED' ? 401 :
        safeCode === 'REGISTRATION_NOT_CONFIRMED' ? 403 : safeCode === 'ADULT_ENROLLMENT_REQUIRED' ||
          safeCode === 'VALIDATION_FAILED' ? 400 : safeCode === 'CONSENT_POLICY_UNAVAILABLE' ? 503 : 409
      return reply(origin, status, { code: safeCode })
    }
  }
}
