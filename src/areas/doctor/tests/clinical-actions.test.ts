import { fixtureAt } from "../../booking/tests/fixture-at.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {goodDate,validConsultation,validDiagnosis,validPrescription,canSubmitPrescription,validStopReason} from "../clinical-actions.ts";
import {createClinicalPort} from "../backend/clinical-port.ts";
import type {PrescriptionDraft, SafetyWarning} from "../clinical-actions.ts";
const consult={date:"2026-12-19",chiefComplaint:"Sample complaint",findings:"Sample findings",examination:"Sample exam",assessment:"Sample assessment",plan:"Sample plan"};
const diagnosis={date:"2026-12-19",name:"Sample diagnosis",icd10:"DEMO",description:"Sample",consultationId:"r",bodyRegion:"",remarks:""};
const draft:PrescriptionDraft={drug:"sample-other",strength:"demo",dose:"demo",route:"demo",frequency:"demo",duration:"demo",instructions:"",startDate:"2026-12-19"};
const formulary=[{key:"sample-other",label:"Sample medication"}];
const warnings:SafetyWarning[]=[{code:"DEMO_ALLERGY_MATCH",severity:"severe",message:"Fictional sample warning"}];
test("consultation validates required fields and real calendar dates",()=>{
  assert.equal(validConsultation(consult),true);
  assert.equal(validConsultation({...consult,plan:" "}),false);
  assert.equal(goodDate("2026-02-30"),false);
  assert.equal(goodDate("2026-12-19"),true);
});
test("diagnosis links only available records and local codes",()=>{
  assert.equal(validDiagnosis(diagnosis,["r"],["DEMO"]),true);
  assert.equal(validDiagnosis(diagnosis,["other"],["DEMO"]),false);
  assert.equal(validDiagnosis(diagnosis,["r"],[]),false);
  assert.equal(validDiagnosis({...diagnosis,icd10:"",consultationId:""},[],[]),true);
});
test("prescriptions require selected sample formulary drug and complete details",()=>{
  assert.equal(validPrescription(draft,formulary),true);
  assert.equal(validPrescription({...draft,dose:""},formulary),false);
  assert.equal(validPrescription({...draft,drug:"unknown"},formulary),false);
});
test("changed prescription invalidates prior check and severe warning requires reason",()=>{
  assert.equal(canSubmitPrescription(undefined,undefined,draft,""),false);
  assert.equal(canSubmitPrescription(warnings,draft,draft,"short"),false);
  assert.equal(canSubmitPrescription(warnings,draft,draft,"Fictional demo reason"),true);
  assert.equal(canSubmitPrescription(warnings,draft,{...draft,dose:"changed"},"Fictional demo reason"),false);
  assert.equal(canSubmitPrescription([],draft,draft,""),true);
});
test("clinical adapter uses B record RPC and C safety/stop/review signatures",async()=>{
  const actual:unknown[]=[];
  const api=createClinicalPort(async(name,args)=>{actual.push([name,args]);return {data:name==="check_prescription_safety"?warnings:{id:"result"},error:null};});
  const context={sessionId:"s",workplaceId:"w"};
  await api.consultation("p",consult,context);
  await api.diagnosis("p",diagnosis,context);
  assert.deepEqual(await api.checkPrescription("p",draft.drug,draft.dose),warnings);
  await api.prescribe("p",draft,"Fictional demo reason");
  await api.stop("rx","Sample reason");
  await api.review("record","Sample interpretation");
  assert.deepEqual(actual,[
    ["create_medical_record",{patient_id:"p",type:"consultation",payload:consult,ctx:context}],
    ["create_medical_record",{patient_id:"p",type:"diagnosis",payload:diagnosis,ctx:context}],
    ["check_prescription_safety",{patient_id:"p",drug:draft.drug,dose:draft.dose}],
    ["create_prescription",{patient_id:"p",payload:draft,override_reason:"Fictional demo reason"}],
    ["stop_prescription",{id:"rx",reason:"Sample reason"}],
    ["create_report_review",{record_id:"record",remarks:"Sample interpretation"}]
  ]);
});
test("malformed safety data never becomes an empty warning list",async()=>{
  const api=createClinicalPort(async()=>({data:[{severity:"unexpected"}],error:null}));
  await assert.rejects(api.checkPrescription("p","sample-other","demo"),/Invalid safety response/);
});
test("server override requirement remains authoritative",async()=>{
  const api=createClinicalPort(async()=>({data:null,error:{message:"OVERRIDE_REQUIRED"}}));
  await assert.rejects(api.prescribe("p",draft,""),{code:"OVERRIDE_REQUIRED"});
});
test("stop reason and active-medication projections are validated",async()=>{
  assert.equal(validStopReason(" "),false);
  const api=createClinicalPort(async()=>({data:[{id:"rx",drug:"Sample",strength:"demo",dose:"demo",route:"demo",frequency:"demo",status:"active",canStop:false}],error:null}));
  assert.equal(fixtureAt((await api.listActive("p")),0).canStop,false);
});
