import { SlotCreator } from '../hospital/SlotCreator'
import { Directory } from '../admin/Directory'
import { useState, useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { useSession } from '../../auth/SessionProvider'
import { api, listAdminQueue, watchEmergencies } from '../../data'
import type { QueueRow } from '../../data'
import type { AffiliationDecision } from '../../contract/enums'
import { Button, Input, SidebarLayout, StatCard, useToast } from '../../ui/components'
import { fmtDateTime } from '../../ui/format'
import { allowedDecisions, NOTE_REQUIRED } from './affiliationMachine'

function useAction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => client.invalidateQueries({queryKey:['admin']}),
  })
}

function Review({row}: {row: QueueRow}) {
  const [note,setNote] = useState('')
  const change = useAction()
  function decide(decision: AffiliationDecision) {
    const {kind,id} = row
    if (kind === 'affiliation') return api.affiliations.reviewAffiliation(id,decision,note)
    if (kind === 'clinic') return api.affiliations.reviewClinicApplication(id,decision,note)
    if (decision === 'approve' || decision === 'reject' || decision === 'request_info')
      return api.verification.reviewVerification(kind,id,decision,note)
    throw new Error('Invalid decision')
  }
  const waiting = row.invitation && row.status === 'pending'
  return <article className="rounded-card bg-white border border-line p-5 space-y-3">
    <h2 className="font-bold">{row.name} · {row.kind}</h2>
    {row.kind==='affiliation' && <p>{row.invitation?'Hospital invitation':'Doctor request'}{row.department && ' · '+row.department}</p>}
    <p>{row.registration} {fmtDateTime(row.createdAt)} · {row.status.replace('_',' ')}</p>
    {row.registration && row.licence !== 'approved' && <p className="text-warn-ink">Licence unverified. Approval alone does not grant access.</p>}
    {waiting ? <p>Waiting for the doctor to accept.</p> : row.status !== 'info_requested' && <>
      <Input aria-label={'Review note for '+row.name} placeholder="Reason for decision" value={note} onChange={e=>setNote(e.target.value)} />
      <div className="flex gap-2 flex-wrap">{allowedDecisions(row.status).map(d =>
        <Button key={d} disabled={change.isPending || (NOTE_REQUIRED.includes(d) && !note.trim())}
          onClick={()=>change.mutate(()=>decide(d))}>{d.replace('_',' ')}</Button>)}</div>
    </>}
    {row.status==='info_requested' && <p>Waiting for more information.</p>}
    {change.error && <p role="alert">{change.error.message}</p>}
  </article>
}

function Audit({scope}:{scope:string}) {
  const [notes,setNotes] = useState<Record<string,string>>({})
  const change = useAction()
  const events = useQuery({queryKey:['admin',scope,'events'],queryFn:api.admin.getEmergencyFeed,refetchInterval:5000})
  const [filter,setFilter] = useState('')
  const last = useRef<string>()
  const toast = useToast()
  const {refetch} = events
  useEffect(()=>watchEmergencies?.(()=>void refetch()),[refetch])
  useEffect(()=>{
    const newest = events.data?.[0]
    if(!events.data) return
    if(newest && last.current !== undefined && last.current !== newest.id)
      toast.show('Emergency access opened · '+newest.patientMaskedId,'error')
    last.current=newest?.id ?? ''
  },[events.data,toast])
  const activity = useQuery({queryKey:['admin',scope,'activity'],queryFn:api.admin.listActivity})
  const log = useQuery({queryKey:['admin',scope,'log'],queryFn:()=>api.audit.verifyAuditChain(null,null)})
  return <div className="space-y-4 min-w-0 [overflow-wrap:anywhere]">
    <h2 className="font-bold">Emergency monitoring · refreshes every five seconds</h2>
    {events.isLoading && <p>Loading events…</p>}
    {events.data?.length===0 && <p>No emergency events.</p>}
    {change.isSuccess && <p role="status">Review saved.</p>}
    {!events.error && events.data?.map(e=><article className={'border rounded-card p-4 space-y-2 '+(e.status==='awaiting_review'?'border-danger bg-danger-soft':'border-line bg-white')} key={e.id}>
      <p>{e.patientMaskedId} · {fmtDateTime(e.openedAt)} · {e.status}</p>
      {e.status==='awaiting_review' && <>
        <Input aria-label="Review reason" value={notes[e.id]??''} onChange={v=>setNotes({...notes,[e.id]:v.target.value})}/>
        {(['reviewed_ok','flagged'] as const).map(outcome=><Button key={outcome}
          disabled={change.isPending || (outcome==='flagged' && !notes[e.id]?.trim())}
          onClick={()=>change.mutate(()=>api.access.reviewEmergencyEvent(e.id,outcome,notes[e.id]??''))}>
          {outcome==='flagged'?'Flag':'Mark reviewed'}</Button>)}
      </>}
    </article>)}
    <h2 className="font-bold">Audit log</h2>
    <Button loading={log.isFetching} onClick={()=>void log.refetch()}>Verify now</Button>
    {log.data && !log.isError && <p role="status">{log.data.intact?'Log Verified':'Log Integrity Failed · '+log.data.firstBrokenId}</p>}
    {[events,activity,log,change].map((q,i)=>q.error && <p role="alert" key={i}>{q.error.message}</p>)}
    <Input type="search" aria-label="Search actions" placeholder="Search audit actions" value={filter} onChange={e=>setFilter(e.target.value)}/>
    {activity.data?.length===0 && <p>No activity.</p>}
    {!activity.error && activity.data?.filter(a=>a.action.toLowerCase().includes(filter.toLowerCase())).map(a=><p key={a.id}>{fmtDateTime(a.createdAt)} · {a.action}</p>)}
  </div>
}

