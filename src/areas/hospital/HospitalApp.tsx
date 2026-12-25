import { Schedule } from './Schedule'
import { useState } from 'react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { CalendarDays, ClipboardList, LayoutDashboard, Search, Settings, UserPlus } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, DataTable, Drawer, EmptyState, ErrorState, Field, Input, Modal, SidebarLayout, StatCard, StatusBadge, Textarea, useToast, type NavItem } from '../../ui/components';
import { fmtDate } from '../../ui/format';
import { allowedDecisions, NOTE_REQUIRED } from '../shared/affiliationMachine';
import { errMsg, useD } from '../shared/dContext';
import type { AffiliationDecision, AffiliationRow } from '../../data/d-types';

const NAV: NavItem[] = [
  { to: '/hospital', label: 'Overview', icon: <LayoutDashboard size={16} />, end: true },
  { to: '/hospital/patients', label: 'Patient registration', icon: <UserPlus size={16} />, soon: true },
  { to: '/hospital/affiliations', label: 'Doctor affiliations', icon: <ClipboardList size={16} /> },
  { to: '/hospital/schedules', label: 'Schedules and bookings', icon: <CalendarDays size={16} /> },
  { to: '/hospital/lookups', label: 'Lookup requests', icon: <Search size={16} />, soon: true },
  { to: '/hospital/profile', label: 'Admin profile', icon: <Settings size={16} />, soon: true },
];
export function HospitalApp() {
  const d = useD(); const nav = useNavigate();
  return (
    <SidebarLayout demo={d.isMock} nav={NAV} title={d.hospitalName ?? 'Hospital'} user={d.userName} roleLabel="Hospital administrator" onSignOut={d.onSignOut}
      switchItems={[{ label: 'Hospital Admin', href: '/hospital', authorised: true, current: true }, { label: 'CareLink Admin', href: '/admin', authorised: false }]}>
      <Routes><Route index element={<Overview />} /><Route path="affiliations" element={<Affiliations />} /><Route path="schedules" element={<Schedules />} /><Route path="*" element={<EmptyState title="Not part of this build" body="This screen is planned and is disabled for now." action={<Button variant="secondary" onClick={() => nav('/hospital')}>Back to overview</Button>} />} /></Routes>
    </SidebarLayout>
  );
}
const Page = ({ title, sub, action, children }: { title: string; sub: string; action?: React.ReactNode; children: React.ReactNode }) => (
  <div className="grid grid-cols-1 gap-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">{title}</h1><p className="text-muted">{sub}</p></div>{action}</div>{children}</div>
);

function Overview() {
  const { api, actor, hospitalName } = useD(); const q = useQuery({ queryKey: ['d', 'h-stats', actor.userId], queryFn: () => api.getHospitalStats(actor) });
  return (
    <Page title={`${hospitalName ?? 'Hospital'} operations`} sub="Manage affiliations and schedules for your hospital only.">
      {q.isError ? <ErrorState message={errMsg(q.error)} onRetry={() => q.refetch()} /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <StatCard label="Affiliated doctors" value={q.data?.affiliatedDoctors ?? '–'} /><StatCard label="Active doctors" value={q.data?.activeDoctors ?? '–'} />
          <StatCard label="Pending affiliations" value={q.data?.pendingAffiliations ?? '–'} hint="Waiting for your decision" /><Schedules summary/>
          <StatCard label="Pending lookups" value={q.data?.pendingLookups ?? '–'} hint="Lookup requests are planned" />
        </div>)}
      <div className="rounded-card border border-line bg-ice/60 p-4 text-[14px] text-navy">This account is limited to your hospital. It cannot view medical reports, manage other hospitals, or grant platform-wide verification.</div>
    </Page>
  );
}

