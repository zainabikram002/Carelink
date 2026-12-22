// Local, synthetic content only. Replace transport, never the antivirus.
import { strict as assert } from 'node:assert'
import { scanner, scanGateway } from '../../supabase/functions/a-evidence-scan/scan.ts'
import { scanWithDefender } from './defender.ts'

Deno.test('a real Windows provider scans the same bytes received by the Edge gateway',async()=>{
  const token=crypto.randomUUID(),workerToken=crypto.randomUUID()
  const worker=scanner({enabled:true,token:workerToken},scanWithDefender)
  let scanned=false
  const gateway=scanGateway({enabled:true,token,workerToken,limitBytes:async()=>10485760,endpoint:'https://scanner.invalid/'},
    async (url,options)=>{
      assert.equal(new Headers(options?.headers).get('authorization'),'Bearer '+workerToken)
      const request=new Request(url,options)
      request.headers.set('content-length',String((options?.body as ArrayBuffer).byteLength))
      const response=await worker(request)
      assert.equal(response.status,200)
      scanned=true
      return response
    })
  const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),c=>c.charCodeAt(0))
  const response=await gateway(new Request('https://edge.invalid/',{method:'POST',
    headers:{authorization:'Bearer '+token,'Content-Type':'image/png','Content-Length':String(bytes.length)},body:bytes}))
  assert.equal(response.status,200)
  assert.ok(scanned)
  const verdict=await response.json()
  assert.equal(verdict.clean,true)
  assert.equal(verdict.sha256,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join(''))
})
