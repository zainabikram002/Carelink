import { createClient } from 'npm:@supabase/supabase-js@2'
import { doctorEnrollmentContext } from './context.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const publicKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const portal = Deno.env.get('CARELINK_PORTAL_ORIGIN') ?? ''
const enabled = Deno.env.get('CARELINK_DOCTOR_ENROLLMENT_CONTEXT_ENABLED') === 'true'
const consentVersion = Deno.env.get('CARELINK_DOCTOR_CONSENT_VERSION') ?? ''

function sessionId(token: string): string {
  try {
    const part = token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/')
    if (!part) return ''
    const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')))
    return typeof claims?.session_id === 'string' ? claims.session_id : ''
  } catch { return '' }
}

Deno.serve(doctorEnrollmentContext({ portal, enabled, consentVersion }, {
  async authenticate(token) {
    if (!url || !publicKey) return null
    const client = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.auth.getUser(token)
    return error || !data.user ? null : { user: data.user as never, sessionId: sessionId(token) }
  },
  async listHospitals() {
    if (!url || !serviceKey) return null
    const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.from('hospitals').select('id,name')
      .eq('verification_status', 'approved').eq('account_status', 'active').order('name')
    return error || !data ? null : data
  },
}))
