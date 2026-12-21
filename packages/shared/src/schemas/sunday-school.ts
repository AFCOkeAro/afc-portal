import { z } from 'zod'
import { uuidSchema } from './common'

export const SUNDAY_SCHOOL_LEVELS = ['elementary', 'junior', 'senior'] as const
export const SUNDAY_SCHOOL_LANGUAGES = [
  'english',
  'yoruba',
  'igbo',
  'sign_language',
  'other',
] as const
export const SUNDAY_SCHOOL_GENDERS = ['all', 'male', 'female'] as const

const ageBound = (field: string) =>
  z
    .number({ message: `${field} must be a whole number` })
    .int()
    .min(0)
    .max(120)
    .nullable()
    .optional()

const refineBand = (value: { age_min?: number | null; age_max?: number | null }) =>
  value.age_min == null || value.age_max == null || value.age_max >= value.age_min

/**
 * Class create (board Dec 2026): branches create their own classes with a
 * section, strict age band, teaching language and audience gender.
 * Placement (branch/zone/area) is resolved/scoped by the route.
 */
export const sundaySchoolClassCreateSchema = z
  .object({
    class_name: z.string().trim().min(1).max(120),
    branch: uuidSchema.nullable().optional(),
    zone: uuidSchema.nullable().optional(),
    area: uuidSchema.nullable().optional(),
    level: z.enum(SUNDAY_SCHOOL_LEVELS).nullable().optional(),
    age_min: ageBound('age_min'),
    age_max: ageBound('age_max'),
    language: z.enum(SUNDAY_SCHOOL_LANGUAGES).nullable().optional(),
    gender: z.enum(SUNDAY_SCHOOL_GENDERS).optional(),
    status: z.enum(['active', 'inactive']).optional(),
  })
  .refine(refineBand, { message: 'age_max must be at least age_min', path: ['age_max'] })

export type SundaySchoolClassCreate = z.infer<typeof sundaySchoolClassCreateSchema>

/** Class edit: placement immutable (departments precedent); band editable. */
export const sundaySchoolClassPatchSchema = z
  .object({
    class_name: z.string().trim().min(1).max(120).optional(),
    level: z.enum(SUNDAY_SCHOOL_LEVELS).nullable().optional(),
    age_min: ageBound('age_min'),
    age_max: ageBound('age_max'),
    language: z.enum(SUNDAY_SCHOOL_LANGUAGES).nullable().optional(),
    gender: z.enum(SUNDAY_SCHOOL_GENDERS).optional(),
    status: z.enum(['active', 'inactive']).optional(),
  })
  .refine(refineBand, { message: 'age_max must be at least age_min', path: ['age_max'] })

export type SundaySchoolClassPatch = z.infer<typeof sundaySchoolClassPatchSchema>

export const sundaySchoolEnrolSchema = z.object({
  person: uuidSchema,
})

export const SUNDAY_SCHOOL_AWAY_STATUSES = [
  'in_school',
  'travelling',
  'sick',
  'other',
] as const
export type SundaySchoolAwayStatus = (typeof SUNDAY_SCHOOL_AWAY_STATUSES)[number]

/** Class student care: free-form note + temporary-away category (Dec 2026). */
export const sundaySchoolStudentCareSchema = z.object({
  person: uuidSchema,
  notes: z.string().trim().max(1000).nullable().optional(),
  away_status: z.enum(SUNDAY_SCHOOL_AWAY_STATUSES).nullable().optional(),
  away_note: z.string().trim().max(500).nullable().optional(),
})
export type SundaySchoolStudentCare = z.infer<typeof sundaySchoolStudentCareSchema>

export const sundaySchoolRegisterCreateSchema = z.object({
  class: uuidSchema,
  service_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'service_date must be YYYY-MM-DD'),
  teacher_person: uuidSchema.nullable().optional(),
  teacher_assistant_person: uuidSchema.nullable().optional(),
  /** One teacher serves combined classes (e.g. Seniors + Juniors) but each
   * class still keeps its own attendance register. */
  combined_class: z.boolean().optional(),
  /** Sunday School extended into the Adults Devotional Service. */
  extended_into_devotional: z.boolean().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})

export type SundaySchoolRegisterCreate = z.infer<typeof sundaySchoolRegisterCreateSchema>

export const sundaySchoolRegisterPatchSchema = z.object({
  teacher_person: uuidSchema.nullable().optional(),
  teacher_assistant_person: uuidSchema.nullable().optional(),
  combined_class: z.boolean().optional(),
  extended_into_devotional: z.boolean().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})

export const sundaySchoolAttendanceMarkSchema = z.object({
  present: z.array(uuidSchema).max(5000),
})

export type SundaySchoolAttendanceMark = z.infer<typeof sundaySchoolAttendanceMarkSchema>
