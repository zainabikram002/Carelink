import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDoctorReportAttachmentTransport } from '../backend/report-file-transport.ts'

const attachmentId = '10000000-0000-4000-8000-000000000001'
const scope = { sessionId: '20000000-0000-4000-8000-000000000002',
  workplaceId: '30000000-0000-4000-8000-000000000003' }
const reportScope = { patientId: '40000000-0000-4000-8000-000000000004', ...scope,
  recordId: '50000000-0000-4000-8000-000000000005' }

function transport(options: {
  rpcResult?: { data: unknown; error: unknown }
  invokeResult?: { data: unknown; error: unknown }
} = {}) {
  const calls: unknown[][] = []
  const client = {
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push(['rpc', name, args])
      return options.rpcResult ?? { data: { files: [] }, error: null }
    },
    functions: {
      async invoke(name: string, args: Record<string, unknown>) {
        calls.push(['invoke', name, args])
        return options.invokeResult ?? {
          data: { url: 'https://storage.example.test/signed', expiresAt: '2030-01-01T00:01:00Z' },
          error: null,
        }
      },
    },
  }
  const getClient = () => client
  return { api: createDoctorReportAttachmentTransport(getClient), calls }
}

test('doctor metadata request uses the authenticated scoped report RPC', async () => {
  const { api, calls } = transport()
  await api.listAuthorizedAttachments(reportScope)
  assert.deepEqual(calls, [['rpc', 'b_list_authorized_report_attachments', {
    p_patient_id: reportScope.patientId,
    p_session_id: scope.sessionId,
    p_workplace_id: scope.workplaceId,
    p_record_id: reportScope.recordId,
  }]])
})

test('doctor download sends attachment and current route session/workplace to the Edge Function', async () => {
  const { api, calls } = transport()
  await assert.deepEqual(await api.getSignedFileUrl(attachmentId, scope), {
    url: 'https://storage.example.test/signed', expiresAt: '2030-01-01T00:01:00Z',
  })
  assert.deepEqual(calls, [['invoke', 'b-report-download', {
    body: { attachmentId, sessionId: scope.sessionId, workplaceId: scope.workplaceId },
    headers: { 'Content-Type': 'application/json' },
  }]])
})

test('doctor download refuses missing scope and does not invoke the Edge Function', async () => {
  const { api, calls } = transport()
  await assert.rejects(api.getSignedFileUrl(attachmentId, { sessionId: '', workplaceId: scope.workplaceId }),
    /unavailable/)
  assert.deepEqual(calls, [])
})

test('doctor transport hides invocation failures and rejects malformed signed responses', async () => {
  const failure = transport({ invokeResult: { data: null, error: new Error('private backend detail') } })
  await assert.rejects(failure.api.getSignedFileUrl(attachmentId, scope), /Report download unavailable\./)
  const malformed = transport({ invokeResult: { data: { path: 'patient/report.pdf' }, error: null } })
  await assert.rejects(malformed.api.getSignedFileUrl(attachmentId, scope), /Report download unavailable\./)
})


test('invalid attachment or metadata identifiers never send a request', async () => {
  const { api, calls } = transport()
  await assert.rejects(api.getSignedFileUrl('invalid', scope), /unavailable/)
  await assert.rejects(api.listAuthorizedAttachments({ ...reportScope, patientId: '' }), /unavailable/)
  assert.deepEqual(calls, [])
})
