// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { pendingC } from '../data/pending'
import { SlotCreator } from '../areas/hospital/SlotCreator'

afterEach(cleanup)
function mount(manage = vi.fn(async () => undefined)) {
  render(<QueryClientProvider client={new QueryClient()}>
    <SlotCreator doctorId="doctor" hospitalId="hospital" manage={manage}/>
  </QueryClientProvider>)
  return manage
}
function submit(end:string) {
  fireEvent.change(screen.getByLabelText(/Start/),{target:{value:'2099-01-01T10:00'}})
  fireEvent.change(screen.getByLabelText(/End/),{target:{value:end}})
  fireEvent.click(screen.getByText('Create slot'))
}
it('passes only the scoped slot metadata in UTC',async()=>{
  const manage=mount()
  submit('2099-01-01T10:30')
  await screen.findByText('Slot created.')
  expect(manage).toHaveBeenCalledWith('create',{doctorId:'doctor',locationId:'hospital',
    startsAt:'2099-01-01T05:00:00.000Z',endsAt:'2099-01-01T05:30:00.000Z'})
})
it('rejects reversed times before writing',async()=>{
  const manage=mount()
  submit('2099-01-01T09:30')
  await screen.findByRole('alert')
  expect(manage).not.toHaveBeenCalled()
})
it('keeps creation unavailable without C',()=>{
  render(<QueryClientProvider client={new QueryClient()}>
    <SlotCreator doctorId="doctor" hospitalId="hospital" manage={pendingC.booking.manageHospitalSlots}/>
  </QueryClientProvider>)
  expect(screen.queryByText('Create slot')).toBeNull()
})
