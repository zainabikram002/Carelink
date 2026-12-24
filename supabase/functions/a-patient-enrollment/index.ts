import { createClient } from 'npm:@supabase/supabase-js@2'
import { patientEnrollment, registrationArguments } from './enroll.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const publicKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const portal = Deno.env.get('CARELINK_PORTAL_ORIGIN') ?? ''
const controlledEnabled = Deno.env.get('CARELINK_PATIENT_ENROLLMENT_ENABLED') === 'true'
const publicEnabled = Deno.env.get('CARELINK_PATIENT_SMS_READY') === 'true' &&
  Deno.env.get('CARELINK_PUBLIC_PATIENT_ENROLLMENT_ENABLED') === 'true'
const allowlistEntries = (Deno.env.get('CARELINK_PATIENT_ENROLLMENT_USER_ALLOWLIST') ?? '')
  .split(',').map(value => value.trim()).filter(Boolean)
const validAllowlist = allowlistEntries.every(value => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
const allowedUserIds = new Set(validAllowlist ? allowlistEntries.map(value => value.toLowerCase()) : [])
const hmacKey = Deno.env.get('CARELINK_IDENTITY_HMAC_KEY') ?? ''

async function rpc(name: string, args: Record<string, unknown>) {
  if (!url || !serviceKey) throw new Error('REGISTRATION_UNAVAILABLE')
  const response = await fetch(`${url.replace(/\/$/,'')}/rest/v1/rpc/${name}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const body = await response.json().catch(()=>null)
  if (!response.ok) {
    const message = typeof body?.message==='string' ? body.message : ''
    const allowed = ['ADULT_ENROLLMENT_REQUIRED','CONSENT_POLICY_UNAVAILABLE','CONSENT_POLICY_CHANGED',
      'REGISTRATION_NOT_CONFIRMED','RATE_LIMITED','REGISTRATION_UNAVAILABLE','IDEMPOTENCY_CONFLICT','VALIDATION_FAILED']
    throw new Error(allowed.find(code=>message.includes(code)) ?? 'REGISTRATION_UNAVAILABLE')
  }
  return body
}

Deno.serve(patientEnrollment({ portal, controlledEnabled, publicEnabled, allowedUserIds, hmacKey }, {
  async authenticate(token) {
    if (!url || !publicKey) return null
    const client = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.auth.getUser(token)
    return error || !data.user ? null : data.user as never
  },
  async policyVersions(dateOfBirth) {
    const result = await rpc('a_patient_enrollment_context', { p_date_of_birth: dateOfBirth })
    return result?.policyVersions ?? null
  },
  async checkRate(ownerId, requestId) {
    return await rpc('a_check_patient_enrollment_rate', { owner_id: ownerId, request_id: requestId }) === true
  },
  async register(input) {
    const result = await rpc('b_complete_patient_registration', registrationArguments(input))
    return result
  },
}))
