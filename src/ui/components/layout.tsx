import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { cx } from './primitives';
import { DemoTag } from './badges';

export interface NavItem { to: string; label: string; icon?: ReactNode; end?: boolean; soon?: boolean; count?: number }
export function Brand() { return <span className="inline-flex items-center gap-2 font-display text-xl font-extrabold tracking-tight text-navy"><span aria-hidden className="grid h-7 w-7 place-items-center rounded-control bg-navy text-white">+</span>CareLink</span>; }

/** Per PRD F1 rule 7: lists only roles on this website. Authorised roles open directly; others link to sign-in. */
export function SwitchAccessMenu({ items }: { items: { label: string; href: string; authorised: boolean; current?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="rounded-control border border-line bg-white px-3 py-1.5 text-[13px] font-semibold text-navy hover:bg-paper">Switch access</button>
      {open && <ul role="menu" className="absolute right-0 z-30 mt-1 w-56 rounded-card border border-line bg-white p-1 shadow-lg">
        {items.map((i) => <li key={i.label} role="none"><a role="menuitem" href={i.href} aria-current={i.current || undefined} className={cx('flex items-center justify-between rounded-control px-3 py-2 text-[14px] hover:bg-paper', i.current && 'font-bold')}>{i.label}<span className="text-[12px] text-muted">{i.current ? 'Current' : i.authorised ? 'Open' : 'Sign in'}</span></a></li>)}
      </ul>}
    </div>
  );
}
/** Desktop-first sidebar. Below 1024px the menu collapses behind a button so tablets (768px) keep the full content width. */
export function SidebarLayout({ nav, title, user, roleLabel, switchItems, onSignOut, children }: { nav: NavItem[]; title: string; user: string; roleLabel: string; switchItems: Parameters<typeof SwitchAccessMenu>[0]['items']; onSignOut: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const menu = (
    <nav aria-label={`${title} navigation`} className="grid gap-1">
      {nav.map((n) => n.soon
        ? <span key={n.to} aria-disabled="true" className="flex items-center justify-between rounded-control px-3 py-2.5 text-[14px] text-muted"><span className="flex items-center gap-2.5">{n.icon}{n.label}</span><span className="rounded-full bg-paper px-2 text-[11px] font-bold">Soon</span></span>
        : <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)} className={({ isActive }) => cx('flex items-center justify-between rounded-control px-3 py-2.5 text-[14px] font-semibold', isActive ? 'bg-ice text-navy' : 'text-ink hover:bg-paper')}><span className="flex items-center gap-2.5">{n.icon}{n.label}</span>{n.count ? <span className="rounded-full bg-navy px-2 text-[12px] text-white">{n.count}</span> : null}</NavLink>)}
    </nav>
  );
  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[248px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-white focus:p-2">Skip to content</a>
      <aside className="hidden border-r border-line bg-white p-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="px-2 pb-5"><Brand /><div className="mt-1 text-[12px] font-semibold text-muted">{title}</div></div>{menu}
        <div className="mt-auto border-t border-line pt-3"><button onClick={onSignOut} className="flex w-full items-center gap-2 rounded-control px-3 py-2 text-[14px] text-ink hover:bg-paper"><LogOut size={16} />Sign out</button></div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-white/95 px-4 py-3 lg:px-8">
          <div className="flex items-center gap-3"><button className="rounded-control p-1.5 hover:bg-paper lg:hidden" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? <X size={20} /> : <Menu size={20} />}</button><span className="hidden sm:block lg:hidden"><Brand /></span><DemoTag /></div>
          <div className="flex items-center gap-3"><span className="hidden text-right text-[13px] sm:block"><b className="block text-navy">{user}</b><span className="text-muted">{roleLabel}</span></span><SwitchAccessMenu items={switchItems} /></div>
        </header>
        {open && <div className="border-b border-line bg-white p-3 lg:hidden">{menu}<button onClick={onSignOut} className="mt-2 flex items-center gap-2 px-3 py-2 text-[14px]"><LogOut size={16} />Sign out</button></div>}
        <main id="main" className="mx-auto max-w-[1180px] p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
