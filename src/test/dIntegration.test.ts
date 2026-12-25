import { beforeEach, expect, it } from 'vitest'
import { createMockWorkspace } from '../data/mock'
import { D_IDS, resetD } from '../data/mock/dashboards'

beforeEach(resetD)

async function login(role:'main_admin'|'hospital_admin'|'doctor') {
  const {api,demo}=createMockWorkspace(role==='doctor'?'portal':'admin')
  const {email,password}=demo.credentials(role)
  await api.auth.signIn(email,password,role)
  return api
}

it('limits hospital scope and checks the current session after logout',async()=>{
  const api=await login('hospital_admin')
  await expect(api.affiliations.inviteDoctor(D_IDS.h2,'doctor6@carelink.invalid')).rejects.toMatchObject({code:'FORBIDDEN'})
  await expect(api.admin.getEmergencyFeed()).rejects.toMatchObject({code:'FORBIDDEN'})
  await api.auth.signOut()
  await expect(api.admin.getHospitalStats()).rejects.toMatchObject({code:'UNAUTHENTICATED'})
})

it('returns only masked emergency metadata for main admin',async()=>{
  const api=await login('main_admin')
  await expect(api.admin.getHospitalStats()).rejects.toMatchObject({code:'FORBIDDEN'})
  const events=await api.admin.getEmergencyFeed()
  expect(events.length).toBeGreaterThan(0)
  for(const event of events) {
    expect(Object.keys(event).sort()).toEqual(['doctorUserId','id','openedAt','patientMaskedId','status'])
    expect(event.patientMaskedId).toContain('••••')
  }
})

it('shares clinic approvals with the doctor and rejects repeat decisions',async()=>{
  const doctor=await login('doctor')
  const admin=await login('main_admin')
  const {id}=await doctor.affiliations.submitClinicApplication({name:'Test Clinic'})
  await expect(admin.affiliations.reviewClinicApplication(id,'approve','')).resolves.toEqual({id,status:'approved'})
  await expect(admin.affiliations.reviewClinicApplication(id,'approve','')).rejects.toMatchObject({code:'INVALID_TRANSITION'})
  await expect(doctor.affiliations.withdrawRequest('clinic',id)).rejects.toMatchObject({code:'INVALID_TRANSITION'})
})

it('prevents duplicate affiliations and permits withdrawal',async()=>{
  const {affiliations}=await login('doctor')
  const submit=()=>affiliations.submitAffiliationRequest(D_IDS.h3,{department:'ENT'})
  const {id}=await submit()
  await expect(submit()).rejects.toMatchObject({code:'DUPLICATE_ACTIVE_REQUEST'})
  await expect(affiliations.withdrawRequest('affiliation',id)).resolves.toEqual({id,status:'withdrawn'})
})

it('only the invited doctor can accept a hospital invitation',async()=>{
  const hospital=await login('hospital_admin')
  const email='doctor6@carelink.invalid'
  const {id}=await hospital.affiliations.inviteDoctor(D_IDS.h1,email)
  const other=await login('doctor')
  await expect(other.affiliations.acceptHospitalInvite(id)).rejects.toMatchObject({code:'FORBIDDEN'})
  const {api,demo}=createMockWorkspace('portal')
  await api.auth.signIn(email,demo.credentials('doctor').password,'doctor')
  await expect(api.affiliations.acceptHospitalInvite(id)).resolves.toEqual({id,status:'approved'})
})

it('requires the doctor response before approval by the correct hospital',async()=>{
  const doctor=await login('doctor')
  const {id}=await doctor.affiliations.submitAffiliationRequest(D_IDS.h3,{department:'ENT'})
  const other=await login('hospital_admin')
  await expect(other.affiliations.reviewAffiliation(id,'approve','')).rejects.toMatchObject({code:'FORBIDDEN'})
  const {api,demo}=createMockWorkspace('admin')
  await api.auth.signIn('hospital3@carelink.invalid',demo.credentials('hospital_admin').password,'hospital_admin')
  await api.affiliations.reviewAffiliation(id,'request_info','Confirm department')
  await expect(api.affiliations.reviewAffiliation(id,'approve','')).rejects.toMatchObject({code:'INVALID_TRANSITION'})
  await doctor.affiliations.respondAffiliationInfo(id,{department:'ENT'})
  await expect(api.affiliations.reviewAffiliation(id,'approve','')).resolves.toEqual({id,status:'approved'})
})
