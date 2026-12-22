// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach,expect,test,vi} from 'vitest'
import {EmergencyAccess} from '../src/areas/doctor/pages/EmergencyAccess'
import type {EmergencyPort} from '../src/areas/doctor/backend/emergency-port'
import type {EmergencyView} from '../src/areas/doctor/emergency'

afterEach(cleanup)
function fixture(overdue=false){
  const closed={status:'closed',sessionId:'session',eventId:'event',workplaceId:'hospital',
    maskedRef:'Event fixture',noteStatus:'required',noteDueAt:new Date(Date.now()+(overdue?-1000:60000)).toISOString()} as const
  const load=vi.fn<()=>Promise<EmergencyView>>().mockResolvedValue(closed)
  const outcome=vi.fn().mockImplementation(async()=>{load.mockResolvedValue({...closed,noteStatus:'submitted'})})
  const api={load,recover:load,outcome} as unknown as EmergencyPort
  render(<EmergencyAccess api={api} contextKey="doctor-hospital" workplaceId="hospital" workplace="Fictional Hospital"
    eligible privateCategories={[]} mode="supabase" recoverSession={()=>{}} existing={{sessionId:'session',patientRef:'patient'}} />)
  return {load,outcome}
}
test('confirmed-phone match clears the phone and renders only the masked identity',async()=>{
  const matchCareLinkId=vi.fn().mockResolvedValue({patientRef:'opaque-reference',maskedRef:'CL-****42'})
  const api={load:vi.fn(),recover:vi.fn(),outcome:vi.fn(),matchCareLinkId} as unknown as EmergencyPort
  render(<EmergencyAccess api={api} contextKey="doctor-hospital" workplaceId="hospital" workplace="Fictional Hospital"
    eligible privateCategories={[]} mode="supabase" recoverSession={()=>{}} />)
  fireEvent.change(screen.getByLabelText('CareLink ID'),{target:{value:'CL-DEMO-0042'}})
  const phone=screen.getByLabelText(/Patient phone confirmed/) as HTMLInputElement
  fireEvent.change(phone,{target:{value:'+923000000000'}})
  fireEvent.click(screen.getByRole('button',{name:'Confirm patient reference'}))
  await screen.findByText('CL-****42')
  expect(matchCareLinkId).toHaveBeenCalledExactlyOnceWith('CL-DEMO-0042','+923000000000')
  expect(phone.value).toBe('')
})
test('a stale identity response is discarded after the doctor context changes',async()=>{
  let resolveMatch!:(value:{patientRef:string;maskedRef:string})=>void
  const matchCareLinkId=vi.fn(()=>new Promise<{patientRef:string;maskedRef:string}>(resolve=>{resolveMatch=resolve}))
  const api={load:vi.fn(),recover:vi.fn(),outcome:vi.fn(),matchCareLinkId} as unknown as EmergencyPort
  const props={api,workplaceId:'hospital',workplace:'Fictional Hospital',eligible:true,privateCategories:[],mode:'supabase' as const,recoverSession:()=>{}}
  const rendered=render(<EmergencyAccess {...props} contextKey="first" />)
  fireEvent.change(screen.getByLabelText('CareLink ID'),{target:{value:'CL-DEMO-0042'}})
  fireEvent.change(screen.getByLabelText(/Patient phone confirmed/),{target:{value:'+923000000000'}})
  fireEvent.click(screen.getByRole('button',{name:'Confirm patient reference'}))
  rendered.rerender(<EmergencyAccess {...props} contextKey="second" />)
  resolveMatch({patientRef:'opaque-reference',maskedRef:'CL-****42'})
  await new Promise(resolve=>setTimeout(resolve,0))
  expect(screen.queryByText('CL-****42')).toBeNull()
})
test('the closed session displays only the outcome flow and confirms the submitted receipt',async()=>{
  const {outcome}=fixture()
  await screen.findByText('Emergency session ended')
  expect(screen.queryByText('Emergency summary')).toBeNull()
  fireEvent.change(screen.getByLabelText('Outcome note'),{target:{value:'Synthetic outcome'}})
  fireEvent.click(screen.getByRole('button',{name:'Submit outcome note'}))
  await screen.findByText('Outcome note submitted.')
  expect(outcome).toHaveBeenCalledExactlyOnceWith('event','Synthetic outcome')
})
test('an expired outcome deadline does not allow submission even if the receipt still says required',async()=>{
  const {outcome}=fixture(true)
  await screen.findByText('Outcome note overdue. The submission window has closed.')
  expect(screen.queryByRole('button',{name:'Submit outcome note'})).toBeNull()
  expect(outcome).not.toHaveBeenCalled()
})
