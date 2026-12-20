import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, FilePlus2, History, Home, MapPin, ShieldCheck, Building2, LogOut } from 'lucide-react'
import { ApiError } from '../../contract/errors'
import { labService, type LabSubmissionDetail } from '../patient/service'
import { validateReportDate } from '../patient/validation'
import { isPatientMockMode } from '../patient/service'
import { isLastFourIdentityInput, liveLabLastFourUnavailableMessage } from '../../data/b-lab-verification'
import { AccessibleDialog } from './AccessibleDialog'
import { isDuplicateReport, isPreviouslyDeclinedReport, labNotificationTarget } from './report-workflow'
import '../patient/patient.css'

const root = '/lab'
const demoDob = '1998-05-14'
const navigation = [
  { path: '', label: 'Overview', icon: Home },
  { path: '/submit', label: 'Submit a report', icon: FilePlus2 },
  { path: '/history', label: 'Submission history', icon: History },
  { path: '/notifications', label: 'Notifications', icon: Bell },
  { path: '/profile', label: 'Laboratory profile', icon: Building2 },
]

const dateLabel = (date: string) => new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' }).format(new Date(date))

function LabPageTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="mb-6"><h1 className="font-display text-2xl font-bold text-navy">{title}</h1><p className="mt-1 text-sm text-muted">{subtitle}</p></div>
}

function LabBadge({ status }: { status: string }) {
  const tone = status === 'accepted' ? 'teal' : status === 'pending_patient' ? 'amber' : status === 'declined' || status === 'failed' ? 'rose' : 'gray'
  return <span className={`b-badge b-badge-${tone}`}>{status.replaceAll('_',' ')}</span>
}

function Notice({ error, retry }: { error: unknown; retry: () => void }) {
  if (!error) return null
  return <div role="alert" className="b-card"><p>{error instanceof ApiError ? error.message : 'We could not load this information.'}</p><button className="b-link mt-2" onClick={retry}>Try again</button><p className="mt-2 text-xs text-muted">The current screen uses fictional mock data. Live submission services are not connected.</p></div>
}

function Summary() {
  const history = useQuery({ queryKey: ['b','lab-history'], queryFn: labService.ownSubmissions, retry: false })
  const incoming = useQuery({ queryKey: ['b','lab-incoming'], queryFn: labService.incomingReports, retry: false })
  const workspace = useQuery({ queryKey: ['b','lab-workspace'], queryFn: labService.workspace, retry: false })
  const submissions = history.data ?? []
  return <><LabPageTitle title={`Welcome, ${workspace.data?.name ?? 'Laboratory'}`} subtitle="Submit reports securely and track patient decisions." />
    {(history.isError || incoming.isError) && <Notice error={history.error ?? incoming.error} retry={() => { void history.refetch(); void incoming.refetch() }} />}
    <div className="mt-4 grid gap-4 md:grid-cols-3"><section className="b-card"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Your submissions</p><p className="mt-2 font-display text-2xl font-bold text-navy">{submissions.length}</p></section><section className="b-card"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Waiting for patient</p><p className="mt-2 font-display text-2xl font-bold text-navy">{submissions.filter(s => s.status === 'pending_patient').length}</p></section><section className="b-card"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Reports accepted</p><p className="mt-2 font-display text-2xl font-bold text-navy">{submissions.filter(s => s.status === 'accepted').length}</p></section></div>
    <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1fr]"><section className="b-card"><div className="flex items-center justify-between gap-3"><h2 className="font-display text-lg font-bold text-navy">Recent submissions</h2><Link className="b-link" to={`${root}/history`}>View all</Link></div>{history.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading submission history…</p> : submissions.length === 0 ? <p className="mt-4 text-sm text-muted">No reports submitted in this mock session.</p> : <div className="mt-3 divide-y divide-line">{submissions.slice(0,4).map(s => <SubmissionRow key={s.id} item={s} />)}</div>}</section><section className="b-card"><h2 className="font-display text-lg font-bold text-navy">Patient consent comes first</h2><p className="mt-2 text-sm text-muted">A report remains outside the medical timeline until the patient accepts it. The lab can only track its own submission status.</p><Link className="b-button b-button-primary mt-4 inline-flex" to={`${root}/submit`}>Submit a report</Link></section></div>
  </>
}

