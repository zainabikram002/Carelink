export type DoctorUrlLifetime = { ttlSeconds: number; authorizedUntil: number }

export function doctorUrlLifetime(expiresAt: string, now = Date.now()): DoctorUrlLifetime | undefined {
  const authorizedUntil = Date.parse(expiresAt)
  if (!Number.isFinite(authorizedUntil)) return undefined
  // Leave one second for the Edge/Storage request boundary so a slow signing
  // call cannot make the actual URL outlive the appointment grant.
  const ttlSeconds = Math.min(60, Math.floor((authorizedUntil - now - 1000) / 1000))
  if (ttlSeconds < 1) return undefined
  return { ttlSeconds, authorizedUntil }
}

export function hasDoctorUrlBudget(lifetime: DoctorUrlLifetime, now = Date.now()): boolean {
  return Number.isFinite(lifetime.authorizedUntil) && lifetime.ttlSeconds >= 1 &&
    lifetime.ttlSeconds <= 60 && now + lifetime.ttlSeconds * 1000 <= lifetime.authorizedUntil
}
