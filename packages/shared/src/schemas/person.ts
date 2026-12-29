/**
 * People.
 *
 * Consent fields are booleans that default to false rather than being optional.
 * A registrant who never ticks the box must produce `false` in the payload, not
 * `undefined` — an undefined boolean is how a consent record silently becomes
 * "not asked" instead of "no".
 *
 * `is_minor` is absent by design: it is derived from DOB by a Flow and must
 * never be hand-edited (data-model §2.3).
 */
import { z } from 'zod'
import { dateSchema, optionalNote, optionalText, phoneSchema } from './common'
import { personExtensionSchema } from './youth'
import { toProperName } from '../proper-case'

// AFC forms collect two genders only. The database may still carry legacy
// `unspecified` rows; those are read as-is but cannot be chosen or written
// through the person form again.
const GENDERS = ['male', 'female'] as const

/** Single authority for member statuses (AFC-771 reuses it in the wizard). */
export const MEMBERSHIP_STATUSES = [
  'member',
  'regular_attendee',
  'visitor',
  'youth',
  'child',
  'staff',
  'inactive',
] as const

export const LIFE_STATUSES = [
  'active',
  'disciplined',
  'away',
  'sick',
  'maternity',
  'deceased',
] as const

export type LifeStatus = (typeof LIFE_STATUSES)[number]

export const LIFE_STATUS_LABELS: Record<LifeStatus, string> = {
  active: 'Active',
  disciplined: 'Disciplined',
  away: 'Away',
  sick: 'Sick',
  maternity: 'Maternity',
  deceased: 'Deceased',
}

export const MUSIC_PROFILE_FIELDS = [
  { key: 'rudiment_date', label: 'Rudiment' },
  { key: 'sight_reading_date', label: 'Sight Reading' },
  { key: 'art_of_singing_date', label: 'Art of Singing' },
  { key: 'junior_chorister_date', label: 'Junior Chorister' },
  { key: 'senior_chorister_date', label: 'Senior Chorister' },
] as const

const optionalDateInput = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  dateSchema.optional(),
)

export const personFormSchema = z.object({
  first_name: z.string().trim().min(1, 'First name is required').max(120),
  last_name: z.string().trim().min(1, 'Last name is required').max(120),
  title: optionalText(30),
  suffix: optionalText(30),
  preferred_name: optionalText(120),
  other_names: optionalText(255),
  weca_id: optionalText(60),
  life_status: z.enum(LIFE_STATUSES).optional(),
  christian_experience: optionalText(1000),
  salvation_when: optionalText(40),
  sanctification_when: optionalText(40),
  holy_ghost_baptism_when: optionalText(40),
  water_baptism_when: optionalText(40),
  water_baptism_date: optionalDateInput,
  water_baptism_note: optionalText(500),
  music_profile: z
    .object({
      rudiment_date: optionalDateInput,
      sight_reading_date: optionalDateInput,
      art_of_singing_date: optionalDateInput,
      junior_chorister_date: optionalDateInput,
      senior_chorister_date: optionalDateInput,
      other: optionalText(500),
    })
    .optional(),
  gender: z.enum(GENDERS).optional(),
  date_of_birth: optionalDateInput,
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || phoneSchema.safeParse(value).success, {
      message: 'Enter a valid phone number with country code',
    })
    .optional(),
  email: z
    .string()
    .trim()
    .refine((value) => value === '' || z.string().email().safeParse(value).success, {
      message: 'Expected an email address',
    })
    .optional(),
  address: optionalNote(),
  branch: optionalText(36),
  membership_status: z.enum(MEMBERSHIP_STATUSES).default('member'),
  member_since: optionalDateInput,
  guardian: optionalText(36).refine(
    (value) =>
      value === undefined ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
    { message: 'Choose the guardian from an adult person record' },
  ),
  consent_data: z.boolean().default(false),
  consent_media: z.boolean().default(false),
  /**
   * §4.2 additions (AFC-476, data-model-expansion §4.2). All optional, so
   * rows written before the youth slice still parse. `status` is absent by
   * design: the (active, archived) closure is a retention control (suite 63)
   * and the expansion is withheld pending a CTO decision.
   */
  marital_status: personExtensionSchema.shape.marital_status,
  marriage_date: personExtensionSchema.shape.marriage_date,
  occupation: personExtensionSchema.shape.occupation,
  years_experience: personExtensionSchema.shape.years_experience,
  employment_status: personExtensionSchema.shape.employment_status,
  education_level: personExtensionSchema.shape.education_level,
  primary_level: personExtensionSchema.shape.primary_level,
  secondary_level: personExtensionSchema.shape.secondary_level,
  secondary_department: personExtensionSchema.shape.secondary_department,
  post_secondary_status: personExtensionSchema.shape.post_secondary_status,
  post_secondary_level: personExtensionSchema.shape.post_secondary_level,
  undergraduate_level: personExtensionSchema.shape.undergraduate_level,
  admission_year: personExtensionSchema.shape.admission_year,
  course_of_study: personExtensionSchema.shape.course_of_study,
  institution: personExtensionSchema.shape.institution,
  graduation_year: personExtensionSchema.shape.graduation_year,
  post_tertiary_status: personExtensionSchema.shape.post_tertiary_status,
  alternate_phone: personExtensionSchema.shape.alternate_phone,
  address_house_number: personExtensionSchema.shape.address_house_number,
  address_street: personExtensionSchema.shape.address_street,
  address_bus_stop: personExtensionSchema.shape.address_bus_stop,
  address_landmark: personExtensionSchema.shape.address_landmark,
  address_lga: personExtensionSchema.shape.address_lga,
  address_city: personExtensionSchema.shape.address_city,
  address_state: personExtensionSchema.shape.address_state,
  address_country: personExtensionSchema.shape.address_country,
  address_latitude: personExtensionSchema.shape.address_latitude,
  address_longitude: personExtensionSchema.shape.address_longitude,
  member_origin: personExtensionSchema.shape.member_origin,
  other_area: personExtensionSchema.shape.other_area,
  other_branch: personExtensionSchema.shape.other_branch,
  is_entrepreneur: z.boolean().default(false),
  professional_status: personExtensionSchema.shape.professional_status,
  is_youth: personExtensionSchema.shape.is_youth,
  locality: personExtensionSchema.shape.locality,
  sub_location: personExtensionSchema.shape.sub_location,
  person_type: personExtensionSchema.shape.person_type,
})
export type PersonForm = z.infer<typeof personFormSchema>
export type PersonFormInput = z.input<typeof personFormSchema>

