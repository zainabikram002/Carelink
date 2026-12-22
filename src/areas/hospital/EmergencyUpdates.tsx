import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import type { hospitalEmergencyUpdates } from '../../data'
import { Button } from '../../ui/components'
import { fmtDateTime } from '../../ui/format'

type Props = {
  userId: string
  hospitalId: string
  service: NonNullable<typeof hospitalEmergencyUpdates>
}

export function EmergencyUpdates(props: Props) {
  return <Scoped key={props.userId + ':' + props.hospitalId} {...props}/>
}

function Scoped(props: Props) {
  const [failed, setFailed] = useState(false)
  // Unmount the observer on denial, discard its pages and stop polling.
  if (failed) return <div role="alert">
    Emergency updates unavailable. Check your hospital access.{' '}
    <Button onClick={() => setFailed(false)}>Retry emergency updates</Button>
  </div>
  return <Feed {...props} deny={() => setFailed(true)}/>
}

function Feed({ userId, hospitalId, service, deny }: Props & { deny: () => void }) {
  const [pending, setPending] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const query = useInfiniteQuery({
    queryKey: ['hospital-emergency-updates', userId, hospitalId],
    gcTime: 0, retry: false, refetchInterval: pending ? false : 15000,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const page = await service.list({ userId, hospitalId }, pageParam)
      signal.throwIfAborted()
      if (page.hospitalId !== hospitalId || (page.hasMore && !page.updates.length) ||
          page.updates.some(row => row.id === pageParam)) throw Error('Invalid emergency page')
      return page
    },
    getNextPageParam: page => page.hasMore ? page.updates.at(-1)?.id : undefined,
  })
  useEffect(() => { if (query.isError) deny() }, [query.isError, deny])
  if (query.isError) return null

  async function acknowledge(id: string) {
    setPending(true)
    try {
      if (await service.markRead({ userId, hospitalId }, id) !== true) throw Error('Denied')
      if (mounted.current) await query.refetch({ throwOnError: true })
      if (mounted.current) setPending(false)
    } catch {
      if (mounted.current) deny()
    }
  }
  const rows = query.data?.pages.flatMap(page => page.updates) ?? []
  return <section aria-label="Emergency updates" className="rounded-card border border-line bg-white p-4">
    <h2 className="font-bold">Emergency updates</h2>
    {query.isPending ? <p role="status">Loading emergency updates...</p> :
      !rows.length ? <p>No emergency updates yet.</p> :
      <ul>{rows.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2">
        <span>Emergency access opened at <time dateTime={row.createdAt}>{fmtDateTime(row.createdAt)}</time></span>
        {row.read ? <span>Read</span> :
          <Button disabled={pending || query.isFetching} onClick={() => void acknowledge(row.id)}>Mark read</Button>}
      </li>)}</ul>}
    {query.hasNextPage && <Button disabled={pending || query.isFetching}
      onClick={() => void query.fetchNextPage()}>Older emergency updates</Button>}
  </section>
}
