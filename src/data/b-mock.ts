// B-owned bridge keeps area components on the shared API boundary while exposing
// B-only mock operations that do not yet have frozen shared contract methods.
export { getModuleBMock } from './mock/b'
export type { LabSubmissionDetail, ModuleBMock, PatientConsentItem, PatientRecordAttachment, TimelineFilterOptions } from './mock/b'
