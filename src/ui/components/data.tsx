import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cx } from './primitives';
import { EmptyState, TableSkeleton } from './feedback';

export function StatCard({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode }) {
  return <div className="rounded-card border border-line bg-white p-4"><div className="flex items-center justify-between text-[13px] font-semibold text-muted">{label}{icon}</div><div className="mt-2 font-display text-[28px] font-bold leading-none text-navy">{value}</div>{hint && <div className="mt-1.5 text-[13px] text-muted">{hint}</div>}</div>;
}
export interface Column<T> { key: string; header: string; render: (row: T) => ReactNode; sortValue?: (row: T) => string | number }
export function DataTable<T extends { id: string }>({ caption, columns, rows, loading, pageSize = 8, empty }: { caption: string; columns: Column<T>[]; rows: T[]; loading?: boolean; pageSize?: number; empty?: ReactNode }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null); const [page, setPage] = useState(0);
  const sorted = useMemo(() => { const c = columns.find((x) => x.key === sort?.key); if (!c?.sortValue || !sort) return rows; const f = c.sortValue; return [...rows].sort((a, b) => (f(a) > f(b) ? 1 : f(a) < f(b) ? -1 : 0) * sort.dir); }, [rows, sort, columns]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize)); const cur = Math.min(page, pages - 1); const view = sorted.slice(cur * pageSize, cur * pageSize + pageSize);
  if (loading) return <div className="rounded-card border border-line bg-white"><TableSkeleton /></div>;
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here yet" body="New items will appear in this list." />}</>;
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-card border border-line bg-white">
      <p className="px-4 pt-2 text-xs text-muted sm:hidden">Scroll sideways for more columns</p>
      <div role="region" aria-label={caption+' scroll area'} tabIndex={0} className="max-h-[60vh] overflow-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
        <table className="w-full border-collapse text-left text-[14px]"><caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-paper"><tr>{columns.map((c) => (
            <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} className="whitespace-nowrap border-b border-line px-4 py-2.5 text-[12px] font-bold uppercase tracking-wide text-muted">
              {c.sortValue ? <button className="inline-flex items-center gap-1 uppercase" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: (s.dir * -1) as 1 | -1 } : { key: c.key, dir: 1 }))}>{c.header}{sort?.key === c.key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button> : c.header}
            </th>))}</tr></thead>
          <tbody>{view.map((r) => <tr key={r.id} className="border-b border-line/60 last:border-0">{columns.map((c) => <td key={c.key} className="whitespace-nowrap px-4 py-3 align-middle text-ink">{c.render(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[13px] text-muted"><span>Page {cur + 1} of {pages}</span><span className="flex gap-2"><button className="rounded-control px-2 py-1 hover:bg-paper disabled:opacity-40" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</button><button className="rounded-control px-2 py-1 hover:bg-paper disabled:opacity-40" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button></span></div>}
    </div>
  );
}
/** Accessible tabs: arrow keys move between tabs, Home/End jump. */
export function Tabs({ tabs, value, onChange, children }: { tabs: { id: string; label: string; count?: number }[]; value: string; onChange: (id: string) => void; children: ReactNode }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value); let n: number;
    if (e.key === 'ArrowRight') n = (i + 1) % tabs.length; else if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length; else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = tabs.length - 1; else return;
    e.preventDefault(); onChange(tabs[n]!.id); refs.current[tabs[n]!.id]?.focus();
  };
  return (
    <div className="min-w-0">
      <div role="tablist" onKeyDown={onKey} className="mb-4 flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t) => <button key={t.id} ref={(el) => { refs.current[t.id] = el; }} role="tab" id={`tab-${t.id}`} aria-selected={t.id === value} aria-controls="tabpanel" tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)} className={cx('-mb-px border-b-2 px-4 py-2 text-[14px] font-semibold', t.id === value ? 'border-navy text-navy' : 'border-transparent text-muted hover:text-navy')}>{t.label}{t.count != null && <span className="ml-1.5 rounded-full bg-ice px-1.5 text-[12px] text-navy">{t.count}</span>}</button>)}
      </div>
      <div role="tabpanel" id="tabpanel" aria-labelledby={`tab-${value}`}>{children}</div>
    </div>
  );
}
export function TimelineItem({ title, meta, badge, onClick }: { title: string; meta: string; badge?: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return <Tag onClick={onClick} className="flex w-full items-center justify-between gap-3 rounded-card border border-line bg-white p-3 text-left"><span><span className="block font-semibold text-navy">{title}</span><span className="block text-[13px] text-muted">{meta}</span></span>{badge}</Tag>;
}
