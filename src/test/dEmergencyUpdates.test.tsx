// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { EmergencyUpdates } from '../areas/hospital/EmergencyUpdates'
import { hospitalEmergencies } from '../data/supabase/a-hospital-emergencies'
import type { GetClient } from '../data/supabase/client'

afterEach(cleanup)
const id = (n:number) => '00000000-0000-4000-8000-' + String(n).padStart(12,'0')
const row = { id:id(4), type:'emergency.open', createdAt:'2026-12-22T04:00:00Z', read:false }
const page = { hospitalId:id(2), updates:[row], hasMore:false }
const list = 'a_list_hospital_emergency_updates'
const mark = 'a_mark_hospital_emergency_update_read'
const key = ['hospital-emergency-updates',id(1),id(2)]

function setup() {
  const client = new QueryClient()
  const active = { userId:id(1), ctxId:id(2), ctxType:'hospital', role:'hospital_admin', accountStatus:'active' }
  const getSession = async () => ({ active, expiresAt:new Date(Date.now()+60000).toISOString() })
  const rpc = vi.fn().mockResolvedValue({ data:page })
  const service = hospitalEmergencies((()=>({rpc})) as unknown as GetClient, 'admin',
    {getSession} as unknown as Parameters<typeof hospitalEmergencies>[2])
  const view = () => <QueryClientProvider client={client}>
    <EmergencyUpdates userId={active.userId} hospitalId={active.ctxId} service={service}/>
  </QueryClientProvider>
  return {client, active, rpc, view}
}

test('pages by opaque cursor and refreshes only after explicit acknowledgement', async () => {
  const {rpc,view} = setup()
  let read=false
  rpc.mockImplementation(async (name,args) => {
    if (name===mark) { read=true; return {data:true} }
    return { data:args.p_before ? {...page,updates:[{...row,id:id(5),read:true}]} :
      {...page,updates:[{...row,read}],hasMore:true} }
  })
  render(view())
  fireEvent.click(await screen.findByText('Older emergency updates'))
  await screen.findByText('Read')
  expect(rpc.mock.calls).toEqual([[list,{p_before:null}],[list,{p_before:row.id}]])
  expect(screen.queryByText('Older emergency updates')).toBeNull()
  fireEvent.click(screen.getByText('Mark read'))
  await waitFor(()=>expect(screen.getAllByText('Read')).toHaveLength(2))
  expect(rpc.mock.calls.filter(([name])=>name===mark)).toEqual([[mark,{p_id:row.id}]])
  expect(screen.queryByText('Mark read')).toBeNull()
})

test.each(['ctxId','userId'] as const)('discards a delayed page when %s changes',async field=>{
  const {client,active,rpc,view}=setup()
  let release!:()=>void
  rpc.mockImplementationOnce(()=>new Promise(resolve=>{release=()=>resolve({data:page})}))
  const {rerender}=render(view())
  await waitFor(()=>expect(rpc).toHaveBeenCalledTimes(1))
  active[field]=id(3)
  rpc.mockResolvedValue({data:{...page,hospitalId:active.ctxId,updates:[]}})
  rerender(view())
  await screen.findByText('No emergency updates yet.')
  await act(async()=>release())
  await waitFor(()=>expect(client.getQueryState(key)).toBeUndefined())
  expect(screen.queryByText('Mark read')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a late acknowledgement cannot refresh or hide another workplace',async()=>{
  const {rpc,view,active}=setup()
  const {rerender}=render(view())
  const button=await screen.findByText('Mark read')
  let release!:()=>void
  rpc.mockImplementationOnce(()=>new Promise(resolve=>{release=()=>resolve({data:true})}))
  fireEvent.click(button)
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith(mark,{p_id:row.id}))
  active.ctxId=id(3)
  rpc.mockResolvedValue({data:{...page,hospitalId:active.ctxId,updates:[]}})
  rerender(view())
  await screen.findByText('No emergency updates yet.')
  await act(async()=>release())
  expect(rpc).toHaveBeenCalledTimes(3)
  expect(screen.queryByRole('alert')).toBeNull()
})

test.each([{...page,hospitalId:id(9)}, {...page,updates:[{...row,patientName:'Hidden'}]},
  {...page,visitId:id(7)}, {...page,updates:[{...row,type:'clinical.note'}]}])(
  'rejects foreign or non-metadata pages before caching',async data=>{
    const {view,rpc,client}=setup()
    rpc.mockResolvedValue({data})
    render(view())
    await screen.findByRole('alert')
    expect(client.getQueryData(key)).toBeUndefined()
    expect(document.body.textContent).not.toMatch(/Hidden|clinical.note|Emergency access opened/)
  })

test('a suspended user loses visible rows on acknowledgement and must retry after recovery',async()=>{
  const {view,rpc,client,active}=setup()
  render(view())
  const button=await screen.findByText('Mark read')
  expect(document.body.textContent).not.toContain(row.id)
  expect(screen.queryByRole('link')).toBeNull()
  active.accountStatus='suspended'
  fireEvent.click(button)
  await screen.findByRole('alert')
  expect(screen.queryByText('Mark read')).toBeNull()
  expect(rpc).toHaveBeenCalledTimes(1)
  await waitFor(()=>expect(client.getQueryState(key)).toBeUndefined())
  active.accountStatus='active'
  fireEvent.click(screen.getByText('Retry emergency updates'))
  await screen.findByText('Mark read')
})

test('a rejected markRead receipt discards all pages without optimistic success',async()=>{
  const {view,rpc,client}=setup()
  render(view())
  const button=await screen.findByText('Mark read')
  rpc.mockResolvedValueOnce({data:false})
  fireEvent.click(button)
  await screen.findByRole('alert')
  expect(screen.queryByText('Read')).toBeNull()
  expect(screen.queryByText(/Emergency access opened/)).toBeNull()
  await waitFor(()=>expect(client.getQueryState(key)).toBeUndefined())
})

test('a foreign second page clears the visible first page',async()=>{
  const {view,rpc,client}=setup()
  rpc.mockResolvedValueOnce({data:{...page,hasMore:true}})
    .mockResolvedValueOnce({data:{...page,hospitalId:id(8)}})
  render(view())
  fireEvent.click(await screen.findByText('Older emergency updates'))
  await screen.findByRole('alert')
  expect(screen.queryByText('Mark read')).toBeNull()
  await waitFor(()=>expect(client.getQueryState(key)).toBeUndefined())
})
