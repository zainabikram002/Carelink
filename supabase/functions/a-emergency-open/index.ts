import { emergencyOpen } from './open.ts'

Deno.serve(emergencyOpen(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_ANON_KEY')!,
  Deno.env.get('CARELINK_PORTAL_ORIGIN')!,
))
