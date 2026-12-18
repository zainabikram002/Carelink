import { useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { Activity, Bell, CalendarDays, Copy, FileText, HeartPulse, Home, LogOut, Shield, UserRound, WalletCards } from 'lucide-react'
import { ApiError } from '../../contract/errors'
import type { HealthProfile, PatientProfile, TimelineItem, UUID } from '../../contract/types'
import { labService, patientService } from './service'
import './patient.css'

const root = '/app/patient'
const nav = [
  { slug: '', title: 'Overview', icon: Home },
  { slug: '/records', title: 'Medical records', icon: FileText },
  { slug: '/appointments', title: 'Appointments', icon: CalendarDays, external: true },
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

function PageTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="mb-6"><h1 className="font-display text-2xl font-bold text-navy">{title}</h1><p className="mt-1 text-sm text-muted">{subtitle}</p></div>
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`b-card ${className}`}>{children}</section>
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
  const data = query.data
  if (!data) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <>
    <PageTitle title={`Good morning, ${data.profile.fullName.split(' ')[0]}`} subtitle="Your health information, all in one place." />
    <div className="mb-5 flex flex-wrap items-center gap-3"><Card className="flex min-w-[230px] flex-1 items-center justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted">CareLink ID</p><p className="mt-1 font-display text-lg font-bold text-navy">{data.profile.carelinkId}</p></div><button className="b-icon-button" aria-label="Copy CareLink ID" onClick={() => void navigator.clipboard?.writeText(data.profile.carelinkId)}><Copy size={17} /></button></Card><Card className="min-w-[180px] flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Blood group</p><p className="mt-1 font-display text-lg font-bold text-navy">{data.bloodGroup}</p></Card><Card className="min-w-[180px] flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Reports to review</p><p className="mt-1 font-display text-lg font-bold text-navy">{data.pendingReports}</p></Card></div>
    <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
      <Card><div className="flex items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold text-navy">Your care timeline</h2><p className="text-sm text-muted">Records from across your care team.</p></div><Link className="b-link" to={`${root}/records`}>View records</Link></div><div className="mt-4 divide-y divide-line">
        {data.medications.length === 0 ? <p className="py-5 text-sm text-muted">No active prescriptions yet.</p> : data.medications.map(m => <div className="flex items-center justify-between gap-3 py-3" key={m.name}><div><p className="font-semibold">{m.name}</p><p className="text-sm text-muted">{m.details}</p></div><Badge tone={m.source === 'doctor' ? 'blue' : 'gray'}>{m.source === 'doctor' ? 'Recorded by care team' : 'Reported by you'}</Badge></div>)}
      </div></Card>
      <div className="space-y-5"><Card><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-rose-50 text-rose-700"><HeartPulse size={19} /></span><div><h2 className="font-display font-bold text-navy">Emergency profile</h2><p className="text-sm text-muted">Keep important details up to date.</p></div></div><p className="mt-4 text-sm"><strong>Severe allergy:</strong> Penicillin</p><Link className="b-link mt-3 inline-block" to={`${root}/health-profile`}>Review health profile</Link></Card><Card><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-ice text-navy"><Bell size={18} /></span><div><h2 className="font-display font-bold text-navy">Your inbox</h2><p className="text-sm text-muted">{data.unread} unread notifications</p></div></div><Link className="b-link mt-3 inline-block" to={`${root}/notifications`}>Open inbox</Link></Card><Card><h2 className="font-display font-bold text-navy">Next appointment</h2><p className="mt-2 text-sm text-muted">Appointment booking is in the doctor and booking module.</p><Link className="b-link mt-3 inline-block" to={`${root}/appointments`}>View appointments</Link></Card></div>
    </div>
  </>
}

