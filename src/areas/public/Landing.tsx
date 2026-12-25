import { CalendarCheck, Clock, FileText, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import copy from '../../i18n/en.json';
import { Brand, DemoTag } from '../../ui/components';

const steps = [
  { n: '01', t: 'One history, across care', b: 'Reports from participating hospitals, clinics and labs come together in one timeline.', i: <FileText size={20} /> },
  { n: '02', t: 'You manage privacy', b: 'Choose which reports are private and review who has looked at your record.', i: <LockKeyhole size={20} /> },
  { n: '03', t: 'Access with a reason', b: 'Clinicians open records only through an approved care relationship, and every access is logged.', i: <KeyRound size={20} /> },
];
const hospitals = [['City General Hospital', 'Lahore'], ['Central Hospital', 'Karachi'], ['North District Hospital', 'Islamabad']];
const features = [['Medical records', 'Review reports from every provider in one timeline.', <FileText key="f" size={18} />], ['Appointments', 'Book visits and share only what the visit needs.', <CalendarCheck key="c" size={18} />], ['Time-limited access', 'Access ends when the approved window ends.', <Clock key="t" size={18} />], ['Tamper-evident log', 'Every important action is chained with SHA-256 so changes show.', <ShieldCheck key="s" size={18} />]] as const;

export function Landing({ signInHref = '/signin' }: { signInHref?: string }) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <a href="#how" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5 sm:py-5">
        <Brand />
        <nav aria-label="Main" className="order-last flex w-full flex-wrap gap-x-4 gap-y-2 text-sm font-semibold text-ink lg:order-none lg:w-auto lg:gap-8"><a href="#how" className="hover:text-teal-dark">How it works</a><a href="#hospitals" className="hover:text-teal-dark">Hospitals</a><a href="#privacy" className="hover:text-teal-dark">Privacy</a><a href="#features" className="hover:text-teal-dark">Features</a></nav>
        <a href={signInHref} className="rounded-control bg-navy px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-ink">Sign in or create account</a>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 md:grid-cols-2 md:py-20">
          <div>
            <p className="mb-4 flex items-center gap-2 text-[13px] font-bold text-teal-dark"><span className="h-2 w-2 rounded-full bg-teal" aria-hidden />Connected health records</p>
            <h1 className="text-4xl sm:text-5xl font-extrabold leading-[1.05] tracking-tight md:text-6xl">One medical history. <span className="text-teal-dark">Every provider.</span></h1>
            <p className="mt-5 max-w-md text-[17px] text-muted">CareLink brings your records together across participating hospitals and verified clinics, and keeps access in your hands.</p>
            <div className="mt-7 flex flex-wrap gap-3"><a href={signInHref} className="rounded-control bg-navy px-5 py-3 font-semibold text-white hover:bg-ink">Get started</a><a href="#how" className="rounded-control border border-line bg-white px-5 py-3 font-semibold text-navy hover:bg-ice">See how it works</a></div>
            <nav aria-label="Sign in by role" className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold">
              <span className="text-muted">Sign in as</span>
              {(['patient', 'doctor', 'lab_staff'] as const).map(role => (
                <a key={role} href={`${signInHref}?role=${role}`} className="py-2 text-teal-dark underline underline-offset-4">
                  {copy.roles[role]}
                </a>
              ))}
              <a href="https://carelink-administration.netlify.app/signin" referrerPolicy="no-referrer"
                className="inline-flex items-center gap-2 rounded-control border border-line bg-white px-4 py-2.5 text-navy hover:bg-ice">
                <ShieldCheck size={16} aria-hidden /> Administration Access
              </a>
            </nav>
            <p className="mt-6 max-w-md text-[13px] text-muted">CareLink organises and shares records written by clinicians. It does not diagnose or recommend treatment.</p>
          </div>
          <div aria-label="Illustration of a care timeline" className="rounded-card border border-line bg-white p-6 shadow-sm">
            <div className="flex items-start justify-between border-b border-line pb-4"><div><p className="text-[12px] font-bold text-muted">YOUR CARE TIMELINE</p><p className="mt-1 font-display text-xl font-bold text-navy">A clearer picture of your health</p></div><span className="grid h-9 w-9 place-items-center rounded-control bg-teal-soft text-teal-dark"><ShieldCheck size={18} /></span></div>
            <ul className="divide-y divide-line">{[['Consultation', 'City General · Hospital Verified', 'bg-navy text-white'], ['Imaging report', 'Northside Clinic · Clinic Verified', 'bg-ice text-navy'], ['Blood test', 'Riverside Diagnostics · Lab Submitted', 'bg-teal-soft text-teal-dark']].map(([a, b, c]) => <li key={a} className="flex items-center justify-between py-3"><span><b className="block text-navy">{a}</b><span className="text-[13px] text-muted">{b}</span></span><span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${c}`}>Shared</span></li>)}</ul>
            <p className="flex items-center gap-2 border-t border-line pt-3 text-[13px] text-muted"><LockKeyhole size={14} />Patient-controlled privacy</p>
          </div>
        </section>
        <section id="how" className="border-y border-line bg-white py-16"><div className="mx-auto max-w-6xl px-5"><h2 className="text-3xl font-bold">How it works</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">{steps.map((s) => <article key={s.n} className="rounded-card border border-line bg-paper p-5"><div className="flex items-center justify-between text-[13px] font-bold text-muted">{s.n}<span className="grid h-9 w-9 place-items-center rounded-control bg-ice text-navy">{s.i}</span></div><h3 className="mt-4 text-lg font-bold">{s.t}</h3><p className="mt-1 text-muted">{s.b}</p></article>)}</div></div></section>
        <section id="hospitals" className="mx-auto max-w-6xl px-5 py-16"><h2 className="text-3xl font-bold">Participating hospitals</h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">{hospitals.map(([n, c]) => <div key={n} className="flex items-center gap-3 rounded-card border border-line bg-white p-4"><span className="grid h-10 w-10 place-items-center rounded-control bg-teal-soft font-bold text-teal-dark">+</span><span><b className="block text-navy">{n}</b><span className="text-muted">{c}</span></span></div>)}</div>
          <p className="mt-3 text-[13px] text-muted">Fictional listings for the prototype. No real hospital partnerships are claimed.</p></section>
        <section className="mx-auto grid max-w-6xl gap-8 px-5 pb-16 md:grid-cols-2">
          <div id="privacy"><h2 className="text-3xl font-bold">Privacy and access</h2><div className="mt-5 grid gap-3">{[['Permission has a purpose', 'Access follows a care relationship.'], ['Time limits are built in', 'Access ends with the approved window.'], ['You can see who looked', 'Every access appears in your activity.']].map(([a, b]) => <div key={a} className="flex gap-3 rounded-card border border-line bg-white p-4"><ShieldCheck className="mt-0.5 shrink-0 text-teal-dark" size={18} /><span><b className="block text-navy">{a}</b><span className="text-muted">{b}</span></span></div>)}</div></div>
          <div id="features"><h2 className="text-3xl font-bold">Features</h2><div className="mt-5 grid gap-3">{features.map(([a, b, i]) => <div key={a} className="flex gap-3 rounded-card border border-line bg-white p-4"><span className="mt-0.5 shrink-0 text-teal-dark">{i}</span><span><b className="block text-navy">{a}</b><span className="text-muted">{b}</span></span></div>)}</div></div>
        </section>
      </main>
      <footer className="border-t border-line bg-white py-6"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5"><Brand /><DemoTag /></div></footer>
    </div>
  );
}
