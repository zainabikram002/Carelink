import { scanGateway } from './scan.ts'

Deno.serve(scanGateway({
  enabled: Deno.env.get('CARELINK_SCAN_ENABLED') === 'true',
  token: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  endpoint: Deno.env.get('CARELINK_SCAN_HTTPS_URL') ?? '',
  workerToken: Deno.env.get('CARELINK_SCAN_WORKER_TOKEN') ?? '',
}))
