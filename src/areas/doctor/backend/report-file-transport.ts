import type { ReportAttachmentTransport } from './report-file-port'
// Narrow structural port: A injects its already-authenticated Portal client. No
// dependency on A's internal modules or direct client construction in C.
type ClientResult = { data: unknown; error: unknown }
export type ReportClientGetter = () => {
  rpc(name: string, args: Record<string, string>): PromiseLike<ClientResult>
  functions: { invoke(name: string, options: { body: Record<string, string>; headers: Record<string, string> }): PromiseLike<ClientResult> }
}

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const validId = (id: string) => typeof id === 'string' && uuid.test(id)

type SignedResponse = { url: string; expiresAt: string }

function signedResponse(value: unknown): SignedResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Report download unavailable.')
  }
  const result = value as Record<string, unknown>
  if (typeof result.url !== 'string' || !result.url.startsWith('https://') ||
      typeof result.expiresAt !== 'string' || !Number.isFinite(Date.parse(result.expiresAt))) {
    throw new Error('Report download unavailable.')
  }
  return { url: result.url, expiresAt: result.expiresAt }
}

/** Uses the portal's authenticated Supabase client for both scoped RPCs and Edge invocation. */
export function createDoctorReportAttachmentTransport(getClient: ReportClientGetter): ReportAttachmentTransport {
  return {
    async listAuthorizedAttachments(scope) {
      if (![scope.patientId, scope.sessionId, scope.workplaceId, scope.recordId].every(validId)) {
        throw new Error('Report attachments unavailable.')
      }
      const { data, error } = await getClient().rpc('b_list_authorized_report_attachments', {
        p_patient_id: scope.patientId,
        p_session_id: scope.sessionId,
        p_workplace_id: scope.workplaceId,
        p_record_id: scope.recordId,
      })
      if (error) throw new Error('Report attachments unavailable.')
      return data
    },
    async getSignedFileUrl(attachmentId, scope) {
      if (![attachmentId, scope.sessionId, scope.workplaceId].every(validId)) {
        throw new Error('Report download unavailable.')
      }
      const { data, error } = await getClient().functions.invoke('b-report-download', {
        body: {
          attachmentId,
          sessionId: scope.sessionId,
          workplaceId: scope.workplaceId,
        },
        headers: { 'Content-Type': 'application/json' },
      })
      if (error) throw new Error('Report download unavailable.')
      return signedResponse(data)
    },
  }
}
