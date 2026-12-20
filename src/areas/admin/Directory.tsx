import { useSession } from '../../auth/SessionProvider'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, listDirectory, suspendAccount, type Section, type DirectoryEntry } from '../../data'
import { Button, Input } from '../../ui/components'

function Entry({row,section}:{row:DirectoryEntry;section:Section}) {
  const client = useQueryClient()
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
      await client.invalidateQueries({queryKey:['admin']})
    },
  })
  const label = people ? 'Reason' : organization ? 'Existing staff email' : 'Investigation note'
  const enabled = organization ? row.verification==='approved' && row.status==='active' : people ? !self && ['active','suspended'].includes(row.status) : row.status!=='closed'
  return <article className="space-y-3 rounded-card border border-line bg-white p-4">
    <h2 className="font-bold">{row.name} · {row.status} {row.verification}</h2>
    {enabled && <form className="flex flex-wrap items-end gap-3" onSubmit={e=>{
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
    {save.error && <p role="alert">{save.error.message}</p>}
    {save.isSuccess && <p role="status">Saved.</p>}
  </article>
}

export function Directory({section,scope}:{section:Section;scope:string}) {
  const [search,setSearch] = useState('')
  const list = useQuery({queryKey:['admin',scope,section],queryFn:()=>listDirectory!(section)})
  const rows = list.data?.filter(r=>r.name.toLowerCase().includes(search.toLowerCase()))
  return <>
    <Input type="search" aria-label="Search directory" placeholder="Search" value={search} onChange={e=>setSearch(e.target.value)}/>
    {list.isLoading && <p>Loading…</p>}
    {list.error && <p role="alert">{list.error.message}</p>}
    {rows?.length===0 && <p>No matches.</p>}
    {!list.error && rows?.map(row=><Entry key={row.id+row.status} row={row} section={section}/>)}
  </>
}
