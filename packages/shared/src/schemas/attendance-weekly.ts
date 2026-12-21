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
  'funeral',
  'concert',
  'other',
] as const

/** Service rows on a weekly sheet (board Dec 2026). Prayer Room counts
 *  ride on the Sunday School session as prayer_0730/prayer_0830 rows. */
export const ATTENDANCE_SERVICE_KEYS = [
  'prayer_room',
  'sunday_school',
  'elementary',
  'devotional_children',
  'devotional_adults',
  'youth',
  'revival',
  'bible_study',
  'special',
  'conf_prayer',
  'conf_avs',
  'conf_conference',
] as const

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
  rows: z.array(attendanceSheetRowSchema).max(200).default([]),
})

const blessingCount = z.number().int().min(0).max(100_000).nullable().optional()

export const attendanceSheetPutSchema = z.object({
  id: uuidSchema.optional(),
  branch: uuidSchema,
  service_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'service_date must be YYYY-MM-DD'),
  kind: z.enum(ATTENDANCE_SHEET_KINDS),
  special_program: z.enum(ATTENDANCE_SPECIAL_PROGRAMS).nullable().optional(),
  special_note: z.string().trim().max(500).nullable().optional(),
  bible_study_submitted: z.boolean().optional(),
  teachers_conference_submitted: z.boolean().optional(),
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
