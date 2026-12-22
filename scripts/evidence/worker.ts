import { scanner } from '../../supabase/functions/a-evidence-scan/scan.ts'
import { scanWithDefender } from './defender.ts'

const token = Deno.env.get('CARELINK_SCAN_WORKER_TOKEN') ?? ''
if (token.length < 32 || Deno.env.get('CARELINK_SCAN_ENABLED') !== 'true')
  throw Error('Scanner disabled or missing private worker credential')
const handle = scanner({enabled:true,token}, scanWithDefender)
let busy = false
// Only a loopback reverse proxy with TLS and a private ingress may forward here.
Deno.serve({hostname:'127.0.0.1',port:8765}, async request => {
  if (busy) return new Response(null,{status:503})
  busy = true
  try { return await handle(request) } finally { busy = false }
})
