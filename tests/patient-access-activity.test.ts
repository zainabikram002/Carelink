import { expect, test, vi } from 'vitest'
import { readPatientAccessActivity } from '../src/data/supabase/a-patient-activity'
import type { GetClient } from '../src/data/supabase/client'

const row = {
  id: '11111111-1111-4111-8111-111111111111',
  doctor: 'Fictional doctor', organization: 'Fictional hospital', type: 'appointment',
  startedAt: '2026-12-22T09:00:00+00:00', endedAt: '2026-12-22T09:03:00+00:00',
  openedCount: 2,
}
function fixture(data: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data, error })
  return { rpc, read: readPatientAccessActivity(() => ({ rpc }) as unknown as ReturnType<GetClient>) }
}
test('reads exact scoped metadata without caller-selected identity or grant arguments', async () => {
  const { rpc, read } = fixture([row])
  expect(await read()).toEqual([row])
  expect(rpc).toHaveBeenCalledExactlyOnceWith('a_get_my_access_activity')
})
test('accepts genuinely empty activity and an open session', async () => {
  expect(await fixture([]).read()).toEqual([])
  expect(await fixture([{ ...row, endedAt: null }]).read()).toEqual([{ ...row, endedAt: null }])
})
test.each([
  null, {}, [{ ...row, openedCount: -1 }], [{ ...row, openedCount: '2' }],
  [{ ...row, type: 'unknown' }], [{ ...row, endedAt: 'invalid' }],
  [{ ...row, endedAt: '2026-12-21T09:00:00Z' }],
  [{ ...row, recordId: 'private' }], [row, row],
].map(value => ({ value })))('malformed or unexpected projection fails closed ($value)', async ({ value }) => {
  await expect(fixture(value).read()).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
test('denial and database errors never return cached or synthetic activity', async () => {
  await expect(fixture([row], { message: 'UNAUTHENTICATED' }).read()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  await expect(fixture([row], { message: 'internal SQL debug details' }).read()).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
