import { createClient } from 'npm:@supabase/supabase-js@2'
import { doctorEvidenceViewer } from './viewer.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const publicKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const admin = Deno.env.get('CARELINK_ADMIN_ORIGIN') ?? ''
const enabled = Deno.env.get('CARELINK_DOCTOR_EVIDENCE_REVIEW_ENABLED') === 'true'

Deno.serve(doctorEvidenceViewer({ admin, enabled }, {
  async authenticate(token) {
    if (!url || !publicKey) return false
    const client = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.auth.getUser(token)
    return !error && !!data.user && !!data.user.email_confirmed_at && !data.user.is_anonymous
  },
  async resolvePath(token, verificationId, kind) {
    if (!url || !publicKey) return null
    const client = createClient(url, publicKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await client.rpc('a_admin_doctor_evidence_path', {
      p_verification_id: verificationId, p_kind: kind,
    })
    return error || typeof data !== 'string' ? null : data
  },
  async sign(path) {
    if (!url || !serviceKey) return null
    const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.storage.from('a-doctor-evidence')
      .createSignedUrl(path, 60, { download: true })
    return error ? null : data.signedUrl
  },
  async confirmPath(token, verificationId, kind, expectedPath) {
    if (!url || !publicKey) return false
    const client = createClient(url, publicKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await client.rpc('a_admin_confirm_doctor_evidence_path', {
      p_verification_id: verificationId, p_kind: kind, p_expected_path: expectedPath,
    })
    return !error && data === true
  },
}))
