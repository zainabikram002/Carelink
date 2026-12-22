import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { cx } from './primitives';
import { DemoTag } from './badges';

export interface NavItem { to: string; label: string; icon?: ReactNode; end?: boolean; soon?: boolean; count?: number }
export function Brand() { return <span className="inline-flex items-center gap-2 font-display text-xl font-extrabold tracking-tight text-navy"><span aria-hidden className="grid h-7 w-7 place-items-center rounded-control bg-navy text-white">+</span>CareLink</span>; }

type AccessItem = { label: string; href: string; authorised: boolean; current?: boolean; select?: () => Promise<void> }
export const AccessMenuContext = createContext<AccessItem[] | null>(null)

export function SwitchAccessMenu({ items }: { items: AccessItem[] }) {
  const choices = useContext(AccessMenuContext) ?? items
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  async function select(item: AccessItem) {
    if (pending || item.current) return
    setPending(true)
    setFailed(false)
    try {
      await item.select?.()
      setOpen(false)
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }
  return <div className="relative" onKeyDown={e=>{
    if (e.key==='Escape') { setOpen(false); trigger.current?.focus() }
  }} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)) setOpen(false)}}>
    <button ref={trigger} aria-expanded={open} onClick={()=>setOpen(!open)}
      className="whitespace-nowrap rounded-control border border-line bg-white px-3 py-1.5 text-[13px] font-semibold text-navy hover:bg-paper">Switch access</button>
    {open && <ul aria-label="Account choices" className="absolute right-0 z-30 mt-1 w-60 rounded-card border border-line bg-white p-1 shadow-lg">
      {choices.map(item=>{
        const style = cx('flex w-full items-center justify-between rounded-control px-3 py-2 text-[14px] hover:bg-paper',item.current && 'font-bold')
        const content = <>{item.label}<span className="text-[12px] text-muted">{item.current?'Current':item.authorised?'Open':'Sign in'}</span></>
        return <li key={item.label}>{item.select
          ? <button className={style} aria-current={item.current} aria-disabled={pending || item.current} onClick={()=>void select(item)}>{content}</button>
          : <a className={style} href={item.href} aria-current={item.current}>{content}</a>}</li>
      })}
      {failed && <li role="alert">Access could not be switched. Try signing in again.</li>}
    </ul>}
  </div>
}
/** Desktop-first sidebar. Below 1024px the menu collapses behind a button so tablets (768px) keep the full content width. */
export function SidebarLayout({ nav, title, user, roleLabel, switchItems, onSignOut, children, demo = false }: { demo?: boolean; nav: NavItem[]; title: string; user: string; roleLabel: string; switchItems: Parameters<typeof SwitchAccessMenu>[0]['items']; onSignOut: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = (
    <nav aria-label={`${title} navigation`} className="grid gap-1">
      {nav.map((n) => n.soon
        ? <span key={n.to} aria-disabled="true" className="flex items-center justify-between rounded-control px-3 py-2.5 text-[14px] text-muted"><span className="flex items-center gap-2.5">{n.icon}{n.label}</span><span className="rounded-full bg-paper px-2 text-[11px] font-bold">Soon</span></span>
        : <NavLink key={n.to} to={n.to} end={n.end} onClick={() => {
          setOpen(false)
          requestAnimationFrame(()=>document.getElementById('main')?.focus())
        }} className={({ isActive }) => cx('flex items-center justify-between rounded-control px-3 py-2.5 text-[14px] font-semibold', isActive ? 'bg-ice text-navy' : 'text-ink hover:bg-paper')}><span className="flex items-center gap-2.5">{n.icon}{n.label}</span>{n.count ? <span className="rounded-full bg-navy px-2 text-[12px] text-white">{n.count}</span> : null}</NavLink>)}
    </nav>
  );
  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[248px_minmax(0,1fr)]" onKeyDown={e=>{
      if(open && e.key==='Escape'){setOpen(false);trigger.current?.focus()}
    }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-white focus:p-2">Skip to content</a>
      <aside className="hidden border-r border-line bg-white p-4 lg:sticky lg:top-0 lg:flex lg:overflow-y-auto lg:h-screen lg:flex-col">
        <div className="px-2 pb-5"><Brand /><div className="mt-1 text-[12px] font-semibold text-muted">{title}</div></div>{menu}
        <div className="mt-auto border-t border-line pt-3"><button onClick={onSignOut} className="flex w-full items-center gap-2 rounded-control px-3 py-2 text-[14px] text-ink hover:bg-paper"><LogOut size={16} />Sign out</button></div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-white/95 px-4 py-3 lg:px-8">
          <div className="flex items-center gap-3"><button className="rounded-control p-1.5 hover:bg-paper lg:hidden" ref={trigger} aria-controls={open?"mobile-navigation":undefined} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? <X size={20} /> : <Menu size={20} />}</button><span className="hidden sm:block lg:hidden"><Brand /></span>{demo && <DemoTag />}</div>
          <div className="flex items-center gap-3"><span className="hidden text-right text-[13px] sm:block"><b className="block text-navy">{user}</b><span className="text-muted">{roleLabel}</span></span><SwitchAccessMenu items={switchItems} /></div>
        </header>
        {open && <div id="mobile-navigation" className="max-h-[75dvh] overflow-y-auto border-b border-line bg-white p-3 lg:hidden">{menu}<button onClick={onSignOut} className="mt-2 flex items-center gap-2 px-3 py-2 text-[14px]"><LogOut size={16} />Sign out</button></div>}
        <main id="main" tabIndex={-1} className="mx-auto max-w-[1180px] p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
