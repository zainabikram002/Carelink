import { PolicyPublication } from './PolicyPublication'
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Input, Modal, useToast } from '../../ui/components'
import { fmtDateTime } from '../../ui/format'
import { ApiError } from '../../contract/errors'

import type { AdminControls, Change, Submit } from '../../data/d-admin'
export type { AdminControls } from '../../data/d-admin'

function Confirm({change,title,submit}:{change:Change;title:string;submit:Submit}) {
  const [open,setOpen] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const locked = useRef(false)
  const client = useQueryClient()
  const toast = useToast()
  return <>
    <Button variant="secondary" onClick={()=>{setError('');setOpen(true)}}>{title}</Button>
    {open && <Modal open title={title} onClose={()=>{if(!locked.current)setOpen(false)}}>
      <form className="space-y-4 [overflow-wrap:anywhere]" onSubmit={async event=>{
        event.preventDefault()
        if(locked.current) return
        const form = event.currentTarget
        const reason = (form.elements.namedItem('reason') as HTMLInputElement).value.trim()
        const field = form.elements.namedItem('password') as HTMLInputElement
        const password = field.value
        field.value = ''
        if(reason.length<8 || !password) {setError('Enter a reason of at least 8 characters and confirm your password.');return}
        locked.current = true
        setBusy(true)
        setError('')
        try {
          await submit(Object.freeze({...change,reason}),password)
          setOpen(false)
          toast.show('Change saved.')
          await client.invalidateQueries({queryKey:['admin']})
        } catch (err) {
          setError(err instanceof ApiError ? err.message : 'Change could not be confirmed. Refresh before retrying.')
        } finally {
          locked.current = false
          setBusy(false)
        }
      }}>
        <label className="block">Reason<Input name="reason" required minLength={8} maxLength={1000} disabled={busy}/></label>
        <label className="block">Confirm your password<Input name="password" type="password" autoComplete="current-password" required disabled={busy}/></label>
        {error && <p role="alert">{error}</p>}
        <Button type="submit" loading={busy}>Confirm change</Button>
      </form>
    </Modal>}
  </>
}

export function OrganizationStatus({kind,id,name,status,submit}:{
  kind:'hospital'|'laboratory';id:string;name:string;status:string;submit:Submit
}) {
  if(status!=='active' && status!=='suspended') return null
  const active = status==='active'
  return <Confirm title={(active?'Suspend ':'Reactivate ')+name} submit={submit}
    change={{kind:'organization_status',organizationType:kind,organizationId:id,expectedStatus:status,status:active?'suspended':'active'}}/>
}

export function Policies({scope,service}:{scope:string;service:NonNullable<AdminControls['policy']>}) {
  const query = useQuery({queryKey:['admin',scope,'policies'],queryFn:()=>service.read(),gcTime:0})
  if(query.isError) return <p role="alert">Settings unavailable. <Button onClick={()=>void query.refetch()}>Retry</Button></p>
  if(!query.data) return <p role="status">Loading settings…</p>
  return <section className="space-y-3 rounded-card border border-line bg-white p-4">
    <h2>Current enrollment policies</h2>
    {!query.data.length && <p>No published versions available.</p>}
    {query.data.map(row=><article className="[overflow-wrap:anywhere]" key={row.policyType}>
      <h3>{row.policyType} · {row.version}</h3>
      <p>{fmtDateTime(row.createdAt)}</p>
      <p>SHA-256 <code>{row.contentSha256}</code></p>
    </article>)}
    {service.publish ? <PolicyPublication key={scope} scope={scope} rows={query.data} publish={service.publish}/> : <p>Read only. Publication requires verified policy text.</p>}
  </section>
}

export function Investigation({id,scope,service}:{id:string;scope:string;service:NonNullable<AdminControls['investigation']>}) {
  const [open,setOpen] = useState(false)
  const history = useQuery({queryKey:['admin',scope,'history',id],enabled:open,gcTime:0,queryFn:async()=>{
    const flag = await service.history(id)
    if(flag.id!==id) throw new ApiError('FORBIDDEN')
    return flag
  }})
  return <>
    <Button variant="secondary" aria-expanded={open} onClick={()=>setOpen(!open)}>Investigation history</Button>
    {open && (history.isError ? <p role="alert">History unavailable. <Button onClick={()=>void history.refetch()}>Retry</Button></p>
      : history.isFetching || !history.data ? <p role="status">Checking access…</p> :
      <div className="space-y-3 [overflow-wrap:anywhere]">
        {!history.data.notes.length && <p>No previous notes.</p>}
        {history.data.notes.map(n=><p key={n.id}>{fmtDateTime(n.createdAt)} · {n.note}</p>)}
        {history.data.resolvedAt ? <p>Resolved · {fmtDateTime(history.data.resolvedAt)}</p> : <Confirm title={'Close flag '+id.slice(-8)} change={{kind:'investigation_close',flagId:id,expectedResolvedAt:null}} submit={service.close}/>}
      </div>)}
  </>
}
