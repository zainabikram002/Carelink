import test from "node:test";
import assert from "node:assert/strict";
import { acceptablePhoto, registrationErrors, receiptIsPending, requestActions, validClinic, hasClinicRegistration, MAX_DOCUMENT_BYTES } from "../onboarding.ts";
import type { RegistrationFields, WorkplaceRequest } from "../onboarding.ts";
import { createDoctorRegistration, createDoctorProfilePort } from "../backend/onboarding-port.ts";
const fields:RegistrationFields={registrationNumber:"TEST-123",fullName:"Demo Doctor",email:"sample@example.invalid",phone:"0300 000 0000",qualification:"Sample qualification",specialty:"General practice",yearsExperience:"5",workplace:"hospital",hospitalId:"h1",department:"General Medicine"};
const pdf={name:"sample.pdf",type:"application/pdf",size:100};
const photo={name:"sample.png",type:"image/png",size:100};
const docs={photo,licence:pdf,degree:pdf};
const hospitals=[{id:"h1",name:"City General"}];
const validate=(f:RegistrationFields=fields,d=docs,password="sample-password",confirmation="sample-password",consent=true)=>registrationErrors(f,d,password,confirmation,consent,hospitals);
test("registration requires professional details, a photo and both documents, and agreement",()=>{
  assert.deepEqual(validate(),[]);
  assert.ok(validate({...fields,registrationNumber:" "}).length);
  assert.ok(validate(fields,{...docs,licence:{...pdf,size:0}}).length);
  assert.ok(validate(fields,{...docs,degree:{...pdf,type:"text/html"}}).length);
  assert.ok(validate({...fields,fullName:"",qualification:""}).length>=2);
  assert.throws(()=>{if(validate(fields,{...docs,photo:{...photo,size:0}}).length)throw new Error("VALIDATION_FAILED");},/VALIDATION_FAILED/);
  assert.ok(validate(fields,docs,"sample-password","different",false).length>=2);
});
test("photo upload rejects oversized, unsupported and empty pictures",()=>{
  assert.equal(acceptablePhoto({...photo,size:MAX_DOCUMENT_BYTES}),true);
  assert.equal(acceptablePhoto({...photo,size:MAX_DOCUMENT_BYTES+1}),false);
  assert.ok(validate(fields,{...docs,licence:{...pdf,size:MAX_DOCUMENT_BYTES+1}}).length);
  assert.ok(validate(fields,{...docs,degree:{...pdf,size:MAX_DOCUMENT_BYTES+1}}).length);
  assert.equal(acceptablePhoto({...pdf,type:"application/octet-stream"}),false);
  assert.equal(acceptablePhoto(pdf),false);
  assert.equal(acceptablePhoto({...photo,size:0}),false);
});
test("hospital registration requires an actual directory entry and department",()=>{
  assert.ok(validate({...fields,hospitalId:"unknown"}).length);
  assert.ok(validate({...fields,department:" "}).length);
  assert.deepEqual(validate({...fields,workplace:"independent",hospitalId:"",department:""}),[]);
  assert.deepEqual(registrationErrors({...fields,workplace:"independent",hospitalId:"",department:""},docs,"sample-password","sample-password",true,[]),[]);
  assert.ok(validate({...fields,yearsExperience:"-2"}).length);
});
test("receipt must show the two pending decisions or no affiliation for independent doctor",()=>{
  assert.equal(receiptIsPending({licenceStatus:"pending",affiliationStatus:"pending"},"hospital"),true);
  assert.equal(receiptIsPending({licenceStatus:"pending",affiliationStatus:"pending"},"independent"),false);
  assert.equal(receiptIsPending({licenceStatus:"pending",affiliationStatus:"not_requested"},"independent"),true);
  assert.equal(receiptIsPending({licenceStatus:"approved",affiliationStatus:"pending"} as never,"hospital"),false);
});
test("request actions follow server status; terminal requests cannot transition",()=>{
  const r:WorkplaceRequest={id:"request",kind:"affiliation",locationName:"City General",status:"pending",requestedBy:"hospital",inviteAccepted:false};
  assert.deepEqual(requestActions(r),{respond:false,withdraw:true,accept:true});
  assert.deepEqual(requestActions({...r,status:"info_requested"}),{respond:true,withdraw:true,accept:false});
  assert.deepEqual(requestActions({...r,inviteAccepted:true}),{respond:false,withdraw:true,accept:false});
  for(const status of ["approved","withdrawn","rejected","suspended","ended"] as const)assert.deepEqual(requestActions({...r,status}),{respond:false,withdraw:false,accept:false});
});
test("doctor profile adapter calls D's existing RPCs without fabricated approval",async()=>{
  const calls:unknown[]=[];
  const api=createDoctorProfilePort({async getProfile(){throw new Error("not used");},async listHospitals(){return hospitals;}},async(name,args)=>{calls.push([name,args]);return {data:null,error:null};});
  await api.submitAffiliation("h1","General Medicine");
  await api.respondAffiliation("r1","Updated details");
  await api.acceptInvite("r2");
  await api.withdraw("clinic","r3");
  await api.submitClinic({name:"Demo clinic",address:"Demo address",phone:"0300 000 0000"});
  assert.deepEqual(calls,[
    ["submit_affiliation_request",{hospital_id:"h1",info:{department:"General Medicine"}}],
    ["respond_affiliation_info",{id:"r1",info:{message:"Updated details"}}],
    ["accept_hospital_invite",{id:"r2"}],
    ["withdraw_request",{kind:"clinic",id:"r3"}],
    ["submit_clinic_application",{payload:{name:"Demo clinic",address:"Demo address",phone:"0300 000 0000"}}]
  ]);
});
test("profile mutations do not leak arbitrary backend messages",async()=>{
  const api=createDoctorProfilePort({async getProfile(){throw new Error("not used");},async listHospitals(){return [];}},async()=>({data:null,error:{message:"DUPLICATE_ACTIVE_REQUEST"}}));
  await assert.rejects(api.submitAffiliation("h1","Demo"),/active request already exists/);
});
test("clinic application requires name, address and contact",()=>{
  assert.equal(validClinic({name:"Demo",address:"Sample address",phone:"0300 000 0000"}),true);
  assert.equal(validClinic({name:"Demo",address:"",phone:"0300 000 0000"}),false);
  assert.equal(validClinic({name:"Demo",address:"Sample",phone:"not a phone"}),false);
});

