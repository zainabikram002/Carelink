/** B's current live RPC can only check DOB; last-four checks need a trusted verifier. */
export const liveLabLastFourUnavailableMessage =
  'Live lab verification currently supports date of birth only. Last-four verification needs the approved trusted identity service.'

export function isLastFourIdentityInput(value: string): boolean {
  return /^\d{4}$/.test(value.trim())
}

export function assertSupportedLiveLabConfirmation(value: string): void {
  if (isLastFourIdentityInput(value)) throw new Error(liveLabLastFourUnavailableMessage)
}
