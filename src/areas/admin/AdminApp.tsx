import { useEffect, useState } from 'react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { Building2, CheckSquare, FileWarning, LayoutDashboard, ScrollText, Settings, Users } from 'lucide-react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, DataTable, EmptyState, ErrorState, Field, Modal, SidebarLayout, StatCard, StatusBadge, Tabs, Textarea, useToast, type NavItem } from '../../ui/components';
import { fmtDateTime } from '../../ui/format';
import { errMsg, useD } from '../shared/dContext';
import { LogBadge } from '../shared/LogBadge';
import type { AuditRow, EmergencyRow, FlagRow, VerificationKind, VerificationRow } from '../../data/d-types';

const NAV: NavItem[] = [
  { to: '/admin', label: 'Overview', icon: <LayoutDashboard size={16} />, end: true },
  { to: '/admin/verification', label: 'Verification queue', icon: <CheckSquare size={16} /> },
  { to: '/admin/hospitals', label: 'Hospitals', icon: <Building2 size={16} />, soon: true },
  { to: '/admin/people', label: 'People and access', icon: <Users size={16} />, soon: true },
  { to: '/admin/audit', label: 'Audit and emergency review', icon: <ScrollText size={16} /> },
  { to: '/admin/policies', label: 'Policies', icon: <Settings size={16} />, soon: true },
  { to: '/admin/disputes', label: 'Disputes', icon: <FileWarning size={16} />, soon: true },
];
export function AdminApp() {
  const d = useD(); const nav = useNavigate();
  return (
    <SidebarLayout nav={NAV} title="CareLink Administration" user={d.userName} roleLabel="Platform administrator" onSignOut={d.onSignOut}
      switchItems={[{ label: 'CareLink Admin', href: '/admin', authorised: true, current: true }, { label: 'Hospital Admin', href: '/hospital', authorised: false }]}>
      <Routes><Route index element={<Overview />} /><Route path="verification" element={<Verification />} /><Route path="audit" element={<AuditEmergency />} />
        <Route path="*" element={<EmptyState title="Not part of this build" body="This screen is planned and is disabled for now." action={<Button variant="secondary" onClick={() => nav('/admin')}>Back to overview</Button>} />} /></Routes>
    </SidebarLayout>
  );
}
const Page = ({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) => <div className="grid grid-cols-1 gap-5"><div><h1 className="text-2xl font-bold">{title}</h1><p className="text-muted">{sub}</p></div>{children}</div>;
const NOTICE = 'Platform administration can verify accounts, manage settings and inspect audit metadata. Clinical content and impersonation tools do not exist here.';

function Overview() {
  const { api, actor } = useD();
  const stats = useQuery({ queryKey: ['d', 'p-stats'], queryFn: () => api.getPlatformStats(actor) });
  const em = useQuery({ queryKey: ['d', 'emerg'], queryFn: () => api.listEmergencies(actor) });
  const waiting = em.data?.filter((e) => e.review === 'awaiting_review') ?? [];
  return (
    <Page title="Platform oversight" sub="Verification, hospital governance and audit metadata.">
      {stats.isError ? <ErrorState message={errMsg(stats.error)} onRetry={() => stats.refetch()} /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Pending verifications" value={stats.data?.pendingVerifications ?? '–'} /><StatCard label="Active emergency sessions" value={stats.data?.activeEmergencies ?? '–'} />
          <StatCard label="Open security flags" value={stats.data?.openFlags ?? '–'} /><StatCard label="Hospitals · clinics · labs" value={stats.data ? `${stats.data.hospitals} · ${stats.data.clinics} · ${stats.data.labs}` : '–'} hint="Fictional demo records" />
        </div>)}
      <section aria-labelledby="ew"><h2 id="ew" className="mb-2 text-lg font-bold">Emergency sessions waiting for review</h2>
        {waiting.length ? <ul className="grid gap-2">{waiting.map((e) => <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-white p-3"><span><b className="text-navy">{e.doctorName}</b> · {e.hospitalName} · {e.maskedPatient}<span className="block text-[13px] text-muted">{e.category} · {fmtDateTime(e.openedAt)}</span></span><StatusBadge status="awaiting_review" /></li>)}</ul> : <EmptyState title="Nothing waiting" body="Every emergency session has been reviewed." />}
      </section>
      <div className="rounded-card border border-line bg-ice/60 p-4 text-[14px] text-navy">{NOTICE}</div>
    </Page>
  );
}

const KINDS: { id: VerificationKind; label: string }[] = [{ id: 'doctor', label: 'Doctors' }, { id: 'hospital', label: 'Hospitals' }, { id: 'lab', label: 'Laboratories' }, { id: 'clinic', label: 'Private clinics' }];
function Verification() {
  const { api, actor } = useD(); const qc = useQueryClient(); const toast = useToast();
  const [kind, setKind] = useState<VerificationKind>('doctor'); const [sel, setSel] = useState<VerificationRow | null>(null); const [note, setNote] = useState('');
  const lists = useQueries({ queries: KINDS.map((k) => ({ queryKey: ['d', 'verif', k.id], queryFn: () => api.listVerifications(actor, k.id) })) });
  const cur = lists[KINDS.findIndex((k) => k.id === kind)]!;
  const decide = useMutation({ mutationFn: (d: 'approve' | 'reject' | 'request_info') => api.reviewVerification(actor, kind, sel!.id, d, note), onSuccess: (r) => { toast.show(`${r.name}: ${r.status.replace('_', ' ')}.`); setSel(null); setNote(''); qc.invalidateQueries({ queryKey: ['d'] }); }, onError: (e) => toast.show(errMsg(e), 'error') });
  const open = (r: VerificationRow) => r.status === 'pending' || r.status === 'info_requested';
  return (
    <Page title="Verification queue" sub="Review licences and organisation evidence by hand. Verification does not certify medical accuracy.">
      <Tabs tabs={KINDS.map((k, i) => ({ id: k.id, label: k.label, count: lists[i]?.data?.filter(open).length }))} value={kind} onChange={(v) => setKind(v as VerificationKind)}>
        {cur.isError ? <ErrorState message={errMsg(cur.error)} onRetry={() => cur.refetch()} /> : (
          <DataTable<VerificationRow> caption={`${kind} verification queue`} loading={cur.isLoading} rows={cur.data ?? []} empty={<EmptyState title="Queue is empty" body="New submissions will appear here." />}
            columns={[
              { key: 'n', header: 'Name', sortValue: (r) => r.name, render: (r) => <span><b className="text-navy">{r.name}</b><span className="block text-[13px] text-muted">{r.detail}</span></span> },
              { key: 'at', header: 'Submitted', sortValue: (r) => r.submittedAt, render: (r) => fmtDateTime(r.submittedAt) }, { key: 'e', header: 'Evidence', render: (r) => r.evidence },
              { key: 's', header: 'Status', render: (r) => <StatusBadge status={r.status} /> }, { key: 'a', header: '', render: (r) => (open(r) ? <Button size="sm" variant="secondary" onClick={() => { setSel(r); setNote(''); }}>Review</Button> : null) },
            ]} />)}
      </Tabs>
      <Modal open={!!sel} title={`Review ${sel?.name ?? ''}`} onClose={() => setSel(null)}
        footer={<><Button variant="danger" loading={decide.isPending} disabled={note.trim().length < 3} onClick={() => decide.mutate('reject')}>Reject</Button><Button variant="secondary" loading={decide.isPending} disabled={note.trim().length < 3} onClick={() => decide.mutate('request_info')}>Ask for information</Button><Button loading={decide.isPending} onClick={() => decide.mutate('approve')}>Approve</Button></>}>
        {sel && <div className="grid gap-4"><p className="text-muted">{sel.detail}</p><div className="grid h-32 place-items-center rounded-card border border-dashed border-line bg-paper text-[14px] text-muted">{sel.evidence}</div>
          <Field label="Note" hint="Required to reject or ask for information.">{(id, d) => <Textarea id={id} aria-describedby={d} value={note} onChange={(e) => setNote(e.target.value)} />}</Field></div>}
      </Modal>
    </Page>
  );
}

function AuditEmergency() {
  const { api, actor } = useD(); const qc = useQueryClient(); const toast = useToast();
  const [tab, setTab] = useState('emergency'); const [sel, setSel] = useState<EmergencyRow | null>(null); const [note, setNote] = useState(''); const [fresh, setFresh] = useState<string | null>(null);
  const em = useQuery({ queryKey: ['d', 'emerg'], queryFn: () => api.listEmergencies(actor) });
  const audit = useQuery({ queryKey: ['d', 'audit'], queryFn: () => api.listAudit(actor) });
  const chain = useQuery({ queryKey: ['d', 'chain'], queryFn: () => api.verifyAuditChain(actor) });
  const flags = useQuery({ queryKey: ['d', 'flags'], queryFn: () => api.listFlags(actor) });
  const demo = useQuery({ queryKey: ['d', 'demo'], queryFn: () => api.demoChain(actor) });
  // Realtime stand-in: the live build subscribes to v_emergency_feed through Supabase Realtime.
  useEffect(() => api.subscribeEmergency(actor, (e) => { setFresh(e.id); toast.show(`Emergency access opened by ${e.doctorName}`, 'error'); qc.invalidateQueries({ queryKey: ['d'] }); }), [api, actor, qc, toast]);
  const review = useMutation({ mutationFn: (o: 'reviewed_ok' | 'flagged') => api.reviewEmergencyEvent(actor, sel!.id, o, note), onSuccess: () => { toast.show('Review saved.'); setSel(null); setNote(''); qc.invalidateQueries({ queryKey: ['d'] }); }, onError: (e) => toast.show(errMsg(e), 'error') });
  const demoAct = useMutation({ mutationFn: async (k: 'tamper' | 'reset' | 'sim') => { if (k === 'tamper') await api.demoTamper(actor); else if (k === 'reset') await api.demoReset(actor); else await api.demoSimulateEmergency(actor); }, onSuccess: () => qc.invalidateQueries({ queryKey: ['d'] }) });
  return (
    <Page title="Audit and emergency review" sub="Metadata only. Patient references are masked.">
      <div className="flex flex-wrap items-center gap-3"><LogBadge result={chain.data} /><Button size="sm" variant="secondary" loading={chain.isFetching} onClick={() => chain.refetch()}>Verify now</Button></div>
      <Tabs tabs={[{ id: 'emergency', label: 'Emergency review', count: em.data?.filter((e) => e.review === 'awaiting_review').length }, { id: 'audit', label: 'Audit log' }, { id: 'flags', label: 'Security flags', count: flags.data?.filter((f) => f.status !== 'closed').length }]} value={tab} onChange={setTab}>
        {tab === 'emergency' && (em.isError ? <ErrorState message={errMsg(em.error)} onRetry={() => em.refetch()} /> :
          <DataTable<EmergencyRow> caption="Emergency sessions" loading={em.isLoading} rows={em.data ?? []} empty={<EmptyState title="No emergency sessions" body="Break-glass sessions appear here as they open." />}
            columns={[
              { key: 'd', header: 'Doctor', render: (r) => <span className={r.id === fresh ? 'rounded bg-danger-soft px-1 font-bold text-danger-ink' : ''}><b className="text-navy">{r.doctorName}</b><span className="block text-[13px] text-muted">{r.hospitalName}</span></span> },
              { key: 'p', header: 'Patient', render: (r) => <span className="font-mono text-[13px]">{r.maskedPatient}</span> }, { key: 'c', header: 'Category', render: (r) => r.category },
              { key: 'o', header: 'Opened', sortValue: (r) => r.openedAt, render: (r) => fmtDateTime(r.openedAt) }, { key: 's', header: 'Session', render: (r) => <StatusBadge status={r.sessionStatus === 'active' ? 'active' : 'closed'} /> },
              { key: 'r', header: 'Review', render: (r) => <StatusBadge status={r.review} /> }, { key: 'a', header: '', render: (r) => <Button size="sm" variant="secondary" onClick={() => { setSel(r); setNote(r.reviewNote ?? ''); }}>{r.review === 'awaiting_review' ? 'Review' : 'View'}</Button> },
            ]} />)}
        {tab === 'audit' && (audit.isError ? <ErrorState message={errMsg(audit.error)} onRetry={() => audit.refetch()} /> :
          <DataTable<AuditRow & { id: string }> caption="Audit log" loading={audit.isLoading} pageSize={10} rows={[...(audit.data ?? [])].reverse().map((r) => ({ ...r, id: String(r.seq) }))}
            columns={[
              { key: 'q', header: '#', sortValue: (r) => r.seq, render: (r) => r.seq }, { key: 't', header: 'Time', render: (r) => fmtDateTime(r.at) },
              { key: 'w', header: 'Actor', render: (r) => `${r.actorLabel} (${r.actorRole.replace('_', ' ')})` }, { key: 'a', header: 'Action', render: (r) => <span className="font-mono text-[13px]">{r.action}</span> },
              { key: 'g', header: 'Target', render: (r) => r.target }, { key: 'r', header: 'Result', render: (r) => (r.result === 'ok' ? <Badge tone="success">OK</Badge> : <Badge tone="danger">Denied</Badge>) },
              { key: 'h', header: 'Hash', render: (r) => <span className="font-mono text-[12px] text-muted" title={r.rowHash}>{r.rowHash.slice(0, 10)}…</span> },
            ]} />)}
        {tab === 'flags' && <DataTable<FlagRow> caption="Security flags" loading={flags.isLoading} rows={flags.data ?? []} empty={<EmptyState title="No flags" body="Suspicious patterns will be listed here." />}
          columns={[{ key: 'k', header: 'Pattern', render: (r) => <span className="font-mono text-[13px]">{r.kind}</span> }, { key: 'd', header: 'Detail', render: (r) => <span className="block max-w-md whitespace-normal">{r.detail}</span> }, { key: 't', header: 'Raised', render: (r) => fmtDateTime(r.at) }, { key: 's', header: 'Status', render: (r) => <StatusBadge status={r.status} /> }]} />}
      </Tabs>
      <details className="rounded-card border border-line bg-white p-4"><summary className="cursor-pointer font-semibold text-navy">Demo tools</summary>
        <p className="mt-2 text-[14px] text-muted">These act on a separate chain of fictional entries. The real audit log above is never touched.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3"><LogBadge result={demo.data?.result} />
          <Button size="sm" variant="danger" onClick={() => demoAct.mutate('tamper')}>Test Log Integrity</Button><Button size="sm" variant="secondary" onClick={() => demoAct.mutate('reset')}>Reset</Button><Button size="sm" variant="secondary" onClick={() => demoAct.mutate('sim')}>Simulate emergency alert</Button></div>
      </details>
      <Modal open={!!sel} title="Emergency session review" onClose={() => setSel(null)} footer={sel?.review === 'awaiting_review' ? <><Button variant="danger" loading={review.isPending} disabled={note.trim().length < 10} onClick={() => review.mutate('flagged')}>Flag</Button><Button loading={review.isPending} onClick={() => review.mutate('reviewed_ok')}>Mark reviewed</Button></> : <Button variant="secondary" onClick={() => setSel(null)}>Close</Button>}>
        {sel && <div className="grid gap-3"><p><b className="text-navy">{sel.doctorName}</b> · {sel.hospitalName} · <span className="font-mono">{sel.maskedPatient}</span></p><p className="text-[14px] text-muted">{sel.category} · opened {fmtDateTime(sel.openedAt)}</p><p className="rounded-control bg-paper p-3 text-[14px]">Doctor’s stated reason: {sel.reason}</p>
          <Field label="Reviewer note" hint="At least 10 characters to flag.">{(id, d) => <Textarea id={id} aria-describedby={d} value={note} readOnly={sel.review !== 'awaiting_review'} onChange={(e) => setNote(e.target.value)} />}</Field></div>}
      </Modal>
    </Page>
  );
}
