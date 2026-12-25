import type { Comparison, LaboratoryExplanationRow } from './lab'

export type ResultTone = 'lower' | 'within' | 'higher' | 'unknown' | 'written' | 'confirm'
export interface FriendlyComparison {
  label: string
  message: string
  tone: ResultTone
}

const comparisonText: Record<Comparison, FriendlyComparison> = {
  'Below reference range': { label: 'Below the lab’s range', message: 'Your result is lower than the range supplied by your laboratory. This result alone does not explain why.', tone: 'lower' },
  'Within reference range': { label: 'Within the lab’s range', message: 'Your result falls within the range supplied by your laboratory. This is one part of your health picture.', tone: 'within' },
  'Above reference range': { label: 'Above the lab’s range', message: 'Your result is higher than the range supplied by your laboratory. This result alone does not explain why.', tone: 'higher' },
  'Cannot determine': { label: 'Not enough information', message: 'The report does not contain clear, matching information to make a reliable comparison. Check the original result or ask your laboratory.', tone: 'unknown' },
  'Non-numeric result': { label: 'Written result', message: 'Your laboratory provided a written result rather than a number to compare. View the original result for its exact wording.', tone: 'written' },
}

/** Maps already-calculated comparisons to plain language. Never includes raw
 * values, ranges or arbitrary patient text, and never generates clinical advice. */
export function friendlyComparison(row: Pick<LaboratoryExplanationRow, 'comparison' | 'needsConfirmation'>): FriendlyComparison {
  const comparison = comparisonText[row.comparison]
  if (!row.needsConfirmation) return comparison
  return {
    label: 'Needs confirmation',
    tone: 'confirm',
    message: `The comparison is ${comparison.label.toLowerCase()}, but the laboratory’s original flag disagrees. Ask your laboratory or clinician to confirm the result.`,
  }
}
