import { ApiError } from '../../contract/errors'
import { useSession } from '../../auth/SessionProvider'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, listDirectory, suspendAccount, type Section, type DirectoryEntry } from '../../data'
import { Button, Input, useToast } from '../../ui/components'

function Entry({row,section}:{row:DirectoryEntry;section:Section}) {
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
  const enabled = organization ? row.verification==='approved' && row.status==='active' : people ? !self && ['active','suspended'].includes(row.status) : row.status!=='closed'
  return <article className="space-y-3 rounded-card border border-line bg-white p-4">
    <h2 className="font-bold">{row.name} · {row.status} {row.verification}</h2>
    {organization && !enabled && <p>Staff assignment requires active, approved status.</p>}
    {organization && <Link className="text-navy underline" to={'/admin/verification?kind='+section}>Open verification queue</Link>}
    {people && self && <p>You cannot change your own account status.</p>}
    {enabled && <form className="flex flex-wrap items-end gap-3 [&>label]:min-w-0 [&>label]:max-w-full" onSubmit={e=>{
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      e.currentTarget.reset()
      save.mutate(form)
    }}>
      <label>{label}<Input type={organization?'email':'text'} maxLength={1000} required value={value} onChange={e=>setValue(e.target.value)}/></label>
      {suspend && <label>Confirm your password<Input type="password" name="password" autoComplete="current-password" required/></label>}
      <Button type="submit" disabled={!value.trim()} loading={save.isPending}>
        {organization?'Assign staff':people?suspend?'Suspend':'Reactivate':'Save note'}
      </Button>
    </form>}
    {save.error && <p role="alert">Changes could not be saved. Check your access and try again.</p>}
    {save.isSuccess && <p role="status">Saved.</p>}
  </article>
}

export function Directory({section,scope}:{section:Section;scope:string}) {
  const [search,setSearch] = useState('')
  const [status,setStatus] = useState('')
  const list = useQuery({queryKey:['admin',scope,section],queryFn:()=>listDirectory!(section)})
  const statuses = [...new Set(list.data?.map(row=>row.status))].sort()
  const rows = list.data?.filter(r=>(!status || r.status===status) && r.name.toLowerCase().includes(search.trim().toLowerCase()))
  return <>
    <Input type="search" aria-label="Search directory" placeholder="Search" value={search} onChange={e=>setSearch(e.target.value)}/>
    {!list.error && list.data && <label className="flex flex-wrap items-center gap-2">Status
      <select className="rounded-control border border-line bg-white p-2" value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {[...new Set([...statuses,...(status?[status]:[])])].map(item=><option key={item}>{item}</option>)}
      </select>
    </label>}
    {list.isLoading && <p role="status">Loading…</p>}
    {list.error && <div role="alert"> {list.error instanceof ApiError && list.error.code === 'FORBIDDEN'
      ? 'Directory access denied. Check your account permissions.'
      : 'Directory unavailable.'} <Button onClick={()=>void list.refetch()}>Retry</Button></div>}
    {!list.error && rows?.length===0 && <div role="status">{list.data?.length ? <>No matches. <Button onClick={()=>{setSearch('');setStatus('')}}>Clear filters</Button></> : 'No entries yet.'}</div>}
    {!list.error && rows?.map(row=><Entry key={row.id+row.status} row={row} section={section}/>)}
  </>
}
