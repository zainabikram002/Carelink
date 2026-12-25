// deno test --no-lock --node-modules-dir=none supabase/tests/a_phase39r_edge.ts
import { strict as assert } from 'node:assert'
import { loginGuard } from '../functions/a-login-guard/login.ts'
import { patientEnrollment, registrationArguments } from '../functions/a-patient-enrollment/enroll.ts'
import { doctorEnrollmentContext } from '../functions/a-doctor-enrollment-context/context.ts'
import { stageEnrollment } from '../functions/a-doctor-enrollment/stage.ts'
import { completeEnrollment } from '../functions/a-doctor-enrollment/complete.ts'
import { emergencyOpen } from '../functions/a-emergency-open/open.ts'
import { cleanupEvidence } from '../functions/a-doctor-evidence-cleanup/cleanup.ts'

const portal='https://portal.invalid', admin='https://admin.invalid', url='https://db.invalid'
const config={url,portal,admin,publicKey:'fixture',serviceKey:'fixture-service',enabled:true,
  consentRevision:'v7',emailOnlyEnabled:true,common:new Set<string>()}
const id=crypto.randomUUID(), login=crypto.randomUUID(), fresh=crypto.randomUUID()
const token=(session_id:string)=>'h.'+btoa(JSON.stringify({session_id}))+'.sig'
const user={id,email:'doctor@carelink.invalid',phone:'+923000000042',
  email_confirmed_at:'2026-12-22',phone_confirmed_at:'2026-12-22'}
function post(body:unknown,origin=portal,bearer=token(login)){
  return new Request(url,{method:'POST',headers:{origin,authorization:'Bearer '+bearer,
    'content-type':'application/json','idempotency-key':id},body:JSON.stringify(body)})
}

Deno.test('Main Admin confirmation binds two logins and rejects a substituted receipt',async()=>{
  for(const operationId of [id,crypto.randomUUID()]){
    const replies=[{active:{role:'main_admin'}},{attempt:id},
      {access_token:token(fresh),refresh_token:'fixture',user},{ok:true},
      {ok:true,operationId,result:{resolved:true}},{}]
    const calls:RequestInit[]=[]
    const guard=loginGuard(config,async(_,init)=>{calls.push(init!);return Response.json(replies.shift())})
    const result=await (await guard(post({site:'admin',role:'main_admin',email:user.email,
      password:'fictional-password',confirmAdminOperation:id},admin))).json()
    assert.deepEqual(JSON.parse(String(calls[4].body)),{current_login:login,fresh_login:fresh,operation_id:id})
    assert.equal(result.confirmed===true,operationId===id)
    assert.equal(calls.length,6)
  }
})

Deno.test('patient service requires enabled gate and seven server arguments',async()=>{
  const input={fullName:'Example Patient',dateOfBirth:'1990-01-01',gender:'Female',identityType:'cnic',
    identityNumber:'12345-1234567-1',phone:user.phone,address:'Example address',
    emergencyContact:{name:'Example Contact',relation:'Sibling',phone:user.phone},
    consents:{terms:true,privacy:true,emergency:true},
    consentVersions:{terms:'1',privacy:'3',emergency:'2'}}
  for(const enabled of [false,true]){
    let called=false
    const handler=patientEnrollment({controlledEnabled:enabled,publicEnabled:false,
      allowedUserIds:new Set([user.id]),portal,hmacKey:'fixture'},{
      authenticate:async()=>user,checkRate:async()=>true,
      policyVersions:async()=>({terms:'1',emergency:'2',privacy:'3'}),
      register:async input=>{
        called=true
        const args=registrationArguments(input)
        assert.equal(Object.keys(args).length,7)
        assert.equal(args.p_request_fingerprint.length,66)
        assert.equal(args.p_registration.gender,'female')
        assert.equal('identityNumber' in args.p_registration,false)
        assert.equal('consents' in args.p_registration,false)
        assert.equal(Object.keys(args.p_registration).length,8)
        return {patientId:id,carelinkId:'CL-TEST-AAAA'}
      },
    })
    const preflight=await handler(new Request(portal,{method:'OPTIONS',headers:{origin:portal}}))
    assert.equal(preflight.status,enabled?204:403)
    if(enabled) for(const header of ['apikey','x-client-info','idempotency-key','authorization'])
      assert.ok(preflight.headers.get('Access-Control-Allow-Headers')?.includes(header))
    assert.equal((await handler(post(input))).status,enabled?201:403)
    assert.equal(called,enabled)
  }
})

