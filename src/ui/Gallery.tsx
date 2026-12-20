import { DateRange, FiltersBar, FileUpload, Stepper } from './components/forms'
import { useState } from 'react';
import { AccessBanner, AllergyBanner, Badge, Button, Checkbox, ConfirmDialog, DataTable, DemoTag, Drawer, EmptyState, ErrorState, Field, Input, MaskedId, Modal, ReviewBadge, Select, Skeleton, SourceBadge, StatCard, StatusBadge, Tabs, Textarea, TimelineItem, VisibilityBadge, useToast } from './components';
const Block = ({ t, children }: { t: string; children: React.ReactNode }) => <section className="grid gap-3 border-b border-line py-6"><h2 className="text-lg font-bold">{t}</h2><div className="flex flex-wrap items-start gap-3">{children}</div></section>;
/** Route: /ui/gallery. Every shared component appears here so teammates can see and reuse it. */
export function Gallery() {
  const [range,setRange]=useState({from:"",to:""})
  const [file,setFile]=useState<File|null>(null)
  const [m, setM] = useState(false); const [c, setC] = useState(false); const [d, setD] = useState(false); const [tab, setTab] = useState('a'); const toast = useToast();
  return (
    <div className="mx-auto max-w-5xl p-6"><h1 className="text-3xl font-bold">CareLink UI gallery</h1><p className="text-muted">Module D shared components. <DemoTag /></p>
      <Block t="Filters and progress"><FiltersBar><DateRange {...range} onChange={(from,to)=>setRange({from,to})}/></FiltersBar><Stepper steps={["Select","Review"]} current={file?1:0}/><FileUpload label="Select a fictional document (local preview only)" onSelect={setFile}/></Block>
      <Block t="Buttons"><Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="ghost">Ghost</Button><Button variant="danger">Danger</Button><Button disabled>Disabled</Button><Button loading>Saving</Button></Block>
      <Block t="Form controls"><div className="grid w-full max-w-md gap-3"><Field label="Name" hint="As on your ID">{(id, dd) => <Input id={id} aria-describedby={dd} placeholder="Amina Yusuf" />}</Field><Field label="Role" error="Choose a role">{(id, dd) => <Select id={id} aria-describedby={dd}><option>Doctor</option></Select>}</Field><Field label="Notes">{(id) => <Textarea id={id} />}</Field><Checkbox label="I understand this access is logged" /></div></Block>
      <Block t="Status badges"><StatusBadge status="pending" /><StatusBadge status="info_requested" /><StatusBadge status="approved" /><StatusBadge status="rejected" /><StatusBadge status="suspended" /><StatusBadge status="ended" /><StatusBadge status="withdrawn" /><StatusBadge status="expired" /></Block>
      <Block t="Source, visibility and review badges"><SourceBadge source="hospital_verified" /><SourceBadge source="clinic_verified" /><SourceBadge source="lab_submitted" /><SourceBadge source="patient_uploaded" /><VisibilityBadge visibility="shared" /><VisibilityBadge visibility="private" /><VisibilityBadge visibility="private_until_shared" /><ReviewBadge reviewed /><ReviewBadge reviewed={false} /><Badge tone="info">Info</Badge></Block>
      <Block t="Banners"><div className="grid w-full gap-3"><AllergyBanner allergies={[{ name: 'Penicillin', severity: 'severe' }]} /><AccessBanner type="Appointment" expiresAt={new Date(Date.now() + 5400e3).toISOString()} maskedPatient="CL-••••-0042" /><AccessBanner type="Emergency" expiresAt={new Date(Date.now() + 3000e3).toISOString()} maskedPatient="CL-••••-0042" /></div></Block>
      <Block t="Cards and identifiers"><div className="w-48"><StatCard label="Pending" value="8" hint="Needs review" /></div><div className="w-72"><TimelineItem title="Consultation" meta="City General · 12 Nov 2026" badge={<SourceBadge source="hospital_verified" />} /></div><MaskedId id="CL-DEMO-0042" /></Block>
      <Block t="States"><div className="w-full max-w-md"><EmptyState title="No records yet" body="Records from your providers will appear here." /></div><div className="w-full max-w-md"><ErrorState message="We couldn’t load this." onRetry={() => {}} /></div><div className="grid w-64 gap-2"><Skeleton className="h-5" /><Skeleton className="h-5 w-2/3" /></div></Block>
      <Block t="Tabs"><div className="w-full"><Tabs tabs={[{ id: 'a', label: 'Doctors', count: 3 }, { id: 'b', label: 'Hospitals' }]} value={tab} onChange={setTab}><p>Panel for {tab}</p></Tabs></div></Block>
      <Block t="Table"><div className="w-full"><DataTable caption="Example" columns={[{ key: 'n', header: 'Name', sortValue: (r: { id: string; n: string }) => r.n, render: (r) => r.n }]} rows={[{ id: '1', n: 'Zed' }, { id: '2', n: 'Amir' }]} /></div></Block>
      <Block t="Overlays and toasts"><Button variant="secondary" onClick={() => setM(true)}>Modal</Button><Button variant="secondary" onClick={() => setD(true)}>Drawer</Button><Button variant="secondary" onClick={() => setC(true)}>Confirm</Button><Button variant="secondary" onClick={() => toast.show('Saved.')}>Toast</Button></Block>
      <Modal open={m} title="Example modal" onClose={() => setM(false)}>Focus is trapped here. Escape closes it.</Modal><Drawer open={d} title="Example drawer" onClose={() => setD(false)}>Side panel content.</Drawer>
      <ConfirmDialog open={c} title="End access?" body="The doctor loses access immediately." confirmLabel="End access" danger onConfirm={() => setC(false)} onClose={() => setC(false)} />
    </div>
  );
}
