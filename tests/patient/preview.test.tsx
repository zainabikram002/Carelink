import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PatientLabPreview } from '../../src/areas/patient/__preview/PreviewApp'

describe('Module B preview navigation', () => {
  it('exposes registration from the default patient preview', () => {
    const markup = renderToStaticMarkup(<PatientLabPreview />)

    expect(markup).toContain('href="/signup/patient"')
    expect(markup).toContain('Patient registration')
  })

  it('opens patient registration from its dedicated preview route', () => {
    const markup = renderToStaticMarkup(<PatientLabPreview initialPath="/signup/patient" />)

    expect(markup).toContain('Module B preview navigation')
    expect(markup).toContain('Patient registration')
    expect(markup).toContain('Create your patient account')
    expect(markup).toContain('Open the patient preview')
    expect(markup).not.toContain('Continue to patient sign in')
  })

  it('shows a not-found page for unknown preview URLs and offers an explicit exit', () => {
    const markup = renderToStaticMarkup(<PatientLabPreview initialPath="/bad-preview-path" />)

    expect(markup).toContain('Preview page not found')
    expect(markup).toContain('href="/app/patient"')
    expect(markup).toContain('href="/lab"')
    expect(markup).toContain('href="/signup/patient"')
    expect(markup).toContain('href="/"')
    expect(markup).toContain('Exit preview')
  })

  it('shows a patient-workspace not-found state without misrouting to incoming reports', () => {
    const markup = renderToStaticMarkup(<PatientLabPreview initialPath="/app/patient/unknown-page" />)

    expect(markup).toContain('Page not found')
    expect(markup).toContain('Return to patient overview')
    expect(markup).not.toContain('Incoming lab reports')
  })
})
