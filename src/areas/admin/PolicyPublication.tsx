import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { nextPolicy, reviewedPolicies } from '../../data/d-publication'
import type { AdminControls, Policy } from '../../data/d-admin'
import { Button, Input } from '../../ui/components'

type Publish = NonNullable<NonNullable<AdminControls['policy']>['publish']>

export function PolicyPublication({scope,rows,publish}:{scope:string;rows:Policy[];publish:Publish}) {
  const client = useQueryClient()
  const reviewed = useQuery({queryKey:['reviewed-patient-texts'],queryFn:reviewedPolicies,
    staleTime:Infinity,retry:false})
  const locked = useRef(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState(false)
  const [saved,setSaved] = useState('')
  if(reviewed.isError) return <p role="alert">Could not verify the reviewed texts. Publication blocked.</p>
  if(!reviewed.data) return <p role="status">Checking policy digests…</p>
  const next = nextPolicy(rows,reviewed.data)
  if(next==='conflict') return <p role="alert">Published versions or digests differ from the reviewed sequence. Stop and contact the security owner.</p>
  return <>
    {error && <p role="alert">Publication could not be confirmed. Check current versions and audit history before retrying.</p>}
    {saved && <p role="status">{saved} published. Version and SHA-256 verified by readback.</p>}
    <p>Check each policy.version_changed event under the approving Main Admin in <a className="underline" href="/admin/audit">Audit and emergency review</a>. Keep enrollment closed.</p>
    {!next ? <p>All three reviewed versions match.</p> :
      <form key={next.operation.version} className="space-y-3 [overflow-wrap:anywhere]" onSubmit={async event=>{
        event.preventDefault()
        if(locked.current) return
        const form = event.currentTarget
        const input = form.elements.namedItem('password') as HTMLInputElement
        const password = input.value
        form.reset()
        if(!password) return
        locked.current = true
        setBusy(true)
        setError(false)
        setSaved('')
        const queryKey = ['admin',scope,'policies']
        try {
          const current = await publish(next.operation.policyType,password)
          await client.cancelQueries({queryKey})
          client.setQueryData(queryKey,current)
          setSaved(next.operation.version)
          void client.invalidateQueries({queryKey:['admin',scope,'activity']})
          void client.invalidateQueries({queryKey:['admin',scope,'log']})
        } catch {
          setError(true)
          await client.invalidateQueries({queryKey})
        } finally {
          locked.current = false
          setBusy(false)
        }
      }}>
        <h3 className="font-bold">Review {next.operation.version}</h3>
        <div className="max-h-64 overflow-auto whitespace-pre-wrap rounded-control border border-line p-3" tabIndex={0}>{next.text}</div>
        <p>SHA-256 <code>{next.operation.contentSha256}</code></p>
        <p>{next.operation.reason}</p>
        <label className="block"><input type="checkbox" required disabled={busy}/> I reviewed this text and checked any earlier publications in the audit log.</label>
        <label className="block">Confirm your password<Input required type="password" name="password" autoComplete="current-password" disabled={busy}/></label>
        <Button type="submit" loading={busy} disabled={busy}>Confirm and publish {next.operation.version}</Button>
      </form>}
  </>
}
