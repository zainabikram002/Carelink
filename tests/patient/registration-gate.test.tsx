import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ isMock: vi.fn(), enroll: vi.fn(), register: vi.fn() }))
vi.mock('../../src/data', () => ({ continuePatientEnrollment: mocks.enroll }))
vi.mock('../../src/areas/patient/service', () => ({
  isPatientMockMode: mocks.isMock,
  patientService: { register: mocks.register },
}))
import { PatientRegistration } from '../../src/areas/patient/PatientRegistration'

describe('Patient public registration gate', () => {
  it('displays the exact approved policies without preselecting consent or collecting identity data while live enrollment is closed', () => {
    mocks.isMock.mockReturnValue(false)
    const markup = renderToStaticMarkup(<MemoryRouter><PatientRegistration /></MemoryRouter>)
    expect(markup).toContain('demo-terms-v2')
    expect(markup).toContain('demo-privacy-v3')
    expect(markup).toContain('demo-emergency-v1')
    expect(markup).toContain('Participation is voluntary.')
    expect(markup).toContain('CareLink privacy notice for adult testers')
    expect(markup).toContain('Emergency access is time limited and audited.')
    expect((markup.match(/type="checkbox"/g) ?? []).length).toBe(3)
    expect(markup).not.toMatch(/type="checkbox" checked/)
    expect(markup).not.toContain('CNIC number')
    expect(markup).not.toContain('type="password"')
    expect(markup).toContain('Patient enrollment unavailable')
    expect(markup).toContain('Controlled fictional enrollment is limited to the approved, confirmed Auth identity')
    expect(mocks.enroll).not.toHaveBeenCalled()
  })
  it('keeps the existing fictional registration form available', () => {
    mocks.isMock.mockReturnValue(true)
    const markup = renderToStaticMarkup(<MemoryRouter><PatientRegistration /></MemoryRouter>)
    expect(markup).toContain('Create mock patient profile')
    expect(markup).toContain('Mock registration')
  })
})
