import { z } from 'zod'
import { uuidSchema } from './common'

export const ATTENDANCE_SHEET_KINDS = [
  'sunday',
  'bible_study',
  'special',
  'conference_centre',
] as const

export const CONFERENCE_ATTENDANCE_STATUSES = [
  'present',
  'absent',
  'travelled',
  'sick',
  'gospel_errand',
  'maternity',
  'student',
  'other',
] as const

export const CONFERENCE_ATTENDANCE_STATUS_LABELS: Record<string, string> = {
  present: 'Present',
  absent: 'Absent',
  travelled: 'Travelled',
  sick: 'Sick',
  gospel_errand: 'Gospel errand',
  maternity: 'Maternity',
  student: 'Student',
  other: 'Other reason',
}

export const ATTENDANCE_SPECIAL_PROGRAMS = [
  'wedding',
  'concert',
  'youth_program',
  'christmas_service',
  'christmas_program',
  'watch_night',
  'new_year_service',
  'funeral',
  'retreat',
  'rally',
  'easter_retreat',
  'december_retreat',
  'october_rally',
  'birthday_celebration',
  'other',
] as const

/** The only programme types offered by the Retreats & Rally single form. */
export const ATTENDANCE_RETREAT_RALLY_PROGRAMS = [
  'easter_retreat',
  'december_retreat',
  'october_rally',
] as const

export type AttendanceRetreatRallyProgram =
  (typeof ATTENDANCE_RETREAT_RALLY_PROGRAMS)[number]

/** Special Programs tab / picker options: retreat & rally values live on
 *  their own tab, and the remaining programmes are alphabetical by label. */
export const ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS = [
  'birthday_celebration',
  'christmas_program',
  'christmas_service',
  'new_year_service',
  'funeral',
  'concert',
  'other',
  'watch_night',
  'wedding',
  'youth_program',
] as const

/** Fixed calendar dates for named special programmes (MM-DD). */
export const ATTENDANCE_SPECIAL_FIXED_DATES: Record<string, string> = {
  watch_night: '12-31',
  new_year_service: '01-01',
  christmas_service: '12-25',
}

export function specialProgrammeDateError(
  program: string | null | undefined,
  serviceDate: string,
): string | null {
  const fixed = ATTENDANCE_SPECIAL_FIXED_DATES[String(program ?? '')]
  if (!fixed || !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) return null
  if (serviceDate.slice(5, 10) === fixed) return null
  const label = attendanceSpecialProgramLabel(program)
  const expected =
    fixed === '12-31' ? 'December 31' : fixed === '01-01' ? 'January 1' : 'December 25'
  return `${label} must be recorded on ${expected}.`
}

/** Cost breakdown categories collected on special-program (Retreat/Rally) forms. */
export const ATTENDANCE_COST_BREAKDOWN_KEYS = [
  'feeding',
  'transport',
  'publicity',
  'misc',
] as const

export type AttendanceCostBreakdownKey = (typeof ATTENDANCE_COST_BREAKDOWN_KEYS)[number]

export const ATTENDANCE_COST_BREAKDOWN_LABELS: Record<string, string> = {
  feeding: 'Feeding',
  transport: 'Transport',
  publicity: 'Publicity',
  misc: 'Misc',
}

/** Attendance breakdown rows used by the Special Programs form.
 *  Teens merge into Children and legacy Youth maps to Adult on load. */
export const ATTENDANCE_SPECIAL_BREAKDOWN_ROWS = [
  { category: 'adults', label: 'Adult' },
  { category: 'children', label: 'Children' },
  { category: 'visitors', label: 'Visitors' },
] as const

/** Retreats & Rally captures morning and afternoon counts on one sheet. */
export const ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS = [
  { category: 'teachers_secretaries', label: 'Teachers / Secretaries (Morning)' },
  { category: 'intermediate', label: 'Intermediate (Morning)' },
  { category: 'children', label: 'Children (Morning)' },
  { category: 'afternoon_adults', label: 'Adult (Afternoon)' },
  { category: 'afternoon_children', label: 'Children (Afternoon)' },
] as const