test("private clinic navigation appears only for the current doctor's existing clinic",()=>{
  const affiliation:WorkplaceRequest={id:"a",kind:"affiliation",locationName:"Hospital",status:"approved"};
  const clinic:WorkplaceRequest={id:"c",kind:"clinic",locationName:"Clinic",status:"pending"};
  assert.equal(hasClinicRegistration([]),false);
  assert.equal(hasClinicRegistration([affiliation]),false);
  for(const status of ["pending","info_requested","approved","suspended"] as const)assert.equal(hasClinicRegistration([{...clinic,status}]),true);
  for(const status of ["rejected","withdrawn","ended"] as const)assert.equal(hasClinicRegistration([{...clinic,status}]),false);
});


import { eligibleAffiliationHospitals } from "../onboarding.ts";
test("affiliation choices exclude approved, pending, info-requested and suspended workplaces",()=>{
  const h=[{id:"a",name:"City"},{id:"b",name:"Central"},{id:"c",name:"District"}];
  const statuses=["approved","pending","info_requested","suspended"] as const;
  for(const status of statuses)assert.deepEqual(eligibleAffiliationHospitals(h,[{id:"request",kind:"affiliation",locationName:"renamed",workplaceId:"a",status}]).map(v=>v.id),["b","c"]);
  assert.deepEqual(eligibleAffiliationHospitals(h,[{id:"request",kind:"affiliation",locationName:"CITY",status:"approved"}]).map(v=>v.id),["b","c"]);
  assert.equal(eligibleAffiliationHospitals(h,[{id:"request",kind:"affiliation",locationName:"City",status:"withdrawn"}]).length,3);
});

test("enrollment sends only scoped fields and an opaque grant to completion",async()=>{
  const enrollmentId="00000000-0000-4000-8000-000000000004";
  const input={...fields,password:"fictional",verificationConsent:true as const,
    documents:{photo:new File(["a"],"a.png"),licence:new File(["b"],"b.pdf"),degree:new File(["c"],"c.pdf")}};
  const register=createDoctorRegistration({
    async stage(request){
      assert.deepEqual(request,{registrationNumber:fields.registrationNumber,fullName:fields.fullName,phone:fields.phone,
        qualification:fields.qualification,specialty:fields.specialty,yearsExperience:5,verificationConsent:true,workplace:"hospital",
        hospitalId:"h1",department:fields.department,documents:input.documents});
      assert.equal("password" in request,false);assert.equal("email" in request,false);
      return {enrollmentId};
    },
    async complete(payload){
      assert.deepEqual(payload,{enrollmentId,qualification:fields.qualification,specialty:fields.specialty,
        yearsExperience:5,verificationConsent:true,workplace:"hospital",hospitalId:"h1",department:fields.department});
      return {licenceStatus:"pending",affiliationStatus:"pending"};
    }
  });
  assert.equal((await register(input)).licenceStatus,"pending");
  await assert.rejects(createDoctorRegistration({
    async stage(){return {enrollmentId:""};},
    async complete(){throw new Error("must not complete");}
  })(input),/REGISTRATION_NOT_CONFIRMED/);
});


