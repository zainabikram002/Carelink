import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../data'
import { hospitalSchedule } from '../../data/c-portal'
import type { Slot } from '../booking/contracts'
import { Button, Input, Modal, Select, StatCard, Textarea, useToast } from '../../ui/components'
import { fmtDateTime, fmtTime } from '../../ui/format'
import { useSession } from '../../auth/SessionProvider'

type Doctor = { id: string; name: string }
type Action =
  | { op: 'create'; doctorId: string }
  | { op: 'edit' | 'delete'; slot: Slot }
  | { op: 'cancel'; id: string }
const local = (iso: string) => new Date(Date.parse(iso) + 5 * 3600000).toISOString().slice(0, 16)
const titles = { create: 'Create slot', edit: 'Edit slot', delete: 'Delete slot', cancel: 'Cancel booking' }

export function Schedule({ doctors, summary = false }: { doctors: Doctor[]; summary?: boolean }) {
  const a = useSession().session?.active
  if (
    !a ||
    a.role !== 'hospital_admin' ||
    a.ctxType !== 'hospital' ||
    !a.ctxId ||
    a.accountStatus !== 'active'
  )
    return <p role="alert">An active hospital administrator account is required.</p>
  return (
    <Scoped key={a.userId + a.ctxId} user={a.userId} hospital={a.ctxId} doctors={doctors} summary={summary} />
  )
}