function Records({ privacyOnly = false }: { privacyOnly?: boolean }) {
  const [type, setType] = useState('')
  const [selected, setSelected] = useState<TimelineItem | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<UUID>>(new Set())
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b', 'timeline', type], queryFn: async () => {
    const result = await patientService.timeline(type ? type as Parameters<typeof patientService.timeline>[0] : undefined)
    return result.items
  }, retry: false })
  const visibility = useMutation({ mutationFn: (input: { id: UUID; value: 'shared' | 'private' }) => patientService.setVisibility(input.id, input.value), onSuccess: () => client.invalidateQueries({ queryKey: ['b', 'timeline'] }) })
  const bulkVisibility = useMutation({ mutationFn: async (value: 'shared'|'private') => Promise.all([...selectedIds].map(id => patientService.setVisibility(id, value))), onSuccess: () => { setSelectedIds(new Set()); return client.invalidateQueries({ queryKey: ['b','timeline'] }) } })
  const records = query.data ?? []
  const rows = records
  if (!query.data) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <>
    <PageTitle title={privacyOnly ? 'Privacy and sharing' : 'Medical records'} subtitle={privacyOnly ? 'You decide which records are shared with your care team.' : 'Your reports, consultations and prescriptions in one timeline.'} />
    {privacyOnly && <p className="mb-4 rounded-control border border-line bg-ice px-4 py-3 text-sm text-ink">Copies already downloaded by you cannot be recalled.</p>}
    {!privacyOnly && <div className="mb-4 flex flex-wrap items-center gap-3"><label className="text-sm font-semibold" htmlFor="record-type">Filter by type</label><select id="record-type" className="b-input w-auto" value={type} onChange={e => setType(e.target.value)}><option value="">All records</option>{['consultation','diagnosis','prescription','lab','imaging'].map(x => <option key={x} value={x}>{x[0]!.toUpperCase()+x.slice(1)}</option>)}</select><Link className="b-button b-button-secondary" to={`${root}/incoming`}>Incoming lab reports</Link><Link className="b-button b-button-secondary ml-auto" to={`${root}/upload`}>Upload external report</Link></div>}
    {privacyOnly && <div className="mb-4 flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedIds.size > 0 && selectedIds.size === rows.length} onChange={e => setSelectedIds(e.target.checked ? new Set(rows.map(r => r.id)) : new Set())}/>Select all records</label><button className="b-button b-button-secondary" disabled={!selectedIds.size || bulkVisibility.isPending} onClick={() => bulkVisibility.mutate('shared')}>Share selected ({selectedIds.size})</button><button className="b-button b-button-secondary" disabled={!selectedIds.size || bulkVisibility.isPending} onClick={() => bulkVisibility.mutate('private')}>Make selected private</button></div>}
    {rows.length === 0 ? <Card><p className="text-sm text-muted">No records match this view yet.</p></Card> : <div className="grid gap-4 xl:grid-cols-[1fr_360px]"><div className="space-y-3">{rows.map(record => <Card key={record.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">{privacyOnly && <input type="checkbox" aria-label={`Select ${record.title}`} checked={selectedIds.has(record.id)} onChange={e => setSelectedIds(prev => { const next = new Set(prev); if (e.target.checked) next.add(record.id); else next.delete(record.id); return next })}/>}<button className="min-w-0 flex-1 text-left" onClick={() => setSelected(record)}><span className="font-semibold text-navy">{record.title}</span><span className="mt-1 block text-sm text-muted">{when(record.eventDate)} · {record.provider}</span><span className="mt-2 flex flex-wrap gap-2"><Badge>{record.recordSource.replaceAll('_', ' ')}</Badge><Badge tone={record.visibility === 'shared' ? 'teal' : 'gray'}>{record.visibility === 'shared' ? 'Shared' : 'Private'}</Badge>{record.reviewStatus && <Badge tone={record.reviewStatus === 'reviewed_by_doctor' ? 'teal' : 'amber'}>{record.reviewStatus === 'reviewed_by_doctor' ? 'Doctor reviewed' : 'Awaiting review'}</Badge>}</span></button>{privacyOnly && <button className="b-button b-button-secondary shrink-0" disabled={visibility.isPending} onClick={() => visibility.mutate({ id: record.id, value: record.visibility === 'shared' ? 'private' : 'shared' })}>{record.visibility === 'shared' ? 'Make private' : 'Share with care team'}</button>}</Card>)}</div>{selected && <RecordDetails record={selected} close={() => setSelected(null)} />}</div>}
    {visibility.isError && <p role="alert" className="mt-3 text-sm text-danger">{visibility.error instanceof ApiError ? visibility.error.message : 'We could not update sharing. Try again.'}</p>}
    {visibility.isSuccess && <p role="status" className="mt-3 text-sm text-teal">Sharing preference saved.</p>}
    {bulkVisibility.isError && <p role="alert" className="mt-3 text-sm text-danger">Some sharing changes could not be saved. Review each selected record.</p>}
  </>
}

function RecordDetails({ record, close }: { record: TimelineItem; close: () => void }) {
  const query = useQuery({ queryKey: ['b', 'record', record.id], queryFn: () => patientService.record(record.id), retry: false })
  const file = useMutation({ mutationFn: () => patientService.signedFileUrl(record.id) })
  return <Card className="h-fit xl:sticky xl:top-5"><div className="flex items-start justify-between gap-4"><h2 className="font-display text-lg font-bold text-navy">Record details</h2><button className="b-link" onClick={close}>Close</button></div>{query.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading record…</p> : query.isError ? <p role="alert" className="mt-4 text-sm text-danger">Could not load this record.</p> : <><p className="mt-4 font-semibold">{query.data?.title}</p><p className="mt-1 text-sm text-muted">{record.provider} · {when(record.eventDate)}</p><p className="mt-4 text-sm">{String(query.data?.payload.summary ?? 'No additional details were provided.')}</p><div className="mt-4"><Badge>{record.recordSource.replaceAll('_', ' ')}</Badge></div><button className="b-button b-button-secondary mt-4" disabled={file.isPending} onClick={() => file.mutate()}>Get temporary report link</button>{file.isSuccess && <p className="mt-2 text-xs text-muted">Mock link expires at {new Intl.DateTimeFormat('en-PK',{timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(file.data.expiresAt))}. <a className="b-link" href={file.data.url} target="_blank" rel="noreferrer">Open file</a></p>}{file.isError && <p role="alert" className="mt-2 text-xs text-danger">A file link is not available for this item.</p>}</>}</Card>
}

function ExternalUpload() {
  const client = useQueryClient()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [values, setValues] = useState({ title: '', testName: '', labName: '', testDate: '', description: '' })
  const mutation = useMutation({ mutationFn: async (file: File) => patientService.upload({ ...values, file }), onSuccess: () => { setMessage('Report uploaded to your private records.'); setError(''); setValues({ title: '', testName: '', labName: '', testDate: '', description: '' }); client.invalidateQueries({ queryKey: ['b'] }) }, onError: e => setError(e instanceof ApiError ? e.message : 'We could not upload this report. Try again.') })
  function field(key: keyof typeof values, label: string, type = 'text') {
    return <label className="b-field"><span>{label}</span><input className="b-input" type={type} value={values[key]} required onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} /></label>
  }
  return <><PageTitle title="Upload an external report" subtitle="Add a report you received outside CareLink. It starts private." /><Card className="max-w-2xl"><form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); const file=(e.currentTarget.elements.namedItem('report-file') as HTMLInputElement).files?.[0]; if (!file) { setError('Choose a report file to continue.'); return } mutation.mutate(file) }}>{field('title','Report title')}{field('testName','Test name')}{field('labName','Laboratory name')}{field('testDate','Test date','date')}<label className="b-field sm:col-span-2"><span>Description</span><textarea className="b-input min-h-24" value={values.description} onChange={e => setValues(v => ({ ...v, description: e.target.value }))} /></label><label className="b-field sm:col-span-2"><span>File (PDF, JPG or PNG; maximum 10 MB)</span><input className="b-input" type="file" name="report-file" accept="application/pdf,image/jpeg,image/png" required /></label><p className="text-xs text-muted sm:col-span-2">The mock adapter checks file size and file signature. Live storage is not connected.</p>{message && <p role="status" className="text-sm text-teal sm:col-span-2">{message}</p>}{error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}<button className="b-button b-button-primary sm:col-span-2" disabled={mutation.isPending}>{mutation.isPending ? 'Uploading…' : 'Upload report'}</button></form></Card></>
}

function HealthProfile() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b', 'health-profile'], queryFn: patientService.healthProfile, retry: false })
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [medicationName, setMedicationName] = useState('')
  const [medicationDetails, setMedicationDetails] = useState('')
  const mutation = useMutation({ mutationFn: (value: HealthProfile) => patientService.updateHealthProfile(value), onSuccess: () => { setSaved(true); setError(''); void client.invalidateQueries({ queryKey: ['b', 'health-profile'] }) }, onError: () => setError('We could not save your emergency profile.') })
  const [draft, setDraft] = useState<HealthProfile | null>(null)
  const profile = draft ?? query.data
  if (!profile) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Health profile" subtitle="Important details that help your care team in an emergency." /><Card className="max-w-3xl"><form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); mutation.mutate(profile) }}>
    <label className="b-field"><span>Blood group</span><select className="b-input" value={profile.bloodGroup} onChange={e => { setSaved(false); setDraft({ ...profile, bloodGroup: e.target.value }) }}>{['Unknown','A-positive','A-negative','B-positive','B-negative','AB-positive','AB-negative','O-positive','O-negative'].map(x => <option key={x}>{x}</option>)}</select></label>
    <label className="b-field"><span>Organ donor</span><select className="b-input" value={String(profile.organDonor)} onChange={e => { setSaved(false); setDraft({ ...profile, organDonor: e.target.value === 'true' }) }}><option value="false">No / not specified</option><option value="true">Yes</option></select></label>
    <div className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Allergies</h2>{profile.allergies.map((allergy, index) => <div key={`${allergy.name}-${index}`} className="mt-3 grid gap-3 rounded-control bg-rose-50 p-3 sm:grid-cols-3"><label className="b-field"><span>Allergen</span><input className="b-input" value={allergy.name} onChange={e => setDraft({ ...profile, allergies: profile.allergies.map((a,i) => i===index ? {...a,name:e.target.value} : a) })}/></label><label className="b-field"><span>Severity</span><select className="b-input" value={allergy.severity} onChange={e => setDraft({ ...profile, allergies: profile.allergies.map((a,i) => i===index ? {...a,severity:e.target.value as typeof a.severity} : a) })}><option>mild</option><option>moderate</option><option>severe</option></select></label><label className="b-field"><span>Reaction</span><input className="b-input" value={allergy.reaction} onChange={e => setDraft({ ...profile, allergies: profile.allergies.map((a,i) => i===index ? {...a,reaction:e.target.value} : a) })}/></label></div>)}<p className="mt-2 text-xs text-muted">Changes are labelled as patient reported in the live design.</p></div>
    <div className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Medications and conditions</h2>{profile.medications.map(m => <p key={m.name} className="mt-2 text-sm"><strong>{m.name}</strong> · {m.details} <Badge tone={m.source === 'doctor' ? 'blue' : 'gray'}>{m.source === 'doctor' ? 'Recorded by doctor · read only' : 'Reported by you'}</Badge></p>)}<div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="b-field"><span>Add a medication you report</span><input className="b-input" value={medicationName} onChange={e => setMedicationName(e.target.value)}/></label><label className="b-field"><span>Details</span><input className="b-input" value={medicationDetails} onChange={e => setMedicationDetails(e.target.value)}/></label><button type="button" className="b-button b-button-secondary sm:col-span-2" disabled={!medicationName.trim()} onClick={() => { setDraft({ ...profile, medications: [...profile.medications, { name: medicationName.trim(), source: 'patient', details: medicationDetails.trim() || 'Reported by patient' }] }); setMedicationName(''); setMedicationDetails(''); setSaved(false) }}>Add patient-reported medication</button></div>{profile.chronicConditions.map(c => <p key={c} className="mt-2 text-sm">Condition · {c}</p>)}</div>
    <h2 className="font-display font-bold text-navy sm:col-span-2">Emergency contact</h2>{(['name','relation','phone'] as const).map(key => <label key={key} className="b-field"><span>{key === 'name' ? 'Name' : key === 'relation' ? 'Relationship' : 'Phone'}</span><input className="b-input" value={profile.emergencyContact[key]} onChange={e => { setSaved(false); setDraft({ ...profile, emergencyContact: { ...profile.emergencyContact, [key]: e.target.value } }) }} /></label>)}
    <p className="text-xs text-muted sm:col-span-2">Doctor-recorded medications stay read-only. Every saved change in the mock is logged as an activity.</p>{saved && <p role="status" className="text-sm text-teal sm:col-span-2">Emergency profile saved.</p>}{error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}<button className="b-button b-button-primary sm:col-span-2" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save health profile'}</button>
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
  return <><PageTitle title="Health card" subtitle="A quick identity reference with an opaque access token." /><Card className="max-w-lg"><div className="rounded-card border border-line bg-white p-6"><p className="text-xs font-bold tracking-[.16em] text-teal">CARELINK · DEMO WORKSPACE</p><p className="mt-4 font-display text-2xl font-bold text-navy">{profile.data.fullName}</p><p className="mt-1 text-sm text-muted">CareLink ID · {profile.data.carelinkId}</p><p className="mt-5 text-sm"><strong>Blood group</strong> · {health.data.bloodGroup}</p><p className="mt-1 text-sm"><strong>{primaryAllergy?.severity === 'severe' ? 'Severe allergy' : 'Allergy'}</strong> · {primaryAllergy?.name ?? 'None recorded'}</p><div className="mt-5 flex items-center gap-4 border-t border-line pt-5">{card ? <QRCodeSVG value={card.token} size={108} level="Q" aria-label="Opaque mock health card token" /> : <div className="grid size-[108px] place-items-center rounded-control bg-paper text-center text-xs text-muted">No token<br />issued</div>}<p className="text-xs text-muted">{card ? 'This QR contains only a mock opaque token. It does not grant record access.' : 'Issue a mock token to preview the patient card. Live QR resolution is not connected.'}</p></div></div><div className="mt-4 flex flex-wrap gap-3"><button className="b-button b-button-primary" disabled={issue.isPending} onClick={() => issue.mutate()}>{issue.isPending ? 'Generating…' : card ? 'Regenerate QR' : 'Generate QR'}</button>{card && <button className="b-button b-button-secondary" disabled={revoke.isPending} onClick={() => revoke.mutate(card.tokenId)}>Revoke token</button>}<button className="b-button b-button-secondary" onClick={() => window.print()}>Print card</button></div>{notice && <p role="status" className="mt-3 text-sm text-teal">{notice}</p>}{issue.isError && <p role="alert" className="mt-3 text-sm text-danger">The card token service is unavailable.</p>}</Card></>
}

