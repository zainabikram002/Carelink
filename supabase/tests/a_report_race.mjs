// Disposable database only. Supply three distinct connected pg clients and
// a committed, unconsumed doctor ticket from the synthetic appointment fixture.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkDoctorReportRace(owner, first, second, ticket) {
  const { rows: [grant] } = await owner.query(`
    select g.* from carelink_private.b_attachment_download_grants g
    where g.ticket=$1 and g.audience='doctor' and g.consumed_at is null
      and to_regprocedure('carelink_test.add_fictional_user(uuid,text)') is not null`, [ticket])
  assert.ok(grant, 'Expected a disposable doctor ticket')
  const count = async () => (await owner.query(`
    select count(*)::int as n from public.audit_logs
    where entity_id=$1 and actor_user_id=$2 and action='file.url_issued'`,
  [grant.attachment_id, grant.user_id])).rows[0].n
  const before = await count()

  async function compete(sql, claims) {
    const clients = [first, second]
    try {
      for (const client of clients) {
        await client.query("begin; set local statement_timeout='10s'")
        await client.query(claims.role === 'service_role'
          ? 'set local role service_role' : 'set local role authenticated')
        await client.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims)])
      }
      const { rows: [winner] } = await first.query(sql, [ticket])
      const waiting = second.query(sql, [ticket]).then(() => null, error => error)
      let blocked = false
      for (let i = 0; i < 100 && !blocked; i++) {
        const check = await owner.query('select $1=any(pg_blocking_pids($2)) as blocked',
          [first.processID, second.processID])
        blocked = check.rows[0].blocked
        if (!blocked) await delay(20)
      }
      await first.query('commit')
      const loser = await waiting
      assert.ok(blocked, 'Requests must overlap on the same ticket')
      assert.equal(loser?.code, '42501')
      assert.equal(loser.message, 'ATTACHMENT_UNAVAILABLE')
      assert.equal(winner.result.sessionId, grant.session_id)
      assert.equal(winner.result.workplaceId, grant.workplace_id)
    } finally {
      await Promise.all(clients.map(client => client.query('rollback')))
    }
  }

  await compete('select public.b_consume_attachment_download_ticket($1) as result',
    { role: 'service_role' })
  await compete('select public.b_confirm_my_attachment_download($1) as result',
    { role: 'authenticated', sub: grant.user_id, session_id: grant.login_id })
  assert.equal(await count(), before + 1)
}
