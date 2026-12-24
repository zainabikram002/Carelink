import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { Activity, Bell, CalendarDays, Copy, FileText, HeartPulse, Home, LogOut, Shield, UserRound, WalletCards } from 'lucide-react'
import { ApiError } from '../../contract/errors'
import type { AccessActivity, HealthProfile, MedicalRecord, PatientProfile, TimelineFilters, TimelineItem, UUID } from '../../contract/types'
import { isPatientMockMode, labService, patientNotificationTarget, patientService } from './service'
import { AccessibleActionDialog } from './AccessibleActionDialog'
import { downloadPatientActivityCsv, downloadPatientRecordsCsv, downloadPatientRecordsJson, downloadPatientRecordsPdf } from './record-export'
import { downloadPatientAccountJson, downloadPatientAccountPdf } from './account-export'
import { localDateInputValue, patientProfileUpdateFields, validateHealthProfile, validateReportDate } from './validation'
import { exportPatientAccountData } from './service'
import './patient.css'
import { PatientExplainer } from './ai/PatientExplainer'
import { patientInsightsAvailable } from './ai/reader'

const root = '/app/patient'
const nav = [
  { slug: '', title: 'Overview', icon: Home },
  { slug: '/records', title: 'Medical records', icon: FileText },
  { slug: '/appointments', title: 'Appointments', icon: CalendarDays },
  { slug: '/privacy', title: 'Privacy and sharing', icon: Shield },
  { slug: '/card', title: 'Health card', icon: WalletCards },
  { slug: '/health-profile', title: 'Health profile', icon: HeartPulse },
  { slug: '/activity', title: 'Activity', icon: Activity },
  { slug: '/notifications', title: 'Inbox', icon: Bell },
  { slug: '/settings', title: 'Account settings', icon: UserRound },
]

function when(value: string) {
  return new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' }).format(new Date(value))
}

function accessTypeLabel(type: AccessActivity['type']) {
  return type === 'emergency' ? 'Emergency access' : type === 'lookup' ? 'Patient lookup' : 'Appointment access'
}

function PageTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="mb-6"><h1 className="font-display text-2xl font-bold text-navy">{title}</h1><p className="mt-1 text-sm text-muted">{subtitle}</p></div>
}

function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`b-card ${className}`}>{children}</section>
}

function StateMessage({ loading, error, retry }: { loading: boolean; error?: unknown; retry: () => void }) {
  if (loading) return <div role="status" className="b-card animate-pulse text-sm text-muted">Loading your CareLink information…</div>
  if (error) return <div role="alert" className="b-card"><p>{error instanceof ApiError ? error.message : 'We could not load this information.'}</p><button className="b-link mt-3" onClick={retry}>Try again</button></div>
  return null
}

function Badge({ children, tone = 'blue' }: { children: ReactNode; tone?: 'blue' | 'teal' | 'gray' | 'rose' | 'amber' }) {
  return <span className={`b-badge b-badge-${tone}`}>{children}</span>
}

