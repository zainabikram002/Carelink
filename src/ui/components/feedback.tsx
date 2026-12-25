import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Button, cx } from './primitives';

function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest onClose in a ref so the effect below runs only when the dialog opens or closes.
  // (Depending on onClose directly re-focused the dialog on every keystroke and cut off typing.)
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => [...(el?.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])') ?? [])].filter((x) => !x.hasAttribute('disabled'));
    (focusables()[0] ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab') { const f = focusables(); if (!f.length) return; const first = f[0], last = f[f.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); } }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [open]);
  return ref;
}
export function Modal({ open, title, onClose, children, footer, side }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; side?: boolean }) {
  const ref = useDialog(open, onClose);
  if (!open) return null;
  return (
    <div className={cx('fixed inset-0 z-40 flex bg-navy/50 p-4', side ? 'justify-end p-0' : 'items-center justify-center')} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={cx('relative flex min-w-0 max-h-full w-full flex-col bg-white shadow-xl', side ? 'max-w-md' : 'max-w-lg rounded-card')}>
        <div className="flex items-start justify-between gap-4 border-b border-line p-5"><h2 className="min-w-0 text-lg font-bold [overflow-wrap:anywhere]">{title}</h2><button aria-label="Close" onClick={onClose} className="shrink-0 rounded-control p-2 text-muted hover:bg-paper"><X size={18} /></button></div>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line p-4">{footer}</div>}
      </div>
    </div>
  );
}
export const Drawer = (p: Omit<Parameters<typeof Modal>[0], 'side'>) => <Modal {...p} side />;
export function ConfirmDialog({ open, title, body, confirmLabel, danger, loading, onConfirm, onClose }: { open: boolean; title: string; body: ReactNode; confirmLabel: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void }) {
  return <Modal open={open} title={title} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button></>}>{body}</Modal>;
}
export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <div className="rounded-card border border-dashed border-line bg-white p-8 text-center"><p className="font-display text-base font-bold text-navy">{title}</p><p className="mx-auto mt-1 max-w-sm text-muted">{body}</p>{action && <div className="mt-4">{action}</div>}</div>;
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/30 bg-danger-soft p-4 text-danger-ink"><span className="flex items-center gap-2 font-semibold"><AlertTriangle size={18} />{message}</span>{onRetry && <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>}</div>;
}
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cx('animate-pulse rounded-control bg-line/70', className ?? 'h-4 w-full')} />;
export const TableSkeleton = ({ rows = 5 }: { rows?: number }) => <div role="status" aria-label="Loading" className="grid gap-3 p-4">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>;

interface ToastApi { show: (msg: string, tone?: 'ok' | 'error') => void }
const ToastCtx = createContext<ToastApi>({ show: () => {} });
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ id: number; msg: string; tone: 'ok' | 'error' } | null>(null);
  const show = useCallback((msg: string, tone: 'ok' | 'error' = 'ok') => { const id = Date.now(); setT({ id, msg, tone }); setTimeout(() => setT((c) => (c?.id === id ? null : c)), 4000); }, []);
  return <ToastCtx.Provider value={{ show }}>{children}<div aria-live="polite" role="status" className="pointer-events-none fixed bottom-5 right-5 z-50">{t && <div className={cx('pointer-events-auto rounded-control px-4 py-3 text-[14px] font-semibold text-white shadow-lg', t.tone === 'ok' ? 'bg-navy' : 'bg-danger')}>{t.msg}</div>}</div></ToastCtx.Provider>;
}
/** Used by the doctor workspace (Module C). Countdown text updates once a minute so screen readers are not flooded. */
export function AccessBanner({ type, expiresAt, maskedPatient }: { type: 'Appointment' | 'Lookup' | 'Emergency'; expiresAt: string; maskedPatient: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(i); }, []);
  const mins = Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 60000));
  return <div className={cx('flex flex-wrap items-center justify-between gap-2 rounded-card border p-3 text-[14px]', type === 'Emergency' ? 'border-danger bg-danger-soft text-danger-ink' : 'border-focus bg-ice text-navy')}><span><b>{type} access</b> · patient {maskedPatient}</span><span aria-live="off">{mins > 0 ? `${Math.floor(mins / 60)}h ${mins % 60}m left` : 'Expired'}</span></div>;
}
export const AllergyBanner = ({ allergies }: { allergies: { name: string; severity: string }[] }) => allergies.length ? <div role="alert" className="flex items-center gap-2 rounded-card bg-danger p-3 font-semibold text-white"><AlertTriangle size={18} />Allergies: {allergies.map((a) => `${a.name} (${a.severity})`).join(', ')}</div> : null;
