import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Input, Modal, useToast } from '../../ui/components'
import { fmtDateTime } from '../../ui/format'
import { ApiError } from '../../contract/errors'

import type { AdminControls, Change, Rule, Submit } from '../../data/d-admin'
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
        if(!reason || !password) {setError('Enter a reason and confirm your password.');return}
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
        {change.kind==='platform_setting' && <p>Current value {change.expectedValue}. New value {change.value}.</p>}
        <label className="block">Reason<Input name="reason" required maxLength={1000} disabled={busy}/></label>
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

function Policy({rule,submit}:{rule:Rule;submit:Submit}) {
  const [text,setText] = useState(String(rule.value))
  const value = Number(text)
  const valid = !!text.trim() && Number.isSafeInteger(value) && value>=rule.min && value<=rule.max
  return <section className="space-y-2 rounded-card border border-line bg-white p-4">
    <label>{rule.label} ({rule.unit})
      <Input type="number" min={rule.min} max={rule.max} step={1} required value={text}
        aria-invalid={!valid} onChange={e=>setText(e.target.value)}/>
    </label>
    <p>Current value {rule.value}. Allowed range {rule.min} to {rule.max}.</p>
    {!valid && <p role="alert">Enter a whole number within the allowed range.</p>}
    {valid && value!==rule.value && <Confirm key={value} submit={submit} title={'Update '+rule.label}
      change={{kind:'platform_setting',key:rule.key,expectedValue:rule.value,value}}/>}
  </section>
}

export function Policies({scope,service}:{scope:string;service:NonNullable<AdminControls['policy']>}) {
  const query = useQuery({queryKey:['admin',scope,'policies'],queryFn:()=>service.read(),gcTime:0})
  if(query.isError) return <p role="alert">Settings unavailable. <Button onClick={()=>void query.refetch()}>Retry</Button></p>
  if(!query.data) return <p role="status">Loading settings…</p>
  if(!query.data.length) return <p>No editable policies.</p>
  return <>{query.data.map(rule=><Policy key={rule.key+':'+rule.value} rule={rule} submit={service.submit}/>)}</>
}

export function Investigation({id,scope,service}:{id:string;scope:string;service:NonNullable<AdminControls['investigation']>}) {
  const [open,setOpen] = useState(false)
  const history = useQuery({queryKey:['admin',scope,'history',id],enabled:open,gcTime:0,queryFn:async()=>{
    const notes = await service.history(id)
    if(notes.some(n=>n.flagId!==id)) throw new ApiError('FORBIDDEN')
    return notes
  }})
  return <>
    <Button variant="secondary" aria-expanded={open} onClick={()=>setOpen(!open)}>Investigation history</Button>
    {open && (history.isError ? <p role="alert">History unavailable. <Button onClick={()=>void history.refetch()}>Retry</Button></p>
      : history.isFetching || !history.data ? <p role="status">Checking access…</p> :
      <div className="space-y-3 [overflow-wrap:anywhere]">
        {!history.data.length && <p>No previous notes.</p>}
        {history.data.map(n=><p key={n.id}>{fmtDateTime(n.createdAt)} · {n.note}</p>)}
        <Confirm title={'Close flag '+id.slice(-8)} change={{kind:'investigation_close',flagId:id,expectedResolvedAt:null}} submit={service.close}/>
      </div>)}
  </>
}
