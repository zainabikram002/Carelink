// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { api, demo } from '../../src/data'
import { createFixtures } from '../../src/data/mock/fixtures'
import { patientService } from '../../src/areas/patient/service'
import { PatientExplainer } from '../../src/areas/patient/ai/PatientExplainer'
import { PatientLabPreview } from '../../src/areas/patient/__preview/PreviewApp'

afterEach(async () => { cleanup(); await api.auth.signOut() })

it('opens record actions in a centered dialog and explains one selected test at a time', async () => {
  const user = userEvent.setup()
  const { email, password } = demo!.credentials('patient')
  await api.auth.signIn(email, password, 'patient')
  const ids = createFixtures().recordIds
  const report = await patientService.record(ids[2]!)
  const viewOriginal = vi.fn()
  const panel = render(<PatientExplainer key={report.id} record={report} onViewOriginalRecord={viewOriginal}/>)
  const trigger = screen.getByRole('button', { name: 'Understand this report', description: 'Complete blood count' })
  const originalOverflow = document.body.style.overflow
  await user.click(trigger)
  const dialog = screen.getByRole('dialog', { name: 'Understand this report' })
  expect(dialog.parentElement?.parentElement).toBe(document.body)
  expect(panel.container.contains(dialog)).toBe(false)
  expect(dialog.id).toBe(trigger.getAttribute('aria-controls'))
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(document.body.style.overflow).toBe('hidden')
  const closeButton = within(dialog).getByRole('button', { name: 'Close explanation' })
  const returnButton = within(dialog).getByRole('button', { name: 'View original record & attachments' })
  expect(document.activeElement).toBe(closeButton)
  expect(dialog.classList.contains('ai-dialog')).toBe(true)
  expect(await within(dialog).findByRole('heading', { name: 'What would you like to understand?' })).toBeTruthy()
  for (const test of ['Hemoglobin', 'White blood cell count (WBC)', 'Platelets']) {
    expect(within(dialog).getByRole('button', { name: test })).toBeTruthy()
  }
  expect(within(dialog).queryByText(/Hemoglobin helps carry oxygen/)).toBeNull()
  expect(within(dialog).queryByText('Below the lab’s range', { exact: true })).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Hemoglobin' }))
  expect(within(dialog).getByText('Below the lab’s range', { exact: true })).toBeTruthy()
  expect(within(dialog).getByText(/Hemoglobin helps carry oxygen/)).toBeTruthy()
  expect(within(dialog).queryByText(/White blood cells help/)).toBeNull()
  expect(within(dialog).queryByText(/Platelets help/)).toBeNull()
  for (const raw of ['11.8', '7.5', '410', '[12.0, 15.0] g/dL', 'g/dL', 'Low']) {
    expect(within(dialog).queryByText(raw, { exact: true })).toBeNull()
  }
  const original = within(dialog).getByRole('button', { name: /View original report values/ })
  expect(original.getAttribute('aria-expanded')).toBe('false')
  await user.click(original)
  expect(original.getAttribute('aria-expanded')).toBe('true')
  for (const raw of ['11.8', '[12.0, 15.0] g/dL', 'g/dL', 'Low']) {
    expect(within(dialog).getByText(raw, { exact: true })).toBeTruthy()
  }
  for (const raw of ['7.5', '410']) expect(within(dialog).queryByText(raw, { exact: true })).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Choose another test' }))
  await user.click(within(dialog).getByRole('button', { name: 'White blood cell count (WBC)' }))
  expect(within(dialog).getByText(/White blood cells help/)).toBeTruthy()
  expect(within(dialog).getByText('Within the lab’s range', { exact: true })).toBeTruthy()
  expect(within(dialog).queryByText(/Hemoglobin helps carry oxygen/)).toBeNull()
  expect(within(dialog).queryByText('11.8', { exact: true })).toBeNull()
  expect(within(dialog).queryByText('7.5', { exact: true })).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Choose another test' }))
  await user.click(within(dialog).getByRole('button', { name: 'Platelets' }))
  expect(within(dialog).getByText(/Platelets help/)).toBeTruthy()
  expect(within(dialog).getByText('Above the lab’s range', { exact: true })).toBeTruthy()
  expect(within(dialog).queryByText('410', { exact: true })).toBeNull()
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
  panel.rerender(<PatientExplainer key={missingReport.id} record={missingReport} onViewOriginalRecord={viewOriginal}/>)
  await user.click(screen.getByRole('button', { name: 'Understand this report', description: 'Lipid profile' }))
  expect(await screen.findByText(/Not enough information to explain this report/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'View original record & attachments' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  expect(viewOriginal).toHaveBeenCalledTimes(1)

  const consult = await patientService.record(ids[0]!)
  panel.rerender(<PatientExplainer key={consult.id} record={consult} onViewOriginalRecord={viewOriginal}/>)
  await user.click(screen.getByRole('button', { name: 'Understand my consultation', description: 'Annual follow-up' }))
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
  panel.rerender(<PatientExplainer key={rx.id} record={rx} onViewOriginalRecord={viewOriginal}/>)
  await user.click(screen.getByRole('button', { name: 'My medicine instructions', description: 'Vitamin D supplement' }))
  expect(screen.getByRole('dialog', { name: 'My medicine instructions' })).toBeTruthy()
  expect(await screen.findByText('Weekly', { exact: true })).toBeTruthy()
  for (const heading of ['How much', 'How often', 'When to take it']) expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
  expect(screen.getAllByText('Not recorded', { exact: true })).toHaveLength(2)
  expect(screen.getByText(/No times or doses have been inferred/)).toBeTruthy()
  panel.unmount()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.overflow).toBe(originalOverflow)
})

it('shows explanation actions next to the original records, but not in the privacy timeline', async () => {
  const user = userEvent.setup()
  const { email, password } = demo!.credentials('patient')
  await api.auth.signIn(email, password, 'patient')
  render(<PatientLabPreview initialPath="/app/patient/records"/>)
  const report = await screen.findByRole('button', { name: 'Understand this report', description: 'Complete blood count' })
  const recordButton = screen.getByRole('button', { name: /^Complete blood count/ })
  expect(report.parentElement).toBe(recordButton.parentElement)
  expect(screen.queryByRole('heading', { name: 'Attached reports' })).toBeNull()
  await user.click(report)
  expect(await screen.findByRole('heading', { name: 'What would you like to understand?' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Attached reports' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'View original record & attachments' }))
  expect(await screen.findByRole('heading', { name: 'Attached reports' })).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getAllByRole('button', { name: 'Understand this report', description: 'Complete blood count' })).toHaveLength(1)
  await user.click(screen.getByRole('link', { name: 'Privacy and sharing' }))
  expect(await screen.findByRole('heading', { name: 'Privacy and sharing' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Understand this report' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Understand my consultation' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'My medicine instructions' })).toBeNull()
})
