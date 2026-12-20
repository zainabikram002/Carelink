import { completeEnrollment } from './complete.ts'

Deno.serve(completeEnrollment({
  url: Deno.env.get('SUPABASE_URL') ?? '',
  publicKey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  portal: Deno.env.get('CARELINK_PORTAL_ORIGIN') ?? '',
  enabled: Deno.env.get('CARELINK_DOCTOR_ENROLLMENT_ENABLED') === 'true',
}))
