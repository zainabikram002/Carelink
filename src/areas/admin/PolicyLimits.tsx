import { skipToken, useQuery } from '@tanstack/react-query'
import type { StoredLimit } from '../../data/d-admin'
import { Button } from '../../ui/components'

const defaults = [
  ['Account inactivity', '30 minutes for patients, 15 minutes for doctors and administrators'],
  ['Clinical access', '15 minutes idle, with a warning at 13 minutes'],
  ['Emergency access', '2 hours maximum'],
  ['Uploads', '10 MB per file'],
  ['Sign-in lockout', '5 failed attempts in 15 minutes trigger a 15-minute lockout'],
]
const labels = {
  access_idle_minutes:'Clinical inactivity', emergency_minutes:'Emergency duration',
  evidence_mib:'Professional evidence', login_attempts:'Failed sign-ins per 15 minutes',
}

export function PolicyLimits({scope,read}:{scope:string;read?:()=>Promise<StoredLimit[]>}) {
  const saved = useQuery({queryKey:['admin',scope,'stored-limits'],queryFn:read ?? skipToken,
    enabled:!!read,retry:false,gcTime:0})
  return <section className="space-y-3 rounded-card border border-line bg-white p-4 [overflow-wrap:anywhere]">
    <h2 className="font-bold">Numeric policy limits · read only</h2>
    <p>Editing requires verified server enforcement and password confirmation.</p>
    <h3 className="font-bold">CareLink defaults</h3>
    <dl>{defaults.map(([label,value])=><div key={label} className="grid gap-1 border-t border-line py-2 sm:grid-cols-3">
      <dt className="font-medium">{label}</dt><dd className="sm:col-span-2">{value}</dd>
    </div>)}</dl>
    {read && <>
      <h3 className="font-bold">Stored settings</h3>
      <p>These values have been saved. Enforcement is unverified.</p>
      {saved.isError ? <div role="alert">Stored settings unavailable. <Button onClick={()=>void saved.refetch()}>Retry</Button></div>
        : saved.isPending ? <p role="status">Loading stored settings…</p>
        : !saved.data.length ? <p>No settings returned.</p>
        : <dl>{saved.data.map(row=><div key={row.key} className="flex flex-wrap justify-between gap-2">
          <dt>{labels[row.key]}</dt><dd>{row.value} {row.unit}</dd>
        </div>)}</dl>}
    </>}
  </section>
}
