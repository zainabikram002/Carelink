// Local, synthetic content only. Replace transport, never the antivirus.
import { stageEnrollment } from '../../supabase/functions/a-doctor-enrollment/stage.ts'
import { strict as assert } from 'node:assert'
import { scanner, scanGateway } from '../../supabase/functions/a-evidence-scan/scan.ts'
import { scanWithDefender } from './defender.ts'

Deno.test('a real Windows provider scans the same bytes received by the Edge gateway',async()=>{
  const token=crypto.randomUUID(),workerToken=crypto.randomUUID()
  const worker=scanner({enabled:true,token:workerToken},scanWithDefender)
  let scanned=0, maximum=10485760
  const gateway=scanGateway({enabled:true,token,workerToken,limitBytes:async()=>maximum,endpoint:'https://scanner.invalid/'},
    async (url,options)=>{
      assert.equal(new Headers(options?.headers).get('authorization'),'Bearer '+workerToken)
      const request=new Request(url,options)
      request.headers.set('content-length',String((options?.body as ArrayBuffer).byteLength))
      const response=await worker(request)
      assert.equal(response.status,200)
      scanned++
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

  // Exercise the actual multipart handler with synthetic Auth and Storage.
  // A reduced cap must stop staging before any upload.
  const user={id:crypto.randomUUID(),email:'demo@example.invalid',email_confirmed_at:'confirmed',
    phone:'+923000000042',phone_confirmed_at:'confirmed'}
  const portal='https://portal.invalid',url='https://edge.invalid'
  const body=new FormData()
  for(const [key,value] of Object.entries({professionalNumber:'PMDC/1234',professionalName:'Dr Example',
    phone:user.phone,qualification:'MBBS',specialty:'General',yearsExperience:'4',expectedLoginId:user.id,
    consentVersion:'fixture',verificationConsent:'true',workplace:'independent',hospitalId:'',department:''}))
    body.set(key,value)
  for(const field of ['photo','licence','degree']) body.set(field,new File([bytes],field+'.png',{type:'image/png'}))
  const request=()=>new Request(url,{method:'POST',body,headers:{origin:portal,
    authorization:'Bearer header.'+btoa(JSON.stringify({session_id:user.id}))+'.sig'}})
  let uploads=0
  maximum=1048576
  body.set('licence',new File([bytes,new Uint8Array(maximum)],'licence.png',{type:'image/png'}))
  const stage=stageEnrollment({url,portal,enabled:true,publicKey:'test',serviceKey:token,consentRevision:'fixture'},
    async (input,init)=>{
      const path=String(input)
      if(path.endsWith('/auth/v1/user'))return Response.json(user)
      if(path.endsWith('/a_reserve_doctor_evidence'))return Response.json(true)
      if(path.endsWith('/a-evidence-scan')){
        const req=new Request(input,init)
        req.headers.set('content-length',String((init?.body as ArrayBuffer).byteLength))
        return gateway(req)
      }
      if(path.includes('/storage/v1/object/')){
        assert.equal(scanned,4)
        assert.deepEqual(new Uint8Array(init?.body as ArrayBuffer),bytes)
        uploads++
        return Response.json({})
      }
      if(path.endsWith('/a_stage_doctor_enrollment'))return Response.json(crypto.randomUUID())
      throw Error('Unexpected operation')
    })
  assert.equal((await stage(request())).status,503)
  assert.equal(uploads,0)
  assert.equal(scanned,1)
  maximum=10485760
  body.set('licence',new File([bytes],'licence.png',{type:'image/png'}))
  assert.equal((await stage(request())).status,201)
  assert.equal(uploads,3)
})
