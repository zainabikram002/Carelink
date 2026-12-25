import terms from '../../../docs/review/fictional-consent-v3/terms.txt?raw'
import privacy from '../../../docs/review/fictional-consent-v3/privacy.txt?raw'
import emergency from '../../../docs/review/fictional-consent-v3/emergency.txt?raw'

export const patientConsentVersions = {
  terms: 'demo-terms-v2',
  privacy: 'demo-privacy-v3',
  emergency: 'demo-emergency-v1',
} as const

export const patientConsentDocuments = [
  { type: 'terms', version: patientConsentVersions.terms, title: 'Terms v2', field: 'terms', text: terms },
  { type: 'privacy', version: patientConsentVersions.privacy, title: 'Privacy v3', field: 'privacy', text: privacy },
  { type: 'emergency', version: patientConsentVersions.emergency, title: 'Emergency v1', field: 'emergencyConsent', text: emergency },
] as const
