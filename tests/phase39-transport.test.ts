import { expect, test, vi } from 'vitest'
import { supabaseA } from '../src/data/supabase/a'
import type { GetClient } from '../src/data/supabase/client'

test('only the Admin transport can dispatch the scoped hospital booking feed RPCs', async () => {
  const rpc = vi.fn().mockResolvedValue({data:null,error:null})
  const client = (() => ({rpc})) as unknown as GetClient
  const admin = supabaseA(client,'admin')
  const portal = supabaseA(client,'portal')
  await expect(portal.bookingRpc('c_list_hospital_booking_updates',{})).rejects.toMatchObject({code:'FORBIDDEN'})
  await expect(portal.bookingRpc('c_mark_hospital_booking_update_read',{})).rejects.toMatchObject({code:'FORBIDDEN'})
  expect(rpc).not.toHaveBeenCalled()
  await admin.bookingRpc('c_list_hospital_booking_updates',{p_before:null})
  await admin.bookingRpc('c_mark_hospital_booking_update_read',{p_id:'fixture'})
  expect(rpc.mock.calls).toEqual([
    ['c_list_hospital_booking_updates',{p_before:null}],
    ['c_mark_hospital_booking_update_read',{p_id:'fixture'}],
  ])
})
