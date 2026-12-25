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
  it('keeps the public account and identity forms hidden while the public gate is closed', () => {
    mocks.isMock.mockReturnValue(false)
    const markup = renderToStaticMarkup(<MemoryRouter><PatientRegistration /></MemoryRouter>)
    expect(markup).toContain('Public registration is currently unavailable')
    expect((markup.match(/type="checkbox"/g) ?? []).length).toBe(0)
    expect(markup).not.toContain('CNIC number')
    expect(markup).not.toContain('type="password"')
    expect(markup).toContain('Patient enrollment unavailable')
    expect(markup).not.toContain('Create your patient account')
    expect(mocks.enroll).not.toHaveBeenCalled()
  })
  it('keeps the existing fictional registration form available', () => {
    mocks.isMock.mockReturnValue(true)
    const markup = renderToStaticMarkup(<MemoryRouter><PatientRegistration /></MemoryRouter>)
    expect(markup).toContain('Create mock patient profile')
    expect(markup).toContain('Mock registration')
  })
})
