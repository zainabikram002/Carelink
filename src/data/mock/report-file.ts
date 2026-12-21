import { ApiError } from '../../contract/errors'

const maxBytes = 10 * 1024 * 1024
const signatures: Record<string, number[]> = {
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],
  jpg: [0xff, 0xd8, 0xff],
  jpeg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
}

export async function validateReportFile(file: File): Promise<void> {
  if (file.size > maxBytes) throw new ApiError('FILE_TOO_LARGE')
  const ext = file.name.toLowerCase().split('.').at(-1) ?? ''
  const signature = signatures[ext]
  if (!signature) throw new ApiError('FILE_TYPE_NOT_ALLOWED')
  const bytes = new Uint8Array(await file.slice(0, signature.length).arrayBuffer())
  if (signature.some((value, i) => bytes[i] !== value)) throw new ApiError('FILE_TYPE_NOT_ALLOWED')
}
