import { cleanupEvidence } from './cleanup.ts'

// Scheduler only. Never accept object names or user IDs from a request.
Deno.serve(cleanupEvidence({
  url: Deno.env.get('SUPABASE_URL') ?? '',
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  enabled: Deno.env.get('CARELINK_DOCTOR_CLEANUP_ENABLED') === 'true',
}))