/**
 * A minor cannot be stored without a guardian (PRD §7.1 safeguarding and
 * consent; data-model §2.3 `guardian` is for minors).
 *
 * `is_minor` is server-derived, so the check cannot live inside the object
 * schema — it needs the DOB against today's date. Keeping it here means it is
 * applied identically on the staff form and the server route rather than
 * trusted to whichever one was written first.
 */
export function personFormNeedsGuardian(
  form: Pick<PersonForm, 'date_of_birth' | 'guardian'>,
  today: Date = new Date(),
): boolean {
  if (!form.date_of_birth) return false
  if (form.guardian) return false
  const born = Date.parse(`${form.date_of_birth}T00:00:00Z`)
  if (Number.isNaN(born)) return false
  return today.getTime() < addUtcYears(born, 18)
}

const MS_PER_YEAR = 365.2425 * 24 * 60 * 60 * 1000

function addUtcYears(ms: number, years: number): number {
  const date = new Date(ms)
  date.setUTCFullYear(date.getUTCFullYear() + years)
  return date.getTime()
}

/** Whole years between `date_of_birth` and `today`. Null when no DOB is known. */
export function ageInYears(
  dateOfBirth: string | null | undefined,
  today: Date = new Date(),
): number | null {
  if (!dateOfBirth) return null
  const born = Date.parse(`${dateOfBirth}T00:00:00Z`)
  if (Number.isNaN(born)) return null
  return Math.floor((today.getTime() - born) / MS_PER_YEAR)
}

/** Narrow a {@link PersonForm} to the keys that are actually writable. */
export function toPersonPayload(form: PersonForm): Record<string, unknown> {
  return {
    title: form.title ?? null,
    suffix: form.suffix ?? null,
    weca_id: form.weca_id ?? null,
    life_status: form.life_status ?? 'active',
    christian_experience: form.christian_experience ?? null,
    salvation_when: form.salvation_when ?? null,
    sanctification_when: form.sanctification_when ?? null,
    holy_ghost_baptism_when: form.holy_ghost_baptism_when ?? null,
    water_baptism_when: form.water_baptism_when ?? null,
    water_baptism_date: form.water_baptism_date ?? null,
    water_baptism_note: form.water_baptism_note ?? null,
    music_profile: form.music_profile ?? {},
    first_name: toProperName(form.first_name),
    last_name: toProperName(form.last_name),
    preferred_name: form.preferred_name ? toProperName(form.preferred_name) : null,
    other_names: form.other_names ?? null,
    gender: form.gender,
    date_of_birth: form.date_of_birth ?? null,
    phone: form.phone ?? null,
    email: form.email ?? null,
    address: form.address ?? null,
    branch: form.branch ?? null,
    membership_status: form.membership_status,
    member_since: form.member_since ?? null,
    guardian: form.guardian ?? null,
    consent_data: form.consent_data,
    consent_media: form.consent_media,
    consent_signed_at: form.consent_data ? new Date().toISOString() : null,
    marital_status: form.marital_status ?? null,
    marriage_date: form.marriage_date ?? null,
    occupation: form.occupation ?? null,
    years_experience: form.years_experience ?? null,
    employment_status: form.employment_status ?? null,
    education_level: form.education_level ?? null,
    primary_level: form.primary_level ?? null,
    secondary_level: form.secondary_level ?? null,
    secondary_department: form.secondary_department ?? null,
    post_secondary_status: form.post_secondary_status ?? null,
    post_secondary_level: form.post_secondary_level ?? null,
    undergraduate_level: form.undergraduate_level ?? null,
    admission_year: form.admission_year ?? null,
    course_of_study: form.course_of_study ?? null,
    institution: form.institution ?? null,
    graduation_year: form.graduation_year ?? null,
    post_tertiary_status: form.post_tertiary_status ?? null,
    is_entrepreneur: form.is_entrepreneur ?? false,
    professional_status: form.professional_status ?? null,
    is_youth: form.is_youth ?? null,
    locality: form.locality ?? null,
    sub_location: form.sub_location ?? null,
    person_type: form.person_type ?? null,
    alternate_phone: form.alternate_phone ?? null,
    address_house_number: form.address_house_number ?? null,
    address_street: form.address_street ?? null,
    address_bus_stop: form.address_bus_stop ?? null,
    address_landmark: form.address_landmark ?? null,
    address_lga: form.address_lga ?? null,
    address_city: form.address_city ?? null,
    address_state: form.address_state ?? null,
    address_country: form.address_country ?? null,
    address_latitude: form.address_latitude ?? null,
    address_longitude: form.address_longitude ?? null,
    member_origin: form.member_origin ?? 'member',
    other_area: form.other_area ?? null,
    other_branch: form.other_branch ?? null,
  }
}
