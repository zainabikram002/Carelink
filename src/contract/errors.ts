export const errorMessages = {
  UNAUTHENTICATED: 'Sign in to continue.',
  FORBIDDEN: 'You do not have permission to open this page or perform this action.',
  NOT_VERIFIED: 'Verification is required before you can continue.',
  ACCOUNT_SUSPENDED: 'Your account is suspended. Contact CareLink support.',
  INVALID_TRANSITION: 'That change is unavailable in the current state.',
  DUPLICATE_ACTIVE_REQUEST: 'An active request already exists.',
  ACCESS_EXPIRED: 'Your access has expired. Request access again.',
  NO_ACTIVE_SESSION: 'Start an authorized session to continue.',
  IDENTITY_MISMATCH: 'The identity details did not match.',
  RATE_LIMITED: 'Too many attempts. Try again later.',
  SUBMISSION_ALREADY_DECIDED: 'This report has already been accepted or declined.',
  SUBMISSION_EXPIRED: 'The time to respond to this report has expired.',
  SLOT_TAKEN: 'That time was just booked. Pick another.',
  SAFETY_OVERRIDE_REQUIRED: 'Review the warning and enter a reason to override it.',
  FILE_TYPE_NOT_ALLOWED: 'Choose a PDF, JPG or PNG file.',
  FILE_TOO_LARGE: 'Choose a file of 10 MB or less.',
  VALIDATION_FAILED: 'Check the information you entered and try again.',
  REAUTH_REQUIRED: 'Confirm your identity to continue.',
} as const

export type ErrorCode = keyof typeof errorMessages

export class ApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(errorMessages[code])
  }
}
