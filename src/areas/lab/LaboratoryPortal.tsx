import { useMemo, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FilePlus2, History, Home, MapPin, ShieldCheck, Building2, LogOut } from 'lucide-react'
import { ApiError } from '../../contract/errors'
import { labService, type LabSubmissionDetail } from '../patient/service'
import '../patient/patient.css'

const root = '/lab'
const demoDob = '1998-05-14'
const navigation = [
  { path: '', label: 'Overview', icon: Home },
  { path: '/submit', label: 'Submit a report', icon: FilePlus2 },
  { path: '/history', label: 'Submission history', icon: History },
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
  if (!query.data) return <><LabPageTitle title="Submission history" subtitle="Only submissions from your laboratory are shown here." /><Notice error={query.error} retry={() => void query.refetch()} />{query.isLoading && <div className="b-card animate-pulse" role="status">Loading submission history…</div>}</>
  return <><LabPageTitle title="Submission history" subtitle="Only submissions from your laboratory are shown here." />{query.data.length === 0 ? <div className="b-card"><p className="text-sm text-muted">No reports submitted yet.</p><Link className="b-link mt-3 inline-block" to={`${root}/submit`}>Submit your first report</Link></div> : <div className="b-card overflow-x-auto"><table className="b-table"><thead><tr><th>Test</th><th>Patient ID</th><th>Test date</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{query.data.map(item => <tr key={item.id}><td>{item.testName}<span className="block text-xs text-muted">{item.type}</span></td><td>{item.carelinkId}</td><td>{dateLabel(item.testDate)}</td><td>{dateLabel(item.submittedAt)}</td><td><LabBadge status={item.status} /></td><td>{item.status === 'pending_patient' ? <button className="b-link" disabled={cancel.isPending} onClick={() => cancel.mutate(item.id)}>Cancel</button> : <span className="text-xs text-muted">No action</span>}</td></tr>)}</tbody></table></div>}{cancel.isError && <p role="alert" className="mt-3 text-sm text-danger">{cancel.error instanceof ApiError ? cancel.error.message : 'Could not cancel this report.'}</p>}{cancel.isSuccess && <p role="status" className="mt-3 text-sm text-teal">Submission cancelled.</p>}</>
}

function LabProfile() {
  const query = useQuery({ queryKey: ['b','lab-workspace'], queryFn: labService.workspace, retry: false })
  if (!query.data) return <><LabPageTitle title="Laboratory profile" subtitle="Your approved laboratory workspace." /><Notice error={query.error} retry={() => void query.refetch()} /></>
  return <><LabPageTitle title="Laboratory profile" subtitle="Your approved laboratory workspace." /><div className="b-card max-w-xl"><div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-full bg-ice text-navy"><Building2 size={21}/></span><div><h2 className="font-display text-lg font-bold text-navy">{query.data.name}</h2><p className="flex items-center gap-1 text-sm text-muted"><MapPin size={14}/>{query.data.location}</p></div></div><div className="mt-5 border-t border-line pt-4"><p className="flex items-center gap-2 text-sm font-semibold text-teal"><ShieldCheck size={17}/>Approved demo laboratory</p><p className="mt-2 text-xs text-muted">Profile changes and organization provisioning are managed by the Administration module. No edit action is available here.</p></div></div></>
}

type SubmitFields = { carelinkId: string; confirmation: string; testName: string; testDate: string; type: 'lab'|'imaging'; notes: string }

