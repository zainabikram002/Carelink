import { scanGateway } from './scan.ts'

const token = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
Deno.serve(scanGateway({
  token,
  async limitBytes() {
    const base = new URL(Deno.env.get('SUPABASE_URL') ?? '')
    if (base.protocol !== 'https:') throw Error('Policy unavailable')
    const response = await fetch(new URL('/rest/v1/rpc/a_doctor_evidence_limit_bytes', base), {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(3000),
      headers:{ apikey:token, Authorization:'Bearer '+token, 'Content-Type':'application/json' },
      body:'{}',
    })
    if (!response.ok) throw Error('Policy unavailable')
    return await response.json()
  },
  enabled: Deno.env.get('CARELINK_SCAN_ENABLED') === 'true',
  endpoint: Deno.env.get('CARELINK_SCAN_HTTPS_URL') ?? '',
  workerToken: Deno.env.get('CARELINK_SCAN_WORKER_TOKEN') ?? '',
}))
