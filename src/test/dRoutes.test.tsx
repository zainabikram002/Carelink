// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Routes } from 'react-router-dom'
import { portalRoutes, type PortalScreens } from '../areas/shared/PortalRoutes'

const auth = vi.hoisted(()=>({role:'patient',accountStatus:'active'}))
vi.mock('../auth/SessionProvider',()=>({
  useSession:()=>({session:{active:auth,roles:[auth.role]}})
}))
vi.mock('../data',()=>({site:'portal',data:{mode:'mock'}}))

afterEach(cleanup)
function open(path:string,role:string,status='active') {
  auth.role=role
  auth.accountStatus=status
  const slots = new Proxy({} as PortalScreens, {
    get:(_,key)=> <p>Mounted {String(key)}</p>,
  })
  render(<MemoryRouter initialEntries={[path]}><Routes>{portalRoutes(slots)}</Routes></MemoryRouter>)
}

it.each([
  ['/signup/patient','patient','patientRegistration'],
  ['/signup/doctor','doctor','doctorRegistration'],
  ['/app/patient/records','patient','patient'],
  ['/app/patient/appointments','patient','appointments'],
  ['/app/book/provider','patient','booking'],
  ['/lab/history','lab_staff','laboratory'],
  ['/app/doctor','doctor','doctor'],
  ['/app/doctor/schedule','doctor','schedule'],
  ['/app/doctor/patients','doctor','patients'],
  ['/app/doctor/patients/demo','doctor','clinical'],
  ['/app/doctor/emergency','doctor','emergency'],
  ['/app/doctor/profile','doctor','profile'],
  ['/app/doctor/clinic','doctor','clinic'],
])('selects %s for %s',(path,role,slot)=>{
  open(path,role)
  expect(screen.getByText('Mounted '+slot)).toBeTruthy()
})

it.each([
  ['main_admin','active'],['hospital_admin','active'],['patient','active'],['doctor','suspended'],
])('denies the clinical route to %s (%s)',(role,status)=>{
  open('/app/doctor/patients/demo',role,status)
  expect(screen.getByText(/403/)).toBeTruthy()
  expect(screen.queryByText(/Mounted/)).toBeNull()
})