export type AttendanceSpecialProgram = (typeof ATTENDANCE_SPECIAL_PROGRAMS)[number]

export const ATTENDANCE_SPECIAL_PROGRAM_LABELS: Record<string, string> = {
  wedding: 'Weddings',
  concert: 'Musical Concerts',
  youth_program: 'Youth Program',
  christmas_service: 'Christmas Service',
  christmas_program: 'Christmas Program',
  watch_night: 'Watch Night Service',
  new_year_service: 'First Service (New Year)',
  funeral: 'Funeral',
  retreat: 'Retreat',
  rally: 'Rally',
  easter_retreat: 'Easter Retreat',
  december_retreat: 'December Retreat',
  october_rally: 'October Rally',
  birthday_celebration: 'Birthday Celebration',
  other: 'Others',
}

export function attendanceSpecialProgramLabel(value: string | null | undefined): string {
  if (!value) return 'Special Programme'
  return ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value
}

/** Service rows on a weekly sheet (board Dec 2026). Prayer Room counts
 *  ride on the Sunday School session as prayer_0730/prayer_0830 rows. */
export const ATTENDANCE_SERVICE_KEYS = [
  'prayer_room',
  'sunday_school',
  'elementary',
  'devotional_children',
  'devotional_adults',
  'afternoon_sunday_school',
  'youth',
  'revival',
  'bible_study',
  'special',
  'conf_prayer',
  'conf_avs',
  'conf_conference',
] as const

export const DEFAULT_PRAYER_ROOM_TIMES = ['7:30 AM', '8:30 AM'] as const

/** Resolve a branch's two Prayer Room slot labels with safe defaults. */
export function resolvePrayerRoomTimes(
  time1?: string | null,
  time2?: string | null,
): [string, string] {
  const first = String(time1 ?? '').trim() || DEFAULT_PRAYER_ROOM_TIMES[0]
  const second = String(time2 ?? '').trim() || DEFAULT_PRAYER_ROOM_TIMES[1]
  return [first, second]
}

/** Prayer Room row definitions using branch-configured labels. */
export function prayerRoomRowDefs(
  time1?: string | null,
  time2?: string | null,
): Array<{ category: string; label: string }> {
  const [first, second] = resolvePrayerRoomTimes(time1, time2)
  return [
    { category: 'prayer_0730', label: first },
    { category: 'prayer_0830', label: second },
  ]
}

/**
 * Board attendance sheet shape (Dec 2026):
 * - Prayer Room: Male/Female at two different time slots every Sunday.
 * - Sunday School: Teachers + each class (class registers are the official
 *   markers register; quick attendance keeps the manual class rows).
 * - Every other service: Adult and Children taken in male/female.
 * - Youth Service: Youth, Children and Adult in male/female.
 */
export const ATTENDANCE_SERVICE_ROW_DEFS: Record<
  string,
  ReadonlyArray<{ category: string; label: string }>
> = {
  prayer_room: [
    { category: 'prayer_0730', label: '7:30 AM' },
    { category: 'prayer_0830', label: '8:30 AM' },
  ],
  elementary: [
    { category: 'children', label: 'Children' },
    { category: 'adults', label: 'Adults' },
  ],
  devotional_children: [
    { category: 'children', label: 'Children' },
    { category: 'adults', label: 'Adults' },
  ],
  devotional_adults: [
    { category: 'adults', label: 'Adult' },
    { category: 'children', label: 'Children' },
  ],
  afternoon_sunday_school: [
    { category: 'adults', label: 'Adult' },
    { category: 'children', label: 'Children' },
  ],
  youth: [
    { category: 'youth', label: 'Youth' },
    { category: 'children', label: 'Children' },
    { category: 'adults', label: 'Adult' },
  ],
  revival: [
    { category: 'adults', label: 'Adult' },
    { category: 'children', label: 'Children' },
  ],
  bible_study: [
    { category: 'adults', label: 'Adult' },
    { category: 'children', label: 'Children' },
  ],
  special: [
    { category: 'adults', label: 'Adult' },
    { category: 'children', label: 'Children' },
    { category: 'visitors', label: 'Visitors' },
  ],
  conf_prayer: [{ category: 'other', label: 'Attendance' }],
  conf_avs: [{ category: 'avs', label: 'AVS members' }],
  conf_conference: [
    { category: 'teachers', label: 'Teachers' },
    { category: 'avs', label: 'AVS members' },
  ],
}

