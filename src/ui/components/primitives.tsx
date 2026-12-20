import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-navy text-white hover:bg-ink border border-navy',
  secondary: 'bg-white text-navy border border-line hover:bg-paper',
  ghost: 'bg-transparent text-navy hover:bg-ice border border-transparent',
  danger: 'bg-danger text-white hover:bg-danger-ink border border-danger',
};
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean }
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'primary', size = 'md', loading, disabled, className, children, ...p }, ref) {
  return (
    <button ref={ref} type="button" disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx('inline-flex items-center justify-center gap-2 rounded-control font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50', size === 'sm' ? 'min-h-8 px-3 text-[13px]' : 'min-h-10 px-4 text-[15px]', variants[variant], className)} {...p}>
      {loading ? 'Working…' : children}
    </button>
  );
});

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId(); const d = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-ink">{label}</label>
      {children(id, d)}
      {error ? <p id={`${id}-e`} role="alert" className="text-[13px] text-danger-ink">{error}</p> : hint ? <p id={`${id}-h`} className="text-[13px] text-muted">{hint}</p> : null}
    </div>
  );
}
const control = 'w-full rounded-control border border-line bg-white px-3 py-2 text-[15px] text-ink placeholder:text-muted';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) { return <input ref={ref} className={cx(control, className)} {...p} />; });
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...p }, ref) { return <select ref={ref} className={cx(control, className)} {...p} />; });
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) { return <textarea ref={ref} rows={3} className={cx(control, className)} {...p} />; });
export function Checkbox({ label, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" className="h-4 w-4 accent-navy" {...p} />{label}</label>;
}
export { cx };
