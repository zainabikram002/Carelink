import * as React from "react";
import { splitSchedule, visitTime } from "../schedule";
import type { DoctorDay, VisitSummary } from "../schedule";

type Outcome = "completed" | "no_show";
type Screen = "schedule" | "patients" | "lookup" | "availability" | "switch";
type Props = {
  state: { kind: "loading" | "denied" | "error" } | { kind: "ready"; day: DoctorDay };
  navigate: (screen: Screen) => void;
  retry: () => void;
  // Parent handles typed mutation, invalidation and refetch before resolving.
  recordOutcome: (id: string, outcome: Outcome) => Promise<void>;
  canEditClinic: boolean;
  lookupEnabled?: boolean;
};
const panel = "rounded-xl border border-[#D5E1EB] bg-white p-5";
const button = "rounded-[7px] border border-[#D5E1EB] px-3 py-2 text-sm font-semibold text-[#0F2744] hover:bg-[#DBEAFE] focus-visible:outline-2 focus-visible:outline-[#719AC3] disabled:opacity-50";
const labels = { booked: "Confirmed", cancelled: "Cancelled", completed: "Completed", no_show: "No-show" };

function Stats({ items }: { items: [string, number | string, string][] }) {
  return <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-fr">
    {items.map(([title, count, note]) => <div key={title} className={panel}>
      <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">{title}</div>
      <strong className="block py-1 text-2xl text-[#0F2744]">{count}</strong>
      <small>{note}</small>
    </div>)}
  </div>;
}

function Page({ props, schedule }: { props: Props; schedule: boolean }) {
  const { state, navigate, retry } = props;
  if (state.kind === "loading") return <p role="status">Loading your workspace…</p>;
  if (state.kind === "denied") return <div className={panel}>Access unavailable. <button className={button} onClick={() => navigate("switch")}>Switch access</button></div>;
  if (state.kind !== "ready") return <div role="alert">Unable to load visits. <button className={button} onClick={retry}>Retry</button></div>;
  const day = state.day;
  const groups = splitSchedule(day);
  const shortcuts: [Screen, string, string][] = [
    ["schedule", "Today’s schedule", "Visits at your active workplace"],
    ["patients", "My patients", "Patients with a current care route"],
    ["lookup", "Lookup requests", "Request and track patient access"]
  ];
  return <section className="space-y-5 text-[#142C40]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-[#0F2744]">{schedule ? "Today’s schedule" : day.greeting}</h1>
      <p className="text-sm text-[#64748B]">Care at {day.workplace}</p></div>
      {schedule && props.canEditClinic && <button className={button} onClick={() => navigate("availability")}>+ Add availability</button>}
    </header>
    {schedule ? <>
      <Stats items={[["Booked",groups.booked,"Today at this location"],["Checked in",groups.checkedIn,"Waiting for care"],["Available slots",day.availableSlotsToday,"Today"]]} />
      <VisitList key={day.contextId} today={groups.today} upcoming={groups.upcoming} save={props.recordOutcome} retry={retry}/>
    </> : <>
      <Stats items={[["Today’s visits",groups.today.length,"At active workplace"],["Pending lookups",props.lookupEnabled ? day.pendingLookups ?? "—" : "—",props.lookupEnabled ? "Awaiting review" : "Unavailable"]]} />
      <section className={panel}><h2 className="mb-3 text-lg font-bold">Workspace</h2>
        {shortcuts.map(([screen,title,description]) => <div key={screen} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D5E1EB] py-3">
          <div><strong>{title}</strong><small className="block text-[#64748B]">{description}</small></div>
          <button className={button} disabled={screen === "lookup" && !props.lookupEnabled} aria-label={title} onClick={() => navigate(screen)}>
            {screen === "lookup" && !props.lookupEnabled ? "Unavailable" : "Open →"}
          </button>
        </div>)}
      </section>
    </>}
  </section>;
}
export function DoctorDashboard(props: Props) { return <Page props={props} schedule={false}/>; }
export function DoctorSchedule(props: Props) { return <Page props={props} schedule/>; }

function VisitList({ today, upcoming, save, retry }: {
  today: VisitSummary[]; upcoming: VisitSummary[]; save: Props["recordOutcome"]; retry: () => void;
}) {
  const [future, setFuture] = React.useState(false);
  const [selected, select] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const rows = future ? upcoming : today;
  const current = rows.find(v => v.id === selected);
  async function update(outcome: Outcome) {
    if (!current || busy || !current.canRecordOutcome || current.status !== "booked") return;
    if (!window.confirm("Mark this visit as " + labels[outcome].toLowerCase() + " and end linked access?")) return;
    setBusy(true); setMessage("");
    try {
      await save(current.id, outcome);
      select(undefined); setMessage("Visit updated.");
    } catch { setMessage("Could not confirm the change. Refresh the schedule before retrying."); }
    finally { setBusy(false); }
  }
  return <section className={panel}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold">{future ? "Upcoming appointments" : "Today’s appointments"}</h2>
      <button className={button} disabled={busy} onClick={() => {setFuture(!future);select(undefined);setMessage("");}}>{future ? "Today" : "Upcoming days"}</button>
    </div>
    {!rows.length ? <p>No appointments for this period. <button className={button} onClick={retry}>Refresh</button></p> :
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="bg-[#F8FAFC] text-xs uppercase"><tr>{["Patient / visit","Time","Details","Status","Action"].map(t => <th key={t} className="p-3">{t}</th>)}</tr></thead>
        <tbody>{rows.map(v => <tr key={v.id} className="border-t border-[#D5E1EB]">
          <th scope="row" className="p-3">{v.patientLabel}</th>
          <td className="p-3">{visitTime.format(new Date(v.startsAt))}</td>
          <td className="p-3">{v.visitType}</td>
          <td className="p-3">{v.status === "booked" && v.checkedIn ? "Checked in" : labels[v.status]}</td>
          <td><button className={button} disabled={busy} aria-expanded={selected===v.id} onClick={() => select(selected===v.id ? undefined : v.id)}>Details</button></td>
        </tr>)}</tbody>
      </table></div>}
    {current && <div className="mt-4 space-y-3 rounded-xl bg-[#F8FAFC] p-4">
      <strong>{current.patientLabel} · {current.visitType}</strong>
      <p>{visitTime.format(new Date(current.startsAt))} · {labels[current.status]}</p>
      {current.canRecordOutcome && current.status === "booked" && <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={() => void update("completed")}>Mark completed</button>
        <button className={button} disabled={busy} onClick={() => void update("no_show")}>Mark no-show</button>
      </div>}
    </div>}
    <p role="status">{busy ? "Updating…" : message}</p>
  </section>;
}
