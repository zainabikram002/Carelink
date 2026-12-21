import { describe, expect, it } from 'vitest'
import { validateReportContent } from '../../supabase/functions/b-external-upload/file-validation'

const maxBytes = 10 * 1024 * 1024

describe('B external upload server validation', () => {
  it('accepts supported signatures at the 10 MB limit', () => {
    expect(validateReportContent('application/pdf', maxBytes, new Uint8Array([0x25,0x50,0x44,0x46,0x2d])))
      .toBeNull()
    expect(validateReportContent('image/jpeg', 3, new Uint8Array([0xff,0xd8,0xff]))).toBeNull()
    expect(validateReportContent('image/png', 8, new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))
      .toBeNull()
  })

  it('rejects empty, oversized, unsupported, and signature-mismatched files', () => {
    expect(validateReportContent('application/pdf', 0, new Uint8Array())).toContain('1 byte')
    expect(validateReportContent('application/pdf', maxBytes + 1, new Uint8Array([0x25,0x50,0x44,0x46,0x2d])))
      .toContain('10 MB')
    expect(validateReportContent('text/plain', 5, new Uint8Array([0x25,0x50,0x44,0x46,0x2d])))
      .toContain('Only PDF')
    expect(validateReportContent('image/png', 8, new Uint8Array([0,0,0,0,0,0,0,0])))
      .toContain('does not match')
  })
})
