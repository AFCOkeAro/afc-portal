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

/** Elementary classes may cover a chosen age range, capped at age 13. */
export const ELEMENTARY_MAX_AGE = 13
/** Junior and Senior classes have fixed board age bands. */
export const SUNDAY_SCHOOL_FIXED_AGE_BANDS: Record<
  'junior' | 'senior',
  { age_min: number; age_max: number | null }
> = {
  junior: { age_min: 13, age_max: 17 },
  senior: { age_min: 18, age_max: null },
}

export function resolveSundaySchoolAgeBand(value: {
  level?: string | null
  age_min?: number | null
  age_max?: number | null
}): { age_min: number | null | undefined; age_max: number | null | undefined } {
  const level = value.level ?? null
  if (level === 'junior') return { ...SUNDAY_SCHOOL_FIXED_AGE_BANDS.junior }
  if (level === 'senior') return { ...SUNDAY_SCHOOL_FIXED_AGE_BANDS.senior }
  return { age_min: value.age_min, age_max: value.age_max }
}

export function sundaySchoolAgeBandLabel(value: {
  level?: string | null
  age_min?: number | null
  age_max?: number | null
}): string | null {
  const band = resolveSundaySchoolAgeBand(value)
  const ageMin = band.age_min ?? null
  const ageMax = band.age_max ?? null
  if (ageMin == null && ageMax == null) return null
  if (ageMin != null && ageMax != null) return `Ages ${ageMin}–${ageMax}`
  if (ageMin != null) return `Ages ${ageMin}+`
  return `Up to age ${ageMax}`
}

export function sundaySchoolAgeBandIssue(value: {
  level?: string | null
  age_min?: number | null
  age_max?: number | null
}): string | null {
  const level = value.level ?? null
  const band = resolveSundaySchoolAgeBand(value)
  const ageMin = band.age_min ?? null
  const ageMax = band.age_max ?? null
  if (ageMin != null && ageMax != null && ageMax < ageMin) {
    return 'age_max must be at least age_min'
  }
  if (level === 'elementary') {
    if (ageMin != null && ageMin > ELEMENTARY_MAX_AGE) {
      return `Elementary classes cannot start above age ${ELEMENTARY_MAX_AGE}`
    }
    if (ageMax != null && ageMax > ELEMENTARY_MAX_AGE) {
      return `Elementary classes can only cover up to age ${ELEMENTARY_MAX_AGE}`
    }
  }
  return null
}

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
  .superRefine((value, ctx) => {
    const issue = sundaySchoolAgeBandIssue(value)
    if (issue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: issue,
        path: ['age_max'],
      })
    }
  })
  .transform((value) => ({ ...value, ...resolveSundaySchoolAgeBand(value) }))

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
  .superRefine((value, ctx) => {
    const issue = sundaySchoolAgeBandIssue(value)
    if (issue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: issue,
        path: ['age_max'],
      })
    }
  })
  .transform((value) => {
    if (value.level === 'junior' || value.level === 'senior') {
      return { ...value, ...resolveSundaySchoolAgeBand(value) }
    }
    return value
  })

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

export const teachingRosterAssignmentSchema = z.object({
  class: uuidSchema,
  teacher_person: uuidSchema.nullable().optional(),
  teacher_assistant_person: uuidSchema.nullable().optional(),
})

export type TeachingRosterAssignment = z.infer<typeof teachingRosterAssignmentSchema>

export const teachingRosterSaveSchema = z.object({
  service_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'service_date must be YYYY-MM-DD'),
  branch: uuidSchema.nullable().optional(),
  assignments: z.array(teachingRosterAssignmentSchema).max(500),
})

export type TeachingRosterSave = z.infer<typeof teachingRosterSaveSchema>

export const sundaySchoolAttendanceMarkSchema = z.object({
  present: z.array(uuidSchema).max(5000),
})

export type SundaySchoolAttendanceMark = z.infer<typeof sundaySchoolAttendanceMarkSchema>
