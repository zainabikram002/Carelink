export type AcceptanceReservation = {
  alreadyAccepted: boolean
  token?: string
  patientId?: string
  path?: string
  sourceBucket?: string
  mimeType?: string
  fileBytes?: number
  sha256?: string
}

export type StorageDecisionPorts = {
  begin: () => Promise<AcceptanceReservation>
  download: (bucket: string, path: string) => Promise<Uint8Array>
  upload: (bucket: string, path: string, bytes: Uint8Array, mimeType: string) => Promise<'uploaded' | 'already_exists'>
  readExisting: (bucket: string, path: string) => Promise<Uint8Array>
  remove: (bucket: string, path: string) => Promise<void>
  finalize: (token: string) => Promise<unknown>
  abort: (token: string) => Promise<void>
  markSourceCleaned: () => Promise<void>
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const stableBuffer = Uint8Array.from(bytes).buffer
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', stableBuffer)))
}

export async function acceptWithStorage(ports: StorageDecisionPorts): Promise<{ result: unknown; cleanupPending: boolean }> {
  const reservation = await ports.begin()
  if (reservation.alreadyAccepted) return { result: { status: 'accepted' }, cleanupPending: false }
  const { token, path, sourceBucket, mimeType, sha256: expectedHash } = reservation
  if (!token || !path || !sourceBucket || !mimeType || !expectedHash) {
    throw new Error('INVALID_ACCEPTANCE_RESERVATION')
  }

  let destinationTouched = false
  try {
    const source = await ports.download(sourceBucket, path)
    if (await sha256(source) !== expectedHash) throw new Error('SOURCE_FILE_INTEGRITY_FAILED')
    destinationTouched = true
    const stored = await ports.upload('medical-files', path, source, mimeType)
    if (stored === 'already_exists') {
      const existing = await ports.readExisting('medical-files', path)
      if (await sha256(existing) !== expectedHash) throw new Error('DESTINATION_FILE_CONFLICT')
    }

  } catch (error) {
    if (destinationTouched) {
      try {
        await ports.remove('medical-files', path)
        await ports.abort(token)
      } catch {
        // Keep the reservation locked; the scheduler will remove this copy.
      }
    } else {
      await ports.abort(token).catch(() => undefined)
    }
    throw error
  }

  // If this RPC has an ambiguous network failure, leave the reservation in
  // `moving`; the scheduled reaper removes the destination and releases it.
  // Never remove either copy when the transaction outcome is unknown.
  const result = await ports.finalize(token)
  let cleanupPending = false
  try {
    await ports.remove(sourceBucket, path)
    await ports.markSourceCleaned()
  } catch {
    cleanupPending = true
  }
  return { result, cleanupPending }
}
