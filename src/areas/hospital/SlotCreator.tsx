import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ModuleC } from '../../contract/api'
import { pendingC } from '../../data/pending'
import { Button, Input } from '../../ui/components'

type Props = {
  doctorId: string
  hospitalId: string
  manage: ModuleC['booking']['manageHospitalSlots']
}

export function SlotCreator({ doctorId, hospitalId, manage }: Props) {
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      // datetime-local has no offset. Karachi observes UTC+05 throughout the year.
      const time = (key: string) => Date.parse(String(form.get(key)) + '+05:00')
      const start = time('start')
      const end = time('end')
      if (!(start > Date.now() && end > start)) {
        throw new Error('Choose a future start and a later end.')
      }
      await manage('create', {
        doctorId, locationId: hospitalId,
        startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(),
      })
    },
    onSuccess: () => client.invalidateQueries({queryKey:['admin']}),
  })
  if (manage === pendingC.booking.manageHospitalSlots) {
    return <p>Scheduling is unavailable until the booking service is connected.</p>
  }
  return <form className="flex flex-wrap items-end gap-3" onSubmit={event=>{
    event.preventDefault()
    const form = event.currentTarget
    save.mutate(new FormData(form), {onSuccess:()=>form.reset()})
  }}>
    <label>Start (Karachi)<Input type="datetime-local" name="start" required /></label>
    <label>End (Karachi)<Input type="datetime-local" name="end" required /></label>
    <Button type="submit" loading={save.isPending}>Create slot</Button>
    {save.error && <p role="alert">{save.error.message}</p>}
    {save.isSuccess && <p role="status">Slot created.</p>}
  </form>
}
