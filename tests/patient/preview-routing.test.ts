import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PatientLabPreview } from '../../src/areas/patient/__preview/PreviewApp'

describe('Module B preview routing', () => {
  it('shows not-found navigation and an explicit return to the portal home', () => {
    const markup = renderToStaticMarkup(createElement(PatientLabPreview, { initialPath: '/unavailable' }))

    expect(markup).toContain('Preview page not found')
    expect(markup).toContain('href="/app/patient"')
    expect(markup).toContain('href="/lab"')
    expect(markup).toContain('href="/signup/patient"')
    expect(markup).toContain('href="/"')
    expect(markup).toContain('Exit preview')
  })

  it('does not route unknown patient paths to incoming reports', () => {
    const markup = renderToStaticMarkup(createElement(PatientLabPreview, { initialPath: '/app/patient/unknown-page' }))

    expect(markup).toContain('Page not found')
    expect(markup).toContain('Return to patient overview')
    expect(markup).not.toContain('Incoming lab reports')
  })

  it('shows a not-found page for unknown laboratory workspace paths', () => {
    const markup = renderToStaticMarkup(createElement(PatientLabPreview, { initialPath: '/lab/unknown-page' }))

    expect(markup).toContain('Laboratory page not found')
    expect(markup).toContain('Return to laboratory overview')
  })
})
