import type { HealthProfile } from '../../contract/types'
import type { PatientProfile } from '../../contract/types'

export type PatientProfileUpdate = Partial<Omit<PatientProfile, 'id' | 'carelinkId'>>

export function patientProfileUpdateFields(current: PatientProfile, original: PatientProfile): PatientProfileUpdate {
  const fields: PatientProfileUpdate = {
    fullName: current.fullName,
    phone: current.phone,
    address: current.address,
  }
  if (current.email !== original.email) fields.email = current.email
  return fields
}

export function localDateInputValue(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function validateHealthProfile(profile: HealthProfile): string[] {
  const errors: string[] = []
  profile.allergies.forEach((item, index) => {
    if (!item.name.trim()) errors.push(`Allergy ${index + 1}: enter an allergen or remove the blank entry.`)
    if (!item.reaction.trim()) errors.push(`Allergy ${index + 1}: enter the reaction or remove the blank entry.`)
  })
  profile.medications.forEach((item, index) => {
    if (item.source === 'patient' && !item.name.trim()) errors.push(`Medication ${index + 1}: enter a medication name or remove the blank entry.`)
  })
  profile.chronicConditions.forEach((item, index) => {
    if (!item.trim()) errors.push(`Chronic condition ${index + 1}: enter a condition or remove the blank entry.`)
  })
  profile.devices.forEach((item, index) => {
    if (!item.trim()) errors.push(`Implant or device ${index + 1}: enter a name or remove the blank entry.`)
  })
  if (!profile.emergencyContact.name.trim()) errors.push('Emergency contact: enter a name.')
  if (!profile.emergencyContact.relation.trim()) errors.push('Emergency contact: enter a relationship.')
  if (!profile.emergencyContact.phone.trim()) errors.push('Emergency contact: enter a phone number.')
  return errors
}

export function validateReportDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Enter a valid test date.'
  const parsed = new Date(`${value}T00:00:00`)
  if (Number.isNaN(parsed.getTime()) || localDateInputValue(parsed) !== value) return 'Enter a valid test date.'
  return null
}

export function validateDateOfBirth(value: string, today = localDateInputValue()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Enter a valid date of birth.'
  const parsed = new Date(`${value}T00:00:00`)
  if (Number.isNaN(parsed.getTime()) || localDateInputValue(parsed) !== value) return 'Enter a valid date of birth.'
  if (value > today) return 'Date of birth cannot be in the future.'
  return null
}
