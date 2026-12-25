import { scanGateway } from './scan.ts'

const token = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
Deno.serve(scanGateway({
  token,
  enabled: Deno.env.get('CARELINK_SCAN_ENABLED') === 'true',
  apiKey: Deno.env.get('CLOUDMERSIVE_API_KEY') ?? '',
}))
