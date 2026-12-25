import { Investigation, OrganizationStatus, type AdminControls } from './ProtectedActions'
import { ApiError } from '../../contract/errors'
import { useSession } from '../../auth/SessionProvider'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, listDirectory, suspendAccount, type Section, type DirectoryEntry } from '../../data'
import { Button, Input, useToast } from '../../ui/components'

function Entry({row,section,controls,scope}:{row:DirectoryEntry;section:Section;controls:AdminControls;scope:string}) {
  const client = useQueryClient()
  const toast = useToast()
  const people = section==='people'
  const self = useSession().session?.active.userId === row.id
  const suspend = people && row.status==='active'
  const organization = section==='hospital'||section==='laboratory'
  const [value,setValue] = useState('')
  const save = useMutation({
    mutationFn: async (form:FormData) => {
      const password = String(form.get("password") ?? "")
      form.delete("password")
      const text=value.trim()
      if (organization) await api.verification.provisionOrgUser(section,row.id,text)
      else if (section==='flags') await api.admin.addInvestigationNote('security_flag',row.id,text)
      else if (suspend) await suspendAccount(row.id,text,password)
      else await api.verification.setAccountStatus(row.id,'active',text)
    },
    onSuccess: async () => {
      setValue('')
      toast.show(organization?'Staff assignment saved.':people?'Account status updated.':'Investigation note saved.')
      await client.invalidateQueries({queryKey:['admin']})
    },
  })
  const label = people ? 'Reason' : organization ? 'Existing staff email' : 'Investigation note'
  const enabled = organization ? row.verification==='approved' && row.status==='active' : people ? !self && ['active','suspended'].includes(row.status) : row.status==='open'
  return <article className="space-y-3 rounded-card border border-line bg-white p-4">
    <h2 className="font-bold [overflow-wrap:anywhere]">{row.name} · {row.status} {row.verification}</h2>
    {section==='flags' && <p>Flag reference · {row.id.slice(-8)}</p>}
    {organization && controls.organization && <OrganizationStatus kind={section} id={row.id} status={row.status} name={row.name} submit={controls.organization}/>}
    {section==='flags' && enabled && controls.investigation && <Investigation id={row.id} scope={scope} service={controls.investigation}/>}
    {organization && !enabled && <p>Staff assignment requires active, approved status.</p>}
    {organization && <Link className="text-navy underline" to={'/admin/verification?kind='+section}>Open verification queue</Link>}
    {people && self && <p>You cannot change your own account status.</p>}
    {enabled && <form className="flex flex-wrap items-end gap-3 [&>label]:min-w-0 [&>label]:max-w-full" onSubmit={e=>{
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      e.currentTarget.reset()
      save.mutate(form)
    }}>
      <label>{label}<Input type={organization?'email':'text'} maxLength={1000} required readOnly={save.isPending} value={value} onChange={e=>setValue(e.target.value)}/></label>
      {suspend && <label>Confirm your password<Input type="password" name="password" autoComplete="current-password" required/></label>}
      <Button type="submit" disabled={!value.trim() || save.isPending} loading={save.isPending}>
        {organization?'Assign staff':people?suspend?'Suspend':'Reactivate':'Save note'}
      </Button>
    </form>}
    {save.error && <p role="alert">Changes could not be saved. {save.error instanceof ApiError ? save.error.message : 'Check your access and try again.'}</p>}
    {save.isSuccess && <p role="status">Saved.</p>}
  </article>
}

export function Directory({section,scope,controls}:{section:Section;scope:string;controls:AdminControls}) {
  const [search,setSearch] = useState('')
  const [status,setStatus] = useState('')
  const list = useQuery({queryKey:['admin',scope,section],queryFn:()=>listDirectory!(section),refetchInterval:section==='flags'?15000:false})
  const [verification,setVerification] = useState('')
  const statuses = [...new Set(list.data?.map(row=>row.status))].sort()
  const rows = list.data?.filter(r=>(!verification || r.verification===verification) && (!status || r.status===status) && r.name.toLowerCase().includes(search.trim().toLowerCase()))
  return <>
    {!controls.organization && (section==='hospital' || section==='laboratory') && <p role="status">Review verification and assign staff here. Organization suspension and reactivation are unavailable.</p>}
    {section==='flags' && !controls.investigation && <p role="status">Previous notes and flag closure are unavailable.</p>}
    {section==='flags' && <p>Open flags refresh every 15 seconds. Record investigation steps only. Keep clinical details out of notes.</p>}
    <Input type="search" aria-label="Search directory" placeholder="Search" value={search} onChange={e=>setSearch(e.target.value)}/>
    {!list.error && list.data && <label className="flex flex-wrap items-center gap-2">Status
      <select className="rounded-control border border-line bg-white p-2" value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {[...new Set([...statuses,...(status?[status]:[])])].map(item=><option key={item}>{item}</option>)}
      </select>
    </label>}
    {!list.error && list.data && (section==='laboratory' || section==='hospital') &&
      <label className="flex flex-wrap items-center gap-2">Verification
        <select value={verification} onChange={e=>setVerification(e.target.value)} className="rounded-control border border-line bg-white p-2">
          <option value="">All verification states</option>
          {[...new Set([...list.data.map(row=>row.verification),verification])].filter(Boolean).map(item=>
            <option key={item} value={item}>{item}</option>)}
        </select>
      </label>}
    {list.isLoading && <p role="status">Loading…</p>}
    {list.error && <div role="alert"> {list.error instanceof ApiError && list.error.code === 'FORBIDDEN'
      ? 'Directory access denied. Check your account permissions.'
      : 'Directory unavailable.'} <Button onClick={()=>void list.refetch()}>Retry</Button></div>}
    {!list.error && rows?.length===0 && <div role="status">{list.data?.length ? <>No matches. <Button onClick={()=>{setSearch('');setStatus('');setVerification('')}}>Clear filters</Button></> : 'No entries yet.'}</div>}
    {!list.error && rows?.map(row=><Entry controls={controls} scope={scope} key={row.id+row.status} row={row} section={section}/>)}
  </>
}
