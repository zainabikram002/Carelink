/** Private AI preview DTO; not a frozen contract or a PDF parser. Each bound and
 * its inclusivity must be explicitly supplied by the same structured result. */
export type Comparison = 'Below reference range' | 'Within reference range' | 'Above reference range' | 'Cannot determine' | 'Non-numeric result'
export interface LaboratoryExplanationRow {
  test: string
  value: string
  unit: string
  reference: string
  originalFlag: string
  comparison: Comparison
  needsConfirmation: boolean
  note: string
  educational?: { text: string; url: string }
}

export function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}
export function recorded(value: unknown): string | null {
  // Preserve source wording; never reinterpret or silently truncate clinical facts.
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 4000 ? value : null
}
function scalar(value: unknown): string | null {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : recorded(value)
}

function decimal(value: unknown) {
  const s = scalar(value)?.trim()
  if (!s || s.length > 64 || !/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null
  const [whole = '', fraction = ''] = s.replace(/^[+-]/, '').split('.')
  return { integer: BigInt((s.startsWith('-') ? '-' : '') + whole + fraction), scale: fraction.length }
}
function compare(a: NonNullable<ReturnType<typeof decimal>>, b: NonNullable<ReturnType<typeof decimal>>) {
  const scale = Math.max(a.scale, b.scale)
  const x = a.integer * 10n ** BigInt(scale - a.scale)
  const y = b.integer * 10n ** BigInt(scale - b.scale)
  return x < y ? -1 : x > y ? 1 : 0
}

const cbc = 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/'
const liver = 'https://medlineplus.gov/lab-tests/liver-function-tests/'
const terms: ReadonlyArray<{ names: string[]; text: string; url: string }> = [
  { names: ['cbc', 'complete blood count'], text: 'This test checks different types of cells in your blood.', url: cbc },
  { names: ['hemoglobin', 'haemoglobin', 'hb', 'hgb'], text: 'Hemoglobin helps carry oxygen around your body. This test checks how much is in your blood.', url: 'https://medlineplus.gov/lab-tests/hemoglobin-test/' },
  { names: ['wbc', 'white blood cell count', 'white blood cells'], text: 'White blood cells help your body fight infections. This test counts them.', url: cbc },
  { names: ['rbc', 'red blood cell count', 'red blood cells'], text: 'Red blood cells carry oxygen to your body. This test counts them.', url: cbc },
  { names: ['platelet count', 'platelets'], text: 'Platelets help your blood clot and stop bleeding. This test counts them.', url: cbc },
  { names: ['hematocrit', 'haematocrit', 'hct'], text: 'Shows how much of your blood is made up of red blood cells.', url: cbc },
  { names: ['mcv', 'mean corpuscular volume'], text: 'Checks the average size of your red blood cells.', url: cbc },
  { names: ['glucose', 'blood glucose', 'fasting blood glucose', 'blood sugar'], text: 'Checks the amount of sugar in your blood.', url: 'https://medlineplus.gov/lab-tests/blood-glucose-test/' },
  { names: ['vitamin d', '25-hydroxyvitamin d', '25(oh)d'], text: 'Checks the level of the reported form of vitamin D in your blood.', url: 'https://medlineplus.gov/lab-tests/vitamin-d-test/' },
  { names: ['vitamin b12', 'b12', 'cobalamin'], text: 'Checks the amount of vitamin B12 in your blood.', url: 'https://medlineplus.gov/lab-tests/vitamin-b-test/' },
  { names: ['lipid profile', 'lipid panel'], text: 'Checks cholesterol and other fats in your blood.', url: 'https://medlineplus.gov/lab-tests/cholesterol-levels/' },
  { names: ['total cholesterol', 'cholesterol', 'hdl', 'hdl cholesterol', 'ldl', 'ldl cholesterol', 'triglycerides'], text: 'Checks the amount of this type of fat in your blood.', url: 'https://medlineplus.gov/lab-tests/cholesterol-levels/' },
  { names: ['bun', 'blood urea nitrogen'], text: 'Checks a waste substance called urea nitrogen in your blood.', url: 'https://medlineplus.gov/lab-tests/bun-blood-urea-nitrogen/' },
  { names: ['creatinine', 'serum creatinine'], text: 'Checks the amount of a waste substance called creatinine in the sample.', url: 'https://medlineplus.gov/lab-tests/creatinine-test/' },
  { names: ['alt', 'alt (sgpt)', 'sgpt', 'alanine aminotransferase', 'ast', 'ast (sgot)', 'sgot', 'aspartate aminotransferase', 'alp', 'alkaline phosphatase', 'ggt'], text: 'Checks a substance measured as part of liver-related testing.', url: liver },
  { names: ['albumin'], text: 'Checks a protein called albumin that your liver makes.', url: liver },
  { names: ['bilirubin', 'total bilirubin'], text: 'Checks a substance your body makes when red blood cells break down.', url: liver },
]
function explainTerm(test: string) {
  const term = terms.find(item => item.names.includes(test.trim().toLowerCase()))
  return term ? { text: term.text, url: term.url } : undefined
}

function flagConflicts(flag: string | null, status: Comparison) {
  if (!flag || status === 'Cannot determine' || status === 'Non-numeric result') return false
  const key = flag.trim().toLowerCase()
  if (['h', 'high', 'hh', 'above', 'above reference range'].includes(key)) return status !== 'Above reference range'
  if (['l', 'low', 'll', 'below', 'below reference range'].includes(key)) return status !== 'Below reference range'
  if (['n', 'normal', 'within', 'within reference range'].includes(key)) return status !== 'Within reference range'
  if (['a', 'abnormal'].includes(key)) return status === 'Within reference range'
  // Unrecognized flags are retained; never reinterpret their meaning.
  return false
}

export function compareLaboratoryResult(input: unknown): LaboratoryExplanationRow | null {
  const value = object(input)
  const test = recorded(value?.testName)
  if (!value || !test) return null
  const result = scalar(value.result)
  const unit = recorded(value.unit)
  const flag = recorded(value.abnormalFlag)
  const range = object(value.referenceRange)
  const lower = scalar(range?.lower), upper = scalar(range?.upper), rangeUnit = recorded(range?.unit)
  const explicit = typeof range?.lowerInclusive === 'boolean' && typeof range?.upperInclusive === 'boolean'
  const reference = lower !== null && upper !== null
    ? `${explicit ? (range?.lowerInclusive ? '[' : '(') : ''}${lower}, ${upper}${explicit ? (range?.upperInclusive ? ']' : ')') : ''}${rangeUnit ? ` ${rangeUnit}` : ''}${explicit ? '' : ' (boundary rules unspecified)'}`
    : recorded(value.referenceRange) ?? 'Not supplied'
  const numeric = decimal(value.result), low = decimal(range?.lower), high = decimal(range?.upper)
  let comparison: Comparison = 'Cannot determine'
  let note = 'A compatible numeric result and an explicit, unambiguous reference interval are required.'
  const qualitative = typeof value.result === 'string' && (value.resultKind === 'qualitative' && result !== null || /^(?:positive|negative|detected|not detected|reactive|non-reactive|nonreactive|present|absent|indeterminate|equivocal)$/i.test(value.result.trim()))
  if (qualitative) {
    comparison = 'Non-numeric result'
    note = 'This is the laboratory’s reported wording, not a numeric range comparison.'
  } else if (numeric && low && high && unit && rangeUnit === unit && explicit &&
    (compare(low, high) < 0 || (compare(low, high) === 0 && range?.lowerInclusive === true && range?.upperInclusive === true))) {
    const atLower = compare(numeric, low), atUpper = compare(numeric, high)
    if (atLower < 0 || (atLower === 0 && range?.lowerInclusive === false)) comparison = 'Below reference range'
    else if (atUpper > 0 || (atUpper === 0 && range?.upperInclusive === false)) comparison = 'Above reference range'
    else comparison = 'Within reference range'
    note = `The recorded value is ${comparison === 'Within reference range' ? 'within' : comparison === 'Above reference range' ? 'above' : 'below'} the interval supplied for this result.`
  }
  const needsConfirmation = flagConflicts(flag, comparison)
  if (needsConfirmation) note += ' The original laboratory flag disagrees with this calculation; confirm the comparison with the laboratory or clinician.'
  return { test, value: result ?? 'Not supplied', unit: unit ?? 'Not supplied', reference, originalFlag: flag ?? 'Not supplied', comparison, needsConfirmation, note, educational: explainTerm(test) }
}

export function laboratoryRows(payload: Record<string, unknown>): { rows: LaboratoryExplanationRow[]; incomplete: boolean } {
  const values = payload.results
  if (!Array.isArray(values) || values.length === 0 || values.length > 100) return { rows: [], incomplete: true }
  const rows = values.flatMap(value => { const row = compareLaboratoryResult(value); return row ? [row] : [] })
  return { rows, incomplete: rows.length !== values.length }
}
