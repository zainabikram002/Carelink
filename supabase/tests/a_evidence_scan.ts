import { strict as assert } from 'node:assert'
import { scanGateway, scanner } from '../functions/a-evidence-scan/scan.ts'

const token = crypto.randomUUID()
const workerToken = crypto.randomUUID()
const config = {enabled:true, token, workerToken, limitBytes:async()=>10485760,endpoint:'https://antivirus.invalid/scan'}
function request(secret = token, length = 8, mime = 'image/png') {
  return new Request('https://edge.invalid',{ method:'POST', headers:{
    authorization:'Bearer '+secret,'content-type':mime,'content-length':String(length),
  },body:new Uint8Array([137,80,78,71,13,10,26,10]) })
}

Deno.test('scanner rejects disabled, unauthenticated, unsupported and oversized requests before forwarding',async()=>{
  let forwarded=0
  const send = async () => { forwarded++; throw Error('Unexpected network') }
  assert.equal((await scanGateway({...config,enabled:false},send)(request())).status,403)
  const gateway=scanGateway(config,send)
  assert.equal((await gateway(request(workerToken))).status,403)
  for(const size of [0,7,9,10485761])assert.equal((await gateway(request(token,size))).status,400)
  assert.equal((await gateway(request(token,8,'application/pdf'))).status,400)
  assert.equal((await scanGateway({...config,limitBytes:async()=>10485760,endpoint:'http://scanner.invalid'},send)(request())).status,422)
  assert.equal((await scanGateway({...config,limitBytes:async()=>7},send)(request())).status,422)
  assert.equal((await scanGateway({...config,limitBytes:async()=>{throw Error()}},send)(request())).status,503)
  assert.equal(forwarded,0)
})

Deno.test('provider failure, explicit denial and missing digest never issue a clean receipt',async()=>{
  assert.equal((await scanner(config,async()=>false)(request())).status,422)
  assert.equal((await scanner(config,async()=>{throw Error('offline')})(request())).status,503)
  for(const response of [Response.json({}),Response.json({clean:false}),new Response(null,{status:503})]){
    const result=await scanGateway(config,async()=>response)(request())
    assert.equal(result.status,422)
    assert.equal(result.body,null)
  }
})
