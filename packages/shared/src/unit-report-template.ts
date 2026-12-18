/**
 * Default unit / department report template (0204, Dec 2026).
 *
 * Used for area-based events held at one location where departments/units
 * report instead of branches. Every field is optional; the form still records
 * attendance, blessings and newcomers.
 */
export const DEFAULT_UNIT_REPORT_FIELDS = [
  {
    key: 'what_we_did',
    label: 'What we did',
    type: 'textarea',
    required: false,
  },
  {
    key: 'what_worked',
    label: 'What worked well',
    type: 'textarea',
    required: false,
  },
  {
    key: 'what_to_improve',
    label: 'What should be improved',
    type: 'textarea',
    required: false,
  },
  {
    key: 'future_suggestions',
    label: 'Future suggestions',
    type: 'textarea',
    required: false,
  },
  {
    key: 'collections',
    label: 'Collections (amount and details)',
    type: 'textarea',
    required: false,
  },
] as const

export type DefaultUnitReportField = (typeof DEFAULT_UNIT_REPORT_FIELDS)[number]