function ActivityPage() {
  const query = useQuery({ queryKey: ['b','activity'], queryFn: patientService.activity, retry: false })
  if (!query.data) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Who accessed my record" subtitle="Review access activity for your CareLink record." /><Card><div className="divide-y divide-line">{query.data.length === 0 ? <p className="py-4 text-sm text-muted">No access activity yet.</p> : query.data.map(item => <div key={item.id} className={`flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between ${item.type === 'emergency' ? 'border-l-4 border-l-rose-600 pl-4' : ''}`}><div><p className="font-semibold text-navy">{item.doctor} · {item.organization}</p><p className="text-sm text-muted">{item.type === 'emergency' ? 'Emergency access' : 'Appointment access'} · {item.openedCount} record(s) opened</p></div><div className="text-sm text-muted">{when(item.startedAt)}{item.endedAt ? ` · ended ${new Intl.DateTimeFormat('en-PK',{timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(item.endedAt))}` : ' · active'}</div></div>)}</div></Card></>
}

function Inbox() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','inbox'], queryFn: patientService.notifications, retry: false })
  const read = useMutation({ mutationFn: patientService.markNotificationRead, onSuccess: () => client.invalidateQueries({ queryKey: ['b','inbox'] }) })
  const all = useMutation({ mutationFn: patientService.markAllNotificationsRead, onSuccess: () => client.invalidateQueries({ queryKey: ['b','inbox'] }) })
  if (!query.data) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Notifications" subtitle="Updates about your care and report decisions." /><Card><div className="mb-4 flex items-center justify-between gap-3"><p className="text-sm text-muted">{query.data.filter(n => !n.readAt).length} unread</p><button className="b-link" disabled={!query.data.some(n => !n.readAt)} onClick={() => all.mutate()}>Mark all as read</button></div>{query.data.length === 0 ? <p className="text-sm text-muted">Your inbox is clear.</p> : <div className="divide-y divide-line">{query.data.map(n => <article key={n.id} className="flex items-start gap-3 py-4"><span className={`mt-1 size-2 shrink-0 rounded-full ${n.readAt ? 'bg-line' : 'bg-teal'}`} /><div className="min-w-0 flex-1"><h2 className="font-semibold text-navy">{n.title}</h2><p className="mt-1 text-sm text-muted">{n.body}</p><p className="mt-2 text-xs text-muted">{when(n.createdAt)}</p></div>{!n.readAt && <button className="b-link shrink-0" onClick={() => read.mutate(n.id)}>Mark read</button>}</article>)}</div>}</Card>{(read.isError || all.isError) && <p role="alert" className="mt-3 text-sm text-danger">Could not update the inbox.</p>}{(read.isSuccess || all.isSuccess) && <p role="status" className="mt-3 text-sm text-teal">Inbox updated.</p>}</>
}

