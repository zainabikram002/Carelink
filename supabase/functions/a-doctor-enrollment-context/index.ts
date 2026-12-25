import { sessionId } from '../a-shared/verified-session.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { doctorEnrollmentContext } from './context.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const publicKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const portal = Deno.env.get('CARELINK_PORTAL_ORIGIN') ?? ''
const enabled = Deno.env.get('CARELINK_DOCTOR_ENROLLMENT_CONTEXT_ENABLED') === 'true'
const emailOnlyEnabled = Deno.env.get('CARELINK_DOCTOR_EMAIL_ONLY_ENABLED') === 'true'
const consentVersion = Deno.env.get('CARELINK_DOCTOR_CONSENT_VERSION') ?? ''

Deno.serve(doctorEnrollmentContext({ portal, enabled, consentVersion, emailOnlyEnabled }, {
  async authenticate(token) {
    if (!url || !publicKey) return null
    const client = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.auth.getUser(token)
    return error || !data.user ? null : { user: data.user as never, sessionId: sessionId(token) }
  },
  async listHospitals(ownerId, loginId, emailOnly) {
    if (!url || !serviceKey) return null
    const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.rpc('a_doctor_enrollment_context', {
      p_owner: ownerId, p_login: loginId, p_revision: consentVersion, p_email_only: emailOnly,
    })
    return error || !Array.isArray(data) ? null : data
  },
}))
