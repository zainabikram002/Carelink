// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { api, demo } from '../../src/data'
import { patientService } from '../../src/areas/patient/service'
import { createFixtures } from '../../src/data/mock/fixtures'
import { PatientExplainer } from '../../src/areas/patient/ai/PatientExplainer'
import { explainReviewedLabPdf } from '../../src/areas/patient/ai/reader'
vi.mock('../../src/areas/patient/ai/pdf-lab-text', () => ({ readPdfLabText: async () => 'Hemoglobin 11.8 g/dL 12.0 - 15.0 Low' }))
afterEach(async () => { cleanup(); await api.auth.signOut() })

it('requires reviewed PDF entries, displays the source flag and does not mutate the record', async () => {
  const user = userEvent.setup()
  const { email, password } = demo!.credentials('patient')
  await api.auth.signIn(email, password, 'patient')
  const id = createFixtures().recordIds[6]!
  const record = await patientService.record(id)
  render(<PatientExplainer record={record} onViewOriginalRecord={() => undefined}/>)
  await user.click(screen.getByRole('button', { name: 'Understand this report' }))
  const fileField = await screen.findByLabelText('Choose downloaded PDF')
  await user.upload(fileField, new File(['%PDF-test'], 'report.pdf', { type: 'application/pdf' }))
  const confirm = await screen.findByRole('checkbox', { name: /I checked these results/ })
  const explain = screen.getByRole('button', { name: 'Explain confirmed results' }) as HTMLButtonElement
  expect(explain.disabled).toBe(true)
  expect((screen.getByLabelText('Test name') as HTMLInputElement).value).toBe('Hemoglobin')
  await user.click(confirm)
  expect(explain.disabled).toBe(false)
  await user.type(screen.getByLabelText('Result'), '0')
  expect(explain.disabled).toBe(true)
  await user.click(confirm)
  await user.click(explain)
  await user.click(await screen.findByRole('button', { name: 'Hemoglobin' }))
  expect(screen.getByText(/Flag copied from the reviewed report: Low/)).toBeTruthy()
  expect(screen.getByText(/Patient-confirmed PDF transcription/)).toBeTruthy()
  expect(await patientService.record(id)).toEqual(record)
})

it('does not permit reviewed content without an authenticated patient', async () => {
  await expect(explainReviewedLabPdf(createFixtures().recordIds[6]!, [{ testName: 'Hemoglobin', result: '12', unit: '', referenceRange: '', abnormalFlag: '' }])).rejects.toThrow()
})
