// Development-only B operations. Even a retained callback rechecks the current login.
import { api, site } from './index'
import { getModuleBMock } from './mock/b'
import { createBGuard } from './mock/session-bound'

export function privateBExtras() {
  const mock = getModuleBMock()
  if (!mock) throw new Error('Module B mock adapter was not initialized.')
  const guard = createBGuard(api.auth, site === 'portal')
  return {
    patient: {
      registerMinor: guard('signup', mock.patient.registerMinor),
      listConsentHistory: guard('patient', mock.patient.listConsentHistory),
      listIncoming: guard('patient', mock.lab.listIncoming),
      listAttachments: guard('patient', mock.records.listAttachments),
      timelineFilterOptions: guard('patient', mock.timelineFilterOptions.list),
      issueToken: guard('patient', mock.patientHealthCard.issueToken),
      revokeToken: guard('patient', mock.patientHealthCard.revokeToken),
      listNotifications: guard('patient', mock.inbox.list),
      markNotificationRead: guard('patient', mock.inbox.markRead),
      markAllNotificationsRead: guard('patient', mock.inbox.markAllRead),
    },
    lab: {
      listOwnSubmissions: guard('lab_staff', mock.lab.listOwnSubmissions),
      getWorkspace: guard('lab_staff', mock.lab.getWorkspace),
      listNotifications: guard('lab_staff', mock.lab.listNotifications),
      markNotificationRead: guard('lab_staff', mock.lab.markNotificationRead),
      markAllNotificationsRead: guard('lab_staff', mock.lab.markAllNotificationsRead),
    },
  }
}

export type { LabSubmissionDetail, PatientConsentItem, PatientRecordAttachment, TimelineFilterOptions } from './mock/b'
