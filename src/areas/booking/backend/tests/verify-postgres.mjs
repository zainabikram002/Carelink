import console from "node:console";
import process from "node:process";
import { URL } from "node:url";
// Integration suite: NEW disposable loopback PostgreSQL cluster, no Supabase credentials.
import EmbeddedPostgres from 'embedded-postgres';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:net';

const port=await new Promise((resolve,reject)=>{
 const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
});
const root=await mkdtemp(join(tmpdir(),'carelink-c-sql-'));
const server=new EmbeddedPostgres({databaseDir:join(root,'db'),port,user:'postgres',password:randomUUID(),
 persistent:false,autoRehydrateSymlinks:true,postgresFlags:['-h','127.0.0.1','-k',''],onLog:()=>{},onError:console.error});
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p1=uid(1),p2=uid(2),doc=uid(3),otherDoc=uid(4),hospital=uid(5),clinic=uid(6),otherHospital=uid(7);
const patient=id=>({role:'patient',active:true,patientId:id,userId:id});
const doctor=(locationId=hospital,doctorId=doc)=>({role:'doctor',active:true,doctorId,locationId,workplaceId:locationId,userId:doctorId,patientId:p1,sessionId:uid(8)});
const admin=(hospitalId=hospital)=>({role:'hospital_admin',active:true,hospitalId});
const provider=(doctorId,locationId,kind,approved=true)=>({doctorId,name:'Demo Doctor',specialty:'General',approved,active:true,location:{id:locationId,kind,name:'Demo location'}});
let owner,started=false,passed=0;
const clients=new Set();
const check=async(name,fn)=>{await fn();console.log('PASS '+name);passed++;};
async function connect(role,actor,fail=false) {
 const c=server.getPgClient('carelink_c_test','127.0.0.1');await c.connect();clients.add(c);
 if(role)await c.query('SET ROLE '+role);
 await c.query("select set_config('c_test.actor',$1,false),set_config('c_test.fail_event',$2,false)",[JSON.stringify(actor??null),fail==='booked'?'booked':fail?'yes':'no']);
 return c;
}
async function close(c){clients.delete(c);await c.end();}
async function rpc(actor,name,args=[],role='authenticated',fail=false){
 const c=await connect(role,actor,fail);
 try {return (await c.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as value',args)).rows[0].value;}
 finally {await close(c);}
}
const denies=(fn,expected)=>assert.rejects(fn,e=>expected instanceof RegExp?expected.test(e.message):e.message===expected);
const times=(hour,duration=30)=>{let start=new Date(Date.now()+hour*3600000);return {startsAt:start.toISOString(),endsAt:new Date(+start+duration*60000).toISOString()};};
const payload=(hour,locationId=hospital,doctorId=doc,duration=30)=>({id:randomUUID(),doctorId,locationId,...times(hour,duration)});
const add=async(hour)=>rpc(admin(),'manage_hospital_slots',['create',payload(hour)]);
const book=(p,slot,extra)=>rpc(patient(p),'book_appointment',[slot,p,'Demo visit','Fictional purpose'], 'authenticated',extra);
const count=async(sql,params=[])=>Number((await owner.query(sql,params)).rows[0].count);
try {
 await server.initialise();await server.start();started=true;
 const bootstrap=server.getPgClient('postgres','127.0.0.1');await bootstrap.connect();
 try {await bootstrap.query('CREATE DATABASE carelink_c_test');}finally {await bootstrap.end();}
 owner=await connect(null,null);
 console.log((await owner.query('select version()')).rows[0].version);
 const sql=async path=>owner.query(await readFile(new URL(path,import.meta.url),'utf8'));
 await check('booking migration fails closed without bridges',async()=>{await denies(()=>sql('../c_appointments.sql'),/approved identity/);await owner.query('rollback');});
 await check('patient read migration fails closed without bridges',async()=>{await denies(()=>sql('../../../doctor/backend/c_patient_read.sql'),/Approved A\/B patient read bridges required/);await owner.query('rollback');});
 await sql('./fixture.sql');
 await check('all six real SQL migrations apply',async()=>{await sql('../c_appointments.sql');await sql('../c_reschedule.sql');await sql('../../../doctor/backend/c_doctor_registration.sql');await sql('../../../doctor/backend/c_clinical.sql');await sql('../../../doctor/backend/c_demo_safety_p1.sql');await sql('../../../doctor/backend/c_patient_read.sql');});
 for(const p of [provider(doc,hospital,'hospital'),provider(doc,clinic,'clinic'),provider(otherDoc,otherHospital,'hospital',false)])await owner.query('insert into c_test.providers values($1)',[p]);
 await check('anon and authenticated cannot read/write tables or call helpers',async()=>{
  for(const role of ['anon','authenticated']){const c=await connect(role,patient(p1));try{
   for(const q of ['select * from public.appointments','insert into public.appointment_slots default values','update public.appointments set status=\'completed\'','delete from public.appointments','select * from public.prescriptions','select * from public.doctor_profiles','select public.c_booking_context()','select public.c_actor()'])await denies(()=>c.query(q),/permission denied/);
  }finally{await close(c);}}
  await denies(()=>rpc(patient(p1),'search_providers',[{}],'anon'),/permission denied/);
 });
 await check('only active patient may search, pending provider excluded',async()=>{
  const r=await rpc(patient(p1),'search_providers',[{}]);assert.equal(r.length,2);assert(r.every(x=>x.doctorId===doc));
  await denies(()=>rpc(doctor(),'search_providers',[{}]),'FORBIDDEN');
  await denies(()=>rpc({...patient(p1),active:false},'search_providers',[{}]),'FORBIDDEN');
 });
 await check('hospital admin manages own hospital, doctor manages own clinic only',async()=>{
  await denies(()=>rpc(doctor(),'upsert_availability',[payload(48)]),'FORBIDDEN');
  await denies(()=>rpc(admin(otherHospital),'manage_hospital_slots',['create',payload(48)]),'FORBIDDEN');
  await rpc(doctor(clinic),'upsert_availability',[payload(51,clinic)]);
  await denies(()=>rpc(admin(),'manage_hospital_slots',['create',payload(51)]),'VALIDATION_FAILED');
 });
 let booked;
 await check('same slot race: separate connections, one booking only',async()=>{
  const slot=await add(53);
  const results=await Promise.allSettled([book(p1,slot.id),book(p2,slot.id)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.message,'SLOT_TAKEN');
  booked=results.find(r=>r.status==='fulfilled').value;
  assert.equal(await count("select count(*) from public.appointments where slot_id=$1 and status<>'cancelled'",[slot.id]),1);
 });
 await check('patient cannot impersonate another patient; unscoped doctor cannot see appointment',async()=>{
  const slot=await add(55);
  await denies(()=>rpc(patient(p1),'book_appointment',[slot.id,p2,'demo','demo']),'FORBIDDEN');
  assert.deepEqual(await rpc(doctor(clinic),'list_appointments'),[]);
  assert.deepEqual(await rpc(admin(otherHospital),'list_appointments'),[]);
 });
 await check('admin appointment projection masks patient information',async()=>{
  const r=(await rpc(admin(),'list_appointments')).find(x=>x.id===booked.id);
  assert.equal(r.patientId,'Masked');assert.equal(r.purpose,'');assert.equal(r.visitType,'');assert(!('cancellationReason' in r));
  await denies(()=>rpc(admin(),'manage_hospital_slots',['delete',{id:booked.slotId,doctorId:doc,locationId:hospital}]),'INVALID_TRANSITION');
 });
 await check('trusted appointment access window is exact and not callable by client roles',async()=>{
  const times=(await owner.query('select starts_at from public.appointment_slots where id=$1',[booked.slotId])).rows[0];
  const start=+new Date(times.starts_at),day=24*3600000;
  const lookup=async(at,p=booked.patientId,d=doc,l=hospital)=>(await owner.query('select public.c_appointment_access_window($1,$2,$3,$4,$5) as value',[booked.id,p,d,l,new Date(at).toISOString()])).rows[0].value;
  assert.equal(await lookup(start-day-1),null);
  assert.equal(+new Date((await lookup(start-day)).opensAt),start-day);
  assert.equal(+new Date((await lookup(start+day-1)).closesAt),start+day);
  assert.equal(await lookup(start+day),null);
  assert.equal(await lookup(start,uid(50)),null);
  assert.equal(await lookup(start,booked.patientId,otherDoc),null);
  assert.equal(await lookup(start,booked.patientId,doc,clinic),null);
  await denies(()=>rpc(doctor(),'c_appointment_access_window',[booked.id,booked.patientId,doc,hospital,new Date(start).toISOString()]),/permission denied/);
 });
 await check('event failure rolls back cancellation and linked closure; successful cancel releases slot',async()=>{
  await owner.query('insert into c_test.sessions values($1,true)',[booked.id]);
  const a=patient(booked.patientId);
  await denies(()=>rpc(a,'cancel_appointment',[booked.id,'Demo cancellation'],'authenticated',true),'TEST_EVENT_FAILURE');
  assert.equal(await count("select count(*) from public.appointments where id=$1 and status='booked'",[booked.id]),1);
  assert.equal(await count('select count(*) from c_test.sessions where appointment_id=$1 and active',[booked.id]),1);
  const response=await rpc(a,'cancel_appointment',[booked.id,'Demo cancellation']);assert.equal(response.status,'cancelled');
  assert.equal(await count('select count(*) from c_test.sessions where appointment_id=$1 and active',[booked.id]),0);
  assert.equal((await owner.query('select public.c_appointment_access_window(a.id,a.patient_id,a.doctor_id,a.location_id,s.starts_at) as value from public.appointments a join public.appointment_slots s on s.id=a.slot_id where a.id=$1',[booked.id])).rows[0].value,null);
  assert((await rpc(a,'list_appointment_slots',[doc,hospital])).some(x=>x.id===booked.slotId));
 });
 await check('doctor cancellation notifies only the booked patient; transaction rolls back notification on failure',async()=>{
  const slot=await add(1.75),r=await book(p1,slot.id);
  await owner.query('insert into c_test.sessions values($1,true)',[r.id]);
  await denies(()=>rpc(doctor(clinic),'cancel_appointment',[r.id,'Wrong workplace']),'FORBIDDEN');
  await denies(()=>rpc(doctor(),'cancel_appointment',[r.id,'Doctor unavailable'],'authenticated',true),'TEST_EVENT_FAILURE');
  assert.equal(await count('select count(*) from c_test.notifications where appointment_id=$1',[r.id]),0);
  assert.equal(await count('select count(*) from c_test.sessions where appointment_id=$1 and active',[r.id]),1);
  assert.equal((await rpc(doctor(),'cancel_appointment',[r.id,'Doctor unavailable'])).status,'cancelled');
  assert.equal(await count("select count(*) from c_test.notifications where appointment_id=$1 and patient_id=$2 and kind='appointment.cancelled'",[r.id,p1]),1);
  assert.equal(await count('select count(*) from c_test.notifications where appointment_id=$1 and patient_id<>$2',[r.id,p1]),0);
  assert.equal((await rpc(patient(p1),'list_appointments')).find(a=>a.id===r.id).status,'cancelled');
  assert.equal(await count('select count(*) from c_test.sessions where appointment_id=$1 and active',[r.id]),0);
  await denies(()=>rpc(doctor(),'cancel_appointment',[r.id,'Duplicate']),'INVALID_TRANSITION');
  assert.equal(await count('select count(*) from c_test.notifications where appointment_id=$1',[r.id]),1);
 });
 await check('two-hour patient cancellation guard, doctor-only outcomes and linked closure',async()=>{
  const slot=await add(1);
  const r=await book(p1,slot.id);
  await owner.query('insert into c_test.sessions values($1,true)',[r.id]);
  await denies(()=>rpc(patient(p1),'cancel_appointment',[r.id,'Too close']),'VALIDATION_FAILED');
  await denies(()=>rpc(patient(p1),'set_appointment_outcome',[r.id,'completed']),'FORBIDDEN');
  await denies(()=>rpc(doctor(clinic),'set_appointment_outcome',[r.id,'completed']),'FORBIDDEN');
  assert.equal((await rpc(doctor(),'set_appointment_outcome',[r.id,'completed'])).status,'completed');
  assert.equal(await count('select count(*) from c_test.sessions where appointment_id=$1 and active',[r.id]),0);
 });
 await check('four concurrent distinct slots: cap of three future bookings',async()=>{
  const slots=[];for(let n=0;n<4;n++)slots.push(await add(60+n));
  const results=await Promise.allSettled(slots.map(s=>book(p2,s.id)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,3);
  assert.equal(results.find(r=>r.status==='rejected').reason.message,'VALIDATION_FAILED');
 });
 await check('clinic can withdraw an unbooked time, but cannot remove an active booking',async()=>{
  const slot=await rpc(doctor(clinic),'upsert_availability',[payload(78,clinic)]);
  const r=await book(p1,slot.id);
  await denies(()=>rpc(doctor(clinic),'upsert_availability',[{...slot,op:'delete'}]),'INVALID_TRANSITION');
  await rpc(patient(p1),'cancel_appointment',[r.id,'Fictional cancellation']);
  await rpc(doctor(clinic),'upsert_availability',[{...slot,op:'delete'}]);
  assert(!(await rpc(patient(p1),'list_appointment_slots',[doc,clinic])).some(x=>x.id===slot.id));
  assert.equal(await count('select count(*) from public.appointments where id=$1',[r.id]),1);
  await denies(()=>rpc(doctor(),'upsert_availability',[{...slot,op:'delete'}]),'FORBIDDEN');
 });
 // Use independent long-lived connections so connection setup cannot mask contention.
 const hospitalWrite=(client,op,slot)=>client.query('select public.manage_hospital_slots($1,$2)',[op,slot]);
 const clinicWrite=(client,slot)=>client.query('select public.upsert_availability($1)',[slot]);
 async function expectOneSlot(writes){
  const results=await Promise.allSettled(writes);
  const errors=results.filter(r=>r.status==='rejected').map(r=>[r.reason.code,r.reason.message]);
  assert.deepEqual(errors,[['P0001','VALIDATION_FAILED']]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 }
 await check('500 hospital/clinic create races: one write and one validation error per overlap',async()=>{
  const h=await connect('authenticated',admin()),c=await connect('authenticated',doctor(clinic));
  const ids=[];
  try{
   for(let i=0;i<500;i++){
    const a=payload(500+i),b={...a,id:randomUUID(),locationId:clinic};
    // Alternate identical times with partial overlaps.
    if(i%2)Object.assign(b,times(500+i+0.25));
    ids.push(a.id,b.id);
    await expectOneSlot([hospitalWrite(h,'create',a),clinicWrite(c,b)]);
   }
   assert.equal(await count('select count(*) from public.appointment_slots where id=any($1::uuid[]) and removed_at is null',[ids]),500);
   assert.equal(await count("select count(*) from c_test.events where payload->>'slotId'=any($1::text[])",[ids]),500);
  }finally{await close(h);await close(c);}
 });
 await check('overlapping edits across locations keep the losing slot unchanged',async()=>{
  const a=payload(1100),b=payload(1101,clinic),target=times(1102);
  await rpc(admin(),'manage_hospital_slots',['create',a]);
  await rpc(doctor(clinic),'upsert_availability',[b]);
  await expectOneSlot([rpc(admin(),'manage_hospital_slots',['edit',{...a,...target}]),
   rpc(doctor(clinic),'upsert_availability',[{...b,...target}])]);
  const rows=(await owner.query('select id,starts_at from public.appointment_slots where id=any($1::uuid[])',[[a.id,b.id]])).rows;
  assert.equal(rows.filter(r=>r.starts_at.toISOString()===target.startsAt).length,1);
  assert.equal(rows.filter(r=>r.starts_at.toISOString()===(r.id===a.id?a:b).startsAt).length,1);
 });
 await check('pending deletion blocks only the same doctor, even across workplaces',async()=>{
  const a=payload(1200),b={...a,id:randomUUID(),locationId:clinic},independent=uid(9001);
  await owner.query('insert into c_test.providers values($1)',[provider(independent,hospital,'hospital')]);
  const h=await connect('authenticated',admin()),c=await connect('authenticated',doctor(clinic));
  const other=await connect('authenticated',admin());
  const editor=await connect('authenticated',admin());
  try{
   await hospitalWrite(h,'create',a);
   await h.query('begin');
   await hospitalWrite(h,'delete',a);
   await other.query("set lock_timeout='2s'");
   await hospitalWrite(other,'create',{...a,doctorId:independent,id:randomUUID()});
   // A non-overlapping clinic write must wait too: the exclusion index alone cannot ensure this.
   const waiting=Promise.allSettled([
    clinicWrite(c,payload(1201,clinic)),
    hospitalWrite(editor,'edit',{...a,...times(1202)})
   ]);
   let blocked=false;
   for(let i=0;i<100&&!blocked;i++){
    const {rows}=await owner.query(
     "select count(*) from pg_locks where pid=any($1::int[]) and locktype='advisory' and not granted",
     [[c.processID,editor.processID]]);
    blocked=Number(rows[0].count)===2;
    if(!blocked)await owner.query('select pg_sleep(0.01)');
   }
   assert.ok(blocked,'clinic writer did not wait for the doctor schedule lock');
   await h.query('commit');
   const [created,edited]=await waiting;
   assert.equal(created.status,'fulfilled');
   assert.equal(edited.status,'rejected');
   assert.equal(edited.reason.message,'FORBIDDEN');
   await clinicWrite(c,b);
   assert.equal(await count('select count(*) from public.appointment_slots where id=$1 and removed_at is not null',[a.id]),1);
  }finally{
   await h.query('rollback');
   await close(h);await close(c);await close(other);await close(editor);
   await owner.query("delete from c_test.providers where data->>'doctorId'=$1",[independent]);
  }
 });
 await check('rescheduling contention across separate connections preserves loser and releases winner old slot',async()=>{
  const a=await add(91),b=await add(92),target=await add(93);
  const x=await book(uid(21),a.id),y=await book(uid(22),b.id);
  const results=await Promise.allSettled([rpc(patient(x.patientId),'reschedule_appointment',[x.id,target.id]),rpc(patient(y.patientId),'reschedule_appointment',[y.id,target.id])]);
  const success=results.find(r=>r.status==='fulfilled').value;
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.message,'SLOT_TAKEN');
  const winner=success.patientId===x.patientId?x:y,loser=winner.id===x.id?y:x;
  assert.equal(await count("select count(*) from public.appointments where id=$1 and status='booked'",[loser.id]),1);
  assert.equal(await count("select count(*) from public.appointments where id=$1 and status='cancelled' and cancellation_reason='Rescheduled'",[winner.id]),1);
  assert.equal(await count("select count(*) from public.appointments where id=$1 and rescheduled_from_id=$2",[success.id,winner.id]),1);
  assert((await rpc(patient(winner.patientId),'list_appointment_slots',[doc,hospital])).some(s=>s.id===winner.slotId));
 });
 await check('second event failure rolls back old cancellation, new booking, notification and session closure',async()=>{
  const a=await add(94),b=await add(95),r=await book(uid(23),a.id);
  await owner.query('insert into c_test.sessions values($1,true)',[r.id]);
  await denies(()=>rpc(patient(r.patientId),'reschedule_appointment',[r.id,b.id],'authenticated','booked'),'TEST_EVENT_FAILURE');
  assert.equal(await count("select count(*) from public.appointments where id=$1 and status='booked'",[r.id]),1);
  assert.equal(await count("select count(*) from public.appointments where rescheduled_from_id=$1",[r.id]),0);
  assert.equal(await count("select count(*) from c_test.sessions where appointment_id=$1 and active",[r.id]),1);
  assert.equal(await count("select count(*) from c_test.notifications where appointment_id=$1",[r.id]),0);
  const next=await rpc(doctor(),'reschedule_appointment',[r.id,b.id]);
  assert.equal(next.status,'booked');assert.equal(next.slotId,b.id);
  assert.equal(await count("select count(*) from c_test.sessions where appointment_id=$1 and active",[r.id]),0);
  assert.equal(await count("select count(*) from c_test.notifications where appointment_id=$1 and patient_id=$2",[r.id,r.patientId]),1);
 });
 await check('reschedule guards identity, same location, removed slot, cutoff, history and admin mask',async()=>{
  const a=await add(0.25),b=await add(96),removed=await add(97),r=await book(uid(24),a.id);
  const clinicSlot=await rpc(doctor(clinic),'upsert_availability',[payload(98,clinic)]);
  await rpc(admin(),'manage_hospital_slots',['delete',removed]);
  await denies(()=>rpc(patient(uid(25)),'reschedule_appointment',[r.id,b.id]),'FORBIDDEN');
  await denies(()=>rpc(patient(r.patientId),'reschedule_appointment',[r.id,b.id],'anon'),/permission denied/);
  await denies(()=>rpc(doctor(clinic),'reschedule_appointment',[r.id,b.id]),'FORBIDDEN');
  await denies(()=>rpc(admin(otherHospital),'reschedule_appointment',[r.id,b.id]),'FORBIDDEN');
  await denies(()=>rpc(patient(r.patientId),'reschedule_appointment',[r.id,b.id]),'VALIDATION_FAILED');
  await denies(()=>rpc(admin(),'reschedule_appointment',[r.id,removed.id]),'SLOT_TAKEN');
  await denies(()=>rpc(admin(),'reschedule_appointment',[r.id,clinicSlot.id]),'VALIDATION_FAILED');
  const next=await rpc(admin(),'reschedule_appointment',[r.id,b.id]);
  assert.equal(next.patientId,'Masked');assert.equal(next.purpose,'');
  await denies(()=>rpc(admin(),'reschedule_appointment',[r.id,a.id]),'INVALID_TRANSITION');
 });
 await check('registration is server-only, private clinic not required, pending status',async()=>{
  const data={qualification:'Demo qualification',specialty:'General',yearsExperience:4,workplace:'independent',verificationConsent:true,enrollmentId:uid(10)};
  await denies(()=>rpc(null,'register_doctor',[data]),/permission denied/);
  await denies(()=>rpc(null,'register_doctor',[{...data,password:'test'}],'service_role'),'VALIDATION_FAILED');
  const r=await rpc(null,'register_doctor',[data],'service_role');assert.deepEqual(r,{licenceStatus:'pending',affiliationStatus:'not_requested'});
  await denies(()=>rpc(null,'register_doctor',[data],'service_role'),'DUPLICATE_ACTIVE_REQUEST');
  await denies(()=>rpc(null,'register_doctor',[{...data,enrollmentId:uid(12)}],'service_role'),'REGISTRATION_NOT_CONFIRMED');
 });
 const rx={drug:'amoxicillin',strength:'fictional',dose:'fictional',route:'fictional',frequency:'fictional',duration:'fictional',startDate:'2030-01-01'};
 let prescription;
 await check('clinical permission, fictional-only safety and server-side override',async()=>{
  await denies(()=>rpc({...doctor(),sessionId:undefined},'create_prescription',[p1,rx,null]),'FORBIDDEN');
  await denies(()=>rpc(doctor(),'create_prescription',[p2,rx,null]),'FORBIDDEN');
  await denies(()=>rpc({...doctor(),patientId:p2},'create_prescription',[p2,rx,null]),'DEMO_ONLY');
  assert.equal((await rpc(doctor(),'check_prescription_safety',[p1,rx.drug,'fictional'])).length,1);
  await denies(()=>rpc(doctor(),'create_prescription',[p1,rx,null]),'OVERRIDE_REQUIRED');
  prescription=await rpc(doctor(),'create_prescription',[p1,rx,'Fictional test override only']);
  assert.equal(prescription.status,'active');
 });
 await check('active list visibility and prescriber-only stop',async()=>{
  const list=await rpc(patient(p1),'get_active_medications',[p1]);assert.equal(list.length,1);assert.equal(list[0].canStop,false);
  await denies(()=>rpc(doctor(hospital,otherDoc),'stop_prescription',[prescription.id,'Fictional stop']),'FORBIDDEN');
  assert.equal((await rpc(doctor(),'stop_prescription',[prescription.id,'Fictional stop'])).status,'stopped');
  assert.deepEqual(await rpc(patient(p1),'get_active_medications',[p1]),[]);
 });
 await check('sample interaction and duplicate therapy warnings are symmetric, private-safe and rechecked at save',async()=>{
  const d={...rx,drug:'sample-a'},b={...rx,drug:'sample-b'};
  const first=await rpc(doctor(),'create_prescription',[p1,d,null]);
  const codes=async drug=>(await rpc(doctor(),'check_prescription_safety',[p1,drug,'fictional'])).map(w=>w.code);
  assert.deepEqual(await codes('sample-a'),['DEMO_DUPLICATE_THERAPY']);
  assert.deepEqual(await codes('sample-b'),['DEMO_DUPLICATE_THERAPY','DEMO_INTERACTION']);
  await denies(()=>rpc(doctor(),'create_prescription',[p1,b,null]),'OVERRIDE_REQUIRED');
  const record=(await owner.query('select record_id from public.prescriptions where id=$1',[first.id])).rows[0].record_id;
  await owner.query('update c_test.records set shared=false where id=$1',[record]);
  assert.deepEqual(await codes('sample-b'),[]);
  await owner.query('update c_test.records set shared=true where id=$1',[record]);
  await rpc(doctor(),'stop_prescription',[first.id,'Fictional test stop']);
  assert.deepEqual(await codes('sample-b'),[]);
  const results=await Promise.allSettled([rpc(doctor(),'create_prescription',[p1,b,null]),rpc(doctor(),'create_prescription',[p1,b,null])]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.message,'OVERRIDE_REQUIRED');
  assert((await codes('sample-a')).includes('DEMO_INTERACTION'));
 });
 await check('report review creates separate record, blocks unshared source and duplicates',async()=>{
  const source=uid(12),privateSource=uid(13),body={fictional:'unchanged'};
  await owner.query("insert into c_test.records(id,patient_id,kind,content,shared) values($1,$2,'lab_report',$3,true),($4,$2,'lab_report',$3,false)",[source,p1,body,privateSource]);
  await denies(()=>rpc(doctor(),'create_report_review',[privateSource,'Demo review']),'FORBIDDEN');
  const review=await rpc(doctor(),'create_report_review',[source,'Demo review']);
  const row=(await owner.query('select content,reviewed from c_test.records where id=$1',[source])).rows[0];
  assert.deepEqual(row.content,body);assert.equal(row.reviewed,review.recordId);assert.notEqual(review.recordId,source);
  await denies(()=>rpc(doctor(),'create_report_review',[source,'Demo duplicate']),'INVALID_TRANSITION');
 });

 const readDoctor=(extra={})=>({...doctor(),routeType:'appointment',expiresAt:new Date(Date.now()+600_000).toISOString(),patientLabel:'Fictional patient one',maskedRef:'CL-**01',visit:'Follow-up',...extra});
 const chart=actor=>rpc(actor,'c_get_patient_chart',[p1,uid(8)]);
 await check('P1 export stays unavailable to normal users',async()=>{
  await denies(()=>rpc(readDoctor(),'c_prepare_medical_summary',[p1,uid(8)]),/permission denied/);
  await denies(()=>rpc(readDoctor(),'c_authorize_medical_summary_download',[uid(8)]),/permission denied/);
 });
 // Exercise the held draft only in this disposable database with an isolated test role.
 await owner.query('create role c_export_test nologin; grant execute on function public.c_prepare_medical_summary(uuid,uuid),public.c_authorize_medical_summary_download(uuid) to c_export_test');
 const prepare=actor=>rpc(actor,'c_prepare_medical_summary',[p1,uid(8)],'c_export_test');
 const download=(actor,id,fail=false)=>rpc(actor,'c_authorize_medical_summary_download',[id],'c_export_test',fail);
 const lab=uid(101),consult=uid(102),privateId=uid(103);
 await check('patient read rejects unauthorized actors, expired and emergency routes; private helpers inaccessible',async()=>{
  for(const a of [patient(p1),admin(),readDoctor({active:false}),readDoctor({readAllowed:false}),readDoctor({routeType:'emergency'}),readDoctor({expiresAt:'2000-01-01'}),readDoctor({patientId:p2}),readDoctor({sessionId:uid(9)}),readDoctor({workplaceId:clinic})])await denies(()=>chart(a),'FORBIDDEN');
  await denies(()=>rpc(readDoctor(),'c_get_patient_chart',[p1,uid(8)],'anon'),/permission denied/);
  const c=await connect('authenticated',readDoctor());try{
   await denies(()=>c.query('select * from public.c_summary_previews'),/permission denied/);
   await denies(()=>c.query("select public.c_patient_read_snapshot($1,$2,'chart_read')",[p1,uid(8)]),/permission denied/);
  }finally{await close(c);}
 });
 await check('patient-specific chart, reports, summary, provenance and missing fields; no original mutation',async()=>{
  for(const [id,p,shared,status,kind,source,title,facts] of [
   [lab,p1,true,'active','lab','lab_submitted','Fictional lab one',[{section:'laboratory',text:'Recorded fictional result one'}]],
   [consult,p1,true,'active','consultation','hospital_verified','Hospital visit one',[{section:'notes',text:'Recorded clinical note one'}]],
   [privateId,p1,false,'active','lab','patient_uploaded','PRIVATE_SENTINEL',[]],
   [uid(104),p1,true,'quarantined','lab','lab_submitted','QUARANTINE_SENTINEL',[]],
   [uid(105),p2,true,'active','lab','lab_submitted','OTHER_PATIENT_SENTINEL',[]],
  ])await owner.query("insert into c_test.read_records values($1,$2,$3,$4,$5,$6,$7,'2030-01-01',$8)",[id,p,shared,status,kind,source,title,JSON.stringify(facts)]);
  const before=(await owner.query('select * from c_test.read_records order by id')).rows;
  const actor=readDoctor(),result=await chart(actor);assert.equal(result.records.length,2);
  assert.equal(result.route.patientId,p1);assert(!JSON.stringify(result).includes('MUST_NOT_RETURN'));
  assert(!JSON.stringify(result).includes('SENTINEL'));
  const detail=await rpc(actor,'c_get_record_detail',[p1,uid(8),lab]);assert.equal(detail.facts[0].text,'Recorded fictional result one');
  for(const id of [privateId,uid(104),uid(105)])await denies(()=>rpc(actor,'c_get_record_detail',[p1,uid(8),id]),'FORBIDDEN');
  const preview=await prepare(actor),doc=preview.summary;
  assert.equal(doc.patientName,'Fictional patient one');assert(Number.isFinite(Date.parse(doc.generatedAt)));
  assert.equal(doc.sections.length,9);assert.deepEqual(doc.sections.find(s=>s.key==='allergies').entries,[]);
  assert(doc.sections.find(s=>s.key==='laboratory').entries.some(e=>e.source==='Lab submitted'&&e.text==='Recorded fictional result one'));
  assert(doc.sections.find(s=>s.key==='notes').entries.some(e=>e.source==='Hospital verified'));
  assert(!JSON.stringify(doc).includes('SENTINEL'));
  const result2=await download(actor,preview.previewId);assert.deepEqual(result2.summary,doc);
  await denies(()=>download(actor,preview.previewId),'FORBIDDEN');
  assert.deepEqual((await owner.query('select * from c_test.read_records order by id')).rows,before);
 });
 await check('body map metadata is explicit, scoped, read-only, and malformed metadata fails closed',async()=>{
  await owner.query("update c_test.read_records set body_region='Chest' where id=$1",[lab]);
  await owner.query("update c_test.read_records set body_region='PRIVATE_REGION_SENTINEL' where id=$1",[privateId]);
  const actor=readDoctor(),c=await chart(actor);
  assert.equal(c.records.find(r=>r.id===lab).bodyRegion,'Chest');
  assert.equal(c.records.find(r=>r.id===consult).bodyRegion,null);
  assert(!JSON.stringify(c).includes('PRIVATE_REGION_SENTINEL'));
  assert.equal((await rpc(actor,'c_get_record_detail',[p1,uid(8),lab])).record.bodyRegion,'Chest');
  await owner.query("update c_test.read_records set body_region=repeat('x',101) where id=$1",[lab]);
  await denies(()=>chart(actor),'RECORDS_UNAVAILABLE');
  await owner.query("update c_test.read_records set body_region='Chest' where id=$1",[lab]);
 });
 await check('summary export rechecks role, actor, expiry, sharing and exact preview contents',async()=>{
  const actor=readDoctor(),preview=await prepare(actor);
  await denies(()=>download(readDoctor({userId:otherDoc,doctorId:otherDoc}),preview.previewId),'FORBIDDEN');
  await denies(()=>download(readDoctor({exportAllowed:false}),preview.previewId),'FORBIDDEN');
  await owner.query('update c_test.read_records set shared=false where id=$1',[lab]);
  await denies(()=>download(actor,preview.previewId),'SUMMARY_CHANGED');
  await owner.query('update c_test.read_records set shared=true where id=$1',[lab]);
  await owner.query("update public.c_summary_previews set generated_at=now()-interval '10 minutes',expires_at=now()-interval '5 minutes' where id=$1",[preview.previewId]);
  await denies(()=>download(actor,preview.previewId),'FORBIDDEN');
  await denies(()=>chart(readDoctor({badProjection:true})),'RECORDS_UNAVAILABLE');
 });
 await check('summary export is atomic and single-use; audit failure rolls back',async()=>{
  const actor=readDoctor(),preview=await prepare(actor);
  await denies(()=>download(actor,preview.previewId,true),'TEST_EVENT_FAILURE');
  assert.equal(await count('select count(*) from public.c_summary_previews where id=$1 and exported_at is not null',[preview.previewId]),0);
  const results=await Promise.allSettled([download(actor,preview.previewId),download(actor,preview.previewId)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(await count("select count(*) from c_test.events where action='patient.summary_export_authorized' and payload->>'previewId'=$1",[preview.previewId]),1);
  assert.equal(await count("select count(*) from c_test.events where action like 'patient.%' and payload::text like '%Recorded fictional%'"),0);
 });

 await check('patient booking, reschedule and cancellation notify the assigned doctor atomically; no duplicate or clinical text',async()=>{
  const pt=uid(25),slot=await add(120),target=await add(121);
  await denies(()=>book(pt,slot.id,true),'TEST_EVENT_FAILURE');
  const r=await book(pt,slot.id);
  const n=async(id,kind)=>count('select count(*) from c_test.doctor_notifications where appointment_id=$1 and doctor_id=$2 and location_id=$3 and kind=$4',[id,doc,hospital,kind]);
  assert.equal(await n(r.id,'appointment.booked'),1);
  await denies(()=>rpc(patient(pt),'reschedule_appointment',[r.id,target.id],'authenticated','booked'),'TEST_EVENT_FAILURE');
  assert.equal(await n(r.id,'appointment.cancelled'),0);
  const moved=await rpc(patient(pt),'reschedule_appointment',[r.id,target.id]);
  assert.equal(await n(moved.id,'appointment.rescheduled'),1);
  assert.equal(await n(moved.id,'appointment.booked'),0);
  assert.equal(await n(r.id,'appointment.cancelled'),0);
  await denies(()=>rpc(patient(pt),'cancel_appointment',[moved.id,'PRIVATE_REASON_SENTINEL'],'authenticated',true),'TEST_EVENT_FAILURE');
  assert.equal(await n(moved.id,'appointment.cancelled'),0);
  await rpc(patient(pt),'cancel_appointment',[moved.id,'PRIVATE_REASON_SENTINEL']);
  assert.equal(await n(moved.id,'appointment.cancelled'),1);
  await denies(()=>rpc(patient(pt),'cancel_appointment',[moved.id,'Duplicate']),'INVALID_TRANSITION');
  assert.equal(await n(moved.id,'appointment.cancelled'),1);
  assert.equal(await count('select count(*) from c_test.doctor_notifications where appointment_id=$1 and doctor_id<>$2',[moved.id,doc]),0);
  assert.equal(await count("select count(*) from c_test.events where payload::text like '%PRIVATE_REASON_SENTINEL%'"),0);
 });
 console.log('PASS '+passed+' PostgreSQL integration groups; temporary database will be deleted.');
}catch(e){console.error('FAIL',e);process.exitCode=1;}
finally{
 await Promise.allSettled([...clients].map(close));
 if(started)await server.stop();
 await rm(root,{recursive:true,force:true});
}