function SubmissionRow({ item }: { item: LabSubmissionDetail }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-semibold text-navy">{item.testName}</p><p className="text-sm text-muted">{item.carelinkId} · {dateLabel(item.testDate)}</p></div><LabBadge status={item.status} /></div>
}

function HistoryPage() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','lab-history'], queryFn: labService.ownSubmissions, retry: false })
  const cancel = useMutation({ mutationFn: labService.cancel, onSuccess: () => client.invalidateQueries({ queryKey: ['b','lab-history'] }) })
  useEffect(() => {
    if (!query.data || !window.location.hash) return
    document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'center' })
  }, [query.data])
  if (!query.data) return <><LabPageTitle title="Submission history" subtitle="Only submissions from your laboratory are shown here." /><Notice error={query.error} retry={() => void query.refetch()} />{query.isLoading && <div className="b-card animate-pulse" role="status">Loading submission history…</div>}</>
  return <><LabPageTitle title="Submission history" subtitle="Only submissions from your laboratory are shown here." />{query.data.length === 0 ? <div className="b-card"><p className="text-sm text-muted">No reports submitted yet.</p><Link className="b-link mt-3 inline-block" to={`${root}/submit`}>Submit your first report</Link></div> : <div className="b-card overflow-x-auto"><table className="b-table"><thead><tr><th>Test</th><th>Patient ID</th><th>Test date</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{query.data.map(item => <tr id={item.id} key={item.id}><td>{item.testName}<span className="block text-xs text-muted">{item.type}</span></td><td>{item.carelinkId}</td><td>{dateLabel(item.testDate)}</td><td>{dateLabel(item.submittedAt)}</td><td><LabBadge status={item.status} /></td><td>{item.status === 'pending_patient' ? <button className="b-link" disabled={cancel.isPending} onClick={() => cancel.mutate(item.id)}>Cancel</button> : <span className="text-xs text-muted">No action</span>}</td></tr>)}</tbody></table></div>}{cancel.isError && <p role="alert" className="mt-3 text-sm text-danger">{cancel.error instanceof ApiError ? cancel.error.message : 'Could not cancel this report.'}</p>}{cancel.isSuccess && <p role="status" className="mt-3 text-sm text-teal">Submission cancelled.</p>}</>
}

function LabNotifications() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','lab-notifications'], queryFn: labService.notifications, retry: false })
  const read = useMutation({ mutationFn: labService.markNotificationRead, onSuccess: () => client.invalidateQueries({ queryKey: ['b','lab-notifications'] }) })
  const all = useMutation({ mutationFn: labService.markAllNotificationsRead, onSuccess: () => client.invalidateQueries({ queryKey: ['b','lab-notifications'] }) })
  if (query.isLoading) return <><LabPageTitle title="Notifications" subtitle="Updates about your laboratory submissions." /><div className="b-card" role="status">Loading notifications…</div></>
  if (query.error) return <><LabPageTitle title="Notifications" subtitle="Updates about your laboratory submissions." /><Notice error={query.error} retry={() => void query.refetch()} /></>
  if (query.data === null) return <><LabPageTitle title="Notifications" subtitle="Updates about your laboratory submissions." /><div className="b-card"><p className="text-sm text-muted">Live laboratory notifications await an agreed shared notification API. No live notification flow is simulated here.</p></div></>
  const notifications = query.data ?? []
  return <><LabPageTitle title="Notifications" subtitle="Updates about your laboratory submissions." /><div className="b-card"><div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm text-muted">{notifications.filter(item => !item.readAt).length} unread</p><button className="b-link" disabled={!notifications.some(item => !item.readAt) || all.isPending} onClick={() => all.mutate()}>Mark all as read</button></div>{notifications.length === 0 ? <p className="text-sm text-muted">No laboratory notifications yet.</p> : <div className="divide-y divide-line">{notifications.map(item => <article key={item.id} className="flex items-start gap-3 py-4"><span className={`mt-1 size-2 shrink-0 rounded-full ${item.readAt ? 'bg-line' : 'bg-teal'}`} /><div className="min-w-0 flex-1"><Link className="font-semibold text-navy underline-offset-2 hover:underline" to={labNotificationTarget(item.entityId)} onClick={() => { if (!item.readAt) read.mutate(item.id) }}>{item.title}</Link><p className="mt-1 text-sm text-muted">{item.body}</p><p className="mt-2 text-xs text-muted">{dateLabel(item.createdAt)}</p></div>{!item.readAt && <button className="b-link" disabled={read.isPending} onClick={() => read.mutate(item.id)}>Mark read</button>}</article>)}</div>}{(read.isError || all.isError) && <p role="alert" className="mt-3 text-sm text-danger">Could not update the laboratory inbox.</p>}</div></>
}