function Affiliations() {
  const { api, actor } = useD(); const qc = useQueryClient(); const toast = useToast();
  const q = useQuery({ queryKey: ['d', 'affs', actor.userId], queryFn: () => api.listAffiliations(actor) });
  const [sel, setSel] = useState<AffiliationRow | null>(null); const [note, setNote] = useState(''); const [invite, setInvite] = useState(false); const [email, setEmail] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['d'] }); };
  const decide = useMutation({ mutationFn: (v: { d: AffiliationDecision }) => api.reviewAffiliation(actor, sel!.id, v.d, note), onSuccess: (r) => { toast.show(`Request is now ${r.status.replace('_', ' ')}.`); setSel(null); setNote(''); refresh(); }, onError: (e) => toast.show(errMsg(e), 'error') });
  const inv = useMutation({ mutationFn: () => api.inviteDoctor(actor, email), onSuccess: () => { toast.show('Invitation sent.'); setInvite(false); setEmail(''); refresh(); }, onError: (e) => toast.show(errMsg(e), 'error') });
  return (
    <Page title="Doctor affiliations" sub="Requests for your hospital only." action={<Button onClick={() => setInvite(true)}><UserPlus size={16} />Invite doctor</Button>}>
      {q.isError ? <ErrorState message={errMsg(q.error)} onRetry={() => q.refetch()} /> : (
        <DataTable<AffiliationRow> caption="Doctor affiliation requests" loading={q.isLoading} rows={q.data ?? []} empty={<EmptyState title="No requests yet" body="When a doctor asks to work here, or you invite one, it shows up in this list." />}
          columns={[
            { key: 'doc', header: 'Doctor', sortValue: (r) => r.doctorName, render: (r) => <span><b className="text-navy">{r.doctorName}</b><span className="block text-[13px] text-muted">{r.specialisation}</span></span> },
            { key: 'reg', header: 'Registration', render: (r) => <span className="font-mono text-[13px]">{r.registrationNo}</span> },
            { key: 'at', header: 'Requested', sortValue: (r) => r.requestedAt, render: (r) => fmtDate(r.requestedAt) },
            { key: 'by', header: 'Started by', render: (r) => (r.initiatedBy === 'doctor' ? 'Doctor' : 'Hospital') },
            { key: 'lic', header: 'Licence', render: (r) => (r.licenceStatus === 'approved' ? <Badge tone="success">Verified</Badge> : <Badge tone="pending">Not verified</Badge>) },
            { key: 'st', header: 'Status', sortValue: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
            { key: 'a', header: '', render: (r) => <Button size="sm" variant="secondary" onClick={() => { setSel(r); setNote(''); }}>Review</Button> },
          ]} />)}
      <Drawer open={!!sel} title="Affiliation request" onClose={() => setSel(null)}>
        {sel && <div className="grid gap-4">
          <div><b className="text-lg text-navy">{sel.doctorName}</b><p className="text-muted">{sel.specialisation} · {sel.registrationNo}</p></div><StatusBadge status={sel.status} />
          <p className="rounded-control bg-paper p-3 text-[14px]">{sel.submittedInfo}</p>
          {sel.licenceStatus === 'pending' && <p role="note" className="rounded-control border border-warn bg-warn-soft p-3 text-[14px] text-warn-ink">Licence not verified yet. You can approve, but this doctor gets no clinical access until CareLink Admin verifies the licence.</p>}
          {sel.reviewNote && <p className="text-[14px]"><b>Last note:</b> {sel.reviewNote}</p>}
          {sel.initiatedBy === 'hospital' && sel.status === 'pending' ? <p>Waiting for the doctor to accept.</p> : sel.status === 'info_requested' ? <p>Waiting for more information.</p> : allowedDecisions(sel.status).length ? <>
            <Field label="Note to the doctor" hint="Required to reject, ask for information, suspend or end.">{(id, d) => <Textarea id={id} aria-describedby={d} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
            <div className="flex flex-wrap gap-2">{allowedDecisions(sel.status).map((d) => <Button key={d} variant={d === 'suspend' || d === 'end' || d === 'reject' ? 'danger' : d === 'approve' || d === 'reinstate' ? 'primary' : 'secondary'} loading={decide.isPending} disabled={NOTE_REQUIRED.includes(d) && note.trim().length < 3} onClick={() => decide.mutate({ d })}>{{ approve: 'Approve', reject: 'Reject', request_info: 'Ask for information', suspend: 'Suspend', end: 'End affiliation', reinstate: 'Reinstate' }[d]}</Button>)}</div>
          </> : <p className="text-muted">This request is closed and cannot be changed.</p>}
        </div>}
      </Drawer>
      <Modal open={invite} title="Invite a doctor" onClose={() => setInvite(false)} footer={<><Button variant="secondary" onClick={() => setInvite(false)}>Cancel</Button><Button loading={inv.isPending} disabled={!email.includes('@')} onClick={() => inv.mutate()}>Send invitation</Button></>}>
        <Field label="Doctor’s professional email" hint="They must already have a CareLink doctor account. Try doctor6@carelink.invalid">{(id, d) => <Input id={id} aria-describedby={d} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
      </Modal>
    </Page>
  );
}

function Schedules({summary=false}:{summary?:boolean}) {
  const { api,actor } = useD()
  const docs = useQuery({queryKey:['d','h-docs',actor.userId,actor.hospitalId], queryFn:()=>api.listHospitalDoctors(actor)})
  const body = docs.isError ? <ErrorState message="Doctor list unavailable." onRetry={()=>docs.refetch()}/> :
    docs.data ? <Schedule summary={summary} doctors={docs.data}/> : <p role="status">Loading doctors…</p>
  return summary ? body : <Page title="Schedules and bookings" sub="Manage availability at your hospital. Patient information is masked.">{body}</Page>
}
