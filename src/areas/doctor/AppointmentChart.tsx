import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, clinicalRpc } from '../../data'
import type { Workplace } from '../../contract/types'
import type { AppointmentWithTime } from '../booking/backend/rpc'
import { createScopedClinicalPort, createScopedPatientReads, createScopedAppointmentReportFiles, openBookedAppointment } from './backend/shared-workplace-port'
import { useVerifiedChart } from './useVerifiedChart'
import { ClinicalRecords } from './pages/ClinicalPages'
import type { CareRoute } from './clinical'
import type { ReportAttachmentTransport } from './backend/report-file-port'

// Only the Portal composition may supply this after A/B release approval.
export type AppointmentReportService = { transport: ReportAttachmentTransport; storageOrigin: string }

export function AppointmentChart({ visit, ctx, userId, back, reportService }: {
  visit: AppointmentWithTime; ctx: Workplace; userId: string; back: () => void; reportService?: AppointmentReportService
}) {
  const current = useRef(false)
  const activeGrant = useRef<string | null>(null)
  const closeInFlight = useRef(false)
  useEffect(() => {
    current.current = true
    return () => {
      current.current = false
      const id = activeGrant.current
      activeGrant.current = null
      if (id && !closeInFlight.current) void api.access.endAccessSession(id).catch(() => undefined)
    }
  }, [])
  const open = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async () => {
      const result = await openBookedAppointment(api, visit.id, visit.patientId, ctx, Date.now, userId)
      if (!current.current) {
        await api.access.endAccessSession(result.id).catch(() => undefined)
        throw new Error('Visit closed')
      }
      activeGrant.current = result.id
      return result
    },
  })
  const grant = open.data
  const returnButton = <button type="button" className="rounded-control border border-line px-4 py-2" onClick={back}>Back to my patients</button>
  if (!clinicalRpc) return <section className="space-y-3 rounded-card border border-line bg-white p-5">
    <h2 className="font-bold">Appointment access</h2>
    <p>Chart access requires a live authorized appointment session.</p>{returnButton}
  </section>
  if (!grant) return <section className="space-y-3 rounded-card border border-line bg-white p-5">
    <h2 className="font-bold">Appointment access</h2>
    <p>Request access to shared records for this scheduled consultation. Access is audited.</p>
    <button className="rounded-control bg-navy px-4 py-2 text-white" disabled={open.isPending}
      onClick={() => open.mutate()}>Request appointment access</button>
    {returnButton}
    {open.isError && <p role="alert">Access could not be confirmed. Check the appointment and your workplace.</p>}
  </section>
  const route: CareRoute = { id: grant.id, patientId: grant.patientId, workplaceId: ctx.id,
    accessType: 'appointment', expiresAt: grant.expiresAt, active: true,
    label: '', visit: visit.visitType, maskedRef: '' }
  async function closeGrant(id: string) {
    if (id !== activeGrant.current || closeInFlight.current) throw new Error('Session closure unavailable')
    closeInFlight.current = true
    try {
      await api.access.endAccessSession(id)
      if (activeGrant.current === id) activeGrant.current = null
      if (current.current) back()
    } finally {
      closeInFlight.current = false
    }
  }
  return <Chart key={grant.id} route={route} ctx={ctx} userId={userId} closeGrant={closeGrant} back={back} reportService={reportService} />
}

function Chart({ route, ctx, userId, closeGrant, back, reportService }: { route: CareRoute; ctx: Workplace; userId: string; closeGrant: (id: string) => Promise<void>; back: () => void; reportService?: AppointmentReportService }) {
  const [closure, setClosure] = useState<'open' | 'closing' | 'failed' | 'closed'>('open')
  const closing = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const reads = createScopedPatientReads(api, route, ctx, userId, clinicalRpc!)
  const { chart, revision, refresh, lock } = useVerifiedChart(reads.chart, route.id, route.expiresAt, closure !== 'open')
  const actions = createScopedClinicalPort(api, route, ctx, userId, clinicalRpc!, Date.now, lock)
  const reportFiles = useMemo(() => {
    if (!reportService) return undefined
    try {
      return createScopedAppointmentReportFiles(api, route, ctx, userId, reportService.transport, reportService.storageOrigin)
    } catch { return undefined }
  }, [route, ctx, userId, reportService])
  // Both explicit exit paths conceal records before sending the closure RPC.
  // A transport failure never restores a previous clinical snapshot.
  async function close(id: string) {
    if (id !== route.id || closing.current || closure === 'closed') return
    closing.current = true
    lock()
    setClosure('closing')
    try {
      await closeGrant(id)
      if (mounted.current) setClosure('closed')
    } catch {
      if (mounted.current) setClosure('failed')
    } finally { closing.current = false }
  }
  if (closure !== 'open') return <section className="space-y-3 rounded-card border border-line bg-white p-5">
    <h2 className="font-bold">Chart concealed</h2>
    {closure === 'closing' ? <p role="status">Confirming session closure…</p> :
      closure === 'closed' ? <p role="status">Session ended.</p> : <p role="alert">Session closure could not be confirmed. Records remain hidden. Retry closure before continuing.</p>}
    {closure === 'failed' && <button type="button" className="rounded-control border border-line px-4 py-2" onClick={() => void close(route.id)}>Retry ending access</button>}
    {closure !== 'closing' && <button type="button" className="rounded-control border border-line px-4 py-2" onClick={back}>Back to my patients</button>}
  </section>
  return <ClinicalRecords key={revision} workplaceId={ctx.id} workplace="Active workplace"
    switchAccess={() => void close(route.id)}
    expectedSessionId={route.id} expectedPatientId={route.patientId}
    chart={chart} retry={refresh}
    loadRecordDetail={async id => {
      try {
        return await reads.loadRecordDetail(id)
      } catch (error) {
        lock()
        throw error
      }
    }}
    endSession={close}
    review={actions.review} mode="supabase" reportFiles={reportFiles}
    clinicalActions={{ api: actions, icdCodes: [], formulary: [], fictionalDemo: false }} />
}