export function eligible(row: QueueRow): row is QueueRow & {doctorId:string} {
  return row.kind==='affiliation' && row.status==='approved' && row.licence==='approved' && !!row.doctorId
}

export function LiveAdmin() {
  const {session,signOut} = useSession()
  const a = session!.active
  const hospital = a.role==='hospital_admin'
  const root = hospital?'/hospital':'/admin'
  const scope = a.userId+root+a.ctxId
  const nav = [
    {to:root,label:'Overview',end:true},
    {to:root+(hospital?'/affiliations':'/verification'),label:hospital?'Doctor affiliations':'Verification queue'},
    ...(hospital?[{to:'/hospital/schedules',label:'Schedules and bookings'}]:[{to:'/admin/hospital',label:'Hospitals'},{to:'/admin/laboratory',label:'Laboratories'},
      {to:'/admin/people',label:'People and access'},{to:'/admin/audit',label:'Audit and emergency review'},
      {to:'/admin/flags',label:'Security flags'}]),
  ]
  const path = useLocation().pathname
  const [email,setEmail] = useState('')
  const invite = useAction()
  const stats = useQuery({queryKey:['admin',scope,'stats'],queryFn:hospital?api.admin.getHospitalStats:api.admin.getPlatformStats})
  const queue = useQuery({queryKey:['admin',scope,'queue'],queryFn:listAdminQueue,enabled:path===nav[1]?.to || (hospital && path==='/hospital/schedules')})
  const title = hospital?'Hospital Admin':'CareLink Admin'
  return <SidebarLayout nav={nav} title={title} user={title} roleLabel={title}
    switchItems={[{label:title,current:true,authorised:true,href:root}]} onSignOut={()=>void signOut()}>
    <div className="space-y-4 min-w-0 [overflow-wrap:anywhere]">
      <h1 className="font-display text-2xl font-bold">{nav.find(n=>n.to===path)?.label??'Page unavailable'}</h1>
      {path===root && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.isLoading && <p>Loading…</p>}
        {stats.error && <p role="alert">{stats.error.message}</p>}
        {Object.entries(stats.data??{}).map(([k,v])=><StatCard key={k} label={k} value={v}/>)}
      </div>}
      {path===nav[1]?.to && <>
        {hospital && <form className="flex flex-wrap gap-2" onSubmit={e=>{
          e.preventDefault()
          if(a.ctxId) invite.mutate(()=>api.affiliations.inviteDoctor(a.ctxId!,email),{onSuccess:()=>setEmail('')})
        }}>
          <Input type="email" required aria-label="Doctor email" placeholder="Doctor email" value={email} onChange={e=>setEmail(e.target.value)}/>
          <Button loading={invite.isPending} type="submit">Invite</Button>
        </form>}
        {invite.error && <p role="alert">{invite.error.message}</p>}
        {invite.isSuccess && <p role="status">Invitation sent.</p>}
        {queue.isLoading && <p>Loading queue…</p>}
        {queue.error && <p role="alert">{queue.error.message}</p>}
        {queue.data?.length===0 && <p>Queue is empty.</p>}
        {!queue.error && queue.data?.map(row=><Review row={row} key={row.id+row.status}/>)}
      </>}
      {hospital && path==='/hospital/schedules' && a.ctxId && <>
        <p>Existing bookings and slot changes require the hospital schedule service.</p>
        {queue.isLoading && <p role="status">Loading doctors…</p>}
        {queue.error && <p role="alert">{queue.error.message}</p>}
        {queue.data && !queue.data.some(eligible) && <p>No verified affiliated doctors.</p>}
        {!queue.error && queue.data?.filter(eligible).map(row=>
          <article key={row.id} className="rounded-card border border-line bg-white p-4 space-y-3">
            <h2 className="font-bold">{row.name} · {row.registration}</h2>
            <SlotCreator doctorId={row.doctorId} hospitalId={a.ctxId!} manage={api.booking.manageHospitalSlots}/>
          </article>)}
      </>}
      {!hospital && path==='/admin/audit' && <Audit scope={scope}/>}
      {!hospital && (["hospital","laboratory","people","flags"] as const).map(section=>path==="/admin/"+section && <Directory section={section} key={section} scope={scope}/>)}
    </div>
  </SidebarLayout>
}