function Settings() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','profile'], queryFn: patientService.profile, retry: false })
  const [draft, setDraft] = useState<PatientProfile | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [otp, setOtp] = useState('')
  const update = useMutation({ mutationFn: async (input: { profile: PatientProfile; otp: string }) => {
    if (query.data && (input.profile.fullName !== query.data.fullName || input.profile.phone !== query.data.phone)) {
      await patientService.reverifySensitiveChange(query.data.phone, input.otp)
    }
    return patientService.updateProfile({ fullName: input.profile.fullName, phone: input.profile.phone, email: input.profile.email, address: input.profile.address })
  }, onSuccess: p => { setDraft(p); setSaved(true); setError(''); void client.invalidateQueries({ queryKey: ['b','profile'] }) }, onError: e => setError(e instanceof ApiError ? e.message : 'We could not save your profile.') })
  const p = draft ?? query.data
  if (!p) return <StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />
  return <><PageTitle title="Account settings" subtitle="Keep your contact information current." /><Card className="max-w-2xl"><form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); update.mutate({ profile:p, otp }) }}><p className="text-sm text-muted sm:col-span-2">Name and phone changes require a fresh mock OTP check. Date of birth and identity changes are not available from this screen.</p>{(['fullName','phone','email','address'] as const).map(key => <label className="b-field" key={key}><span>{({fullName:'Full name',phone:'Phone',email:'Email',address:'Address'})[key]}</span><input className="b-input" value={p[key]} onChange={e => { setSaved(false); setDraft({ ...p, [key]: e.target.value }) }} /></label>)}<label className="b-field sm:col-span-2"><span>Mock OTP for sensitive changes (123456)</span><input className="b-input" inputMode="numeric" value={otp} onChange={e => setOtp(e.target.value)} /></label><div className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Consent history</h2><p className="mt-2 text-sm text-muted">Terms, privacy notice and emergency disclosure are recorded by the registration flow. Live versioned consent history is pending.</p></div><div className="sm:col-span-2"><h2 className="font-display font-bold text-navy">Active sessions</h2><p className="mt-2 text-sm text-muted">Session management is provided by the shared authentication module.</p></div><p className="text-sm text-muted sm:col-span-2">Password recovery is available through <Link className="b-link" to="/signin?role=patient">patient sign in</Link>. Other-session management and deactivation are waiting on the shared session contract.</p>{saved && <p role="status" className="text-sm text-teal sm:col-span-2">Profile changes saved.</p>}{error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}<button className="b-button b-button-primary sm:col-span-2" disabled={update.isPending}>{update.isPending ? 'Saving…' : 'Save profile'}</button></form></Card></>
}

