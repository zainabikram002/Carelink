import type { Api, ModuleC, ModuleD } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { createMockAuth } from './auth'
import { mockA } from './a'
import * as patientLab from './b'
import type { ModuleB } from '../../contract/api'
import * as doctor from './c'
import { mockD } from './d'
import { sessionBoundB } from './session-bound'

// B supplies a fresh contract-only instance. Older snapshots expose only mockB.
function patientLabFactory(): ModuleB {
  const source: { createModuleBMock?: () => ModuleB; mockB?: () => ModuleB } = patientLab
  const create = source.createModuleBMock ?? source.mockB
  if (!create) throw new Error('Patient and lab mock factory missing')
  return create()
}

export function createMockWorkspace(site: Site, storage?: Storage, createB = patientLabFactory) {
  const { auth, demo } = createMockAuth(site, storage)
  // The C feature adds a richer booking adapter backed by the same mock store.
  type Booking = typeof doctor extends { createMockCWorkspace: (...args: never[]) => { booking: infer B } } ? B : never
  const source: {
    mockC: (session: Api['auth']) => ModuleC
    createMockCWorkspace?: (session: Api['auth']) => { api: ModuleC; booking: Booking }
  } = doctor
  const doctors = source.createMockCWorkspace?.(auth)
  const bindD: (session: Api["auth"], target: Site) => ModuleD = mockD
  const api: Api = { ...mockA(auth), ...sessionBoundB(auth, createB(), site === 'portal'), ...(doctors?.api ?? source.mockC(auth)), ...bindD(auth, site) }
  return { api, demo, booking: doctors?.booking }
}

export function createMockApi(site: Site = 'portal'): Api {
  return createMockWorkspace(site).api
}
