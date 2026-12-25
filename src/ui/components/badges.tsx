import { badgeTone, type BadgeTone } from '../tokens';
import { maskCarelinkId } from '../mask';
import type { RequestStatus } from '../../data/d-types';

export function Badge({ tone, children, outline }: { tone: BadgeTone; children: React.ReactNode; outline?: boolean }) {
  const t = badgeTone[tone];
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold" style={outline ? { color: t.bg, border: `1.5px solid ${t.bg}`, background: '#fff' } : { background: t.bg, color: t.fg }}>{children}</span>;
}
type Status = RequestStatus | 'active' | 'expired' | 'suspended' | 'awaiting_review' | 'reviewed_ok' | 'flagged' | 'open' | 'investigating' | 'closed';
const STATUS: Record<Status, [BadgeTone, string]> = {
  pending: ['pending', 'Pending'], awaiting_review: ['pending', 'Awaiting review'], open: ['pending', 'Open'],
  info_requested: ['info', 'Info requested'], investigating: ['info', 'Investigating'],
  approved: ['success', 'Approved'], active: ['success', 'Active'], reviewed_ok: ['success', 'Reviewed'],
  rejected: ['danger', 'Rejected'], suspended: ['danger', 'Suspended'], flagged: ['danger', 'Flagged'],
  ended: ['neutral', 'Ended'], withdrawn: ['neutral', 'Withdrawn'], expired: ['neutral', 'Expired'], closed: ['neutral', 'Closed'],
};
/** Status colours follow PRD 5.4. Text always shows the status, so colour is never the only signal. */
export const StatusBadge = ({ status }: { status: Status }) => <Badge tone={STATUS[status][0]}>{STATUS[status][1]}</Badge>;
export type RecordSource = 'hospital_verified' | 'clinic_verified' | 'lab_submitted' | 'patient_uploaded';
const SRC: Record<RecordSource, [BadgeTone, string, boolean]> = { hospital_verified: ['navy', 'Hospital Verified', false], clinic_verified: ['navy', 'Clinic Verified', true], lab_submitted: ['success', 'Lab Submitted', false], patient_uploaded: ['neutral', 'Patient Uploaded', false] };
export const SourceBadge = ({ source }: { source: RecordSource }) => <Badge tone={SRC[source][0]} outline={SRC[source][2]}>{SRC[source][1]}</Badge>;
export const VisibilityBadge = ({ visibility }: { visibility: 'shared' | 'private' | 'private_until_shared' }) =>
  visibility === 'shared' ? <Badge tone="success">Shared with care team</Badge> : visibility === 'private' ? <Badge tone="neutral">Private</Badge> : <Badge tone="pending">Private until shared</Badge>;
export const ReviewBadge = ({ reviewed }: { reviewed: boolean }) => reviewed ? <Badge tone="success">Reviewed by doctor</Badge> : <Badge tone="neutral">Not reviewed</Badge>;
export const MaskedId = ({ id }: { id: string }) => <span className="font-mono text-[13px] tracking-wide" title="Masked for privacy">{maskCarelinkId(id)}</span>;
export const DemoTag = () => <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-muted"><i className="h-1.5 w-1.5 rounded-full bg-teal" aria-hidden />Demo workspace · fictional data</span>;
