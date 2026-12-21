import type { LabSubmissionDetail } from '../patient/service'

export interface LabDuplicateCandidate {
  carelinkId: string
  testName: string
  testDate: string
}

const duplicateWindowMs = 24 * 60 * 60 * 1000

function sameReportIdentity(item: LabSubmissionDetail, candidate: LabDuplicateCandidate) {
  return item.carelinkId.trim().toUpperCase() === candidate.carelinkId.trim().toUpperCase() &&
    item.testName.trim().replace(/\s+/g, ' ').toLowerCase() === candidate.testName.trim().replace(/\s+/g, ' ').toLowerCase() &&
    item.testDate === candidate.testDate
}

export function isPreviouslyDeclinedReport(
  history: readonly LabSubmissionDetail[],
  candidate: LabDuplicateCandidate,
): boolean {
  return history.some(item => item.status === 'declined' && sameReportIdentity(item, candidate))
}

export function isDuplicateReport(
  history: readonly LabSubmissionDetail[],
  candidate: LabDuplicateCandidate,
  now = Date.now(),
): boolean {
  return history.some(item => {
    const age = now - Date.parse(item.submittedAt)
    return age >= 0 && age <= duplicateWindowMs && sameReportIdentity(item, candidate)
  })
}

export function labNotificationTarget(submissionId: string) {
  return `/lab/history#${encodeURIComponent(submissionId)}`
}