test("independent evidence does not stage stale workplace fields or credentials; rejected staging never completes",async()=>{
  const input={...fields,workplace:"independent" as const,password:"fictional",verificationConsent:true as const,
    documents:{photo:new File(["a"],"a.png"),licence:new File(["b"],"b.pdf"),degree:new File(["c"],"c.pdf")}};
  let completed=false;const register=createDoctorRegistration({
    async stage(request){assert.equal("hospitalId" in request,false);assert.equal("department" in request,false);
      assert.equal("password" in request,false);assert.equal("email" in request,false);throw Error("verification unavailable");},
    async complete(){completed=true;return {licenceStatus:"pending",affiliationStatus:"not_requested"};}
  });
  await assert.rejects(register(input),/verification unavailable/);assert.equal(completed,false);
  await assert.rejects(register({...input,yearsExperience:"-1"}),/VALIDATION_FAILED/);
});

import { createConfirmedDoctorRegistration, type ConfirmedDoctorIdentity, type EnrollmentService } from "../backend/onboarding-port.ts";
const confirmed:ConfirmedDoctorIdentity={userId:"00000000-0000-4000-8000-000000000001",loginId:"fictional-login",email:"verified@example.invalid",phone:"+923000000000"};
const grant="00000000-0000-4000-8000-000000000004";
const verifiedInput={registrationNumber:"test-123",fullName:"Sample Doctor",qualification:"Sample qualification",
  specialty:"General practice",yearsExperience:"7",workplace:"hospital" as const,hospitalId:"h1",department:"General",
  verificationConsent:true as const,documents:{
    photo:new File(["synthetic"],"sample.png",{type:"image/png"}),
    licence:new File(["synthetic"],"sample.pdf",{type:"application/pdf"}),
    degree:new File(["synthetic"],"degree.pdf",{type:"application/pdf"})}};
test("confirmed enrollment binds verified phone and excludes form credentials and identity claims",async()=>{
  const calls:string[]=[];
  const service:EnrollmentService={
    async stage(payload){
      calls.push("stage");
      assert.equal(payload.phone,confirmed.phone);
      assert.equal(payload.registrationNumber,"TEST-123");
      for(const key of ["email","password","userId","loginId"])assert.equal(key in payload,false);
      return {enrollmentId:grant};
    },
    async complete(payload){
      calls.push("complete");
      assert.equal(payload.enrollmentId,grant);
      for(const key of ["email","password","phone","documents","userId","loginId"])assert.equal(key in payload,false);
      return {licenceStatus:"pending",affiliationStatus:"pending"};
    }
  };
  const register=createConfirmedDoctorRegistration(service,confirmed,async()=>({...confirmed}),hospitals);
  const tampered={...verifiedInput,phone:"+922000000000",email:"other@example.invalid",password:"not-used",userId:"wrong"};
  assert.equal((await register(tampered)).licenceStatus,"pending");
  assert.deepEqual(calls,["stage","complete"]);
  await assert.rejects(register({...verifiedInput,hospitalId:"unknown"}),/VALIDATION_FAILED/);
  await assert.rejects(register({...verifiedInput,documents:{...verifiedInput.documents,degree:new File([],"bad.pdf",{type:"application/pdf"})}}),/VALIDATION_FAILED/);
  assert.deepEqual(calls,["stage","complete"]);
});
test("confirmed enrollment rejects missing or replaced auth context before staging",async()=>{
  let staged=0;
  const service:EnrollmentService={async stage(){staged++;return {enrollmentId:grant};},async complete(){throw new Error("unexpected");}};
  for(const current of [null,{...confirmed,loginId:"replacement"},{...confirmed,userId:grant},{...confirmed,phone:"+922000000000"},{...confirmed,email:"changed@example.invalid"}]){
    const register=createConfirmedDoctorRegistration(service,confirmed,async()=>current,hospitals);
    await assert.rejects(register(verifiedInput),/REGISTRATION_CONTEXT_CHANGED/);
  }
  assert.equal(staged,0);
});
test("confirmed enrollment does not complete after a session switch during staging",async()=>{
  let current:ConfirmedDoctorIdentity|null=confirmed;
  let completed=0;
  const service:EnrollmentService={async stage(){current=null;return {enrollmentId:grant};},
    async complete(){completed++;return {licenceStatus:"pending",affiliationStatus:"pending"};}};
  await assert.rejects(createConfirmedDoctorRegistration(service,confirmed,async()=>current,hospitals)(verifiedInput),/REGISTRATION_CONTEXT_CHANGED/);
  assert.equal(completed,0);
});
test("confirmed enrollment never publishes a stale or approved receipt",async()=>{
  let current=confirmed;
  const service:EnrollmentService={async stage(){return {enrollmentId:grant};},
    async complete(){current={...confirmed,loginId:"replacement"};return {licenceStatus:"pending",affiliationStatus:"pending"};}};
  await assert.rejects(createConfirmedDoctorRegistration(service,confirmed,async()=>current,hospitals)(verifiedInput),/REGISTRATION_CONTEXT_CHANGED/);
  const badService:EnrollmentService={async stage(){return {enrollmentId:grant};},
    async complete(){return {licenceStatus:"approved",affiliationStatus:"pending"} as never;}};
  await assert.rejects(createConfirmedDoctorRegistration(badService,confirmed,async()=>confirmed,hospitals)(verifiedInput),/REGISTRATION_NOT_CONFIRMED/);
});