function SubmitReport() {
  const client = useQueryClient()
  const [fields, setFields] = useState<SubmitFields>({ carelinkId: '', confirmation: '', testName: '', testDate: '', type: 'lab', notes: '' })
  const [patient, setPatient] = useState<{ maskedName: string; age: number } | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [duplicate, setDuplicate] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const verify = useMutation({ mutationFn: () => labService.verify(fields.carelinkId.trim(), fields.confirmation.trim()), onSuccess: result => { setPatient(result); setError('') }, onError: e => { setPatient(null); setError(e instanceof ApiError ? e.message : 'Could not verify this patient.') } })
  const history = useQuery({ queryKey: ['b','lab-history'], queryFn: labService.ownSubmissions, retry: false })
  const submit = useMutation({ mutationFn: () => {
    if (!file || !patient) throw new ApiError('VALIDATION_FAILED')
    return labService.submit({ carelinkId: fields.carelinkId.trim(), testName: fields.testName.trim(), testDate: fields.testDate, type: fields.type, notes: fields.notes, file })
  }, onSuccess: () => { setSuccess('Report submitted. It will remain pending until the patient decides.'); setError(''); setDuplicate(false); setPatient(null); setFile(null); setFields({ carelinkId:'', confirmation:'', testName:'', testDate:'', type:'lab', notes:'' }); void client.invalidateQueries({ queryKey: ['b'] }) }, onError: e => setError(e instanceof ApiError ? e.message : 'Could not submit this report.') })

  const likelyDuplicate = useMemo(() => Boolean(patient && history.data?.some(old => old.carelinkId === fields.carelinkId.trim() && old.testName.toLowerCase() === fields.testName.trim().toLowerCase() && old.testDate === fields.testDate && old.status === 'pending_patient')), [fields, history.data, patient])

  function submitClick(e: FormEvent) {
    e.preventDefault()
    if (!patient || !file) { setError('Verify a patient and choose a report file first.'); return }
    if (likelyDuplicate && !duplicate) { setDuplicate(true); return }
    submit.mutate()
  }
  const field = (name: keyof SubmitFields, label: string, type = 'text') => <label className="b-field"><span>{label}</span><input className="b-input" type={type} required={name !== 'notes'} value={fields[name]} onChange={e => setFields(v => ({ ...v, [name]: e.target.value }))} /></label>
  return <><LabPageTitle title="Submit a report" subtitle="Verify the patient, check the masked match, then submit the report." />
    <div className="mb-4 flex items-start gap-3 rounded-control border border-line bg-ice px-4 py-3 text-sm"><ShieldCheck className="mt-0.5 shrink-0 text-navy" size={18}/><p>Enter the CareLink ID and one confirmation detail. Only a masked name and age are returned. This screen cannot browse patient history.</p></div>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]"><form className="b-card space-y-5" onSubmit={submitClick}>
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-3 font-display font-bold text-navy">1. Confirm patient identity</legend>{field('carelinkId','CareLink ID')}{field('confirmation','Date of birth or last 4 ID digits')}<p className="text-xs text-muted sm:col-span-2">Demo patient: CL-DEMO-0042 · DOB {demoDob}. Use fictional data only.</p><button type="button" className="b-button b-button-secondary sm:col-span-2" disabled={verify.isPending || !fields.carelinkId || !fields.confirmation} onClick={() => verify.mutate()}>{verify.isPending ? 'Checking…' : 'Confirm identity'}</button>{patient && <p role="status" className="rounded-control bg-teal/10 p-3 text-sm text-ink sm:col-span-2">Identity match · {patient.maskedName} · age {patient.age}</p>}</fieldset>
      <fieldset className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2" disabled={!patient}><legend className="mb-3 font-display font-bold text-navy">2. Add report details</legend>{field('testName','Test name')}{field('testDate','Test date','date')}<label className="b-field"><span>Report type</span><select className="b-input" value={fields.type} onChange={e => setFields(v => ({ ...v, type: e.target.value as 'lab'|'imaging' }))}><option value="lab">Laboratory</option><option value="imaging">Imaging</option></select></label><label className="b-field"><span>Optional notes</span><input className="b-input" value={fields.notes} onChange={e => setFields(v => ({ ...v, notes:e.target.value }))}/></label><label className="b-field sm:col-span-2"><span>Report file (PDF, JPG, PNG; maximum 10 MB)</span><input className="b-input" type="file" accept="application/pdf,image/jpeg,image/png" required onChange={e => setFile(e.target.files?.[0] ?? null)}/></label><p className="text-xs text-muted sm:col-span-2">The file is private in the live design. This mock validates file signatures and stores no real report.</p><button className="b-button b-button-primary sm:col-span-2" disabled={submit.isPending || !patient || !file}>{submit.isPending ? 'Submitting…' : 'Submit report for patient decision'}</button></fieldset>
      {duplicate && <div role="alertdialog" aria-labelledby="duplicate-heading" className="rounded-control border border-amber-300 bg-amber-50 p-4 sm:col-span-2"><h2 id="duplicate-heading" className="font-semibold text-ink">This looks like a duplicate</h2><p className="mt-1 text-sm text-ink">Your lab has a pending report with the same patient, test and date. Continue only if this is a separate report.</p><div className="mt-3 flex gap-2"><button type="button" className="b-button b-button-primary" onClick={() => { setDuplicate(false); submit.mutate() }}>Submit anyway</button><button type="button" className="b-button b-button-secondary" onClick={() => setDuplicate(false)}>Review details</button></div></div>}
      {success && <p role="status" className="text-sm text-teal">{success}</p>}{error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form><aside className="b-card h-fit"><h2 className="font-display font-bold text-navy">Submission rules</h2><ul className="mt-3 list-inside list-disc space-y-2 text-sm text-muted"><li>Only your lab can see this status.</li><li>The patient must accept before the report reaches their timeline.</li><li>Declined reports are not available for resubmission.</li><li>Use a fictional PDF, JPG or PNG file no larger than 10 MB.</li></ul></aside></div>
  </>
}

export function LaboratoryPortal() {
  const location = useLocation()
  const [signedOut, setSignedOut] = useState(false)
  const active = location.pathname.slice(root.length).replace(/\/$/, '')
  const page = useMemo(() => active === '/submit' ? <SubmitReport /> : active === '/history' ? <HistoryPage /> : active === '/profile' ? <LabProfile /> : <Summary />, [active])
  return <div className="b-shell"><aside className="b-sidebar"><Link className="mb-6 flex items-center gap-2 font-display text-xl font-extrabold text-navy" to={root}><span className="grid size-9 place-items-center rounded-control bg-navy text-xl text-white">+</span>CareLink</Link><p className="mb-2 text-[11px] font-bold uppercase tracking-[.13em] text-muted">Laboratory workspace</p><nav className="space-y-1" aria-label="Laboratory workspace">{navigation.map(item => { const Icon = item.icon; const href = root + item.path; const selected = item.path ? active.startsWith(item.path) : !active; return <Link key={item.path} className={`b-nav-item ${selected ? 'b-nav-active' : ''}`} aria-current={selected ? 'page' : undefined} to={href}><Icon size={17} aria-hidden />{item.label}</Link> })}</nav><div className="mt-auto pt-5"><p className="b-demo-tag">Mock mode · fictional data</p><button className="b-nav-item mt-3 w-full" onClick={() => setSignedOut(true)}><LogOut size={17}/>Sign out</button>{signedOut && <p role="status" className="mt-2 text-xs text-muted">Sign out is handled by the shared session shell.</p>}</div></aside><main className="b-main"><header className="mb-6 flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted">CareLink Portal</p><p className="font-display font-bold text-navy">Laboratory</p></div><span className="b-badge b-badge-teal">Lab staff</span></header>{page}<footer className="mt-8 border-t border-line pt-4 text-xs text-muted">Demo workspace · fictional data. Mocked status is not a live report submission.</footer></main></div>
}
