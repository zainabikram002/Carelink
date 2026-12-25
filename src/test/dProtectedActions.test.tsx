// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '../contract/errors'
import { Investigation, OrganizationStatus, Policies } from '../areas/admin/ProtectedActions'
import { ToastProvider } from '../ui/components'

afterEach(cleanup)
function mount(children: ReactNode) {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}})
  render(<QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider>)
  return userEvent.setup()
}
const denied = async () => {throw new ApiError('REAUTH_REQUIRED')}
async function submit(user:ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Reason'),'  Review completed  ')
  await user.type(screen.getByLabelText('Confirm your password'),'test-only')
  await user.click(screen.getByRole('button',{name:'Confirm change'}))
}

test.each(['hospital','laboratory'] as const)('confirms exact %s status transition and clears password on denial',async kind=>{
  const save = vi.fn(denied)
  const status = kind==='hospital'?'active':'suspended'
  const user = mount(<OrganizationStatus kind={kind} id="org" name="Demo" status={status} submit={save}/>)
  await user.click(screen.getByText(kind==='hospital'?'Suspend Demo':'Reactivate Demo'))
  await submit(user)
  expect(save).toHaveBeenCalledWith({kind:'organization_status',organizationType:kind,organizationId:'org',expectedStatus:status,
    status:status==='active'?'suspended':'active',reason:'Review completed'},'test-only')
  expect((screen.getByLabelText('Confirm your password') as HTMLInputElement).value).toBe('')
  expect(screen.queryByText('Change saved.')).toBeNull()
})

test('shows published policy metadata without enabling unsupported changes',async()=>{
  mount(<Policies scope="admin" service={{read:async()=>[{policyType:'terms',version:'v6',contentSha256:'a'.repeat(64),createdAt:'2026-12-20T00:00:00Z'}]}}/>)
  await screen.findByText(/terms · v6/)
  expect(screen.queryByRole('spinbutton')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

test('resolved investigation history is read only',async()=>{
  const user = mount(<Investigation scope="admin" id="case" service={{close:denied,history:async()=>({
    id:'case',resolvedAt:'2026-12-20T00:00:00Z',notes:[],
  })}}/>)
  await user.click(screen.getByText('Investigation history'))
  await screen.findByText(/Resolved/)
  expect(screen.queryByText(/Close flag/)).toBeNull()
})

test('refuses unrelated investigation notes and hides closure on failure',async()=>{
  const user = mount(<Investigation scope="admin" id="case" service={{close:denied,history:async()=>({id:'other',resolvedAt:null,notes:[
    {id:'1',flagId:'other',note:'Unrelated',createdAt:'2026-12-20T00:00:00Z'},
  ]})}}/>)
  await user.click(screen.getByText('Investigation history'))
  await waitFor(()=>expect(screen.getByText(/History unavailable/)).toBeTruthy())
  expect(screen.queryByText(/Unrelated|Close flag/)).toBeNull()
})

test('loads only selected flag history before allowing a closure request',async()=>{
  const save = vi.fn(denied)
  const user = mount(<Investigation scope="admin" id="case" service={{close:save,history:async flagId=>({id:flagId,resolvedAt:null,notes:[
    {id:'1',flagId,note:'Checked timing',createdAt:'2026-12-20T00:00:00Z'},
  ]})}}/>)
  await user.click(screen.getByText('Investigation history'))
  await user.click(await screen.findByText('Close flag case'))
  await submit(user)
  expect(save).toHaveBeenCalledWith({kind:'investigation_close',flagId:'case',expectedResolvedAt:null,reason:'Review completed'},'test-only')
})

test('publication requires acknowledgement and a fresh password after a denied attempt',async()=>{
  const publish=vi.fn(denied)
  const user=mount(<Policies scope="reviewer" service={{read:async()=>[],publish}}/>)
  const confirm=await screen.findByText('Confirm and publish demo-terms-v2')
  const password=screen.getByLabelText('Confirm your password') as HTMLInputElement
  await user.type(password,'fictional-only')
  await user.click(confirm)
  expect(publish).not.toHaveBeenCalled()
  await user.click(screen.getByRole('checkbox'))
  await user.click(confirm)
  await screen.findByRole('alert')
  expect(publish).toHaveBeenCalledWith('terms','fictional-only')
  expect(password.value).toBe('')
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
})
