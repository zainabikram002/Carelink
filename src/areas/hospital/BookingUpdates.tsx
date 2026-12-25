import {useEffect, useState} from 'react'
import {useInfiniteQuery, useQueryClient} from '@tanstack/react-query'
import {Button} from '../../ui/components'
import {fmtDateTime} from '../../ui/format'

const labels = {booked:'Appointment booked', cancelled:'Appointment cancelled', completed:'Visit completed', no_show:'No-show recorded'}
type Update = {id:string; type:keyof typeof labels; createdAt:string; read:boolean}
type Feed = {
  list(beforeId?:string):Promise<{hospitalId:string;updates:readonly Update[];hasMore:boolean}>
  markRead(id:string):Promise<void>
}

// C publishes the export separately. Fail closed on the pre-integration baseline.
async function connect():Promise<Feed> {
  const adapter = await import('../../data/c-portal')
  if (!('hospitalBookingUpdates' in adapter) || typeof adapter.hospitalBookingUpdates !== 'function')
    throw new Error('Booking updates unavailable')
  return adapter.hospitalBookingUpdates()
}

type Props = {user:string; hospital:string; scope:string; load?:()=>Promise<Feed>}
export function BookingUpdates(props:Props) {
  return <Scoped key={props.scope} {...props}/>
}

function Scoped({user,hospital,scope,load=connect}:Props) {
  const [failed,setFailed] = useState(false)
  if(failed) return <div role="alert">Booking updates unavailable. Check your hospital access. <Button onClick={()=>setFailed(false)}>Retry</Button></div>
  return <Events user={user} hospital={hospital} scope={scope} load={load} fail={()=>setFailed(true)}/>
}

// Removing the observer on denial cancels polling and discards the zero-lifetime cache.
function Events({user,hospital,scope,load,fail}:Required<Props> & {fail:()=>void}) {
  const client = useQueryClient()
  const [pending,setPending] = useState(false)
  const feed = useInfiniteQuery({
    queryKey:['booking-updates',user,hospital,scope],gcTime:0,retry:false,
    refetchInterval:15000,initialPageParam:undefined as string|undefined,
    queryFn:async ({pageParam,signal})=>{
      const service = await load()
      signal.throwIfAborted()
      const page = await service.list(pageParam)
      signal.throwIfAborted()
      if(page.hospitalId!==hospital) throw new Error('Workplace changed')
      return page
    },
    getNextPageParam:page=>page.hasMore?page.updates.at(-1)?.id:undefined,
  })
  const head = feed.data?.pages[0]?.updates[0]?.id
  useEffect(()=>{
    if(!head || feed.error) return
    void client.invalidateQueries({queryKey:['hospital-schedule',user,hospital]})
    void client.invalidateQueries({queryKey:['admin',scope,'stats']})
  },[head,feed.error,client,user,hospital,scope])
  useEffect(()=>{ if(feed.error) fail() },[feed.error,fail])
  if(feed.error) return null
  async function acknowledge(id:string) {
    setPending(true)
    try {
      await (await load()).markRead(id)
      await feed.refetch({throwOnError:true})
      setPending(false)
    } catch { fail() }
  }
  const rows = feed.data?.pages.flatMap(page=>page.updates) ?? []
  return <section className="rounded-card border border-line bg-white p-4" aria-label="Booking updates">
    <h2>Booking updates</h2>
    {feed.isPending ? <p role="status">Loading updates…</p> :
    <>
      {!rows.length && <p>No booking updates yet.</p>}
      <ul>{rows.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2">
        <span>{labels[row.type]} · {fmtDateTime(row.createdAt)}</span>
        {row.read ? 'Read' : <Button disabled={pending} onClick={()=>void acknowledge(row.id)}>Mark read</Button>}
      </li>)}</ul>
      {feed.hasNextPage && <Button disabled={feed.isFetching || pending} onClick={()=>void feed.fetchNextPage()}>Older updates</Button>}
    </>}
  </section>
}
