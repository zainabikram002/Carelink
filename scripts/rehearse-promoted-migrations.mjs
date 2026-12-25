// Combined local PostgreSQL rehearsal; no hosted configuration or credentials.
// Run from the repository root after npm ci and npm ci in the booking test folder.
import console from 'node:console'
import process from 'node:process'
import EmbeddedPostgres from '../src/areas/booking/backend/tests/node_modules/embedded-postgres/dist/index.js'
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { setTimeout } from 'node:timers'
import { randomUUID, createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { checkBookingRace } from '../supabase/tests/a_booking_race.mjs'
import { checkDoctorReportRace } from '../supabase/tests/a_report_race.mjs'
const port=await new Promise((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});})
const dir=await mkdtemp(join(tmpdir(),'carelink-phase37-combined-'))
const pg=new EmbeddedPostgres({databaseDir:join(dir,'cluster'),port,user:'postgres',password:randomUUID(),persistent:false,autoRehydrateSymlinks:true,postgresFlags:['-h','127.0.0.1','-k',''],onLog:()=>{},onError:console.error})
let client,started=false,inputs=0,passed=0,failed=0
const extras=[]
try {
 await pg.initialise();await pg.start();started=true;client=pg.getPgClient('postgres','127.0.0.1');await client.connect()
 console.log((await client.query('select version()')).rows[0].version)
 const query=async path=>client.query((await readFile(path,'utf8')).replace(/^\uFEFF/,''))
 const check=async path=>{try {await query(path);console.log('PASS',path);passed++}catch(e){console.error('FAIL',path,e.code,e.message,e.where??'');await client.query('rollback');failed++}}
 await query('supabase/tests/local_bootstrap.sql')
 await query('supabase/tests/local_job_stubs.sql')
 const manifest=(await readFile('docs/PHASE37A_MIGRATION_REHEARSAL.csv','utf8')).trim().split(/\r?\n/).slice(1).map(line=>line.slice(1,-1).split('","'))
 for(const row of manifest){
  const bytes=await readFile(row[4])
  if(createHash('sha256').update(bytes).digest('hex')!==row[5]) throw Error('digest mismatch '+row[4])
 }
 const promotion = (await readFile('docs/HOSTED_MIGRATION_PROMOTION.csv','utf8')).trim().split(/\r?\n/).slice(1).map(line=>line.slice(1,-1).split('\",\"'))
 if(promotion.length!==61)throw Error('Expected 61 source inputs in hosted promotion manifest, found '+promotion.length)
 for(const row of promotion){
  const bytes=await readFile(row[4])
  if(createHash('sha256').update(bytes).digest('hex')!==row[5])throw Error('Hosted source manifest digest mismatch '+row[4])
 }
 const deployed = (await readdir('supabase/migrations')).filter(name=>name.endsWith('.sql')).sort()
 const deployManifest = (await readFile('docs/HOSTED_DEPLOYABLE_MIGRATIONS.csv','utf8')).trim().split(/\r?\n/).slice(1).map(line=>line.slice(1,-1).split('\",\"'))
 if(deployed.length!==54||deployManifest.length!==deployed.length)throw Error(`Expected 54 deployable migration files and manifest rows, found ${deployed.length}/${deployManifest.length}`)
 for(const [index,name] of deployed.entries()){
  const bytes=await readFile('supabase/migrations/'+name)
  if(deployManifest[index][1]!==name||createHash('sha256').update(bytes).digest('hex')!==deployManifest[index][2])throw Error('Deployable manifest mismatch '+name)
 }
 for(const name of deployed){
  const doctorPolicyMigration='20261225100000_a_doctor_verification_consent_policy.sql'
  if(name===doctorPolicyMigration){
   const empty=(await client.query('select version from carelink_private.a_doctor_policy')).rows
   if(empty.length!==0)throw Error('Doctor policy publication empty-table case did not start empty')
  }
  await query('supabase/migrations/'+name);console.log('APPLIED DEPLOYABLE',name)
  if(name===doctorPolicyMigration){
   const policyVersion='demo-doctor-verification-v1'
   const policyDigest=createHash('sha256').update(await readFile('docs/review/doctor-consent/'+policyVersion+'.txt')).digest('hex')
   const readPolicies=()=>client.query("select version,is_current,encode(content_sha256,'hex') as content_sha256 from carelink_private.a_doctor_policy order by version")
   const assertPublished=async(preserveLegacy=false)=>{
    const rows=(await readPolicies()).rows
    const current=rows.filter(row=>row.is_current)
    const target=rows.find(row=>row.version===policyVersion)
    if(current.length!==1||current[0].version!==policyVersion||target?.content_sha256!==policyDigest)throw Error('Doctor consent publication digest or current-policy invariant failed')
    if(preserveLegacy){const legacy=rows.find(row=>row.version==='rehearsal-prior-doctor-policy-v1');if(!legacy||legacy.is_current)throw Error('Doctor consent rotation did not preserve the retired policy')}
   }
   await assertPublished()
   await query('supabase/migrations/'+name)
   await assertPublished()
   await client.query('update carelink_private.a_doctor_policy set is_current=false where version=$1',[policyVersion])
   await client.query("insert into carelink_private.a_doctor_policy(version,content_sha256,is_current) values($1,decode($2,'hex'),true)",['rehearsal-prior-doctor-policy-v1','a'.repeat(64)])
   await query('supabase/migrations/'+name)
   await assertPublished(true)
   console.log('PASS doctor policy publication: empty table, existing current policy, idempotent retry');passed++
  }
  if(name==='000_core.sql') await check('supabase/tests/000_core.sql')
  if(name==='20261223100000_b_ai_presentation_budget.sql') await check('supabase/tests/a_ai_intermediate_permissions.sql')
 }
 inputs=promotion.length; console.log(`APPLIED ${deployed.length} deployable files from ${inputs} source inputs; atomic report cutover is the checked-in composite migration`)
 await query('supabase/jobs/a_session_reaper.sql'); await query('supabase/jobs/a_session_reaper.sql')
 // The two pre-Phase-3.9 enrollment fixtures intentionally insert unconfirmed
 // requests and are run at their historical boundary by the source rehearsal.
 // The final deployment has a_doctor_stage_confirmation guards installed.
 for(const f of ['a_security.sql','20261219090500_b_patient_lab.sql','d_admin.sql','a_jobs.sql','a_booking_fixture.sql','20261223100000_b_ai_presentation_budget.sql','20261223100100_a_ai_budget_retention.sql']) await check('supabase/tests/'+f)
 // Phase 3.8 remains a separate reviewed, unapplied migration ledger.
 // Validate every source before executing any of the selected ordered inputs.
 const phase38=process.argv.includes('--phase38')
 if(process.argv.includes('--phase39')&&!phase38)throw Error('--phase39 requires --phase38 first')
 const phase38Rows=(await readFile('docs/PHASE38_MIGRATION_REHEARSAL.csv','utf8')).trim().split(/\r?\n/).slice(1).map(line=>line.slice(1,-1).split('","'))
 const expected=['20261222141000','20261222141100','20261222144000','20261222144100']
 if(phase38Rows.length!==expected.length)throw Error('Unexpected phase38 migration sequence')
 for(const [i,row] of phase38Rows.entries()){
   if(!row[2].startsWith(expected[i]+'_')||createHash('sha256').update(await readFile(row[4])).digest('hex')!==row[5])throw Error('Review phase38 migration order and digest for '+row[4])
 }
 const phase39Rows=(await readFile('docs/PHASE39_MIGRATION_REHEARSAL.csv','utf8')).trim().split(/\r?\n/).slice(1).map(line=>line.slice(1,-1).split('","'))
 const phase39Expected=['20261222150000','20261222150100','20261222150200','20261222151000','20261222153000','20261222154000','20261222155000','20261222155100','20261222155300','20261222155400','20261222155500','20261222155600','20261222155700','20261222156000','20261222156100','20261222156200']
 if(phase39Rows.length!==phase39Expected.length)throw Error('Unexpected phase39 migration sequence')
 for(const [i,row] of phase39Rows.entries()){
   if(!row[2].startsWith(phase39Expected[i]+'_')||createHash('sha256').update(await readFile(row[4])).digest('hex')!==row[5])throw Error('Review phase39 migration order and digest for '+row[4])
 }
 const phase38Checks=[
   ['--phase38-activity','a_patient_access_activity.sql'],
   ['--phase38-admin-evidence','a_admin_evidence_confirmation.sql'],
   ['--phase38-doctor','c_doctor_workspace.sql'],
   ['--phase38-clinical','c_appointment_clinical_actions.sql']
 ]
 for(const [i,row] of phase38Rows.entries()){
   const [flag,test]=phase38Checks[i]
   if(!process.argv.includes('--promoted-deployment')&&(phase38||process.argv.includes(flag))){
     await query(row[4]);inputs++;console.log('APPLIED',row[2]);await check('supabase/tests/'+test)
   }
 }
 if(process.argv.includes('--phase39')&&!process.argv.includes('--promoted-deployment')) for(const row of phase39Rows){
   await query(row[4]);inputs++;console.log('APPLIED',row[2])
 }
 if(process.argv.includes('--phase39')){
   await check('supabase/tests/b_minimal_enrollment_receipt.sql')
   for(const file of ['20261222151000_b_patient_enrollment_emergency_reads.sql','c_hospital_booking_updates.sql','review_phase39_hospital_delivery.sql']) await check('supabase/tests/'+file)
   for(const scenario of ['flag','hospital','laboratory','expired','stale','setting','policy']){
     console.log('ADMIN SCENARIO',scenario)
     await client.query("select set_config('carelink.test_case',$1,false)",[scenario])
     await check('supabase/tests/a_admin_confirmation.sql')
   }
   if(process.argv.includes('--phase39-d')){
     const fixture=await readFile('supabase/tests/d_admin_confirmation.sql','utf8')
     for(const scenario of ['flag','hospital','laboratory','expired','stale','bounds']){
       await client.query("select set_config('carelink.test_case',$1,false)",[scenario])
       try {
         await client.query(fixture)
         console.log('PASS D admin',scenario)
         passed++
       } catch(error) {
         console.error('FAIL D admin',scenario,error.code,error.message)
         await client.query('rollback')
         failed++
       }
     }
   }
   await check('supabase/tests/a_security.sql')
   await check('supabase/tests/a_emergency_identity.sql')
   await check('supabase/tests/a_doctor_continuation.sql')
   await check('supabase/tests/a_hospital_emergency_updates.sql')
   await check('supabase/tests/a_runtime_policy.sql')
   const { checkPolicyPublication } = await import('../supabase/tests/a_policy_publication.mjs')
   await checkPolicyPublication(client)
   console.log('PASS patient policy publication, readback, audit and adult context');passed++
   const { checkPatientRegistration } = await import('../supabase/tests/a_patient_registration.mjs')
   await checkPatientRegistration(client)
   console.log('PASS Edge to named registration SQL, rollback and retry');passed++
   // Diagnostic only: run B's emergency fixture independently, so
   // a registration failure cannot conceal a later clinical test failure.
   const bSource=await readFile('supabase/tests/20261222151000_b_patient_enrollment_emergency_reads.sql','utf8')
   const offset=bSource.indexOf('do $b_emergency_setup$')
   if(offset<0)throw Error('Missing reviewed B emergency fixture')
   try{await client.query('begin;\n'+bSource.slice(offset));console.log('PASS B emergency-only fixture');passed++}
   catch(e){console.error('FAIL B emergency-only fixture',e.code,e.message,e.where??'');await client.query('rollback');failed++}
 }
 console.log('RLS',(await client.query("select count(*)::int total,count(*) filter(where relrowsecurity)::int rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")).rows[0])
 const seed=execFileSync(process.execPath,['--experimental-strip-types','supabase/seed/prepare-a.mts','--local-sql'],{encoding:'utf8'})
 // Only execute if emitted SQL is explicitly local and synthetic.
 if (seed.includes('carelink_test.add_fictional_user')) {
   await client.query(seed);await client.query(seed);await check('supabase/tests/a_seed.sql')
   for(let i=0;i<2;i++){const c=pg.getPgClient('postgres','127.0.0.1');await c.connect();extras.push(c)}
   await checkBookingRace(client,...extras);console.log('PASS combined booking contention');passed++
   const {rows:[f]}=await client.query(`select a.id booking,a.patient_id, a.location_id,d.user_id doctor,p.user_id patient,u.email
      from public.appointments a join public.doctors d on d.id=a.doctor_id
      join public.patients p on p.id=a.patient_id join public.profiles u on u.id=d.user_id
      where a.status='booked' and u.email='samira@carelink.invalid' order by a.created_at desc limit 1`)
   if (!f) throw Error('No synthetic booking for attachment race')
   const sid=randomUUID(), record=randomUUID(), attachment=randomUUID()
   await client.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,f.doctor])
   const {rows:[login]}=await client.query("select public.a_finish_login((public.a_begin_login($1,'portal','doctor')->>'attempt')::uuid,$2,$3) as result",[f.email,f.doctor,sid])
   if(!login.result.ok) throw Error('Synthetic clinician login failed')
   await client.query("insert into public.b_medical_records(id,patient_id,record_type,record_source,event_date,title,author_user_id,visibility,review_status) values($1,$2,'lab','patient_uploaded',now(),'Synthetic race report',$3,'shared','unreviewed')",[record,f.patient_id,f.patient])
   await client.query("insert into public.b_record_attachments(id,storage_bucket,record_id,object_path,file_mime,file_bytes,file_sha256) values($1,'medical-files',$2,$3,'application/pdf',5,repeat('8',64))",[attachment,record,f.patient_id+'/fixture.pdf'])
   await client.query("update carelink_private.a_doctor_report_gate set enabled=true")
   try {
     await client.query("begin;set local role authenticated")
     await client.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:f.doctor,session_id:sid,role:'authenticated'})])
     await client.query("select public.switch_role_context('doctor','hospital',$1)",[f.location_id])
     const {rows:[grant]}=await client.query("select public.request_access($1,'appointment','Synthetic race',jsonb_build_object('type','hospital','id',$2::uuid)) as result",[f.booking,f.location_id])
     const {rows:[prepared]}=await client.query("select public.b_get_my_attachment_location($1,$2,$3) as result",[attachment,grant.result.id,f.location_id])
     await client.query('commit')
     await checkDoctorReportRace(client,...extras,prepared.result.ticket)
     console.log('PASS doctor ticket consumption and confirmation contention');passed++
   } finally {await client.query('rollback');await client.query('update carelink_private.a_doctor_report_gate set enabled=false')}
   console.log('Default-off gate preserved',(await client.query('select enabled from carelink_private.a_doctor_report_gate')).rows[0])
 } else { throw Error('Expected local synthetic seed SQL; no race tests executed') }
} catch(e){console.error('REHEARSAL STOPPED',e.code??'',e.message);failed++}
finally {console.log('COUNTS',JSON.stringify({inputs,passed,failed}));for(const c of extras)await c.end().catch(()=>{});if(client)await client.end().catch(()=>{});if(started&&pg.process?.pid){const child=pg.process;const closed=new Promise(resolve=>child.once('close',resolve));const killer=spawn('taskkill',['/pid',String(child.pid),'/f','/t'],{stdio:'ignore'});await new Promise(resolve=>killer.once('close',resolve));await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,10000))]);pg.process=undefined;}await rm(dir,{recursive:true,force:true}); if(failed)process.exitCode=1}

