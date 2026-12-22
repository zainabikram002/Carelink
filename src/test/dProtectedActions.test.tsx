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

test('requires an in-range policy value and binds confirmation to its expected value',async()=>{
  const save = vi.fn(denied)
  const user = mount(<Policies scope="admin" service={{read:async()=>[
    {key:'fixture',label:'Test limit',unit:'minutes',value:10,min:1,max:15},
  ],submit:save}}/>)
  const input = await screen.findByRole('spinbutton')
  await user.clear(input)
  await user.type(input,'22')
  expect(screen.queryByText('Update Test limit')).toBeNull()
  await user.clear(input)
  await user.type(input,'12')
  await user.click(screen.getByText('Update Test limit'))
  await submit(user)
  expect(save).toHaveBeenCalledWith({kind:'platform_setting',key:'fixture',expectedValue:10,value:12,reason:'Review completed'},'test-only')
})

test('refuses unrelated investigation notes and hides closure on failure',async()=>{
  const user = mount(<Investigation scope="admin" id="case" service={{close:denied,history:async()=>[
    {id:'1',flagId:'other',note:'Unrelated',createdAt:'2026-12-20T00:00:00Z'},
  ]}}/>)
  await user.click(screen.getByText('Investigation history'))
  await waitFor(()=>expect(screen.getByText(/History unavailable/)).toBeTruthy())
  expect(screen.queryByText(/Unrelated|Close flag/)).toBeNull()
})

test('loads only selected flag history before allowing a closure request',async()=>{
  const save = vi.fn(denied)
  const user = mount(<Investigation scope="admin" id="case" service={{close:save,history:async flagId=>[
    {id:'1',flagId,note:'Checked timing',createdAt:'2026-12-20T00:00:00Z'},
  ]}}/>)
  await user.click(screen.getByText('Investigation history'))
  await user.click(await screen.findByText('Close flag case'))
  await submit(user)
  expect(save).toHaveBeenCalledWith({kind:'investigation_close',flagId:'case',expectedResolvedAt:null,reason:'Review completed'},'test-only')
})
