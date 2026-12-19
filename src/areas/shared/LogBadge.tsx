import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type { ChainResult } from '../../data/d-types';
export function LogBadge({ result }: { result?: ChainResult }) {
  if (!result) return <span className="rounded-full bg-slate2-soft px-3 py-1 text-[13px] font-semibold text-slate2-ink">Checking log…</span>;
  return result.intact
    ? <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-3 py-1 text-[13px] font-bold text-teal-dark"><ShieldCheck size={15} />Log Verified</span>
    : <span role="alert" className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-3 py-1 text-[13px] font-bold text-danger-ink"><ShieldAlert size={15} />Log Integrity Failed · entry #{result.brokenAtSeq}</span>;
}
