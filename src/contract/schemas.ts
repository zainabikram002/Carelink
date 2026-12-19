import { z } from 'zod'
import { siteRoles, userRoles, type Site } from './enums'

export const uuid = z.uuid()
export const utcTimestamp = z.iso.datetime()
export const userRole = z.enum(userRoles)
export const signInSchema = (site: Site) => z.strictObject({
  email: z.email(),
  password: z.string().min(1),
  role: z.enum(siteRoles[site]),
})
export const newPassword = z.string().min(10)
export const workplace = z.strictObject({ type: z.enum(['hospital', 'clinic']), id: uuid })
export const emergencyDeclaration = z.strictObject({
  patientRef: z.string().trim().min(1),
  ctx: workplace,
  category: z.enum(['unconscious', 'critical_trauma', 'cannot_communicate', 'other']),
  reason: z.string().trim().min(20),
  acknowledged: z.literal(true),
})
export const visibilityChange = z.strictObject({
  id: uuid, visibility: z.enum(['shared', 'private']),
})
export const labDecision = z.strictObject({
  id: uuid, decision: z.enum(['accept', 'decline']), reason: z.string().trim().optional(),
})
export const booking = z.strictObject({
  slotId: uuid, patientId: uuid,
  visitType: z.string().trim().min(1), purpose: z.string().trim().min(1),
})
export const affiliationReview = z.strictObject({
  id: uuid,
  decision: z.enum(['approve', 'reject', 'request_info', 'suspend', 'end', 'reinstate']),
  note: z.string().trim(),
})
