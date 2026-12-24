import { test, expect } from '@playwright/test'
import reviewedPolicies from '../../docs/review/fictional-consent-v3/patient-publication.json' with { type: 'json' }

test('main admin verification, organization provisioning and account confirmation use scoped RPCs', async ({
  page,
  context,
}) => {
  const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const session = {
    user: { id: id(1), email: 'admin@carelink.invalid' },
    access_token: 'local-only',
    refresh_token: 'local-only',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }
  const origin = 'http://127.0.0.1:5184'
  await page.addInitScript(
    (value) => localStorage.setItem('carelink-admin-auth', JSON.stringify(value)),
    session,
  )
  const calls: string[] = []
  let policiesAvailable = false
  let reviewed = false
  let confirmed = false
  let status = 'active'
  let failed = true
  await context.route('http://127.0.0.1:54321/**', async (route) => {
    const req = route.request()
    const name = req.url().split('/').pop()!
    const body = req.postDataJSON()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    let json: unknown = {}
    if (name === 'a_session_state') {
      json = {
        active: { userId: id(1), role: 'main_admin', accountStatus: 'active' },
        roles: ['main_admin'],
        expiresAt: new Date(Date.now() + 900000).toISOString(),
      }
    } else if (name === 'a_admin_get_operation_policies') {
      json = policiesAvailable
        ? reviewedPolicies.map(({ policyType, version, contentSha256 }) => ({
            policyType, version, contentSha256, createdAt: '2026-12-01T00:00:00Z',
          }))
        : {}
    } else if (name === 'd_dashboard') {
      json =
        body.section !== 'queue'
          ? {}
          : reviewed
            ? []
            : [
                {
                  id: id(2),
                  kind: 'laboratory',
                  name: 'Demo Lab',
                  createdAt: '2026-12-01T00:00:00Z',
                  status: 'pending',
                },
              ]
    } else if (name === 'd_directory') {
      if (failed) {
        failed = false
        return route.fulfill({ status: 403, json: { message: 'FORBIDDEN' }, headers })
      }
      json =
        body.section === 'people'
          ? [{ id: id(3), name: 'Demo user', status }]
          : [{ id: id(4), name: 'Demo Lab', status: 'active', verification: 'approved' }]
    } else {
      calls.push(name)
      if (name === 'review_verification') {
        expect(body).toEqual({ kind: 'laboratory', id: id(2), decision: 'approve', note: '' })
        reviewed = true
      } else if (name === 'provision_org_user') {
        expect(body).toEqual({ org_id: id(4), org_type: 'laboratory', email: 'staff@carelink.invalid' })
      } else if (name === 'a-login-guard') {
        expect(body.confirmSuspension).toBe(id(3))
        json = { confirmed }
      } else if (name === 'set_account_status') {
        expect(body).toEqual({
          user_id: id(3),
          status: status === 'active' ? 'suspended' : 'active',
          reason: 'Demo review',
        })
        status = body.status
      } else return route.abort()
    }
    await route.fulfill({ json, headers })
  })
  await page.goto(origin + '/admin')
  const pending = page.getByRole('region', {name:'Pending verifications'})
  await pending.getByRole('link', {name:/Laboratories\s*1/}).click()
  await expect(page).toHaveURL(origin + '/admin/verification?kind=laboratory')
  await page.getByRole('button', { name: 'approve', exact: true }).click()
  await expect(page.getByText('Queue is empty.')).toBeVisible()
  await expect(page.getByText('Review saved.')).toBeVisible()
  await page.getByRole('link', { name: 'Laboratories' }).click()
  await expect(page.getByRole('alert')).toContainText('Directory access denied')
  await page.getByRole('button', { name: 'Retry' }).click()
  await page.getByRole('combobox', {name:'Verification', exact:true}).selectOption('approved')
  await expect(page.getByText(/Organization suspension and reactivation are unavailable/)).toBeVisible()
  await expect(page.getByRole('button',{name:/Suspend|Reactivate/})).toHaveCount(0)
  await page.getByLabel('Existing staff email').fill('staff@carelink.invalid')
  await page.getByRole('button', { name: 'Assign staff' }).click()
  await expect(page.getByText('Staff assignment saved.')).toBeVisible()
  await page.getByRole('link', { name: 'People and access' }).click()
  await page.getByLabel('Reason').fill('Demo review')
  const password = page.getByLabel('Confirm your password')
  await password.fill('simulated')
  await page.getByRole('button', { name: 'Suspend' }).click()
  await expect(page.getByRole('alert')).toContainText('could not be saved')
  expect(status).toBe('active')
  await expect(password).toHaveValue('')
  confirmed = true
  await password.fill('simulated')
  await page.getByRole('button', { name: 'Suspend' }).click()
  await expect(page.getByRole('button', { name: 'Reactivate' })).toBeVisible()
  await page.getByLabel('Reason').fill('Demo review')
  await page.getByRole('button', { name: 'Reactivate' }).click()
  await expect(page.getByRole('button', { name: 'Suspend' })).toBeVisible()
  await page.getByRole('link', { name: 'Policies' }).click()
  await expect(page.getByRole('alert')).toContainText('Settings unavailable.')
  await expect(page.locator('main form')).toHaveCount(0)
  policiesAvailable = true
  await page.getByRole('button', { name: 'Retry' }).click()
  for (const { policyType, version } of reviewedPolicies) {
    await expect(page.getByRole('heading', { name: policyType + ' · ' + version })).toBeVisible()
  }
  await expect(page.getByText('All three reviewed versions match.')).toBeVisible()
  await expect(page.getByText('2 hours maximum')).toBeVisible()
  await expect(page.getByText('10 MB per file')).toBeVisible()
  await expect(page.getByRole('spinbutton')).toHaveCount(0)
  await expect(page.locator('main form')).toHaveCount(0)
  expect(calls).toEqual([
    'review_verification',
    'provision_org_user',
    'a-login-guard',
    'a-login-guard',
    'set_account_status',
    'set_account_status',
  ])
})
