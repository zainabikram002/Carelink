import { strict as assert } from 'node:assert'
import { MAX_EVIDENCE_BYTES, scanGateway, scanWithCloudmersive } from '../functions/a-evidence-scan/scan.ts'

const token = 'carelink-service-role-test-token-1234567890'
const apiKey = 'cloudmersive-test-key'
const config = {enabled:true, token, apiKey}
const png = new Uint8Array([137,80,78,71,13,10,26,10])
function request(secret = token, length = png.length, mime = 'image/png') {
  return new Request('https://edge.invalid',{ method:'POST', headers:{
    authorization:'Bearer '+secret,'content-type':mime,'content-length':String(length),
  },body:png })
}

Deno.test('scanner rejects disabled, wrong-token, unsupported-signature and oversized requests before provider call',async()=>{
  let forwarded=0
  const send = async () => { forwarded++; throw Error('Unexpected provider request') }
  assert.equal((await scanGateway({...config,enabled:false},send)(request())).status,403)
  const gateway=scanGateway(config,send)
  assert.equal((await gateway(request('wrong-token'))).status,403)
  assert.equal((await gateway(request(token,MAX_EVIDENCE_BYTES+1))).status,400)
  assert.equal((await gateway(request(token,png.length,'application/pdf'))).status,400)
  assert.equal((await gateway(request(token,png.length,'application/octet-stream'))).status,400)
  assert.equal(forwarded,0)
})

Deno.test('Cloudmersive receives multipart inputFile and Apikey; only CleanResult true is clean',async()=>{
  let calls=0
  const accepted=await scanWithCloudmersive({bytes:png.buffer,mime:'image/png',sha256:'digest'},apiKey,async(input,init)=>{
    calls++
    assert.equal(input,'https://api.cloudmersive.com/virus/scan/file')
    assert.equal(init?.method,'POST')
    assert.equal(new Headers(init?.headers).get('apikey'),apiKey)
    assert.ok(init?.body instanceof FormData)
    const sentFile=(init.body as FormData).get('inputFile')
    assert.equal(sentFile instanceof File,true)
    assert.equal((sentFile as File).name,'evidence.png')
    assert.ok(init?.signal)
    return Response.json({CleanResult:true,FoundViruses:[]})
  })
  assert.equal(accepted,true)
  assert.equal(calls,1)
  assert.equal(await scanWithCloudmersive({bytes:png.buffer,mime:'image/png',sha256:'digest'},apiKey,
    async()=>Response.json({CleanResult:false,FoundViruses:[{VirusName:'EICAR-Test'}]})),false)
})

Deno.test('provider errors, wrong API key, timeout and unexpected JSON fail closed',async()=>{
  const file={bytes:png.buffer,mime:'image/png',sha256:'digest'}
  for(const send of [
    async()=>new Response('unauthorized',{status:401}),
    async()=>new Response('rate limited',{status:429}),
    async()=>Response.json({}),
    async()=>Response.json({CleanResult:'true'}),
    async()=>{throw new DOMException('timeout','TimeoutError')},
  ]) await assert.rejects(scanWithCloudmersive(file,apiKey,send))

  const gateway=scanGateway(config,async()=>new Response('invalid key',{status:401}))
  assert.equal((await gateway(request())).status,503)
  const malformed=scanGateway(config,async()=>Response.json({unexpected:true}))
  assert.equal((await malformed(request())).status,503)
})

Deno.test('clean scan returns exact local SHA-256; detection does not return a clean receipt',async()=>{
  const clean=scanGateway(config,async()=>Response.json({CleanResult:true}))
  const receipt=await clean(request())
  assert.equal(receipt.status,200)
  const result=await receipt.json()
  assert.equal(result.clean,true)
  assert.equal(result.sha256,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',png)),b=>b.toString(16).padStart(2,'0')).join(''))
  const detected=scanGateway(config,async()=>Response.json({CleanResult:false}))
  assert.equal((await detected(request())).status,422)
})