export function PatientWorkspace() {
  const location = useLocation()
  const [signedOut, setSignedOut] = useState(false)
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
    if (active && active !== '/appointments') return <IncomingReports />
    return <Overview />
  }, [active])
  return <div className="b-shell"><aside className="b-sidebar"><Link className="mb-6 flex items-center gap-2 font-display text-xl font-extrabold text-navy" to={root}><span className="grid size-9 place-items-center rounded-control bg-navy text-xl text-white">+</span>CareLink</Link><p className="mb-2 text-[11px] font-bold uppercase tracking-[.13em] text-muted">Patient workspace</p><nav className="space-y-1" aria-label="Patient workspace">{nav.map(item => { const Icon = item.icon; const href = item.external ? item.slug : root + item.slug; const selected = item.slug ? location.pathname === href || location.pathname.startsWith(href + '/') : location.pathname === root || location.pathname === root + '/'; return <Link key={item.slug} className={`b-nav-item ${selected ? 'b-nav-active' : ''}`} aria-current={selected ? 'page' : undefined} to={href}><Icon size={17} aria-hidden />{item.title}{item.slug === '/notifications' && (overview.data?.unread ?? 0) > 0 && <span className="ml-auto rounded-full bg-teal px-2 py-0.5 text-[11px] text-white">{overview.data?.unread}</span>}</Link> })}</nav><div className="mt-auto pt-5"><p className="b-demo-tag">Mock mode · fictional data</p><button className="b-nav-item mt-3 w-full" onClick={() => setSignedOut(true)}><LogOut size={17} />Sign out</button>{signedOut && <p role="status" className="mt-2 text-xs text-muted">Sign out is handled by the shared session shell.</p>}</div></aside><main className="b-main"><header className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted">CareLink Portal</p><p className="font-display font-bold text-navy">{overview.data?.profile.fullName ?? 'Patient'}</p></div><div className="flex items-center gap-2"><Link className="b-icon-button" aria-label="Open notifications" to={`${root}/notifications`}><Bell size={18} /></Link><Badge tone="teal">Patient</Badge></div></header>{page}<footer className="mt-8 border-t border-line pt-4 text-xs text-muted">Demo workspace · fictional data. This mock does not enforce server permissions or connect to live medical records.</footer></main></div>
}

