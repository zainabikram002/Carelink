// @vitest-environment jsdom
import {cleanup,render,screen,waitFor,fireEvent} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {afterEach,expect,test,vi} from 'vitest'
import {BookingUpdates} from '../areas/hospital/BookingUpdates'

afterEach(cleanup)
function setup() {
  const client = new QueryClient()
  const invalidate = vi.spyOn(client,'invalidateQueries')
  const row = {id:'event',type:'booked' as const,createdAt:'2026-12-22T10:00:00Z',read:false,patient:'Hidden'}
  const list = vi.fn(async(cursor?:string)=>({hospitalId:'first',updates:cursor?[]:[{...row}],hasMore:!cursor}))
  const markRead = vi.fn(async()=>{row.read=true})
  const view = (hospital:string)=><QueryClientProvider client={client}>
    <BookingUpdates scope={hospital} user="staff" hospital={hospital} load={async()=>({list,markRead})}/>
  </QueryClientProvider>
  return {...render(view('first')),view,markRead,list,invalidate,client}
}
test('refreshes schedule and stats, pages by event and requires explicit acknowledgement',async()=>{
  const {list,markRead,invalidate}=setup()
  await screen.findByText(/Appointment booked/)
  expect(screen.queryByText(/Hidden/)).toBeNull()
  expect(invalidate).toHaveBeenCalledWith({queryKey:['hospital-schedule','staff','first']})
  expect(invalidate).toHaveBeenCalledWith({queryKey:['admin','first','stats']})
  expect(markRead).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Older updates'))
  await waitFor(()=>expect(list).toHaveBeenCalledWith('event'))
  fireEvent.click(screen.getByText('Mark read'))
  await screen.findByText('Read')
  expect(markRead).toHaveBeenCalledWith('event')
})
test('switching workplaces drops the previous events and rejects mismatched results',async()=>{
  const {view,rerender,client}=setup()
  await screen.findByText('Mark read')
  expect(client.getQueryData(['booking-updates','staff','first','first'])).toBeDefined()
  rerender(view('second'))
  expect(screen.queryByText(/Appointment booked/)).toBeNull()
  await screen.findByRole('alert')
  await waitFor(()=>expect(client.getQueryData(['booking-updates','staff','first','first'])).toBeUndefined())
})
test('denied acknowledgement conceals the list',async()=>{
  const {markRead,client}=setup()
  markRead.mockRejectedValueOnce(new Error('denied'))
  fireEvent.click(await screen.findByText('Mark read'))
  await screen.findByRole('alert')
  expect(screen.queryByText(/Appointment booked/)).toBeNull()
  await waitFor(()=>expect(client.getQueryData(['booking-updates','staff','first','first'])).toBeUndefined())
})
