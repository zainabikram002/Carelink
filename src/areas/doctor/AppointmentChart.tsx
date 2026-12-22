import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, clinicalRpc, doctorReportTransport } from '../../data'
import type { Workplace } from '../../contract/types'
import type { AppointmentWithTime } from '../booking/backend/rpc'
import { createScopedClinicalPort, createScopedPatientReads, openBookedAppointment } from './backend/shared-workplace-port'
import { useVerifiedChart } from './useVerifiedChart'
import { ClinicalRecords } from './pages/ClinicalPages'
import type { CareRoute } from './clinical'
import { createSignedReportFilePort } from './backend/report-file-port'

export function AppointmentChart({ visit, ctx, userId, back }: {
  visit: AppointmentWithTime; ctx: Workplace; userId: string; back: () => void
}) {
  const current = useRef(false)
  const activeGrant = useRef<string | null>(null)
  useEffect(() => {
    current.current = true
    return () => {
      current.current = false
      const id = activeGrant.current
      activeGrant.current = null
      if (id) void api.access.endAccessSession(id).catch(() => undefined)
    }
  }, [])
  const open = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async () => {
      const result = await openBookedAppointment(api, visit.id, visit.patientId, ctx)
      if (!current.current) {
        await api.access.endAccessSession(result.id)
        throw new Error('Visit closed')
      }
      activeGrant.current = result.id
      return result
    },
  })
  const grant = open.data
  if (!clinicalRpc) return <p>Chart access requires a live authorized appointment session.</p>
  if (!grant) return <section className="space-y-3 rounded-card border border-line bg-white p-5">
    <h2 className="font-bold">Appointment access</h2>
    <p>Request access to shared records for this scheduled consultation. Access is audited.</p>
    <button className="rounded-control bg-navy px-4 py-2 text-white" disabled={open.isPending}
      onClick={() => open.mutate()}>Request appointment access</button>
    {open.isError && <p role="alert">Access could not be confirmed. Check the appointment and your workplace.</p>}
  </section>
  const route: CareRoute = { id: grant.id, patientId: grant.patientId, workplaceId: ctx.id,
    accessType: 'appointment', expiresAt: grant.expiresAt, active: true,
    label: '', visit: visit.visitType, maskedRef: '' }
  return <Chart key={grant.id} route={route} ctx={ctx} userId={userId} back={() => { activeGrant.current = null; back() }} />
}

function Chart({ route, ctx, userId, back }: { route: CareRoute; ctx: Workplace; userId: string; back: () => void }) {
  const [ended, setEnded] = useState(false)
  const reportFiles = useMemo(() => {
    const origin = import.meta.env.VITE_SUPABASE_URL
    if (!doctorReportTransport || typeof origin !== 'string' || !origin) return undefined
    return createSignedReportFilePort(doctorReportTransport, route, origin)
  }, [route])
  const reads = createScopedPatientReads(api, route, ctx, userId, clinicalRpc!)
  const { chart, revision, refresh, lock } = useVerifiedChart(reads.chart, route.id, route.expiresAt, ended)
  const actions = createScopedClinicalPort(api, route, ctx, userId, clinicalRpc!, Date.now, lock)
  if (ended) return <p>Chart closed. Verify session status before reopening.</p>
  return <ClinicalRecords key={revision} workplaceId={ctx.id} workplace="Active workplace"
    switchAccess={() => void api.access.endAccessSession(route.id).then(back).catch(() => setEnded(true))}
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
    endSession={async id => {
      if (id !== route.id) throw new Error('Unexpected session')
      lock()
      await api.access.endAccessSession(id)
      setEnded(true)
      back()
    }}
    review={actions.review} mode="supabase"
    reportFiles={reportFiles}
    clinicalActions={{ api: actions, icdCodes: [], formulary: [], fictionalDemo: false }} />
}