function LabProfile() {
  const query = useQuery({ queryKey: ['b','lab-workspace'], queryFn: labService.workspace, retry: false })
  if (!query.data) return <><LabPageTitle title="Laboratory profile" subtitle="Your approved laboratory workspace." /><Notice error={query.error} retry={() => void query.refetch()} /></>
  return <><LabPageTitle title="Laboratory profile" subtitle="Your approved laboratory workspace." /><div className="b-card max-w-xl"><div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-full bg-ice text-navy"><Building2 size={21}/></span><div><h2 className="font-display text-lg font-bold text-navy">{query.data.name}</h2><p className="flex items-center gap-1 text-sm text-muted"><MapPin size={14}/>{query.data.location}</p></div></div><div className="mt-5 border-t border-line pt-4"><p className="flex items-center gap-2 text-sm font-semibold text-teal"><ShieldCheck size={17}/>Approved demo laboratory</p><p className="mt-2 text-xs text-muted">Profile changes and organization provisioning are managed by the Administration module. No edit action is available here.</p></div></div></>
}

type SubmitFields = { carelinkId: string; confirmation: string; testName: string; testDate: string; type: 'lab'|'imaging'; notes: string }

function SubmitReport() {
  const submitButton = useRef<HTMLButtonElement>(null)
  const client = useQueryClient()
  const [fields, setFields] = useState<SubmitFields>({ carelinkId: '', confirmation: '', testName: '', testDate: '', type: 'lab', notes: '' })
  const [patient, setPatient] = useState<{ maskedName: string; age: number } | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [previewOpen, setPreviewOpen] = useState(true)
  const [filePreviewUrl, setFilePreviewUrl] = useState('')
  const [duplicate, setDuplicate] = useState(false)
  const [identityConfirmation, setIdentityConfirmation] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')

  useEffect(() => () => { if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl) }, [filePreviewUrl])
  const mockMode = isPatientMockMode()
  const verify = useMutation({ mutationFn: () => labService.verify(fields.carelinkId.trim(), fields.confirmation.trim()), onSuccess: result => { setPatient(result); setError('') }, onError: e => { setPatient(null); setError(e instanceof ApiError ? e.message : e instanceof Error && e.message === liveLabLastFourUnavailableMessage ? e.message : 'Could not verify this patient.') } })
  const history = useQuery({ queryKey: ['b','lab-history'], queryFn: labService.ownSubmissions, retry: false })
  const submit = useMutation({ mutationFn: () => {
    if (!file || !patient) throw new ApiError('VALIDATION_FAILED')
    return labService.submit({ carelinkId: fields.carelinkId.trim(), testName: fields.testName.trim(), testDate: fields.testDate, type: fields.type, notes: fields.notes, file }, duplicate)
  }, onSuccess: () => { setSuccess('Report submitted. It will remain pending until the patient decides.'); setError(''); setDuplicate(false); setIdentityConfirmation(false); setPatient(null); setFile(null); setFilePreviewUrl(''); setFields({ carelinkId:'', confirmation:'', testName:'', testDate:'', type:'lab', notes:'' }); void client.invalidateQueries({ queryKey: ['b'] }) }, onError: e => {
    if (e instanceof Error && e.message === 'B_DUPLICATE_REPORT') { setDuplicate(true); setIdentityConfirmation(false); return }
    setError(e instanceof ApiError ? e.message : 'Could not submit this report.')
  } })

  const likelyDuplicate = useMemo(() => Boolean(patient && history.data && isDuplicateReport(history.data, fields)), [fields, history.data, patient])

  function submitClick(e: FormEvent) {
    e.preventDefault()
    if (!patient || !file) { setError('Verify a patient and choose a report file first.'); return }
    const dateError = validateReportDate(fields.testDate)
    if (dateError) { setError(dateError); return }
    if (history.isLoading || history.isError || !history.data) { setError('Submission history must load before duplicate checking. Retry the history request, then submit again.'); return }
    if (isPreviouslyDeclinedReport(history.data, fields)) { setError('This report was declined before. Laboratories cannot resubmit a declined report.'); return }
    // Unmount the PDF plugin before the dialog so it cannot steal focus on close.
    if (file.type === 'application/pdf') setPreviewOpen(false)
    if (likelyDuplicate && !duplicate) { setDuplicate(true); return }
    setIdentityConfirmation(true)
  }
  const field = (name: keyof SubmitFields, label: string, type = 'text') => <label className="b-field"><span>{label}</span><input className="b-input" type={type} required={name !== 'notes'} value={fields[name]} onChange={e => { setFields(v => ({ ...v, [name]: e.target.value })); setError(''); if (name === 'carelinkId' || name === 'confirmation') setPatient(null); setDuplicate(false) }} /></label>
  return <><LabPageTitle title="Submit a report" subtitle="Verify the patient, check the masked match, then submit the report." />
    <div className="mb-4 flex items-start gap-3 rounded-control border border-line bg-ice px-4 py-3 text-sm"><ShieldCheck className="mt-0.5 shrink-0 text-navy" size={18}/><p>Enter the CareLink ID and one confirmation detail. Only a masked name and age are returned. This screen cannot browse patient history.</p></div>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]"><form className="b-card space-y-5" onSubmit={submitClick}>
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-3 font-display font-bold text-navy">1. Confirm patient identity</legend>{field('carelinkId','CareLink ID')}{field('confirmation',mockMode ? 'Date of birth or last 4 ID digits (mock)' : 'Date of birth')}<p className="text-xs text-muted sm:col-span-2">{mockMode ? `Mock verification uses fictional demo data. DOB ${demoDob}.` : 'Live verification currently accepts date of birth. Last-four checks require the approved trusted identity service.'}</p><button type="button" className="b-button b-button-secondary sm:col-span-2" disabled={verify.isPending || !fields.carelinkId || !fields.confirmation} onClick={() => {
        if (!mockMode && isLastFourIdentityInput(fields.confirmation)) { setPatient(null); setError(liveLabLastFourUnavailableMessage); return }
        verify.mutate()
      }}>{verify.isPending ? 'Checking…' : 'Verify identity'}</button>{patient && <p role="status" className="rounded-control bg-teal/10 p-3 text-sm text-ink sm:col-span-2">Identity match · {patient.maskedName} · age {patient.age}. Confirm this masked match in the final review dialog before submission.</p>}</fieldset>
      <fieldset className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2" disabled={!patient}><legend className="mb-3 font-display font-bold text-navy">2. Add report details</legend>{field('testName','Test name')}{field('testDate','Test date','date')}<label className="b-field"><span>Report type</span><select className="b-input" value={fields.type} onChange={e => setFields(v => ({ ...v, type: e.target.value as 'lab'|'imaging' }))}><option value="lab">Laboratory</option><option value="imaging">Imaging</option></select></label><label className="b-field"><span>Optional notes</span><input className="b-input" value={fields.notes} onChange={e => setFields(v => ({ ...v, notes:e.target.value }))}/></label><label className="b-field sm:col-span-2"><span>Report file (PDF, JPG, PNG; maximum 10 MB)</span><input className="b-input" type="file" accept="application/pdf,image/jpeg,image/png" required onChange={e => { const next = e.target.files?.[0] ?? null; if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl); setFile(next); setPreviewOpen(true); setFilePreviewUrl(next ? URL.createObjectURL(next) : '') }}/></label>{file && filePreviewUrl && <section aria-label="Report file preview" className="sm:col-span-2"><p className="mb-2 text-sm font-semibold text-navy">Preview: {file.name}</p>{file.type.startsWith('image/') ? <img src={filePreviewUrl} alt={`Preview of ${file.name}`} className="max-h-80 rounded-control border border-line object-contain"/> : !previewOpen ? <button type="button" className="b-button b-button-secondary" onClick={() => setPreviewOpen(true)}>Show PDF preview</button> : <iframe title={`PDF preview of ${file.name}`} src={filePreviewUrl} className="h-80 w-full rounded-control border border-line"/>}</section>}<p className="text-xs text-muted sm:col-span-2">The file is private in the live design. This mock validates file signatures and stores no real report.</p><button ref={submitButton} className="b-button b-button-primary sm:col-span-2" disabled={submit.isPending || !patient || !file}>{submit.isPending ? 'Submitting…' : 'Submit report for patient decision'}</button></fieldset>
      {duplicate && <AccessibleDialog returnFocus={submitButton} labelledBy="duplicate-heading" describedBy="duplicate-description" onClose={() => setDuplicate(false)}><h2 id="duplicate-heading" className="font-display text-xl font-bold text-ink">This looks like a duplicate</h2><p id="duplicate-description" className="mt-2 text-sm text-ink">This lab has submitted the same patient, test and test date within the last 24 hours. Continue only if this is a separate report.</p><div className="mt-5 flex flex-wrap justify-end gap-3"><button type="button" data-dialog-initial-focus className="b-button b-button-secondary" onClick={() => setDuplicate(false)}>Review details</button><button type="button" className="b-button b-button-primary" onClick={() => { setDuplicate(false); setIdentityConfirmation(true) }}>Review patient and continue</button></div></AccessibleDialog>}
      {success && <p role="status" className="text-sm text-teal">{success}</p>}{error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form><aside className="b-card h-fit"><h2 className="font-display font-bold text-navy">Submission rules</h2><ul className="mt-3 list-inside list-disc space-y-2 text-sm text-muted"><li>Only your lab can see this status.</li><li>The patient must accept before the report reaches their timeline.</li><li>Declined reports are not available for resubmission.</li><li>Use a fictional PDF, JPG or PNG file no larger than 10 MB.</li></ul></aside></div>
    {identityConfirmation && patient && <AccessibleDialog returnFocus={submitButton} labelledBy="patient-confirm-heading" describedBy="patient-confirm-description" onClose={() => setIdentityConfirmation(false)}><p className="b-demo-tag">Mock identity confirmation</p><h2 id="patient-confirm-heading" className="mt-3 font-display text-xl font-bold text-navy">Confirm the patient before submitting</h2><p id="patient-confirm-description" className="mt-3 text-sm text-muted">Review the masked match returned after identity verification. No patient record history is available to the laboratory.</p><dl className="mt-4 grid grid-cols-2 gap-3 rounded-control bg-paper p-4 text-sm"><dt className="text-muted">Masked patient</dt><dd className="font-semibold text-navy">{patient.maskedName}</dd><dt className="text-muted">Age</dt><dd className="font-semibold text-navy">{patient.age}</dd><dt className="text-muted">CareLink ID</dt><dd className="font-semibold text-navy">{fields.carelinkId.trim()}</dd><dt className="text-muted">Report</dt><dd className="font-semibold text-navy">{fields.testName.trim()}</dd></dl><p className="mt-3 text-xs text-muted">If confirmed, this preview will keep the report in its local mock queue until the patient accepts, declines, or the response period expires. No live file is uploaded.</p><div className="mt-5 flex flex-wrap justify-end gap-3"><button type="button" data-dialog-initial-focus className="b-button b-button-secondary" onClick={() => setIdentityConfirmation(false)}>Go back</button><button type="button" className="b-button b-button-primary" disabled={submit.isPending} onClick={() => { setIdentityConfirmation(false); submit.mutate() }}>{submit.isPending ? 'Submitting…' : 'Confirm and submit report'}</button></div></AccessibleDialog>}
  </>
}

