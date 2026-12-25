import {describe,expect,it,vi} from 'vitest'
import {prepareConfirmedDoctorEnrollment} from '../src/areas/doctor/backend/confirmed-enrollment'
import {createIntegratedEmergencyPort} from '../src/areas/doctor/backend/integrated-emergency-port'
import type {ModuleA} from '../src/contract/api'
import type {doctorEmergencyActions} from '../src/data/doctor-emergency'
import type {ConfirmedEnrollmentContext} from '../src/areas/doctor/backend/confirmed-enrollment'
import type {DoctorProfessionalRegistrationInput} from '../src/areas/doctor/onboarding'

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const now=Date.parse('2026-12-22T10:00:00Z'),until=new Date(now+600000).toISOString()
const identity={userId:id(1),loginId:id(2),email:'verified@example.invalid'}
const hospital={id:id(3),name:'Fictional Hospital'}
const context:ConfirmedEnrollmentContext={identity,hospitals:[hospital],consentVersion:'test-v1',emailOnlyEnabled:true}
const registration:DoctorProfessionalRegistrationInput={
  registrationNumber:'test-123',fullName:'Fictional Doctor',qualification:'Test qualification',
  specialty:'General practice',yearsExperience:'7',workplace:'hospital',hospitalId:hospital.id,department:'General',
  verificationConsent:true,documents:{
    photo:new File(['fictional'],'photo.png',{type:'image/png'}),licence:new File(['fictional'],'licence.pdf',{type:'application/pdf'}),
    degree:new File(['fictional'],'degree.pdf',{type:'application/pdf'}),
  }
}
function enrollment(){
  const getContext=vi.fn().mockResolvedValue(structuredClone(context))
  const stage=vi.fn().mockResolvedValue({enrollmentId:id(4)})
  const complete=vi.fn().mockResolvedValue({licenceStatus:'pending',affiliationStatus:'pending'})
  return {getContext,stage,complete}
}
describe('confirmed enrollment continuation',()=>{
  it('binds the A context and current policy to the existing staged receipt path',async()=>{
    const service=enrollment(),form=await prepareConfirmedDoctorEnrollment(service)
    expect(form.identity).toEqual(identity)
    expect(form.consentVersion).toBe('test-v1')
    expect(await form.register(registration)).toEqual({licenceStatus:'pending',affiliationStatus:'pending'})
    expect(service.getContext).toHaveBeenCalledTimes(4)
    expect(service.stage).toHaveBeenCalledTimes(1)
    expect(service.complete).toHaveBeenCalledTimes(1)
    expect(service.stage.mock.calls[0]?.[0]).toMatchObject({hospitalId:hospital.id})
    expect(service.stage.mock.calls[0]?.[0]).not.toHaveProperty('phone')
    expect(service.stage.mock.calls[0]?.[0]).not.toHaveProperty('email')
    expect(service.complete.mock.calls[0]?.[0]).not.toHaveProperty('documents')
  })
  it('rejects changed consent or withdrawn hospital before evidence upload',async()=>{
    for(const changed of [{...context,consentVersion:'test-v2'},{...context,hospitals:[]}]){
      const service=enrollment(),form=await prepareConfirmedDoctorEnrollment(service)
      service.getContext.mockResolvedValue(changed)
      await expect(form.register(registration)).rejects.toThrow('REGISTRATION_CONTEXT_CHANGED')
      expect(service.stage).not.toHaveBeenCalled()
    }
  })
  it('does not consume a staged receipt after the confirmed login changes',async()=>{
    const service=enrollment(),form=await prepareConfirmedDoctorEnrollment(service)
    service.stage.mockImplementation(async()=>{
      service.getContext.mockResolvedValue({...context,identity:{...identity,loginId:id(99)}})
      return {enrollmentId:id(4)}
    })
    await expect(form.register(registration)).rejects.toThrow('REGISTRATION_CONTEXT_CHANGED')
    expect(service.complete).not.toHaveBeenCalled()
  })
  it('rejects duplicate hospitals and invalid confirmed login',async()=>{
    for(const bad of [{...context,hospitals:[hospital,hospital]},{...context,identity:{...identity,loginId:'missing'}}]){
      const service=enrollment();service.getContext.mockResolvedValue(bad)
      await expect(prepareConfirmedDoctorEnrollment(service)).rejects.toThrow('REGISTRATION_CONTEXT_UNAVAILABLE')
    }
  })
})
const grant={sessionId:id(5),patientRef:id(6)}
const row={id:id(7),title:'Fictional report',date:until,visibility:'shared' as const,category:'lab'}
const privateRow={...row,id:id(8),visibility:'private' as const,category:'imaging'}
const summary={bloodGroup:null,allergies:['Synthetic value'],chronicConditions:[],currentMedications:[],implants:[],organDonor:null,emergencyContact:null,recentSharedDiagnoses:[]}
const active={status:'active',sessionId:grant.sessionId,workplaceId:hospital.id,level:'shared',privateCategory:null,expiresAt:until}
const view={...active,patientRef:grant.patientRef,maskedRef:'Fictional reference',summary,records:[row,privateRow]}
const closure={status:'closed',sessionId:grant.sessionId,workplaceId:hospital.id,eventId:id(9),maskedRef:'Fictional event',noteStatus:'required',noteDueAt:new Date(now+86400000).toISOString()}
function emergency(existing=true){
  const session={active:{userId:identity.userId,role:'doctor',accountStatus:'active',ctxType:'hospital',ctxId:hospital.id},expiresAt:until}
  const getSession=vi.fn().mockResolvedValue(session)
  const state=vi.fn().mockResolvedValue(active)
  const recover=vi.fn().mockResolvedValue({...active,patientRef:grant.patientRef})
  const load=vi.fn().mockResolvedValue(view)
  const recordDetail=vi.fn().mockResolvedValue({...grant,workplaceId:hospital.id,record:row,facts:['Fictional fact']})
  const actions={
    resolveQr:vi.fn().mockResolvedValue({patientRef:'opaque-scan',maskedRef:'Scan fixture'}),
    open:vi.fn().mockResolvedValue(grant),
    expandShared:vi.fn().mockResolvedValue(undefined),expandPrivate:vi.fn().mockResolvedValue(undefined),
    end:vi.fn().mockImplementation(async()=>{state.mockResolvedValue(closure)}),
    outcome:vi.fn().mockImplementation(async()=>{state.mockResolvedValue({...closure,noteStatus:'submitted'})}),
  } satisfies Record<string,ReturnType<typeof vi.fn>>
  const port=createIntegratedEmergencyPort({
    auth:{getSession} as unknown as ModuleA['auth'],actions:actions as unknown as ReturnType<typeof doctorEmergencyActions>,
    state,reads:{load,recordDetail},userId:identity.userId,workplaceId:hospital.id,
    matchCareLinkId:vi.fn().mockResolvedValue({patientRef:grant.patientRef,maskedRef:'Fictional patient'}),
    recover,
    existing:existing?grant:undefined,clock:()=>now,
  })
  return {...port,state,recover,load,recordDetail,actions,getSession,session}
}
describe('integrated emergency continuation',()=>{
  it('uses the returned patient UUID and denies unknown grants or missing ID resolver',async()=>{
    const f=emergency(false)
    await expect(f.api.load(grant.sessionId)).rejects.toThrow()
    await expect(f.api.matchCareLinkId('fictional','+923000000000')).resolves.toMatchObject({patientRef:grant.patientRef})
    await expect(f.api.resolveQr('token')).resolves.toMatchObject({patientRef:'opaque-scan'})
    await expect(f.api.open({patientRef:'opaque-scan',category:'other',reason:'Fictional detailed clinical reason',acknowledged:true})).resolves.toEqual(grant)
    expect(await f.api.load(grant.sessionId)).toMatchObject({patientRef:grant.patientRef,records:[row]})
    expect(f.load).toHaveBeenCalledWith(grant.sessionId)
  })
  it('returns only A metadata when access closes during a B read',async()=>{
    const f=emergency()
    f.load.mockImplementation(async()=>{f.state.mockResolvedValue({...closure,summary,records:[row]});return view})
    const result=await f.api.load(grant.sessionId)
    expect(result).toEqual(closure)
    expect(result).not.toHaveProperty('summary')
    expect(result).not.toHaveProperty('records')
    await expect(f.loadRecord(grant.sessionId,row.id)).rejects.toThrow()
    expect(f.recordDetail).not.toHaveBeenCalled()
  })
  it('recovers active access only with the server-confirmed patient reference and closed access as metadata',async()=>{
    const f=emergency(false)
    await expect(f.api.recover(grant.sessionId)).resolves.toMatchObject({status:'active',patientRef:grant.patientRef})
    f.recover.mockResolvedValue(closure)
    f.state.mockResolvedValue(closure)
    await expect(f.api.recover(grant.sessionId)).resolves.toEqual(closure)
    await expect(f.loadRecord(grant.sessionId,row.id)).rejects.toThrow()
    expect(f.recordDetail).not.toHaveBeenCalled()
  })
  it('rejects expired recovery sessions',async()=>{
    const f=emergency(false)
    f.recover.mockResolvedValue({...active,expiresAt:new Date(now).toISOString(),patientRef:grant.patientRef})
    await expect(f.api.recover(grant.sessionId)).rejects.toThrow()
    expect(f.load).not.toHaveBeenCalled()
  })
  it('rejects mismatched A/B scope, wrong patient and wrong workplace',async()=>{
    const f=emergency()
    for(const bad of [{...view,patientRef:id(99)},{...view,workplaceId:id(99)},{...view,level:'private',privateCategory:'lab'}]){
      f.load.mockResolvedValue(bad)
      await expect(f.api.load(grant.sessionId)).rejects.toThrow()
    }
    f.state.mockResolvedValue({...active,workplaceId:id(99)})
    f.load.mockClear()
    await expect(f.api.load(grant.sessionId)).rejects.toThrow()
    expect(f.load).not.toHaveBeenCalled()
  })
  it('does not renew a confirmed deadline',async()=>{
    const f=emergency()
    await f.api.load(grant.sessionId)
    const later=new Date(now+1200000).toISOString()
    f.state.mockResolvedValue({...active,expiresAt:later})
    f.load.mockResolvedValue({...view,expiresAt:later})
    expect(await f.api.load(grant.sessionId)).toMatchObject({expiresAt:until})
  })
  it('rechecks state after detail and discards a revoked record or role switch',async()=>{
    const f=emergency()
    expect(await f.loadRecord(grant.sessionId,row.id)).toMatchObject({facts:['Fictional fact']})
    await expect(f.loadRecord(grant.sessionId,privateRow.id)).rejects.toThrow()
    f.recordDetail.mockImplementation(async()=>{f.load.mockResolvedValue({...view,records:[]});return {...grant,workplaceId:hospital.id,record:row,facts:['Fictional fact']}})
    await expect(f.loadRecord(grant.sessionId,row.id)).rejects.toThrow()
    f.load.mockImplementation(async()=>{f.getSession.mockResolvedValue({...f.session,active:{...f.session.active,ctxId:id(99)}});return view})
    await expect(f.api.load(grant.sessionId)).rejects.toThrow()
  })
  it('binds outcome submission to a confirmed closed event and requires receipt',async()=>{
    const f=emergency()
    await expect(f.api.outcome(closure.eventId,'Synthetic note')).rejects.toThrow()
    await f.api.end(grant.sessionId)
    await expect(f.api.outcome(id(99),'Synthetic note')).rejects.toThrow()
    expect(await f.api.load(grant.sessionId)).toEqual(closure)
    await f.api.outcome(closure.eventId,' Synthetic note ')
    expect(f.actions.outcome).toHaveBeenCalledExactlyOnceWith(closure.eventId,'Synthetic note')
    expect(await f.api.load(grant.sessionId)).toMatchObject({noteStatus:'submitted'})
    await expect(f.api.outcome(closure.eventId,'Repeat')).rejects.toThrow()
  })
  it('rejects late details after A confirms closure, not merely hides them',async()=>{
    const f=emergency()
    f.recordDetail.mockImplementation(async()=>{f.state.mockResolvedValue(closure);return {...grant,workplaceId:hospital.id,record:row,facts:['Fictional fact']}})
    await expect(f.loadRecord(grant.sessionId,row.id)).rejects.toThrow()
  })
})
