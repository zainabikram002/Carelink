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
  const api={load,outcome} as unknown as EmergencyPort
  render(<EmergencyAccess api={api} contextKey="doctor-hospital" workplaceId="hospital" workplace="Fictional Hospital"
    eligible privateCategories={[]} mode="supabase" recoverSession={()=>{}} existing={{sessionId:'session',patientRef:'patient'}} />)
  return {load,outcome}
}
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
