// @vitest-environment jsdom
import {afterEach,expect,test,vi} from 'vitest'
import {cleanup,render,screen} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {PolicyLimits} from '../areas/admin/PolicyLimits'
import {storedLimits} from '../data/supabase/d-operations'
import {supabaseD} from '../data/supabase/d'
import type {GetClient} from '../data/supabase/client'

afterEach(cleanup)
const row={key:'login_attempts',unit:'attempts',min:1,max:5,value:4,label:'Hidden label'}
test('stored values are separate from defaults and never editable',async()=>{
  const read=vi.fn(async()=>storedLimits.parse([row]))
  render(<QueryClientProvider client={new QueryClient()}><PolicyLimits scope="admin" read={read}/></QueryClientProvider>)
  await screen.findByText('4 attempts')
  expect(screen.getByText(/5 failed attempts/)).toBeTruthy()
  expect(screen.queryByText(/Hidden label/)).toBeNull()
  expect(screen.queryByRole('spinbutton')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})
test('settings reject changed units, bounds, invalid values, duplicates and unknown fields',()=>{
  for(const change of [{unit:'hours'},{min:0},{max:9},{value:1.5},{value:0},{value:6},{key:'unapproved'},{patientId:'hidden'}])
    expect(storedLimits.safeParse([{...row,...change}]).success).toBe(false)
  expect(storedLimits.safeParse([row,row]).success).toBe(false)
})
test('only scoped hospital counts and masked emergency metadata reach the client cache',async()=>{
  const rpc=vi.fn()
  const {admin}=supabaseD((()=>({rpc})) as unknown as GetClient)
  rpc.mockResolvedValueOnce({data:{pending:3,emergencies:8,otherHospital:'private'}})
  expect(await admin.getHospitalStats()).toEqual({pending:3})
  const event={id:'00000000-0000-4000-8000-000000000001',doctorUserId:'00000000-0000-4000-8000-000000000002',
    openedAt:'2026-12-22T00:00:00+00:00',patientMaskedId:'CL-••••-0042',status:'awaiting_review'}
  rpc.mockResolvedValueOnce({data:[{...event,diagnosis:'hidden',patientId:'private'}]})
  expect(await admin.getEmergencyFeed()).toEqual([event])
  rpc.mockResolvedValueOnce({data:[{...event,patientMaskedId:'CL-DEMO-0042'}]})
  await expect(admin.getEmergencyFeed()).rejects.toThrow()
})