function Overview() {
  const query = useQuery({ queryKey: ['b', 'patient-overview'], queryFn: patientService.overview, retry: false })
  const activity = useQuery({ queryKey: ['b','activity'], queryFn: patientService.activity, retry: false })
  const data = query.data
  // An optional overview dependency may be unavailable. Keep the independently
  // authorized profile and CareLink ID usable without inventing missing counts.
  const profileFallback = useQuery({
    queryKey: ['b', 'profile'], queryFn: patientService.profile,
    enabled: query.isError && !data, retry: false,
  })
  if (!data && profileFallback.data) return <>
    <PageTitle title={`Welcome back, ${profileFallback.data.fullName.split(' ')[0]}`} subtitle="Your health information, all in one place." />
    <Card className="mb-5 flex items-center justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted">CareLink ID</p><p className="mt-1 font-display text-lg font-bold text-navy">{profileFallback.data.carelinkId}</p></div><button className="b-icon-button" aria-label="Copy CareLink ID" onClick={() => void navigator.clipboard?.writeText(profileFallback.data!.carelinkId)}><Copy size={17} /></button></Card>
    <Card><p role="alert">Some overview information could not be loaded. Open the individual sections to view your available information.</p><div className="mt-3 flex flex-wrap gap-3"><button className="b-link" onClick={() => void query.refetch()}>Retry overview</button><Link className="b-link" to={`${root}/records`}>Medical records</Link><Link className="b-link" to={`${root}/incoming`}>Incoming lab reports</Link><Link className="b-link" to={`${root}/health-profile`}>Health profile</Link></div></Card>
  </>
  if (!data) return <StateMessage loading={query.isLoading || profileFallback.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <>
    <PageTitle title={`Welcome back, ${data.profile.fullName.split(' ')[0]}`} subtitle="Your health information, all in one place." />
    <div className="mb-5 flex flex-wrap items-center gap-3"><Card className="flex min-w-[230px] flex-1 items-center justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted">CareLink ID</p><p className="mt-1 font-display text-lg font-bold text-navy">{data.profile.carelinkId}</p></div><button className="b-icon-button" aria-label="Copy CareLink ID" onClick={() => void navigator.clipboard?.writeText(data.profile.carelinkId)}><Copy size={17} /></button></Card><Card className="min-w-[180px] flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Blood group</p><p className="mt-1 font-display text-lg font-bold text-navy">{data.bloodGroup}</p></Card><Card className="min-w-[180px] flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Reports to review</p><p className="mt-1 font-display text-lg font-bold text-navy">{data.pendingReports}</p></Card></div>
    <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
      <Card><div className="flex items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold text-navy">Current medications</h2><p className="text-sm text-muted">Active prescriptions and medicines you reported.</p></div><Link className="b-link" to={`${root}/records`}>View records</Link></div><div className="mt-4 divide-y divide-line">
        {data.medications.length === 0 ? <p className="py-5 text-sm text-muted">No active prescriptions yet.</p> : data.medications.map(m => <div className="flex items-center justify-between gap-3 py-3" key={m.name}><div><p className="font-semibold">{m.name}</p><p className="text-sm text-muted">{m.details}</p></div><Badge tone={m.source === 'doctor' ? 'blue' : 'gray'}>{m.source === 'doctor' ? 'Recorded by care team' : 'Reported by you'}</Badge></div>)}
      </div></Card>
      <div className="space-y-5"><Card><h2 className="font-display font-bold text-navy">Next appointment</h2><p className="mt-2 text-sm text-muted">{data.nextAppointment ? 'Appointment details are available in the booking workspace.' : 'No upcoming appointment is available.'}</p><Link className="b-link mt-3 inline-block" to={`${root}/appointments`}>View appointments</Link></Card><Card><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-rose-50 text-rose-700"><HeartPulse size={19} /></span><div><h2 className="font-display font-bold text-navy">Emergency profile</h2><p className="text-sm text-muted">Keep important details up to date.</p></div></div>{isPatientMockMode() ? <p className="mt-4 text-sm"><strong>Demo severe allergy:</strong> Penicillin</p> : <p className="mt-4 text-sm text-muted">Review the current emergency profile for patient-provided allergy details.</p>}<Link className="b-link mt-3 inline-block" to={`${root}/health-profile`}>Review health profile</Link></Card><Card><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-ice text-navy"><Bell size={18} /></span><div><h2 className="font-display font-bold text-navy">Your inbox</h2><p className="text-sm text-muted">{data.unread} unread notifications</p></div></div><Link className="b-link mt-3 inline-block" to={`${root}/notifications`}>Open inbox</Link></Card></div>
    </div>
    <Card className="mt-5"><div className="flex items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold text-navy">Recent activity</h2><p className="text-sm text-muted">Authorized access history for your CareLink record.</p></div><Link className="b-link" to={`${root}/activity`}>View all activity</Link></div>{!activity.data ? <div className="mt-3">{activity.isLoading ? <p role="status" className="text-sm text-muted">Loading access history…</p> : <div role="alert" className="text-sm text-danger">Access history is unavailable. <button className="b-link" onClick={() => void activity.refetch()}>Try again</button></div>}</div> : activity.data.length === 0 ? <p className="mt-3 text-sm text-muted">No recent access activity.</p> : <div className="mt-3 grid gap-3 sm:grid-cols-2">{activity.data.slice(0, 2).map(item => <div key={item.id} className={`rounded-control border border-line p-3 ${item.type === 'emergency' ? 'border-l-4 border-l-rose-600' : ''}`}><p className="font-semibold text-navy">{item.doctor} · {item.organization}</p><p className="mt-1 text-sm text-muted">{accessTypeLabel(item.type)} · {item.openedCount} audited record-detail read(s)</p><p className="mt-1 text-xs text-muted">{when(item.startedAt)}</p></div>)}</div>}</Card>
  </>
}

function Records({ privacyOnly = false }: { privacyOnly?: boolean }) {
  const location = useLocation()
  const [filters, setFilters] = useState<TimelineFilters>({})
  const [page, setPage] = useState(1)
  const [fullTimeline, setFullTimeline] = useState(false)
  const [selected, setSelected] = useState<TimelineItem | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<UUID>>(new Set())
  const [recordNotice, setRecordNotice] = useState('')
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b', 'timeline', filters, page], queryFn: () => patientService.timeline(filters, page), retry: false })
  const options = useQuery({ queryKey: ['b','timeline-filter-options'], queryFn: patientService.timelineFilterOptions, retry: false })
  const updateFilter = <K extends keyof TimelineFilters>(key: K, value: TimelineFilters[K] | undefined) => {
    setFilters(current => ({ ...current, [key]: value || undefined }))
    setPage(1)
  }
  const visibility = useMutation({ mutationFn: (input: { id: UUID; value: 'shared' | 'private' }) => patientService.setVisibility(input.id, input.value), onSuccess: () => client.invalidateQueries({ queryKey: ['b', 'timeline'] }) })
  const bulkVisibility = useMutation({ mutationFn: async (value: 'shared'|'private') => Promise.all([...selectedIds].map(id => patientService.setVisibility(id, value))), onSuccess: () => { setSelectedIds(new Set()); return client.invalidateQueries({ queryKey: ['b','timeline'] }) } })
  const rows = useMemo(() => query.data?.items ?? [], [query.data?.items])
  const total = query.data?.total ?? 0
  let deepLinkId = ''
  try { deepLinkId = decodeURIComponent(location.hash.slice(1)) } catch { /* Ignore malformed hashes. */ }
  const deepLinkRecord = useQuery({
    queryKey: ['b', 'record', deepLinkId],
    queryFn: () => patientService.record(deepLinkId as UUID),
    enabled: Boolean(deepLinkId && query.data && !rows.some(record => record.id === deepLinkId)),
    retry: false,
  })
  const pageCount = Math.max(1, Math.ceil(total / 25))
  const sections = fullTimeline ? [{ title: 'Full timeline', items: rows }] : [
    { title: 'Prescriptions and consultations', items: rows.filter(record => ['prescription','consultation','diagnosis','review'].includes(record.recordType)) },
    { title: 'Laboratory reports and imaging', items: rows.filter(record => ['lab','imaging'].includes(record.recordType)) },
  ]
  useEffect(() => {
    if (!deepLinkId || !query.data) return
    const currentPageRecord = rows.find(record => record.id === deepLinkId)
    if (currentPageRecord) {
      setSelected(currentPageRecord)
      document.getElementById(deepLinkId)?.scrollIntoView({ block: 'center' })
    } else if (deepLinkRecord.data) {
      setSelected(deepLinkRecord.data)
    }
  }, [deepLinkId, deepLinkRecord.data, query.data, rows])
  useEffect(() => {
    if (selected && selected.id === deepLinkId && !rows.some(record => record.id === selected.id)) {
      document.getElementById(`record-detail-${selected.id}`)?.scrollIntoView({ block: 'center' })
    }
  }, [deepLinkId, rows, selected])
  if (!query.data) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <>
    <PageTitle title={privacyOnly ? 'Privacy and sharing' : 'Medical records'} subtitle={privacyOnly ? 'You decide which records are shared with your care team.' : 'Your reports, consultations and prescriptions in one timeline.'} />
    {deepLinkRecord.isError && <p role="alert" className="mb-4 text-sm text-danger">The linked record could not be loaded. It may no longer be available.</p>}
    {recordNotice && <p role="status" className="mb-4 text-sm text-teal">{recordNotice}</p>}
    {privacyOnly && <p className="mb-4 rounded-control border border-line bg-ice px-4 py-3 text-sm text-ink">Copies already downloaded by you cannot be recalled.</p>}
    {!privacyOnly && <Card className="mb-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="b-field"><span>From date</span><input className="b-input" type="date" value={filters.from ?? ''} onChange={e => updateFilter('from',e.target.value || undefined)} /></label>
      <label className="b-field"><span>To date</span><input className="b-input" type="date" value={filters.to ?? ''} onChange={e => updateFilter('to',e.target.value || undefined)} /></label>
      <label className="b-field"><span>Record type</span><select className="b-input" value={filters.type ?? ''} onChange={e => updateFilter('type',(e.target.value || undefined) as TimelineFilters['type'])}><option value="">All types</option>{['consultation','diagnosis','prescription','lab','imaging','review'].map(x => <option key={x} value={x}>{x[0]!.toUpperCase()+x.slice(1)}</option>)}</select></label>
      <label className="b-field"><span>Doctor</span><select className="b-input" value={filters.doctorId ?? ''} disabled={!options.data?.doctors.length} onChange={e => updateFilter('doctorId',e.target.value || undefined)}><option value="">All doctors</option>{options.data?.doctors.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      <label className="b-field"><span>Hospital</span><select className="b-input" value={filters.hospitalId ?? ''} disabled={!options.data?.hospitals.length} onChange={e => updateFilter('hospitalId',e.target.value || undefined)}><option value="">All hospitals</option>{options.data?.hospitals.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      <label className="b-field"><span>Laboratory</span><select className="b-input" value={filters.labId ?? ''} disabled={!options.data?.labs.length} onChange={e => updateFilter('labId',e.target.value || undefined)}><option value="">All laboratories</option>{options.data?.labs.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      <label className="b-field"><span>Care episode</span><select className="b-input" value={filters.episodeId ?? ''} disabled={!options.data?.episodes.length} onChange={e => updateFilter('episodeId',e.target.value || undefined)}><option value="">All episodes</option>{options.data?.episodes.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      <label className="b-field"><span>Body region</span><select className="b-input" value={filters.bodyRegion ?? ''} disabled={!options.data?.bodyRegions.length} onChange={e => updateFilter('bodyRegion',e.target.value || undefined)}><option value="">All regions</option>{options.data?.bodyRegions.map(region => <option key={region}>{region}</option>)}</select></label>
    </div>{options.data && !options.data.episodes.length && <p className="mt-2 text-xs text-muted">Episode filtering will be available when the booking/clinical module supplies episode records.</p>}<div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" className="b-button b-button-secondary" onClick={() => { setFilters({}); setPage(1) }}>Clear filters</button><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fullTimeline} onChange={e => setFullTimeline(e.target.checked)} />Full timeline</label><Link className="b-button b-button-secondary" to={`${root}/incoming`}>Incoming lab reports</Link><Link className="b-button b-button-secondary ml-auto" to={`${root}/upload`}>Upload external report</Link></div></Card>}
    {!privacyOnly && <RecordExportControls filters={filters} />}
    {privacyOnly && <div className="mb-4 flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rows.length > 0 && rows.every(record => selectedIds.has(record.id))} onChange={e => { const checked = e.target.checked; setSelectedIds(previous => { const next = new Set(previous); for (const record of rows) { if (checked) next.add(record.id); else next.delete(record.id) } return next }) }}/>Select all on this page</label><button className="b-button b-button-secondary" disabled={!selectedIds.size || bulkVisibility.isPending} onClick={() => bulkVisibility.mutate('shared')}>Share selected ({selectedIds.size})</button><button className="b-button b-button-secondary" disabled={!selectedIds.size || bulkVisibility.isPending} onClick={() => bulkVisibility.mutate('private')}>Make selected private</button></div>}
    {rows.length === 0 ? <Card><p className="text-sm text-muted">No records match this view yet.</p></Card> : <div className="grid gap-4 xl:grid-cols-[1fr_360px]"><div className="space-y-5">{sections.map(section => section.items.length ? <section key={section.title} aria-label={section.title}><h2 className="mb-3 font-display text-lg font-bold text-navy">{section.title}</h2><div className="space-y-3">{section.items.map(record => <Card id={record.id} key={record.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">{privacyOnly && <input type="checkbox" aria-label={`Select ${record.title}`} checked={selectedIds.has(record.id)} onChange={e => setSelectedIds(prev => { const next = new Set(prev); if (e.target.checked) next.add(record.id); else next.delete(record.id); return next })}/>}<button className="min-w-0 flex-1 text-left" onClick={() => setSelected(record)}><span className="font-semibold text-navy">{record.title}</span><span className="mt-1 block text-sm text-muted">{when(record.eventDate)} · {record.provider}</span><span className="mt-2 flex flex-wrap gap-2"><Badge>{record.recordSource.replaceAll('_', ' ')}</Badge><Badge tone={record.visibility === 'shared' ? 'teal' : 'gray'}>{record.visibility === 'shared' ? 'Shared' : 'Private'}</Badge>{record.reviewStatus && <Badge tone={record.reviewStatus === 'reviewed_by_doctor' ? 'teal' : 'amber'}>{record.reviewStatus === 'reviewed_by_doctor' ? 'Doctor reviewed' : 'Awaiting review'}</Badge>}</span></button>{!privacyOnly && patientInsightsAvailable() && <PatientExplainer record={record} onViewOriginalRecord={() => setSelected(record)}/>} {privacyOnly && <button className="b-button b-button-secondary shrink-0" disabled={visibility.isPending} onClick={() => visibility.mutate({ id: record.id, value: record.visibility === 'shared' ? 'private' : 'shared' })}>{record.visibility === 'shared' ? 'Make private' : 'Share with care team'}</button>}</Card>)}</div></section> : null)}</div>{selected && <RecordDetails key={selected.id} record={selected} close={() => setSelected(null)} onQuarantined={() => { setRecordNotice('Record was moved out of your active timeline.'); setSelected(null) }} />}</div>}
    <div className="mt-5 flex items-center justify-between gap-3"><p className="text-sm text-muted">Showing {total === 0 ? 0 : (page - 1) * 25 + 1}–{Math.min(page * 25,total)} of {total} records · page {page} of {pageCount}</p><div className="flex gap-2"><button className="b-button b-button-secondary" disabled={page <= 1} onClick={() => setPage(p => Math.max(1,p-1))}>Previous</button><button className="b-button b-button-secondary" disabled={page >= pageCount} onClick={() => setPage(p => Math.min(pageCount,p+1))}>Next</button></div></div>
    {visibility.isError && <p role="alert" className="mt-3 text-sm text-danger">{visibility.error instanceof ApiError ? visibility.error.message : 'We could not update sharing. Try again.'}</p>}
    {visibility.isSuccess && <p role="status" className="mt-3 text-sm text-teal">Sharing preference saved.</p>}
    {bulkVisibility.isError && <p role="alert" className="mt-3 text-sm text-danger">Some sharing changes could not be saved. Review each selected record.</p>}
  </>
}

function RecordExportControls({ filters }: { filters: TimelineFilters }) {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<'all' | 'filtered'>('all')
  const [format, setFormat] = useState<'pdf' | 'csv' | 'json'>('pdf')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function createExport() {
    setPending(true)
    setMessage('')
    setError('')
    try {
      const selectedFilters = scope === 'filtered' ? filters : {}
      const firstPage = await patientService.timeline(selectedFilters, 1)
      const pages = [firstPage.items]
      const pageCount = Math.ceil(firstPage.total / 25)
      for (let page = 2; page <= pageCount; page++) {
        pages.push((await patientService.timeline(selectedFilters, page)).items)
      }
      const timeline = pages.flat()
      const records: MedicalRecord[] = []
      for (const item of timeline) records.push(await patientService.record(item.id))
      if (!records.length) {
        setMessage('There are no patient records in this export scope.')
        return
      }
      const date = localDateInputValue()
      if (format === 'csv') downloadPatientRecordsCsv(records, date)
      else if (format === 'json') downloadPatientRecordsJson(records, date)
      else await downloadPatientRecordsPdf(records, date)
      setMessage(`${records.length} patient record(s) exported as ${format.toUpperCase()}.`)
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'The records could not be prepared for export. Try again.')
    } finally {
      setPending(false)
    }
  }

  return <section className="mb-4">
    <button type="button" className="b-button b-button-secondary" aria-expanded={open} aria-controls="patient-record-export" onClick={() => setOpen(value => !value)}>Export records</button>
    {open && <Card id="patient-record-export"><h2 className="font-display font-bold text-navy">Export your medical records</h2><p className="mt-2 text-sm text-muted">Private records available to your patient account are included in your own export. Report attachments are not embedded. Downloaded copies cannot be recalled.</p><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="b-field"><span>Export scope</span><select className="b-input" value={scope} onChange={event => setScope(event.target.value as typeof scope)}><option value="all">All categories and dates</option><option value="filtered">Current filters</option></select></label><label className="b-field"><span>File format</span><select className="b-input" value={format} onChange={event => setFormat(event.target.value as typeof format)}><option value="pdf">PDF</option><option value="json">JSON</option><option value="csv">CSV</option></select></label></div><button type="button" className="b-button b-button-primary mt-4" disabled={pending} onClick={() => void createExport()}>{pending ? 'Preparing export…' : 'Create my export'}</button>{message && <p role="status" className="mt-3 text-sm text-teal">{message}</p>}{error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}</Card>}
  </section>
}

function RecordDetails({ record, close, onQuarantined }: { record: TimelineItem; close: () => void; onQuarantined: () => void }) {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b', 'record', record.id], queryFn: () => patientService.record(record.id), retry: false })
  const attachments = useQuery({ queryKey: ['b', 'record-attachments', record.id], queryFn: () => patientService.recordAttachments(record.id), enabled: query.data?.status === 'active', retry: false })
  const file = useMutation({ mutationFn: (attachmentId: UUID) => patientService.signedFileUrl(attachmentId) })
  const [action, setAction] = useState<'correction' | 'quarantine' | null>(null)
  const [reason, setReason] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [correctionSubmitted, setCorrectionSubmitted] = useState(false)
  const correction = useMutation({
    mutationFn: () => patientService.requestCorrection(record.id, { reason: reason.trim() }),
    onSuccess: () => { setAction(null); setReason(''); setActionError(''); setCorrectionSubmitted(true); setActionNotice('A correction request is pending review.') },
    onError: error => setActionError(error instanceof ApiError ? error.message : 'We could not submit the correction request.'),
  })
  const quarantine = useMutation({
    mutationFn: () => patientService.quarantineRecord(record.id, reason.trim()),
    onSuccess: async () => { setAction(null); setReason(''); setActionError(''); await client.invalidateQueries({ queryKey: ['b', 'timeline'] }); onQuarantined() },
    onError: error => setActionError(error instanceof ApiError ? error.message : 'We could not hide this record.'),
  })

  useEffect(() => {
    if (!action) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !correction.isPending && !quarantine.isPending) setAction(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [action, correction.isPending, quarantine.isPending])

  function openAction(next: 'correction' | 'quarantine') {
    setReason('')
    setActionError('')
    setActionNotice('')
    correction.reset()
    quarantine.reset()
    setAction(next)
  }

  function confirmAction(event: FormEvent) {
    event.preventDefault()
    const cleanReason = reason.trim()
    if (cleanReason.length < 3 || cleanReason.length > 500) {
      setActionError('Enter a reason between 3 and 500 characters.')
      return
    }
    setActionError('')
    if (action === 'correction') correction.mutate()
    if (action === 'quarantine') quarantine.mutate()
  }

  return <Card id={`record-detail-${record.id}`} className="h-fit xl:sticky xl:top-5"><div className="flex items-start justify-between gap-4"><h2 className="font-display text-lg font-bold text-navy">Record details</h2><button className="b-link" onClick={close}>Close</button></div>{query.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading record…</p> : query.isError ? <p role="alert" className="mt-4 text-sm text-danger">Could not load this record.</p> : <><p className="mt-4 font-semibold">{query.data?.title}</p><p className="mt-1 text-sm text-muted">{record.provider} · {when(record.eventDate)}</p><p className="mt-4 text-sm">{String(query.data?.payload.summary ?? 'No additional details were provided.')}</p><div className="mt-4"><Badge>{record.recordSource.replaceAll('_', ' ')}</Badge></div>
    <section className="mt-5 border-t border-line pt-4" aria-label="Report attachments"><h3 className="font-semibold text-navy">Attached reports</h3>{attachments.isLoading ? <p role="status" className="mt-2 text-sm text-muted">Checking for attached reports…</p> : attachments.isError ? <p role="alert" className="mt-2 text-sm text-danger">Attached files are unavailable. Try reopening this record.</p> : attachments.data?.length ? <ul className="mt-2 space-y-2">{attachments.data.map((attachment,index) => <li key={attachment.id} className="rounded-control border border-line p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold">Report file {index + 1} · {attachment.mimeType.replace('application/','').replace('image/','').toUpperCase()}</span><button className="b-button b-button-secondary" disabled={file.isPending} onClick={() => file.mutate(attachment.id)}>{file.isPending && file.variables === attachment.id ? 'Preparing…' : 'Get temporary link'}</button></div>{file.isSuccess && file.variables === attachment.id && <p className="mt-2 text-xs text-muted">Link expires at {new Intl.DateTimeFormat('en-PK',{timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(file.data.expiresAt))}. <a className="b-link" href={file.data.url} target="_blank" rel="noreferrer">Open file</a></p>}{file.isError && file.variables === attachment.id && <p role="alert" className="mt-2 text-xs text-danger">A file link could not be created.</p>}</li>)}</ul> : <p className="mt-2 text-sm text-muted">No report file is attached to this record.</p>}</section>
    {query.data?.status === 'active' && <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">{correctionSubmitted ? <p className="text-sm text-muted">A correction request is already pending review.</p> : <button className="b-button b-button-secondary" onClick={() => openAction('correction')}>Request a correction</button>}<button className="b-button b-button-secondary" onClick={() => openAction('quarantine')}>Hide this record</button></div>}
    {actionNotice && <p role="status" className="mt-3 text-sm text-teal">{actionNotice}</p>}
    {action && <AccessibleActionDialog
      labelledBy="record-action-heading"
      describedBy="record-action-description"
      closeDisabled={correction.isPending || quarantine.isPending}
      onClose={() => setAction(null)}
    >
      <h3 id="record-action-heading" className="font-display text-xl font-bold text-navy">{action === 'correction' ? 'Request a record correction' : 'Hide this record?'}</h3>
      <p id="record-action-description" className="mt-2 text-sm text-muted">{action === 'correction' ? 'Describe what needs review. The original medical record will not be overwritten.' : 'This removes the record from your active timeline. It does not delete the source record.'}</p>
      <form className="mt-4" onSubmit={confirmAction}>
        <label className="b-field"><span>Reason *</span><textarea data-dialog-initial-focus className="b-input min-h-24" required minLength={3} maxLength={500} value={reason} onChange={event => { setReason(event.target.value); setActionError('') }} /></label>
        {actionError && <p role="alert" className="mt-3 text-sm text-danger">{actionError}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-3"><button type="button" className="b-button b-button-secondary" disabled={correction.isPending || quarantine.isPending} onClick={() => setAction(null)}>Cancel</button><button className={action === 'quarantine' ? 'b-button b-button-danger' : 'b-button b-button-primary'} disabled={correction.isPending || quarantine.isPending}>{correction.isPending || quarantine.isPending ? 'Saving…' : action === 'correction' ? 'Submit request' : 'Confirm and hide'}</button></div>
      </form>
    </AccessibleActionDialog>}
  </>}</Card>
}

function ExternalUpload() {
  const client = useQueryClient()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [values, setValues] = useState({ title: '', testName: '', labName: '', testDate: '', description: '' })
  const [previewFile, setPreviewFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])
  const mutation = useMutation({ mutationFn: async (file: File) => patientService.upload({ ...values, file }), onSuccess: () => { setMessage('Report uploaded to your private records.'); setError(''); setValues({ title: '', testName: '', labName: '', testDate: '', description: '' }); setPreviewFile(null); setPreviewUrl(''); client.invalidateQueries({ queryKey: ['b'] }) }, onError: e => setError(e instanceof ApiError ? e.message : 'We could not upload this report. Try again.') })
  function field(key: keyof typeof values, label: string, type = 'text') {
    return <label className="b-field"><span>{label}</span><input className="b-input" type={type} value={values[key]} required onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} /></label>
  }
  return <><PageTitle title="Upload an external report" subtitle="Add a report you received outside CareLink. It starts private." /><Card className="max-w-2xl"><form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); const file=(e.currentTarget.elements.namedItem('report-file') as HTMLInputElement).files?.[0]; if (!file) { setError('Choose a report file to continue.'); return } const dateError = validateReportDate(values.testDate); if (dateError) { setError(dateError); return } mutation.mutate(file) }}>{field('title','Report title')}{field('testName','Test name')}{field('labName','Laboratory name')}{field('testDate','Test date','date')}<label className="b-field sm:col-span-2"><span>Description</span><textarea className="b-input min-h-24" value={values.description} onChange={e => setValues(v => ({ ...v, description: e.target.value }))} /></label><label className="b-field sm:col-span-2"><span>File (PDF, JPG or PNG; maximum 10 MB)</span><input className="b-input" type="file" name="report-file" accept="application/pdf,image/jpeg,image/png" required onChange={e => { const next = e.target.files?.[0] ?? null; setPreviewFile(next); setPreviewUrl(next ? URL.createObjectURL(next) : '') }} /></label>{previewUrl && previewFile && <section aria-label="Report file preview" className="sm:col-span-2"><p className="mb-2 text-sm font-semibold text-navy">Preview: {previewFile.name}</p>{previewFile.type.startsWith('image/') ? <img src={previewUrl} alt={`Preview of ${previewFile.name}`} className="max-h-80 rounded-control border border-line object-contain" /> : <iframe title={`PDF preview of ${previewFile.name}`} src={previewUrl} className="h-80 w-full rounded-control border border-line" />}</section>}<p className="text-xs text-muted sm:col-span-2">The mock adapter checks file size and file signature. Live storage is not connected.</p>{message && <p role="status" className="text-sm text-teal sm:col-span-2">{message}</p>}{error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}<button className="b-button b-button-primary sm:col-span-2" disabled={mutation.isPending}>{mutation.isPending ? 'Uploading…' : 'Upload report'}</button></form></Card></>
}

function HealthProfile() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b', 'health-profile'], queryFn: patientService.healthProfile, retry: false })
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [medicationDraft, setMedicationDraft] = useState({ name: '', details: '' })
  const [allergyDraft, setAllergyDraft] = useState({ name: '', severity: 'moderate' as HealthProfile['allergies'][number]['severity'], reaction: '' })
  const [conditionDraft, setConditionDraft] = useState('')
  const [deviceDraft, setDeviceDraft] = useState('')
  const mutation = useMutation({ mutationFn: (value: HealthProfile) => patientService.updateHealthProfile(value), onSuccess: () => { setSaved(true); setError(''); void client.invalidateQueries({ queryKey: ['b', 'health-profile'] }) }, onError: () => setError('We could not save your emergency profile.') })
  const [draft, setDraft] = useState<HealthProfile | null>(null)
  const profile = draft ?? query.data
  const change = (value: HealthProfile) => { setSaved(false); setDraft(value) }
  if (!profile) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Health profile" subtitle="Important details that help your care team in an emergency." /><Card className="max-w-3xl"><form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); const validationErrors = validateHealthProfile(profile); if (validationErrors.length) { setSaved(false); setError(validationErrors.join(' ')); return } mutation.mutate(profile) }}>
    <label className="b-field"><span>Blood group</span><select className="b-input" value={profile.bloodGroup} onChange={e => change({ ...profile, bloodGroup: e.target.value })}>{['Unknown','A-positive','A-negative','B-positive','B-negative','AB-positive','AB-negative','O-positive','O-negative'].map(x => <option key={x}>{x}</option>)}</select></label>
    <label className="b-field"><span>Organ donor</span><select className="b-input" value={String(profile.organDonor)} onChange={e => change({ ...profile, organDonor: e.target.value === 'true' })}><option value="false">No / not specified</option><option value="true">Yes</option></select></label>
    <label className="b-field"><span>Pregnancy status (optional)</span><select className="b-input" value={profile.pregnant === undefined ? 'unknown' : String(profile.pregnant)} onChange={e => change({ ...profile, pregnant: e.target.value === 'unknown' ? undefined : e.target.value === 'true' })}><option value="unknown">Not provided</option><option value="true">Yes</option><option value="false">No</option></select></label>
    <section className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Allergies</h2>{profile.allergies.length === 0 && <p className="mt-2 text-sm text-muted">No allergies recorded.</p>}{profile.allergies.map((allergy, index) => <div key={`${allergy.name}-${index}`} className="mt-3 grid gap-3 rounded-control bg-rose-50 p-3 sm:grid-cols-3"><label className="b-field"><span>Allergen</span><input className="b-input" value={allergy.name} onChange={e => change({ ...profile, allergies: profile.allergies.map((a,i) => i===index ? {...a,name:e.target.value} : a) })}/></label><label className="b-field"><span>Severity</span><select className="b-input" value={allergy.severity} onChange={e => change({ ...profile, allergies: profile.allergies.map((a,i) => i===index ? {...a,severity:e.target.value as typeof a.severity} : a) })}><option>mild</option><option>moderate</option><option>severe</option></select></label><label className="b-field"><span>Reaction</span><input className="b-input" value={allergy.reaction} onChange={e => change({ ...profile, allergies: profile.allergies.map((a,i) => i===index ? {...a,reaction:e.target.value} : a) })}/></label><button type="button" className="b-link sm:col-span-3 sm:justify-self-end" onClick={() => change({ ...profile, allergies: profile.allergies.filter((_,i) => i!==index) })}>Remove allergy</button></div>)}<div className="mt-3 grid gap-3 rounded-control border border-line p-3 sm:grid-cols-3"><label className="b-field"><span>New allergy</span><input className="b-input" value={allergyDraft.name} onChange={e => setAllergyDraft(v => ({ ...v, name:e.target.value }))}/></label><label className="b-field"><span>Severity</span><select className="b-input" value={allergyDraft.severity} onChange={e => setAllergyDraft(v => ({ ...v, severity:e.target.value as typeof v.severity }))}><option>mild</option><option>moderate</option><option>severe</option></select></label><label className="b-field"><span>Reaction</span><input className="b-input" value={allergyDraft.reaction} onChange={e => setAllergyDraft(v => ({ ...v, reaction:e.target.value }))}/></label><button type="button" className="b-button b-button-secondary sm:col-span-3 sm:justify-self-end" disabled={!allergyDraft.name.trim()} onClick={() => { change({ ...profile, allergies:[...profile.allergies,{ ...allergyDraft, name:allergyDraft.name.trim(), reaction:allergyDraft.reaction.trim() }] }); setAllergyDraft(v => ({ ...v, name:'', reaction:'' })) }}>Add allergy</button></div></section>
    <section className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Medications</h2>{profile.medications.map((medication,index) => <div key={`${medication.source}-${index}`} className="mt-2 flex flex-wrap items-end gap-3 rounded-control border border-line p-3"><Badge tone={medication.source === 'doctor' ? 'blue' : 'gray'}>{medication.source === 'doctor' ? 'Recorded by doctor · read only' : 'Reported by you'}</Badge>{medication.source === 'doctor' ? <div className="min-w-0 flex-1"><strong>{medication.name}</strong><span className="ml-2 text-sm text-muted">{medication.details}</span></div> : <><label className="b-field min-w-[150px] flex-1"><span>Medication</span><input className="b-input" value={medication.name} onChange={e => change({ ...profile, medications:profile.medications.map((item,i) => i===index ? { ...item, name:e.target.value } : item) })}/></label><label className="b-field min-w-[150px] flex-1"><span>Details</span><input className="b-input" value={medication.details} onChange={e => change({ ...profile, medications:profile.medications.map((item,i) => i===index ? { ...item, details:e.target.value } : item) })}/></label><button type="button" className="b-link" onClick={() => change({ ...profile, medications:profile.medications.filter((_,i) => i!==index) })}>Remove</button></>}</div>)}<div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="b-field"><span>Add a medication you report</span><input className="b-input" value={medicationDraft.name} onChange={e => setMedicationDraft(v => ({ ...v, name:e.target.value }))}/></label><label className="b-field"><span>Details</span><input className="b-input" value={medicationDraft.details} onChange={e => setMedicationDraft(v => ({ ...v, details:e.target.value }))}/></label><button type="button" className="b-button b-button-secondary sm:col-span-2" disabled={!medicationDraft.name.trim()} onClick={() => { change({ ...profile, medications:[...profile.medications,{ name:medicationDraft.name.trim(), source:'patient', details:medicationDraft.details.trim() || 'Reported by patient' }] }); setMedicationDraft({ name:'', details:'' }) }}>Add patient-reported medication</button></div></section>
    <section className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Chronic conditions</h2>{profile.chronicConditions.map((condition,index) => <div key={`${condition}-${index}`} className="mt-2 flex items-center gap-3"><input className="b-input" value={condition} onChange={e => change({ ...profile, chronicConditions:profile.chronicConditions.map((item,i) => i===index ? e.target.value : item) })}/><button type="button" className="b-link shrink-0" onClick={() => change({ ...profile, chronicConditions:profile.chronicConditions.filter((_,i) => i!==index) })}>Remove</button></div>)}<div className="mt-3 flex gap-3"><input className="b-input" aria-label="New chronic condition" value={conditionDraft} onChange={e => setConditionDraft(e.target.value)} placeholder="Add a condition"/><button type="button" className="b-button b-button-secondary shrink-0" disabled={!conditionDraft.trim()} onClick={() => { change({ ...profile, chronicConditions:[...profile.chronicConditions,conditionDraft.trim()] }); setConditionDraft('') }}>Add</button></div></section>
    <section className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Implants and devices</h2>{profile.devices.map((device,index) => <div key={`${device}-${index}`} className="mt-2 flex items-center gap-3"><input className="b-input" value={device} onChange={e => change({ ...profile, devices:profile.devices.map((item,i) => i===index ? e.target.value : item) })}/><button type="button" className="b-link shrink-0" onClick={() => change({ ...profile, devices:profile.devices.filter((_,i) => i!==index) })}>Remove</button></div>)}<div className="mt-3 flex gap-3"><input className="b-input" aria-label="New implant or device" value={deviceDraft} onChange={e => setDeviceDraft(e.target.value)} placeholder="Add an implant or device"/><button type="button" className="b-button b-button-secondary shrink-0" disabled={!deviceDraft.trim()} onClick={() => { change({ ...profile, devices:[...profile.devices,deviceDraft.trim()] }); setDeviceDraft('') }}>Add</button></div></section>
    <h2 className="font-display font-bold text-navy sm:col-span-2">Emergency contact</h2>{(['name','relation','phone'] as const).map(key => <label key={key} className="b-field"><span>{key === 'name' ? 'Name' : key === 'relation' ? 'Relationship' : 'Phone'}</span><input className="b-input" value={profile.emergencyContact[key]} onChange={e => change({ ...profile, emergencyContact: { ...profile.emergencyContact, [key]: e.target.value } })} /></label>)}
    <p className="text-xs text-muted sm:col-span-2">Doctor-recorded medications are read-only. Patient edits are mock-only and do not update the live emergency profile.</p>{saved && <p role="status" className="text-sm text-teal sm:col-span-2">Emergency profile saved in this mock.</p>}{error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}<button className="b-button b-button-primary sm:col-span-2" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save health profile'}</button>
  </form></Card></>
}

function HealthCard() {
  const profile = useQuery({ queryKey: ['b','profile'], queryFn: patientService.profile, retry: false })
  const health = useQuery({ queryKey: ['b','health-profile'], queryFn: patientService.healthProfile, retry: false })
  const [card, setCard] = useState<{ tokenId: UUID; token: string } | null>(null)
  const [notice, setNotice] = useState('')
  const issue = useMutation({ mutationFn: () => patientService.issueCardToken(profile.data!.id), onSuccess: token => { setCard(token); setNotice('A new mock token was issued. The previous token is no longer active in this demo.') } })
  const revoke = useMutation({ mutationFn: (id: UUID) => patientService.revokeCardToken(id), onSuccess: () => { setCard(null); setNotice('The mock token was revoked.') } })
  if (!profile.data || !health.data) return <StateMessage loading={profile.isLoading || health.isLoading} error={profile.error ?? health.error} retry={() => { void profile.refetch(); void health.refetch() }} />
  const primaryAllergy = health.data.allergies.find(a => a.severity === 'severe') ?? health.data.allergies[0]
  return <><PageTitle title="Health card" subtitle="A quick identity reference with an opaque access token." /><div className="grid max-w-4xl gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(240px,.8fr)]"><Card className="print:shadow-none"><div id="patient-health-card" className="overflow-hidden rounded-card border border-line bg-white"><div className="flex items-center justify-between gap-3 bg-navy px-5 py-4 text-white"><div><p className="text-xs font-bold tracking-[.16em] text-ice">CARELINK</p><p className="mt-1 text-xs text-white/80">PATIENT HEALTH CARD · DEMO</p></div><span className="rounded-full border border-white/40 px-3 py-1 text-xs">{card ? 'Mock token issued' : 'No token issued'}</span></div><div className="grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center"><div className="flex items-center gap-4"><div role="img" aria-label="Patient photo placeholder" className="grid size-20 shrink-0 place-items-center rounded-full border-2 border-ice bg-paper font-display text-2xl font-bold text-navy">{profile.data.fullName.split(/\s+/).map(part => part[0]).slice(0,2).join('').toUpperCase()}</div><div className="min-w-0"><h2 className="font-display text-2xl font-bold text-navy">{profile.data.fullName}</h2><p className="mt-1 text-sm text-muted">CareLink ID</p><p className="font-semibold tracking-wide text-ink">{profile.data.carelinkId}</p></div></div><div className="flex items-center gap-3 rounded-control bg-paper p-3">{card ? <QRCodeSVG value={card.token} size={96} level="Q" aria-label="Opaque mock health card token" /> : <div className="grid size-24 place-items-center rounded-control border border-dashed border-line text-center text-xs text-muted">Mock QR<br/>not issued</div>}<p className="max-w-32 text-xs text-muted">QR is a mock opaque token and does not provide medical access.</p></div></div></div><div className="mt-4 flex flex-wrap gap-3"><button className="b-button b-button-primary" disabled={issue.isPending} onClick={() => issue.mutate()}>{issue.isPending ? 'Generating…' : card ? 'Regenerate mock QR' : 'Generate mock QR'}</button>{card && <button className="b-button b-button-secondary" disabled={revoke.isPending} onClick={() => revoke.mutate(card.tokenId)}>Revoke mock token</button>}<button className="b-button b-button-secondary" onClick={() => window.print()}>Print card</button></div>{notice && <p role="status" className="mt-3 text-sm text-teal">{notice}</p>}{issue.isError && <p role="alert" className="mt-3 text-sm text-danger">The card token service is unavailable.</p>}</Card><Card><section aria-labelledby="health-information-heading"><h2 id="health-information-heading" className="font-display text-lg font-bold text-navy">Health information</h2><div className="mt-4 rounded-control bg-ice p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Blood group</p><p className="mt-1 font-display text-2xl font-bold text-navy">{health.data.bloodGroup}</p></div><div className="mt-3 rounded-control border border-rose-200 bg-rose-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Allergy information</p>{primaryAllergy ? <><p className="mt-1 font-semibold text-ink">{primaryAllergy.name}</p><p className="mt-1 text-sm text-muted">{primaryAllergy.severity} · {primaryAllergy.reaction}</p></> : <p className="mt-1 text-sm text-muted">No allergies recorded.</p>}</div><p className="mt-3 text-xs text-muted">These details are mock profile information and may need confirmation with a clinician.</p></section></Card></div></>
}

function ActivityPage() {
  const query = useQuery({ queryKey: ['b','activity'], queryFn: patientService.activity, retry: false })
  const [exportMessage, setExportMessage] = useState('')
  useEffect(() => {
    if (!query.data || !window.location.hash) return
    document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'center' })
  }, [query.data])
  if (!query.data) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Who accessed my record" subtitle="Review access activity for your CareLink record." /><p className="mb-4 text-sm text-muted">The count shows audited record-detail reads during each access session. It does not measure time spent viewing or confirm that a person read every record.</p><div className="mb-4 flex flex-wrap items-center gap-3"><button type="button" className="b-button b-button-secondary" disabled={!query.data.length} onClick={() => { downloadPatientActivityCsv(query.data ?? [], localDateInputValue()); setExportMessage('Your activity CSV was prepared from the data currently available to your patient account.') }}>Download my activity</button>{exportMessage && <p role="status" className="text-sm text-teal">{exportMessage}</p>}</div><Card><div className="divide-y divide-line">{query.data.length === 0 ? <p className="py-4 text-sm text-muted">No access activity yet.</p> : query.data.map(item => <div id={item.id} key={item.id} className={`flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between ${item.type === 'emergency' ? 'border-l-4 border-l-rose-600 pl-4' : ''}`}><div><p className="font-semibold text-navy">{item.doctor} · {item.organization}</p><p className="text-sm text-muted">{accessTypeLabel(item.type)} · {item.openedCount} audited record-detail read(s)</p></div><div className="text-sm text-muted">{when(item.startedAt)}{item.endedAt ? ` · ended ${new Intl.DateTimeFormat('en-PK',{timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(item.endedAt))}` : ' · active'}</div></div>)}</div></Card></>
}

function Inbox() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','inbox'], queryFn: patientService.notifications, retry: false })
  const read = useMutation({ mutationFn: patientService.markNotificationRead, onSuccess: () => client.invalidateQueries({ queryKey: ['b','inbox'] }) })
  const all = useMutation({ mutationFn: patientService.markAllNotificationsRead, onSuccess: () => client.invalidateQueries({ queryKey: ['b','inbox'] }) })
  if (!query.data) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Notifications" subtitle="Updates about your care and report decisions." /><Card><div className="mb-4 flex items-center justify-between gap-3"><p className="text-sm text-muted">{query.data.filter(n => !n.readAt).length} unread</p><button className="b-link" disabled={!query.data.some(n => !n.readAt) || all.isPending} onClick={() => all.mutate()}>Mark all as read</button></div>{query.data.length === 0 ? <p className="text-sm text-muted">Your inbox is clear.</p> : <div className="divide-y divide-line">{query.data.map(n => <article key={n.id} className="flex items-start gap-3 py-4"><span className={`mt-1 size-2 shrink-0 rounded-full ${n.readAt ? 'bg-line' : 'bg-teal'}`} /><div className="min-w-0 flex-1"><Link className="font-semibold text-navy underline-offset-2 hover:underline" to={patientNotificationTarget(n)} onClick={() => { if (!n.readAt) read.mutate(n.id) }}>{n.title}</Link><p className="mt-1 text-sm text-muted">{n.body}</p><p className="mt-2 text-xs text-muted">{when(n.createdAt)}</p></div>{!n.readAt && <button className="b-link shrink-0" disabled={read.isPending} onClick={() => read.mutate(n.id)}>Mark read</button>}</article>)}</div>}</Card>{(read.isError || all.isError) && <p role="alert" className="mt-3 text-sm text-danger">Could not update the inbox.</p>}{(read.isSuccess || all.isSuccess) && <p role="status" className="mt-3 text-sm text-teal">Inbox updated.</p>}</>
}

function Settings() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','profile'], queryFn: patientService.profile, retry: false })
  const consent = useQuery({ queryKey: ['b','consent-history'], queryFn: patientService.consentHistory, retry: false })
  const [draft, setDraft] = useState<PatientProfile | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [otp, setOtp] = useState('')
  const [exportFormat, setExportFormat] = useState<'json' | 'pdf'>('json')
  const [exportPending, setExportPending] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const [exportError, setExportError] = useState('')
  async function exportAccountData() {
    setExportPending(true)
    setExportMessage('')
    setExportError('')
    try {
      const data = await exportPatientAccountData()
      const date = localDateInputValue()
      if (exportFormat === 'json') downloadPatientAccountJson(data, date)
      else await downloadPatientAccountPdf(data, date)
      setExportMessage('Your available patient profile, health profile, pending report metadata, medical records and attachment metadata were exported. Shared activity, consent, account/session data and attachment file contents are not included.')
    } catch (cause) {
      setExportError(cause instanceof ApiError ? cause.message : 'We could not prepare your patient data export. Try again.')
    } finally {
      setExportPending(false)
    }
  }
  const update = useMutation({ mutationFn: async (input: { profile: PatientProfile; otp: string }) => {
    if (query.data && (input.profile.fullName !== query.data.fullName || input.profile.phone !== query.data.phone)) {
      await patientService.reverifySensitiveChange(query.data.phone, input.otp)
    }
    const fields = query.data ? patientProfileUpdateFields(input.profile, query.data) : input.profile
    return patientService.updateProfile(fields)
  }, onSuccess: p => { setDraft(p); setSaved(true); setError(''); void client.invalidateQueries({ queryKey: ['b','profile'] }) }, onError: e => setError(e instanceof ApiError ? e.message : 'We could not save your profile.') })
  const p = draft ?? query.data
  if (!p) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Account settings" subtitle="Keep your contact information current." /><div className="max-w-2xl space-y-4"><Card><h2 className="font-display font-bold text-navy">Download my available patient data</h2><p className="mt-2 text-sm text-muted">Includes your patient profile, health profile, pending report metadata, medical records and attachment metadata. Shared activity, consent, account/session data and report attachment file contents are not included.</p><div className="mt-4 flex flex-wrap items-end gap-3"><label className="b-field min-w-40"><span>Format</span><select className="b-input" value={exportFormat} onChange={e => setExportFormat(e.target.value as 'json'|'pdf')}><option value="json">JSON</option><option value="pdf">PDF</option></select></label><button type="button" className="b-button b-button-primary" disabled={exportPending} onClick={() => void exportAccountData()}>{exportPending ? 'Preparing export…' : 'Download patient data'}</button></div>{exportMessage && <p role="status" className="mt-3 text-sm text-teal">{exportMessage}</p>}{exportError && <p role="alert" className="mt-3 text-sm text-danger">{exportError}</p>}</Card><Card><form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); update.mutate({ profile:p, otp }) }}><p className="text-sm text-muted sm:col-span-2">Name and phone changes require a fresh mock OTP check. Date of birth and identity changes are not available from this screen.</p>{(['fullName','phone','email','address'] as const).map(key => <label className="b-field" key={key}><span>{({fullName:'Full name',phone:'Phone',email:'Email',address:'Address'})[key]}</span><input className="b-input" value={p[key]} onChange={e => { setSaved(false); setDraft({ ...p, [key]: e.target.value }) }} /></label>)}<label className="b-field sm:col-span-2"><span>Mock OTP for sensitive changes</span><input className="b-input" inputMode="numeric" value={otp} onChange={e => setOtp(e.target.value)} /></label><section className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Consent history</h2>{consent.isLoading ? <p role="status" className="mt-2 text-sm text-muted">Loading consent history…</p> : consent.isError ? <p role="alert" className="mt-2 text-sm text-danger">Consent history is unavailable.</p> : consent.data === null ? <p className="mt-2 text-sm text-muted">Versioned consent history awaits the shared consent API. This screen does not simulate a live consent record.</p> : !consent.data ? <p role="status" className="mt-2 text-sm text-muted">Loading consent history…</p> : consent.data.length === 0 ? <p className="mt-2 text-sm text-muted">No consent records in this mock profile.</p> : <ul className="mt-2 divide-y divide-line">{consent.data.map(item => <li key={`${item.consentType}-${item.policyVersion}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="font-semibold capitalize text-navy">{item.consentType === 'emergency' ? 'Emergency disclosure' : item.consentType}</span><span className="text-muted">{item.policyVersion} · {new Intl.DateTimeFormat('en-PK',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(item.grantedAt))}</span></li>)}</ul>}</section><div className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Active sessions</h2><p className="mt-2 text-sm text-muted">Session management is provided by the shared authentication module. Signing out other sessions is not available in the B preview.</p></div><p className="text-sm text-muted sm:col-span-2">Password recovery is available through <Link className="b-link" to="/signin?role=patient">patient sign in</Link>. Password changes, other-session management, and deactivation require the shared auth/session APIs.</p>{saved && <p role="status" className="text-sm text-teal sm:col-span-2">Profile changes saved.</p>}{error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}<button className="b-button b-button-primary sm:col-span-2" disabled={update.isPending}>{update.isPending ? 'Saving…' : 'Save profile'}</button></form></Card></div></>
}

export function PatientWorkspace({ onSignOut }: { onSignOut?: () => Promise<void> }) {
  const location = useLocation()
  const [signedOut, setSignedOut] = useState(false)
  const mockMode = isPatientMockMode()
  const overview = useQuery({ queryKey: ['b','patient-overview'], queryFn: patientService.overview, retry: false })
  const active = location.pathname.slice(root.length).replace(/\/$/, '')
  const page = useMemo(() => {
    if (active === '/records') return <Records />
    if (active === '/privacy') return <Records privacyOnly />
    if (active === '/upload') return <ExternalUpload />
    if (active === '/card') return <HealthCard />
    if (active === '/health-profile') return <HealthProfile />
    if (active === '/activity') return <ActivityPage />
    if (active === '/notifications') return <Inbox />
    if (active === '/settings') return <Settings />
    if (active === '/appointments') return <Card><PageTitle title="Appointments" subtitle="Your appointment screens are provided by the booking module." /><Link className="b-link" to="/app/book">Search care providers and appointments</Link></Card>
    if (active === '/incoming') return <IncomingReports />
    if (active && active !== '/appointments') return <><PageTitle title="Page not found" subtitle="This address is not part of the patient workspace." /><Card><p className="text-sm text-muted">Use the patient navigation to open an available section.</p><Link className="b-button b-button-primary mt-4 inline-flex" to={root}>Return to patient overview</Link></Card></>
    return <Overview />
  }, [active])
  const currentNav = nav.find(item => item.slug && location.pathname.startsWith(root + item.slug))
  return <div className="b-shell"><aside className="b-sidebar"><Link className="mb-6 flex items-center gap-2 font-display text-xl font-extrabold text-navy" to={root}><span className="grid size-9 place-items-center rounded-control bg-navy text-xl text-white">+</span>CareLink</Link><p className="b-sidebar-label">MENU</p><nav className="space-y-1" aria-label="Patient workspace">{nav.map(item => { const Icon = item.icon; const href = root + item.slug; const selected = item.slug ? location.pathname === href || location.pathname.startsWith(href + '/') : location.pathname === root || location.pathname === root + '/'; return <Link key={item.slug} className={`b-nav-item ${selected ? 'b-nav-active' : ''}`} aria-current={selected ? 'page' : undefined} to={href}><Icon size={17} aria-hidden />{item.slug === '/notifications' ? 'Notifications' : item.title}{item.slug === '/notifications' && (overview.data?.unread ?? 0) > 0 && <span className="ml-auto rounded-full bg-teal px-2 py-0.5 text-[11px] text-white">{overview.data?.unread}</span>}</Link> })}</nav><div className="mt-auto space-y-3 pt-5"><div className="b-privacy-note"><Shield size={16} aria-hidden /><span>Private by design</span></div><p className="b-demo-tag">{mockMode ? 'Mock mode · fictional data' : 'Supabase mode'}</p><button className="b-nav-item w-full" onClick={() => onSignOut ? void onSignOut() : setSignedOut(true)}><LogOut size={17} />Sign out</button>{signedOut && !onSignOut && <p role="status" className="mt-2 text-xs text-muted">Sign out is handled by the shared session shell.</p>}</div></aside><main className="b-main"><header className="b-workspace-header"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted">CareLink Portal <span aria-hidden="true">/</span> Patient</p><p className="font-display font-bold text-navy">{overview.data?.profile.fullName ?? 'Patient'}{currentNav?.title ? <span className="font-normal text-muted"> <span aria-hidden="true">/</span> {currentNav.title}</span> : null}</p></div><div className="flex items-center gap-2"><span className="b-demo-tag">{mockMode ? 'Demo mode' : 'Supabase mode'}</span><Link className="b-icon-button" aria-label="Open notifications" to={`${root}/notifications`}><Bell size={18} /></Link><Badge tone="teal">Patient</Badge></div></header>{page}<footer className="mt-8 border-t border-line pt-4 text-xs text-muted">{mockMode ? 'Demo workspace · fictional data. This mock does not enforce server permissions or connect to live medical records.' : 'Protected workspace. Record access is checked by the configured server services.'}</footer></main></div>
}

function IncomingReports() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','incoming-reports'], queryFn: patientService.incomingReports, retry: false })
  const [reason, setReason] = useState('')
  const [declining, setDeclining] = useState<UUID | null>(null)
  const [message, setMessage] = useState('')
  const file = useMutation({ mutationFn: (attachmentId: UUID) => patientService.signedFileUrl(attachmentId) })
  const decide = useMutation({ mutationFn: (input: { id: UUID; action: 'accept'|'decline'; reason?: string }) => labService.decide(input.id, input.action, input.reason), onSuccess: (_, v) => { setMessage(v.action === 'accept' ? 'Report accepted. It is now private in your timeline.' : 'Report declined. It will not appear in your timeline.'); setDeclining(null); setReason(''); void client.invalidateQueries({ queryKey: ['b'] }) } })
  useEffect(() => {
    if (!query.data || !window.location.hash) return
    document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'center' })
  }, [query.data])
  if (!query.data) return <><PageTitle title="Incoming lab reports" subtitle="Reports stay outside your timeline until you accept them." /><StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />{query.error && <p className="mt-3 text-sm text-muted">Incoming report list needs an agreed B API read method before live integration. This view is available in the local mock workspace.</p>}</>
  return <><PageTitle title="Incoming lab reports" subtitle="You decide whether a report becomes part of your timeline." />{message && <p role="status" className="mb-4 text-sm text-teal">{message}</p>}{query.data.length === 0 ? <Card><p className="text-sm text-muted">No reports are waiting for your decision.</p></Card> : <div className="space-y-3">{query.data.map(item => <Card id={item.id} key={item.id}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-display font-bold text-navy">{item.title}</h2><p className="mt-1 text-sm text-muted">{item.labName} · {when(item.testDate)} · {item.type}</p><p className="mt-2 text-sm">{item.notes}</p><p className="mt-2 text-xs text-muted">Status: {item.status.replaceAll('_',' ')}</p></div>{item.status === 'pending_patient' && <div className="flex gap-2"><button className="b-button b-button-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: item.id, action: 'accept' })}>Accept report</button><button className="b-button b-button-secondary" onClick={() => setDeclining(item.id)}>Decline</button></div>}</div>{item.status === 'pending_patient' && <section aria-label="Submitted report attachments" className="mt-4 border-t border-line pt-3"><h3 className="text-sm font-semibold text-navy">Report attachment</h3>{item.attachments?.length ? <ul className="mt-2 space-y-2">{item.attachments.map((attachment, index) => <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line p-3"><span className="text-sm text-muted">File {index + 1} · {attachment.mimeType.replace('application/','').replace('image/','').toUpperCase()} · {Math.ceil(attachment.fileBytes / 1024)} KB</span><button type="button" className="b-button b-button-secondary" disabled={file.isPending} onClick={() => file.mutate(attachment.id)}>{file.isPending && file.variables === attachment.id ? 'Preparing…' : 'Get temporary link'}</button>{file.isSuccess && file.variables === attachment.id && <a className="b-link w-full" href={file.data.url} target="_blank" rel="noreferrer">Open report · link expires at {new Intl.DateTimeFormat('en-PK',{timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(file.data.expiresAt))}</a>}{file.isError && file.variables === attachment.id && <p role="alert" className="w-full text-xs text-danger">The report attachment is unavailable. Try again.</p>}</li>)}</ul> : <p className="mt-1 text-sm text-muted">No downloadable attachment metadata is available for this preview report.</p>}</section>}{declining === item.id && <form className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4" onSubmit={e => { e.preventDefault(); decide.mutate({ id:item.id, action:'decline', reason }) }}><label className="b-field min-w-[220px] flex-1"><span>Optional reason</span><input className="b-input" value={reason} onChange={e => setReason(e.target.value)} /></label><button className="b-button b-button-danger" disabled={decide.isPending}>Confirm decline</button><button type="button" className="b-button b-button-secondary" onClick={() => setDeclining(null)}>Keep report</button></form>}</Card>)}</div>}{decide.isError && <p role="alert" className="mt-3 text-sm text-danger">{decide.error instanceof ApiError ? decide.error.message : 'Your decision could not be saved.'}</p>}</>
}
