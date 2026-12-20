import type { Api, ModuleC, ModuleD } from '../../contract/api'
import type { Site } from '../../contract/enums'
import { createMockAuth } from './auth'
import { mockA } from './a'
import * as patientLab from './b'
import type { ModuleB } from '../../contract/api'
import { mockC } from './c'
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
  const bindC: (session: Api["auth"]) => ModuleC = mockC
  const bindD: (session: Api["auth"], target: Site) => ModuleD = mockD
  const api: Api = { ...mockA(auth), ...sessionBoundB(auth, createB(), site === 'portal'), ...bindC(auth), ...bindD(auth, site) }
  return { api, demo }
}

export function createMockApi(site: Site = 'portal'): Api {
  return createMockWorkspace(site).api
}
