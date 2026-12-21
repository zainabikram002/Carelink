import { completeEnrollment } from './complete.ts'
import { stageEnrollment } from './stage.ts'

const config = {
  url: Deno.env.get('SUPABASE_URL') ?? '',
  publicKey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  portal: Deno.env.get('CARELINK_PORTAL_ORIGIN') ?? '',
  enabled: Deno.env.get('CARELINK_DOCTOR_ENROLLMENT_ENABLED') === 'true',
  consentRevision: Deno.env.get('CARELINK_DOCTOR_CONSENT_VERSION') ?? 'doctor-verification-v6',
}
const complete = completeEnrollment(config)
const stage = stageEnrollment(config)

Deno.serve(request => request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')
  ? stage(request) : complete(request))