function IncomingReports() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['b','incoming-reports'], queryFn: patientService.incomingReports, retry: false })
  const [reason, setReason] = useState('')
  const [declining, setDeclining] = useState<UUID | null>(null)
  const [message, setMessage] = useState('')
  const decide = useMutation({ mutationFn: (input: { id: UUID; action: 'accept'|'decline'; reason?: string }) => labService.decide(input.id, input.action, input.reason), onSuccess: (_, v) => { setMessage(v.action === 'accept' ? 'Report accepted. It is now private in your timeline.' : 'Report declined. It will not appear in your timeline.'); setDeclining(null); setReason(''); void client.invalidateQueries({ queryKey: ['b'] }) } })
  if (!query.data) return <><PageTitle title="Incoming lab reports" subtitle="Reports stay outside your timeline until you accept them." /><StateMessage loading={query.isLoading} error={query.error} retry={() => void query.refetch()} />{query.error && <p className="mt-3 text-sm text-muted">Incoming report list needs an agreed B API read method before live integration. This view is available in the local mock workspace.</p>}</>
  return <><PageTitle title="Incoming lab reports" subtitle="You decide whether a report becomes part of your timeline." />{message && <p role="status" className="mb-4 text-sm text-teal">{message}</p>}{query.data.length === 0 ? <Card><p className="text-sm text-muted">No reports are waiting for your decision.</p></Card> : <div className="space-y-3">{query.data.map(item => <Card key={item.id}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-display font-bold text-navy">{item.title}</h2><p className="mt-1 text-sm text-muted">{item.labName} · {when(item.testDate)} · {item.type}</p><p className="mt-2 text-sm">{item.notes}</p><p className="mt-2 text-xs text-muted">Status: {item.status.replaceAll('_',' ')}</p></div>{item.status === 'pending_patient' && <div className="flex gap-2"><button className="b-button b-button-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: item.id, action: 'accept' })}>Accept report</button><button className="b-button b-button-secondary" onClick={() => setDeclining(item.id)}>Decline</button></div>}</div>{declining === item.id && <form className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4" onSubmit={e => { e.preventDefault(); decide.mutate({ id:item.id, action:'decline', reason }) }}><label className="b-field min-w-[220px] flex-1"><span>Optional reason</span><input className="b-input" value={reason} onChange={e => setReason(e.target.value)} /></label><button className="b-button b-button-danger" disabled={decide.isPending}>Confirm decline</button><button type="button" className="b-button b-button-secondary" onClick={() => setDeclining(null)}>Keep report</button></form>}</Card>)}</div>}{decide.isError && <p role="alert" className="mt-3 text-sm text-danger">{decide.error instanceof ApiError ? decide.error.message : 'Your decision could not be saved.'}</p>}</>
}
