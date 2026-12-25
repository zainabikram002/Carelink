import type { ModuleA, ModuleB } from '../../contract/api'
import { ApiError } from '../../contract/errors'
import { createFixtures } from './fixtures'

// B's current demo represents one patient and one staff workplace. Keep its
// private mock helpers out of the shared API and recheck after each role change.
type Access = 'patient' | 'lab_staff' | 'doctor' | 'signup'
const fixtures = createFixtures()

async function requireBAccess(auth: ModuleA['auth'], portal: boolean, role: Access) {
  if (role === 'signup') {
    if (!portal) throw new ApiError('FORBIDDEN')
    return
  }
  const active = (await auth.getSession())?.active
  if (!active) throw new ApiError('UNAUTHENTICATED')
  if (!portal || active.role !== role || active.accountStatus !== 'active' ||
      (role === 'patient' && active.userId !== fixtures.amina.userId) ||
      (role === 'lab_staff' && (!active.ctxId || active.ctxId !== fixtures.labs[0]?.id))) {
    throw new ApiError('FORBIDDEN')
  }
  // Never infer doctor access from a role alone.
  if (role === 'doctor') throw new ApiError('NO_ACTIVE_SESSION')
}

export function createBGuard(auth: ModuleA['auth'], portal: boolean) {
  return function guard<Args extends unknown[], Result>(
    role: Access,
    call: (...args: Args) => Promise<Result>,
  ) {
    return async (...args: Args) => {
      await requireBAccess(auth, portal, role)
      return call(...args)
    }
  }
}

export function sessionBoundB(auth: ModuleA['auth'], source: ModuleB, portal: boolean): ModuleB {
  const guard = createBGuard(auth, portal)
  const { patient: p, records: r, lab: l } = source
  return {
    patient: {
      registerPatient: guard('signup', p.registerPatient),
      transitionMinorToAdult: guard('patient', p.transitionMinorToAdult),
      getProfile: guard('patient', p.getProfile),
      updateProfile: guard('patient', p.updateProfile),
      getOverview: guard('patient', p.getOverview),
      getHealthProfile: guard('patient', p.getHealthProfile),
      upsertEmergencyProfile: guard('patient', p.upsertEmergencyProfile),
      getAccessActivity: guard('patient', p.getAccessActivity),
    },
    records: {
      createMedicalRecord: guard('doctor', r.createMedicalRecord),
      updateMedicalRecord: guard('doctor', r.updateMedicalRecord),
      addRecordAddendum: guard('doctor', r.addRecordAddendum),
      setRecordVisibility: guard('patient', r.setRecordVisibility),
      quarantineRecord: guard('patient', r.quarantineRecord),
      submitCorrectionRequest: guard('patient', r.submitCorrectionRequest),
      listTimeline: guard('patient', r.listTimeline),
      getRecord: guard('patient', r.getRecord),
      getSignedFileUrl: guard('patient', r.getSignedFileUrl),
      uploadExternal: guard('patient', r.uploadExternal),
      listDoctorTimeline: guard('doctor', r.listDoctorTimeline),
      getEmergencySummary: guard('doctor', r.getEmergencySummary),
    },
    lab: {
      labVerifyPatient: guard('lab_staff', l.labVerifyPatient),
      submit: guard('lab_staff', l.submit),
      decideLabSubmission: guard('patient', l.decideLabSubmission),
      cancelLabSubmission: guard('lab_staff', l.cancelLabSubmission),
    },
  }
}
