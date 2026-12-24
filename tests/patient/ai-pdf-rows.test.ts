import { describe, expect, it, vi } from 'vitest'
import { draftPdfLabRows, emptyPdfLabDraft, validPdfLabDrafts } from '../../src/areas/patient/ai/pdf-lab-rows'
import { authorizedPdfUrl, downloadAuthorizedPdf } from '../../src/areas/patient/ai/pdf-lab-attachment'
import { laboratoryRows } from '../../src/areas/patient/ai/lab'

describe('reviewed PDF source', () => {
  it('extracts candidate rows without fabricating values or including identifying metadata', () => {
    const text = 'Patient 22\nDate 2026-12-24\nTest name Result Unit Range Flag\nHemoglobin 11.8 g/dL 12.0 - 15.0 Low\nALT (SGPT) | 24 | U/L | 7–56 | Normal\nAST 21 5-40 U/L\nUnrelated text'
    expect(draftPdfLabRows(text)).toEqual([
      { testName: 'Hemoglobin', result: '11.8', unit: 'g/dL', referenceRange: '12.0 - 15.0', abnormalFlag: 'Low' },
      { testName: 'ALT (SGPT)', result: '24', unit: 'U/L', referenceRange: '7–56', abnormalFlag: 'Normal' },
      { testName: 'AST', result: '21', unit: 'U/L', referenceRange: '5-40', abnormalFlag: '' },
    ])
    const result = laboratoryRows({ results: draftPdfLabRows(text) })
    expect(result.rows[0]).toMatchObject({ comparison: 'Cannot determine', reference: '12.0 - 15.0', originalFlag: 'Low' })
    expect(result.rows[2]?.originalFlag).toBe('Not supplied')
  })
  it('rejects missing required fields and overlong input', () => {
    expect(validPdfLabDrafts([emptyPdfLabDraft()])).toBe(false)
    expect(validPdfLabDrafts([])).toBe(false)
    expect(draftPdfLabRows('x'.repeat(60_001))).toEqual([])
  })
  it('only retrieves signed downloads from the configured Storage origin and bounds the bytes', async () => {
    const origin = 'https://project.supabase.co'
    const url = `${origin}/storage/v1/object/sign/private/file.pdf?token=fictional`
    const example = new TextEncoder().encode('%PDF-fictional')
    expect(() => authorizedPdfUrl('https://other.example/storage/v1/object/sign/private/file.pdf?token=x', origin)).toThrow()
    expect(() => authorizedPdfUrl(`${origin}/other?token=x`, origin)).toThrow()
    expect(() => authorizedPdfUrl(`${origin}/storage/v1/object/sign/private/file.pdf`, origin)).toThrow()
    const request = vi.fn(async () => new Response(example))
    const file = await downloadAuthorizedPdf(url, example.length, origin, request)
    expect(file.size).toBe(example.length)
    expect(request).toHaveBeenCalledWith(url, expect.objectContaining({ credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' }))
    await expect(downloadAuthorizedPdf(url, example.length - 1, origin, request)).rejects.toThrow()
    await expect(downloadAuthorizedPdf(url, example.length + 1, origin, request)).rejects.toThrow()
  })
})
