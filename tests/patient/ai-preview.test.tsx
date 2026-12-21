// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'
import { api, demo } from '../../src/data'
import { createFixtures } from '../../src/data/mock/fixtures'
import { patientService } from '../../src/areas/patient/service'
import { PatientExplainer } from '../../src/areas/patient/ai/PatientExplainer'

afterEach(async () => { cleanup(); await api.auth.signOut() })

it('opens all three explanations in accessible dialogs outside the record side panel', async () => {
  const user = userEvent.setup()
  const { email, password } = demo!.credentials('patient')
  await api.auth.signIn(email, password, 'patient')
  const ids = createFixtures().recordIds
  const report = await patientService.record(ids[2]!)
  const panel = render(<PatientExplainer key={report.id} record={report}/>)
  const trigger = screen.getByRole('button', { name: 'Understand this report' })
  const originalOverflow = document.body.style.overflow
  await user.click(trigger)
  const dialog = screen.getByRole('dialog', { name: 'Understand this report' })
  expect(dialog.parentElement?.parentElement).toBe(document.body)
  expect(panel.container.contains(dialog)).toBe(false)
  expect(dialog.id).toBe(trigger.getAttribute('aria-controls'))
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(document.body.style.overflow).toBe('hidden')
  const closeButton = within(dialog).getByRole('button', { name: 'Close explanation' })
  const returnButton = within(dialog).getByRole('button', { name: 'Return to original record & attachments' })
  expect(document.activeElement).toBe(closeButton)
  expect(await within(dialog).findByRole('heading', { name: 'Your report, in simple words' })).toBeTruthy()
  for (const label of ['Below the lab’s range', 'Within the lab’s range', 'Above the lab’s range']) {
    expect(within(dialog).getByText(label, { exact: true })).toBeTruthy()
  }
  expect(within(dialog).getByText(/Hemoglobin helps carry oxygen/)).toBeTruthy()
  expect(within(dialog).queryByRole('table')).toBeNull()
  for (const raw of ['11.8', '7.5', '410', '[12.0, 15.0] g/dL', 'g/dL', 'Low']) {
    expect(within(dialog).queryByText(raw, { exact: true })).toBeNull()
  }
  const original = within(dialog).getByRole('button', { name: /View original report values/ })
  expect(original.getAttribute('aria-expanded')).toBe('false')
  await user.click(original)
  expect(original.getAttribute('aria-expanded')).toBe('true')
  for (const raw of ['11.8', '7.5', '410', '[12.0, 15.0] g/dL', 'g/dL', 'Low']) {
    expect(within(dialog).getByText(raw, { exact: true })).toBeTruthy()
  }
  await user.click(original)
  expect(within(dialog).queryByText('11.8', { exact: true })).toBeNull()
  closeButton.focus()
  // The first and last controls stay inside the modal even when tabbing backwards/forwards.
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(returnButton)
  await user.tab()
  expect(document.activeElement).toBe(closeButton)
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  expect(document.body.style.overflow).toBe(originalOverflow)

  const missingReport = await patientService.record(ids[6]!)
  panel.rerender(<PatientExplainer key={missingReport.id} record={missingReport}/>)
  await user.click(screen.getByRole('button', { name: 'Understand this report' }))
  expect(await screen.findByText(/Not enough information to explain this report/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Return to original record & attachments' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  const consult = await patientService.record(ids[0]!)
  panel.rerender(<PatientExplainer key={consult.id} record={consult}/>)
  await user.click(screen.getByRole('button', { name: 'Understand my consultation' }))
  expect(screen.getByRole('dialog', { name: 'Understand my consultation' })).toBeTruthy()
  expect(await screen.findByText('Routine fictional follow-up.')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Why you visited' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Your doctor’s plan' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Your doctor’s recorded assessment' })).toBeNull()
  await user.click(screen.getByRole('button', { name: /View details not recorded/ }))
  expect(screen.getByText('Not specified in the consultation:')).toBeTruthy()
  expect(screen.getByText('Your doctor’s recorded assessment', { exact: true })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Close explanation' }))

  const rx = await patientService.record(ids[1]!)
  panel.rerender(<PatientExplainer key={rx.id} record={rx}/>)
  await user.click(screen.getByRole('button', { name: 'My medicine instructions' }))
  expect(screen.getByRole('dialog', { name: 'My medicine instructions' })).toBeTruthy()
  expect(await screen.findByText('Weekly', { exact: true })).toBeTruthy()
  for (const heading of ['How much', 'How often', 'When to take it']) expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
  expect(screen.getAllByText('Not recorded', { exact: true })).toHaveLength(2)
  expect(screen.getByText(/No times or doses have been inferred/)).toBeTruthy()
  panel.unmount()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.overflow).toBe(originalOverflow)
})