function Scoped({
  user,
  hospital,
  doctors,
  summary,
}: {
  user: string
  hospital: string
  doctors: Doctor[]
  summary: boolean
}) {
  const client = useQueryClient()
  const toast = useToast()
  const [action, setAction] = useState<Action>()
  const previous = useRef<string>()
  const scope = ['hospital-schedule', user, hospital]
  const query = useQuery({
    queryKey: [...scope, doctors.map((d) => d.id)],
    retry: false,
    refetchInterval: 15000,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    queryFn: async () => {
      const service = await hospitalSchedule()
      const bookings = await service.listAppointments()
      // A newly approved affiliation can precede C's provider directory.
      // Do not hide other doctors' bookings or treat authorization errors as empty.
      const unavailable = new Set<string>()
      const slots: Slot[] = []
      for (let start = 0; start < doctors.length; start += 4) {
        const rows = await Promise.all(
          doctors.slice(start, start + 4).map(async (doctor) => {
            try {
              return await service.listSlots(doctor.id)
            } catch (error) {
              if (!(error instanceof Error && 'code' in error && error.code === 'NOT_VERIFIED')) throw error
              unavailable.add(doctor.id)
              return []
            }
          }),
        )
        slots.push(...rows.flat())
      }
      // The adapter binds its own login. Also reject results for a replaced UI scope.
      const current = (await api.auth.getSession())?.active
      if (
        current?.role !== 'hospital_admin' ||
        current.accountStatus !== 'active' ||
        current.userId !== user ||
        current.ctxType !== 'hospital' ||
        current.ctxId !== hospital
      )
        throw new Error('Hospital changed')
      const occupied = new Set(bookings.filter((b) => b.status !== 'cancelled').map((b) => b.slotId))
      const open = slots.filter((s) => !occupied.has(s.id) && Date.parse(s.startsAt) > Date.now())
      const signature = JSON.stringify(bookings.map((b) => [b.id, b.status, b.slotId, b.startsAt]).sort())
      return { service, bookings, open, signature, unavailable }
    },
  })
  const data = query.isError ? undefined : query.data
  useEffect(() => {
    if (!data) return
    if (previous.current && previous.current !== data.signature) toast.show('Hospital bookings updated.')
    previous.current = data.signature
  }, [data, toast])
  const change = useMutation({
    retry: false,
    mutationFn: async ({ task, form }: { task: Action; form: FormData }) => {
      if (!data) throw new Error()
      const service = data.service
      if (task.op === 'cancel') {
        const reason = String(form.get('reason') ?? '').trim()
        if (!reason || reason.length > 1000) throw new Error()
        await service.cancel(task.id, reason)
        return
      }
      if (task.op === 'delete') {
        await service.manageSlot('delete', task.slot)
        return
      }
      const start = Date.parse(String(form.get('start')) + '+05:00')
      const end = Date.parse(String(form.get('end')) + '+05:00')
      const doctorId = task.op === 'edit' ? task.slot.doctorId : String(form.get('doctor'))
      if (
        !(start > Date.now() && end > start) ||
        data.unavailable.has(doctorId) ||
        !doctors.some((d) => d.id === doctorId)
      )
        throw new Error()
      await service.manageSlot(task.op, {
        id: task.op === 'create' ? crypto.randomUUID() : task.slot.id,
        doctorId,
        locationId: hospital,
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(end).toISOString(),
      })
    },
    onSuccess: () => {
      setAction(undefined)
      toast.show('Schedule updated.')
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: scope })
    },
  })
  if (query.isError)
    return (
      <div role="alert">
        Schedule unavailable. Check your hospital access.{' '}
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </div>
    )
  if (!data) return <p role="status">Loading hospital schedule…</p>
  const today = local(new Date().toISOString()).slice(0, 10)
  if (summary)
    return (
      <>
        <StatCard
          label="Today’s appointments"
          value={
            data.bookings.filter((b) => b.status !== 'cancelled' && local(b.startsAt).startsWith(today))
              .length
          }
        />
        <StatCard label="Open slots" value={data.open.length} />
      </>
    )
  const begin = (task: Action) => {
    change.reset()
    setAction(task)
  }
  const available = doctors.filter((d) => !data.unavailable.has(d.id))
  const name = (id: string) => doctors.find((d) => d.id === id)?.name ?? 'Hospital doctor'
  const time = (s: { startsAt: string; endsAt: string }) =>
    fmtDateTime(s.startsAt) +
    ' – ' +
    (local(s.endsAt).slice(0, 10) === local(s.startsAt).slice(0, 10)
      ? fmtTime(s.endsAt)
      : fmtDateTime(s.endsAt))
  const row = 'flex flex-wrap items-center justify-between gap-3 border-b border-line py-3 last:border-0'
  const slot = action && 'slot' in action ? action.slot : undefined
  const booking = action?.op === 'cancel' ? data.bookings.find((b) => b.id === action.id) : undefined
  const stale = slot
    ? !data.open.some((s) => s.id === slot.id && s.startsAt === slot.startsAt && s.endsAt === slot.endsAt)
    : action?.op === 'cancel' && booking?.status !== 'booked'
  return (
    <div className="grid min-w-0 gap-4">
      <p className="text-sm text-muted">Karachi time · Refreshes every 15 seconds</p>
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={!available.length}
          onClick={() => begin({ op: 'create', doctorId: available[0]!.id })}
        >
          Create slot
        </Button>
        <Button variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
          Refresh
        </Button>
      </div>
      <section className="rounded-card border border-line bg-white p-4">
        <h2 className="font-bold">Approved doctors and open slots</h2>
        {!doctors.length && <p>No verified affiliated doctors.</p>}
        {doctors.map((d) => (
          <div key={d.id} className="mt-4">
            <h3 className="font-semibold">{d.name}</h3>
            {data.unavailable.has(d.id) ? (
              <p>Awaiting scheduling verification.</p>
            ) : (
              !data.open.some((s) => s.doctorId === d.id) && <p>No open slots.</p>
            )}
            {data.open
              .filter((s) => s.doctorId === d.id)
              .map((s) => (
                <div className={row} key={s.id}>
                  <span>{time(s)}</span>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      aria-label={'Edit ' + d.name + ' ' + time(s)}
                      onClick={() => begin({ op: 'edit', slot: s })}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={'Delete ' + d.name + ' ' + time(s)}
                      onClick={() => begin({ op: 'delete', slot: s })}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
          </div>
        ))}
      </section>
      <section className="rounded-card border border-line bg-white p-4">
        <h2 className="font-bold">Bookings</h2>
        {!data.bookings.length && <p>No bookings at this hospital.</p>}
        {data.bookings.map((b) => (
          <div className={row} key={b.id}>
            <div>
              {name(b.doctorId)} · {time(b)}
              <p>Patient masked · {b.status.replace('_', ' ')}</p>
            </div>
            {b.status === 'booked' && (
              <Button variant="secondary" onClick={() => begin({ op: 'cancel', id: b.id })}>
                Cancel booking
              </Button>
            )}
          </div>
        ))}
      </section>
      <Modal
        open={!!action}
        title={action ? titles[action.op] : ''}
        onClose={() => {
          if (!change.isPending) setAction(undefined)
        }}
      >
        {action && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (!stale && !change.isPending)
                change.mutate({ task: action, form: new FormData(e.currentTarget) })
            }}
          >
            {booking && (
              <p>
                {name(booking.doctorId)} · {time(booking)} · Patient masked
              </p>
            )}
            {slot && (
              <p>
                {name(slot.doctorId)} · {time(slot)}
              </p>
            )}
            {action.op === 'create' && (
              <label>
                Doctor
                <Select name="doctor" required defaultValue={action.doctorId}>
                  {available.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            {(action.op === 'create' || action.op === 'edit') && (
              <>
                <label>
                  Starts (Karachi)
                  <Input
                    type="datetime-local"
                    name="start"
                    required
                    defaultValue={slot ? local(slot.startsAt) : ''}
                  />
                </label>
                <label>
                  Ends (Karachi)
                  <Input
                    type="datetime-local"
                    name="end"
                    required
                    defaultValue={slot ? local(slot.endsAt) : ''}
                  />
                </label>
              </>
            )}
            {action.op === 'cancel' && (
              <label>
                Cancellation reason (required)
                <Textarea name="reason" required maxLength={1000} />
              </label>
            )}
            {action.op === 'delete' && <p>Remove this open slot?</p>}
            {stale ? (
              <p role="alert">This schedule changed. Close and select again.</p>
            ) : (
              change.isError && (
                <p role="alert">
                  {action.op === 'cancel'
                    ? 'Enter a reason and check the booking is still active.'
                    : 'Check access and choose a future, non-overlapping time with a later end.'}
                </p>
              )
            )}
            <Button type="submit" disabled={!!stale} loading={change.isPending}>
              Confirm {titles[action.op].toLowerCase()}
            </Button>
          </form>
        )}
      </Modal>
    </div>
  )
}