const countValue = z.number().int().min(0).max(100_000).nullable().optional()

export const attendanceSheetRowSchema = z.object({
  category: z.string().trim().min(1).max(80),
  label: z.string().trim().max(160).optional(),
  male: countValue,
  female: countValue,
  total: countValue,
})

/** Newcomer bio row captured on an attendance sheet (stored in visitors). */
export const attendanceSheetNewcomerSchema = z.object({
  id: uuidSchema.optional(),
  visitor_first_name: z.string().trim().min(1, 'First name is required').max(120),
  visitor_last_name: z.string().trim().min(1, 'Last name is required').max(120),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
  age_group: z.enum(['adult', 'youth', 'teen', 'child', 'unknown']).default('unknown'),
  address: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type AttendanceSheetNewcomer = z.infer<typeof attendanceSheetNewcomerSchema>

export const attendanceSheetRowsInputSchema = z.object({
  category: z.string().trim().min(1).max(80),
  label: z.string().trim().max(160).nullable().optional(),
  male: countValue,
  female: countValue,
})

export const attendanceSheetServiceSchema = z.object({
  service_key: z.enum(ATTENDANCE_SERVICE_KEYS),
  held: z.boolean().default(true),
  is_special: z.boolean().default(false),
  special_note: z.string().trim().max(500).nullable().optional(),
  /** Bible Study centre (BSC id) this entry belongs to; null = Church. */
  centre_id: uuidSchema.nullable().optional(),
  centre_label: z.string().trim().max(160).nullable().optional(),
  /** Adults Devotional taken as extended Sunday School (shares its counts). */
  extended_sunday_school: z.boolean().optional(),
  /** Sunday School central/combined class: record only Adults and Children. */
  central_class: z.boolean().optional(),
  /** Elementary Sunday School combined class: one combined row for all elementary classes. */
  combined_class: z.boolean().optional(),
  /** Evening Revival marked as a Young People Service. */
  young_people_service: z.boolean().optional(),
  /** Preacher/minister name and sermon topic for Devotional/Revival services. */
  preacher_name: z.string().trim().max(200).nullable().optional(),
  sermon_topic: z.string().trim().max(500).nullable().optional(),
  /** Youth service theme and anchor scripture. */
  youth_theme: z.string().trim().max(240).nullable().optional(),
  youth_anchor: z.string().trim().max(240).nullable().optional(),
  /** Sunday School lesson number and title for Adult/Elementary/Afternoon Sunday School. */
  lesson_number: z.string().trim().max(60).nullable().optional(),
  lesson_title: z.string().trim().max(300).nullable().optional(),
  rows: z.array(attendanceSheetRowSchema).max(200).default([]),
})

export const attendanceChildDedicationChildSchema = z.object({
  name: z.string().trim().min(1, 'Child name is required').max(160),
  gender: z.enum(['male', 'female'], { message: 'Choose the child gender' }),
})
export type AttendanceChildDedicationChild = z.infer<
  typeof attendanceChildDedicationChildSchema
>

export const attendanceChildDedicationSchema = z.object({
  id: uuidSchema.optional(),
  date_of_birth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be YYYY-MM-DD'),
  father_is_member: z.boolean().default(false),
  father_person: uuidSchema.nullable().optional(),
  father_name: z.string().trim().max(200).default(''),
  mother_is_member: z.boolean().default(false),
  mother_person: uuidSchema.nullable().optional(),
  mother_name: z.string().trim().max(200).default(''),
  children: z
    .array(attendanceChildDedicationChildSchema)
    .min(1, 'Add at least one child')
    .max(10, 'Add up to 10 children per dedication record'),
})
export type AttendanceChildDedication = z.infer<typeof attendanceChildDedicationSchema>

const blessingCount = z.number().int().min(0).max(100_000).nullable().optional()

export const attendanceCostBreakdownSchema = z
  .object({
    feeding: z.coerce.number().min(0).max(1_000_000_000).default(0),
    transport: z.coerce.number().min(0).max(1_000_000_000).default(0),
    publicity: z.coerce.number().min(0).max(1_000_000_000).default(0),
    misc: z.coerce.number().min(0).max(1_000_000_000).default(0),
  })
  .partial()
  .default({})

export const attendanceSheetPutSchema = z.object({
  id: uuidSchema.optional(),
  branch: uuidSchema,
  service_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'service_date must be YYYY-MM-DD'),
  kind: z.enum(ATTENDANCE_SHEET_KINDS),
  special_program: z.enum(ATTENDANCE_SPECIAL_PROGRAMS).nullable().optional(),
  special_note: z.string().trim().max(500).nullable().optional(),
  /** Financial breakdown collected on special-programme (Retreats / Rally) forms. */
  cost_breakdown: attendanceCostBreakdownSchema.optional(),
  total_cost: z.coerce.number().min(0).max(1_000_000_000).optional(),
  /** Feedback form template attached to Retreat / Rally records. */
  feedback_template_id: uuidSchema.nullable().optional(),
  /** Special programme linked people / manual names (0292). */
  primary_person: uuidSchema.nullable().optional(),
  secondary_person: uuidSchema.nullable().optional(),
  primary_name: z.string().trim().max(200).nullable().optional(),
  secondary_name: z.string().trim().max(200).nullable().optional(),
  mark_married: z.boolean().optional(),
  create_household: z.boolean().optional(),
  household_name: z.string().trim().max(255).nullable().optional(),
  mark_deceased: z.boolean().optional(),
  /** Children dedicated during the Sunday service this sheet records (0266). */
  child_dedication_count: z.number().int().min(0).max(100_000).optional(),
  /** Structured child dedications for the Devotional service (0289). */
  child_dedications: z.array(attendanceChildDedicationSchema).max(100).optional(),
  bible_study_submitted: z.boolean().optional(),
  teachers_conference_submitted: z.boolean().optional(),
  /** True for a quarterly combined area conference meeting (0306). */
  is_quarterly_combined: z.boolean().optional(),
  blessings: z
    .object({
      salvation: blessingCount,
      sanctification: blessingCount,
      baptism_holy_ghost: blessingCount,
      healing: blessingCount,
      reanointing: blessingCount,
      other_count: blessingCount,
    })
    .optional(),
  services: z.array(attendanceSheetServiceSchema).max(20).default([]),
  /** Verifiable newcomer bio entries for this service date (visitors register). */
  newcomers: z.array(attendanceSheetNewcomerSchema).max(200).optional(),
  conference_marks: z
    .array(
      z.object({
        person: uuidSchema,
        status: z.enum(CONFERENCE_ATTENDANCE_STATUSES),
        note: z.string().trim().max(500).nullable().optional(),
        guest_centre: z.string().trim().max(120).nullable().optional(),
      }),
    )
    .max(2000)
    .optional(),
})

export type AttendanceSheetPut = z.infer<typeof attendanceSheetPutSchema>
export type AttendanceSheetService = z.infer<typeof attendanceSheetServiceSchema>
export type AttendanceSheetRowInput = z.infer<typeof attendanceSheetRowSchema>
