const maxFileBytes = 10 * 1024 * 1024
const signatures: Record<string, number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
}

export function validateReportContent(mime: string, byteLength: number, prefix: Uint8Array): string | null {
  if (byteLength < 1 || byteLength > maxFileBytes) return 'File must be between 1 byte and 10 MB.'
  const signature = signatures[mime]
  if (!signature) return 'Only PDF, JPEG, or PNG files are accepted.'
  if (signature.some((value, index) => prefix[index] !== value)) {
    return 'File content does not match its declared type.'
  }
  return null
}
