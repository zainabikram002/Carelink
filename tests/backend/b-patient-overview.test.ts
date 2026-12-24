import { expect, test, vi } from 'vitest'
import { createPatientOverview } from '../../src/data/supabase/b-patient-overview'
import { createSupabaseB } from '../../src/data/supabase/b'
import { pendingA, pendingC } from '../../src/data/pending'
import type { GetClient } from '../../src/data/supabase/client'
import type { AppointmentWithTime } from '../../src/areas/booking/backend/rpc'

const profile={id:'patient-1',carelinkId:'CL-TEST-42',fullName:'Amina Yusuf',dateOfBirth:'1998-04-12',phone:'+923001234567',email:'amina@example.invalid',address:'Fictional address'}
const health={bloodGroup:'unknown',allergies:[],chronicConditions:[],medications:[],devices:[],organDonor:false,emergencyContact:{name:'Example',relation:'Sibling',phone:'+923009876543'}}
function fixture() {
  const rpc=vi.fn(async (name:string) => ({data: name==='b_get_my_profile' ? profile : name==='b_get_my_health_profile' ? health : name==='b_list_my_lab_inbox' ? [] : null,error:null}))
  const b=createSupabaseB((()=>({rpc})) as unknown as GetClient)
  const api={patient:{...b.patient,getAccessActivity:vi.fn(async()=>[])},
    clinical:{...pendingC.clinical,getActiveMedications:vi.fn(async()=>[])},
    notifications:{...pendingA.notifications,list:vi.fn(async()=>[])}}
  const booking={listAppointments:vi.fn(async():Promise<AppointmentWithTime[]>=>[])}
  return {rpc,b,api,booking,overview:createPatientOverview(api,b.patient.listIncomingReports,booking)}
}
test('newly enrolled patient sees the actual profile and real empty live data instead of pending adapter',async()=>{
  const f=fixture()
  await expect(f.overview()).resolves.toEqual({profile,bloodGroup:'unknown',medications:[],pendingReports:0,nextAppointment:null,recentActivity:[],unread:0})
  expect(f.api.clinical.getActiveMedications).toHaveBeenCalledWith(profile.id)
  expect(f.rpc.mock.calls.map(([name])=>name)).toEqual(['b_get_my_profile','b_get_my_health_profile','b_list_my_lab_inbox'])
})
test('next appointment belongs to the patient and is upcoming and booked',async()=>{
  const f=fixture()
  const tomorrow=new Date(Date.now()+86_400_000).toISOString()
  const later=new Date(Date.now()+172_800_000).toISOString()
  const a:AppointmentWithTime={id:'appointment-1',slotId:'slot-1',patientId:profile.id,doctorId:'doctor-1',locationId:'location-1',visitType:'Visit',purpose:'Demo',status:'booked',startsAt:tomorrow,endsAt:later}
  f.booking.listAppointments.mockResolvedValue([{...a,id:'other',patientId:'other-patient'},{...a,id:'cancelled',status:'cancelled'},{...a,id:'past',startsAt:'2020-01-01T00:00:00.000Z'},{...a,id:'later',startsAt:later},a])
  expect((await f.overview()).nextAppointment).toEqual({id:a.id,slotId:a.slotId,patientId:profile.id,status:'booked'})
})
test('does not substitute mock information if profile authorization fails',async()=>{
  const f=fixture()
  f.rpc.mockRejectedValueOnce(new Error('FORBIDDEN'))
  await expect(f.overview()).rejects.toThrow('FORBIDDEN')
  expect(f.api.clinical.getActiveMedications).not.toHaveBeenCalled()
  expect(f.booking.listAppointments).not.toHaveBeenCalled()
})