export function LaboratoryPortal({ onSignOut }: { onSignOut?: () => Promise<void> }) {
  const location = useLocation()
  const [signedOut, setSignedOut] = useState(false)
  const mockMode = isPatientMockMode()
  const active = location.pathname.slice(root.length).replace(/\/$/, '')
  const notifications = useQuery({ queryKey: ['b','lab-notifications'], queryFn: labService.notifications, retry: false })
  const unreadCount = notifications.data?.filter(item => !item.readAt).length ?? 0
  const page = useMemo(() => active === '/submit' ? <SubmitReport /> : active === '/history' ? <HistoryPage /> : active === '/notifications' ? <LabNotifications /> : active === '/profile' ? <LabProfile /> : active === '' ? <Summary /> : <LabNotFound />, [active])
  const currentNavigation = navigation.find(item => item.path && item.path === active)
  return <div className="b-shell"><aside className="b-sidebar"><Link className="mb-6 flex items-center gap-2 font-display text-xl font-extrabold text-navy" to={root}><span className="grid size-9 place-items-center rounded-control bg-navy text-xl text-white">+</span>CareLink</Link><p className="b-sidebar-label">MENU</p><nav className="space-y-1" aria-label="Laboratory workspace">{navigation.map(item => { const Icon = item.icon; const href = root + item.path; const selected = item.path ? active.startsWith(item.path) : !active; return <Link key={item.path} className={`b-nav-item ${selected ? 'b-nav-active' : ''}`} aria-current={selected ? 'page' : undefined} to={href}><Icon size={17} aria-hidden />{item.label}{item.path === '/notifications' && unreadCount > 0 && <span className="ml-auto rounded-full bg-teal px-2 py-0.5 text-[11px] text-white">{unreadCount}</span>}</Link> })}</nav><div className="mt-auto space-y-3 pt-5"><div className="b-privacy-note"><ShieldCheck size={16} aria-hidden /><span>Private by design</span></div><p className="b-demo-tag">{mockMode ? 'Mock mode · fictional data' : 'Supabase mode'}</p><button className="b-nav-item w-full" onClick={() => onSignOut ? void onSignOut() : setSignedOut(true)}><LogOut size={17}/>Sign out</button>{signedOut && !onSignOut && <p role="status" className="mt-2 text-xs text-muted">Sign out is handled by the shared session shell.</p>}</div></aside><main className="b-main"><header className="b-workspace-header"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted">CareLink Portal <span aria-hidden="true">/</span> Laboratory</p><p className="font-display font-bold text-navy">Laboratory workspace{currentNavigation?.label ? <span className="font-normal text-muted"> <span aria-hidden="true">/</span> {currentNavigation.label}</span> : null}</p></div><div className="flex items-center gap-2"><span className="b-demo-tag">{mockMode ? 'Demo mode' : 'Supabase mode'}</span><span className="b-badge b-badge-teal">Lab staff</span></div></header>{page}<footer className="mt-8 border-t border-line pt-4 text-xs text-muted">{mockMode ? 'Demo workspace · fictional data. Mocked status is not a live report submission.' : 'Protected laboratory workspace. Available operations use the configured B services.'}</footer></main></div>
}

function LabNotFound() {
  return <section className="b-card"><h1 className="font-display text-xl font-bold text-navy">Laboratory page not found</h1><p className="mt-2 text-sm text-muted">This address is not part of the laboratory workspace.</p><Link className="b-button b-button-primary mt-4 inline-flex" to={root}>Return to laboratory overview</Link></section>
}