Deno.test('public patient enrollment accepts any confirmed Auth identity and requires confirmed phone',async()=>{
  const publicUser={...user,id:crypto.randomUUID(),email:'patient@carelink.invalid'}
  const input={fullName:'Example Patient',dateOfBirth:'1990-01-01',gender:'Female',identityType:'cnic',
    identityNumber:'12345-1234567-1',phone:'+923000000042',address:'Example address',
    emergencyContact:{name:'Example Contact',relation:'Sibling',phone:'+923000000043'},
    consents:{terms:true,privacy:true,emergency:true},consentVersions:{terms:'1',privacy:'3',emergency:'2'}}
  let registered=false
  const handler=patientEnrollment({controlledEnabled:false,publicEnabled:true,
    allowedUserIds:new Set(),portal,hmacKey:'fixture'},{
    authenticate:async()=>publicUser,checkRate:async()=>true,
    policyVersions:async()=>({terms:'1',emergency:'2',privacy:'3'}),
    register:async()=>{registered=true;return {patientId:id,carelinkId:'CL-TEST-AAAA'}},
  })
  assert.equal((await handler(post(input))).status,201)
  assert.equal(registered,true)
  const unconfirmed={...publicUser,phone_confirmed_at:null}
  const denied=patientEnrollment({controlledEnabled:false,publicEnabled:true,
    allowedUserIds:new Set(),portal,hmacKey:'fixture'},{
    authenticate:async()=>unconfirmed,checkRate:async()=>true,
    policyVersions:async()=>({terms:'1',emergency:'2',privacy:'3'}),
    register:async()=>{throw Error('must not reach registration')},
  })
  assert.equal((await denied(post(input))).status,403)
  assert.equal(unconfirmed.phone_confirmed_at,null)
})

Deno.test('confirmed doctor context, preflight and same-session completion',async()=>{
  const handler=doctorEnrollmentContext({...config,consentVersion:'v7',emailOnlyEnabled:true},{
    authenticate:async()=>({user,sessionId:login}),
    listHospitals:async(owner,sid)=>owner===id && sid===login ? [] : null,
  })
  const context=await handler(new Request(url,{headers:{origin:portal,authorization:'Bearer '+token(login)}}))
  assert.equal((await context.json()).consentVersion,'v7')
  const preflight=await stageEnrollment(config)(new Request(url,{method:'OPTIONS',headers:{origin:portal}}))
  assert.equal(preflight.status,204)
  const complete=completeEnrollment(config,async (path,init)=>{
    if(String(path).endsWith('/user'))return Response.json(user)
    assert.equal(JSON.parse(String(init?.body)).p_login,login)
    return Response.json({licenceStatus:'pending',affiliationStatus:'not_requested'})
  })
  const result=await complete(post({enrollmentId:id,qualification:'Test',specialty:'Test',yearsExperience:3,
    verificationConsent:true,workplace:'independent'}))
  assert.equal(result.status,200)
  assert.equal((await result.json()).licenceStatus,'pending')
})

Deno.test('cleanup retries a failed Storage delete without acknowledging it',async()=>{
  for(const ok of [true,false]){
    const paths=['pdf','pdf','jpg'].map(ext=>id+'/'+crypto.randomUUID()+'.'+ext)
    let ack=false
    const clean=cleanupEvidence(config,async(_,init)=>{
      const payload=JSON.parse(String(init?.body))
      if(init?.method==='DELETE'){
        assert.deepEqual(payload.prefixes,paths)
        return new Response(null,{status:ok?200:503})
      }
      if(payload.p_deleted===id)ack=true
      return Response.json(ack?[]:[{id,paths}])
    })
    assert.equal((await clean(post({}))).status,403)
    assert.equal((await clean(post({},portal,config.serviceKey))).status,ok?200:503)
    assert.equal(ack,ok)
  }
})

Deno.test('emergency open forwards only the caller bearer and returns identity denial',async()=>{
  const handler=emergencyOpen(url,'public',portal,async(_,init)=>{
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer '+token(login))
    return Response.json({message:'IDENTITY_MISMATCH'},{status:400})
  })
  assert.equal((await handler(post({},admin))).status,403)
  assert.deepEqual(await (await handler(post({patientRef:id}))).json(),{code:'IDENTITY_MISMATCH'})
})
