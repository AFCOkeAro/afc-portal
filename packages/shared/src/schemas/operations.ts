/**
 * Attendance, visitors and welfare.
 *
 * Three collections, one file: none of them is big enough to deserve a module of
 * its own, and they are the three screens a volunteer uses on a phone, so they
 * are reviewed together.
 */
import { z } from 'zod'
import {
  dateSchema,
  moneySchema,
  optionalNote,
  optionalText,
  optionalTime,
  timeSchema,
} from './common'

const SESSION_TYPES = [
  'sunday_service',
  'midweek',
  'event',
  'camp',
  'department',
  // Event programme formats (0088). These are schedule types, not the
  // church-service split keys in SERVICE_TYPE_KEYS.
  'breakout',
  'panel',
  'talk',
  'q_and_a',
  'workshop',
  'worship',
  'other',
  // Narrative/programme sub-sessions (board 2026-12-03).
  'article_review',
  'interactive',
  'prayer_session',
  'keynote',
  'movie',
  // Meal/refreshment session (event meal check-in).
  'meal',
] as const

/**
 * Headcount capture (PRD US-7).
 *
 * The total is not a form field. It is computed from the three category counts
 * and written server-side, because a total typed by hand is a second number
 * that can disagree with the first three, and the dashboard and the monitoring
 * exporter both read the total.
 */
export const attendanceSessionFormSchema = z.object({
  branch: optionalText(36),
  session_date: dateSchema,
  session_type: z.enum(SESSION_TYPES).default('sunday_service'),
  session_name: z.string().trim().min(1, 'Name the session').max(200),
  service: optionalText(36),
  event: optionalText(36),
  headcount_men: z.coerce.number().int().min(0).default(0),
  headcount_women: z.coerce.number().int().min(0).default(0),
  headcount_children: z.coerce.number().int().min(0).default(0),
  start_time: optionalTime(),
  end_time: optionalTime(),
  venue: optionalText(200),
  speaker: optionalText(36),
  /** Multi-speaker (0130): the full set; the legacy speaker mirrors the first. */
  speakers: z.array(z.string().trim().min(1).max(36)).max(20).optional(),
  /** Hybrid breakout link; empty means the single event link/venue applies. */
  join_url: optionalText(500),
  public_visible: z.boolean().default(true),
  requires_checkout: z.boolean().default(false),
  summary: optionalNote(),
})

export type AttendanceSessionForm = z.infer<typeof attendanceSessionFormSchema>

/**
 * Schedule-only patch (0088): the builder edits a session's type, name,
 * date, time, room and speaker without resending the capture counts.
 */
const clearableText = (max: number) =>
  z.union([z.string().trim().max(max), z.literal(''), z.null()]).optional()

export const attendanceSessionSchedulePatchSchema = z.object({
  session_date: dateSchema.optional(),
  session_type: z.enum(SESSION_TYPES).optional(),
  session_name: z.string().trim().min(1, 'Name the session').max(200).optional(),
  // Schedule fields are clearable: '' and null both mean "remove this value",
  // while an absent key means "leave it alone".
  start_time: z.union([timeSchema, z.literal(''), z.null()]).optional(),
  end_time: z.union([timeSchema, z.literal(''), z.null()]).optional(),
  venue: clearableText(200),
  speaker: clearableText(36),
  /** Multi-speaker (0130): absent leaves the set alone; [] clears it. */
  speakers: z.array(z.string().trim().min(1).max(36)).max(20).optional(),
  join_url: clearableText(500),
  public_visible: z.boolean().optional(),
  requires_checkout: z.boolean().optional(),
  summary: clearableText(4000),
})
export type AttendanceSessionSchedulePatch = z.infer<
  typeof attendanceSessionSchedulePatchSchema
>

export function headcountTotal(form: {
  headcount_men: number
  headcount_women: number
  headcount_children: number
}): number {
  return form.headcount_men + form.headcount_women + form.headcount_children
}

/**
 * Named check-in (PRD US-8). Either a person id or a typed name is enough; a
 * session can be counted without naming anybody.
 */
export const attendanceRecordFormSchema = z.object({
  session: z.string().trim().min(1).max(64),
  person: z.string().trim().max(36).optional(),
  attendee_name: z.string().trim().max(200).optional(),
  attendance_category: z.enum(['member', 'visitor', 'child', 'other']).optional(),
})

export type AttendanceRecordForm = z.infer<typeof attendanceRecordFormSchema>

/**
 * Public testimony (AFC-828 phase 4). Submitted session-free through the
 * public proxy; the message floor is enforced here so the error points
 * at the form. Contact is for follow-up only.
 */
export const testimonyFormSchema = z.object({
  name: optionalText(200),
  message: z.string().trim().min(1, 'Share what happened in a sentence or two').max(2000),
  contact: optionalText(200),
})

export type TestimonyForm = z.infer<typeof testimonyFormSchema>

/**
 * Event collaborator areas (AFC-880, v1). Tasks are deliberately not an
 * area: tasks attach to branches/people, not events. The matrix gates the
 * register; the routes enforce the areas inside a row.
 */
export const COLLABORATOR_AREAS = [
  'details',
  'schedule',
  'speakers',
  'resources',
  'budget',
  'registration',
  'announcements',
  'drive',
] as const

export const collaboratorFormSchema = z
  .object({
    person: z.string().uuid('Choose a person'),
    areas: z.array(z.enum(COLLABORATOR_AREAS)).min(1, 'Tick at least one area').max(8),
    /** Tabs the organiser can open but cannot change. */
    read_only_areas: z.array(z.enum(COLLABORATOR_AREAS)).max(8).default([]),
  })
  .refine((form) => form.read_only_areas.every((area) => form.areas.includes(area)), {
    message: 'Read-only areas must be among the granted areas',
    path: ['read_only_areas'],
  })

export type CollaboratorForm = z.infer<typeof collaboratorFormSchema>

/**
 * Funeral case (AFC-884). Person XOR name: the dead may not be in the
 * register; linking a person flips their status to deceased (route-owned
 * write). Dates are plain days; attendance is a staff-recorded headcount
 * per day. Songs ride a JSON array; approval needs both documents plus at
 * least one song (enforced on the approve route, mirrored here for forms).
 */
export const funeralStages = [
  'reported',
  'approved',
  'scheduled',
  'held',
  'cancelled',
] as const

export const funeralFormSchema = z
  .object({
    branch: optionalText(36),
    deceased_person: z.string().uuid('Choose a person').nullish(),
    deceased_name: optionalText(200),
    death_certificate_file: z.string().uuid().nullish(),
    consent_letter_file: z.string().uuid().nullish(),
    songs: z.array(z.string().trim().min(1).max(200)).max(60).default([]),
    service_of_songs_date: z.string().date().nullish(),
    funeral_date: z.string().date().nullish(),
    service_of_songs_attendance: z.coerce.number().int().min(0).max(100000).nullish(),
    funeral_attendance: z.coerce.number().int().min(0).max(100000).nullish(),
    notes: optionalText(2000),
  })
  .refine((form) => form.deceased_person ?? form.deceased_name?.trim(), {
    message: 'Name the deceased or link a person',
    path: ['deceased_name'],
  })

export type FuneralForm = z.infer<typeof funeralFormSchema>

export const funeralPatchSchema = z.object({
  branch: optionalText(36),
  deceased_person: z.string().uuid().nullish(),
  deceased_name: optionalText(200),
  service_of_songs_date: z.string().date().nullish(),
  funeral_date: z.string().date().nullish(),
  service_of_songs_attendance: z.coerce.number().int().min(0).max(100000).nullish(),
  funeral_attendance: z.coerce.number().int().min(0).max(100000).nullish(),
  songs: z.array(z.string().trim().min(1).max(200)).max(60).optional(),
  notes: optionalText(2000),
  stage: z.enum(['reported', 'approved', 'scheduled', 'held', 'cancelled']).optional(),
})

export type FuneralPatch = z.infer<typeof funeralPatchSchema>

const LEAVE_YEAR_MIN = 2000
const LEAVE_YEAR_MAX = 2100

/**
 * Annual allowance (AFC-854 Time Off phase 1). One row per person per
 * year; used/remaining compute against leave_requests in phase 2.
 */
export const leaveBalanceFormSchema = z.object({
  person: z.string().trim().min(1, 'Choose who the allowance is for').max(36),
  year: z.coerce.number().int().min(LEAVE_YEAR_MIN).max(LEAVE_YEAR_MAX),
  allowance_days: z.coerce.number().int().min(0, 'Allowance cannot be negative'),
})

export type LeaveBalanceForm = z.infer<typeof leaveBalanceFormSchema>

export const leaveBalancePatchSchema = z.object({
  allowance_days: z.coerce.number().int().min(0, 'Allowance cannot be negative'),
})

export type LeaveBalancePatch = z.infer<typeof leaveBalancePatchSchema>
export const SESSION_ACTIVITY_TYPES = [
  'music',
  'prayer',
  'announcement',
  'talk',
  'bible_reading',
  'offering',
  'testimony',
  'drama',
  'communion',
  'welcome',
  'closing',
  'other',
] as const

/**
 * Programme item (AFC-826). Position orders items within a session;
 * duration is advisory (the order of service is not a timesheet).
 */
export const sessionActivityFormSchema = z.object({
  activity_type: z.enum(SESSION_ACTIVITY_TYPES),
  title: z.string().trim().min(1, 'Name the item').max(200),
  position: z.coerce.number().int().min(0).default(0),
  duration_minutes: z.coerce.number().int().min(0).max(1440).optional(),
  notes: optionalText(2000),
  /** Optional speaker booking this item belongs to (0083). */
  speaker: z.union([z.string().trim().max(36), z.null()]).optional(),
  /** Multi-speaker (0130): the full set; the legacy speaker mirrors the first. */
  speakers: z.array(z.string().trim().min(1).max(36)).max(20).optional(),
})
export type SessionActivityForm = z.infer<typeof sessionActivityFormSchema>
export const sessionActivityPatchSchema = sessionActivityFormSchema.partial()
export type SessionActivityPatch = z.infer<typeof sessionActivityPatchSchema>
export const OUTREACH_LOCATION_CATEGORIES = [
  'primary_school',
  'secondary_school',
  'primary_secondary',
  'nursery_primary',
  'nursery_only',
  'prison',
  'skills_centre',
  'hospital',
  'other',
] as const

export const OUTREACH_LOCATION_CATEGORY_LABELS: Record<string, string> = {
  primary_school: 'Primary school',
  secondary_school: 'Secondary school',
  primary_secondary: 'Primary & secondary school',
  nursery_primary: 'Nursery & primary school',
  nursery_only: 'Nursery only',
  prison: 'Prison',
  skills_centre: 'Skills centre',
  hospital: 'Hospital',
  other: 'Other',
}

export const OUTREACH_LOCATION_STATUSES = ['active', 'inactive'] as const
export const OUTREACH_LOCATION_OWNERSHIP = ['private', 'public'] as const
export const OUTREACH_VISITING_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const
/**
 * AVS mission field (AFC-841). Branch/zone stamp server-side from the
 * caller's scope (0044 choice-8); contact + visiting days are free text.
 */
export const outreachLocationFormSchema = z.object({
  branch: optionalText(36).nullable(),
  name: z.string().trim().min(1, 'Name the location').max(200),
  category: z.enum(OUTREACH_LOCATION_CATEGORIES),
  address: optionalText(1000).nullable(),
  ownership: z.enum(OUTREACH_LOCATION_OWNERSHIP).default('private'),
  contact_name: optionalText(200).nullable(),
  contact_phone: optionalText(40).nullable(),
  visiting_days: optionalText(200).nullable(),
  status: z.enum(OUTREACH_LOCATION_STATUSES).default('active'),
  notes: optionalText(2000).nullable(),
})
export type OutreachLocationForm = z.infer<typeof outreachLocationFormSchema>
export const outreachLocationPatchSchema = outreachLocationFormSchema.partial()
export type OutreachLocationPatch = z.infer<typeof outreachLocationPatchSchema>
export const outreachSecretaryFormSchema = z.object({
  person: z.string().trim().min(1, 'Choose the secretary').max(36),
})
export type OutreachSecretaryForm = z.infer<typeof outreachSecretaryFormSchema>
export const SPEAKER_STATUSES = [
  'invited',
  'pending',
  'booked',
  'confirmed',
  'declined',
] as const

/**
 * Speaker booking (AFC-843). Directory person or typed external name —
 * exactly one, enforced here to mirror the 0053 person-or-name CHECK so
 * the error points at the form instead of arriving from Postgres.
 */
export const speakerFormSchema = z
  .object({
    person: z.string().trim().max(36).optional(),
    external_name: z.string().trim().max(200).optional(),
    status: z.enum(SPEAKER_STATUSES).default('pending'),
    special_requests: optionalText(2000),
    bio: optionalText(2000),
    /** Speaker contact facts (0084); a speaker need not be a member. */
    email: z.string().trim().max(200).optional(),
    phone: z.string().trim().max(40).optional(),
    sex: z.enum(['male', 'female']).optional(),
  })
  .refine((form) => Boolean(form.person) !== Boolean(form.external_name?.trim()), {
    message: 'Choose a directory person or type an external name — not both',
    path: ['person'],
  })

export type SpeakerForm = z.infer<typeof speakerFormSchema>

export const speakerPatchSchema = z.object({
  status: z.enum(SPEAKER_STATUSES).optional(),
  special_requests: optionalText(2000),
  bio: optionalText(2000),
})

export type SpeakerPatch = z.infer<typeof speakerPatchSchema>
export const RESOURCE_SOURCE_TYPES = ['link', 'upload'] as const

export const RESOURCE_KINDS = [
  'document',
  'spreadsheet',
  'pdf',
  'image',
  'video',
  'archive',
  'other',
] as const

export const RESOURCE_STATUSES = ['pending', 'approved', 'rejected'] as const

/**
 * Programme material (AFC-844). Link XOR upload is enforced here to
 * mirror the 0054 link-or-upload CHECK, so the error points at the form.
 * New items always open pending; approval is a separate PATCH.
 */
/** Resource access classes (0099). */
export const RESOURCE_VISIBILITIES = ['public', 'staff', 'roles', 'managers'] as const

/** Staff roles that a 'roles' resource can name. */
export const RESOURCE_ROLES = [
  'super_admin',
  'area_admin',
  'zone_admin',
  'branch_admin',
  'department_leader',
  'volunteer',
  'registration_assistant',
  'registration_desk',
  'none',
] as const

/** Stored resource links are http(s) only: a `javascript:` or `data:`
 *  URL stored here would execute for every reader that opens it. */
export const httpUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(
    (value) => value === '' || /^(https?:\/\/[^\s]+)$/i.test(value),
    'Use a full http(s) link starting with http:// or https://',
  )

export const resourceFormSchema = z
  .object({
    speaker: z.string().trim().max(36).optional(),
    session: z.string().uuid('Choose a session').optional(),
    title: z.string().trim().min(1, 'Name the resource').max(200),
    source_type: z.enum(RESOURCE_SOURCE_TYPES),
    kind: z.enum(RESOURCE_KINDS),
    url: httpUrlSchema.optional(),
    file_id: z.string().trim().max(36).optional(),
    visibility: z.enum(RESOURCE_VISIBILITIES).default('public'),
    allowed_roles: z.array(z.enum(RESOURCE_ROLES)).max(9).default([]),
  })
  .refine(
    (form) =>
      (form.source_type === 'link' && Boolean(form.url?.trim()) && !form.file_id) ||
      (form.source_type === 'upload' && Boolean(form.file_id) && !form.url?.trim()),
    {
      message: 'A link needs its URL; an upload needs its file — never both',
      path: ['url'],
    },
  )
  .refine(
    (form) =>
      (form.visibility === 'roles' && form.allowed_roles.length > 0) ||
      (form.visibility !== 'roles' && form.allowed_roles.length === 0),
    {
      message: 'Choose at least one role for a role-limited resource',
      path: ['allowed_roles'],
    },
  )

export type ResourceForm = z.infer<typeof resourceFormSchema>

export const resourcePatchSchema = z.object({
  speaker: optionalText(36),
  speaker_name_override: z.string().trim().max(200).nullable().optional(),
  session: z.string().uuid('Choose a session').nullable().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  kind: z.enum(RESOURCE_KINDS).optional(),
  url: httpUrlSchema.nullable().optional(),
  file_id: optionalText(36),
  visibility: z.enum(RESOURCE_VISIBILITIES).optional(),
  allowed_roles: z.array(z.enum(RESOURCE_ROLES)).max(9).optional(),
})

export type ResourcePatch = z.infer<typeof resourcePatchSchema>

export const resourceDecisionSchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']),
})

export type ResourceDecision = z.infer<typeof resourceDecisionSchema>
/**
 * Fan feedback (AFC-828 phase 2). Submitted session-free through the
 * public proxy; the message floor is enforced here so the error points
 * at the form. Rating is 1-5; contact is for follow-up only.
 */
/** Configurable per-event feedback questions (0172). Stored on
 *  events.feedback_questions; the public page renders them by type. */
export const FEEDBACK_QUESTION_TYPES = [
  'text',
  'textarea',
  'number',
  'date',
  'email',
  'phone',
  'url',
  'radio',
  'checkbox',
  'select',
  'stars',
  'branch',
] as const

export const FEEDBACK_QUESTION_OPTION_TYPES = ['radio', 'checkbox', 'select'] as const

export function feedbackQuestionTypeHasOptions(type: string): boolean {
  return (FEEDBACK_QUESTION_OPTION_TYPES as readonly string[]).includes(type)
}

export type FeedbackQuestionType = (typeof FEEDBACK_QUESTION_TYPES)[number]

export const feedbackQuestionSchema = z.object({
  key: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(200),
  type: z.enum(FEEDBACK_QUESTION_TYPES),
  options: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  required: z.boolean().default(false),
  /** Let the responder add a free-text note beside their answer. */
  allow_note: z.boolean().optional(),
})

export type FeedbackQuestion = z.infer<typeof feedbackQuestionSchema>

export const feedbackFormSchema = z.object({
  name: optionalText(200),
  message: z.string().trim().max(2000).optional().default(''),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  contact: optionalText(200),
  /** Optional ticket code linking this feedback to a registration (0172). */
  ticket_code: optionalText(64),
  /** Answers keyed by feedback_questions[].key (0172). */
  answers: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
    )
    .optional(),
})

export type FeedbackForm = z.infer<typeof feedbackFormSchema>
const VISITOR_STATUSES = ['new', 'follow_up', 'converted', 'closed', 'declined'] as const

/** Where a visitor came from (AFC-907). Mirrors the 0063 CHECK exactly. */
export const VISITOR_SOURCES = [
  'outreach',
  'referral',
  'social_media',
  'event',
  'walk_in',
  'website',
  'other',
] as const

export const visitorFormSchema = z.object({
  branch: optionalText(36),
  visitor_first_name: z.string().trim().min(1, 'First name is required').max(120),
  visitor_last_name: z.string().trim().min(1, 'Last name is required').max(120),
  email: z
    .string()
    .trim()
    .refine((value) => value === '' || z.string().email().safeParse(value).success, {
      message: 'Expected an email address',
    })
    .optional(),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || /^(\+?234|0)[789][01]\d{8}$/.test(value), {
      message: 'Enter a valid phone number with country code',
    })
    .optional(),
  visit_date: dateSchema,
  event: optionalText(36),
  age_group: z.enum(['adult', 'youth', 'teen', 'child', 'unknown']).default('unknown'),
  invited_by: optionalText(36),
  follow_up_owner: optionalText(36),
  address: optionalText(500),
  campaign: optionalText(36),
  source: z.enum(VISITOR_SOURCES).optional(),
  next_follow_up_date: dateSchema
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  notes: optionalNote(),
  status: z.enum(VISITOR_STATUSES).default('new'),
})

export type VisitorForm = z.infer<typeof visitorFormSchema>

/**
 * Welfare case category (data-model §6.1 + live-portal union, AFC-472).
 * The spec set admits food/housing; the live portal only offers the subset
 * it renders. Both validate so existing Directus rows keep parsing; new rows
 * use the spec values.
 */
const WELFARE_CATEGORIES = [
  'medical',
  'financial',
  'food',
  'housing',
  'bereavement',
  'education',
  'other',
] as const

export const welfareCaseFormSchema = z.object({
  case_ref: z.string().trim().min(1, 'A case reference is required').max(64),
  branch: optionalText(36),
  person: optionalText(36),
  category: z.enum(WELFARE_CATEGORIES).default('other'),
  priority: z.enum(['low', 'medium', 'normal', 'high', 'urgent']).default('normal'),
  status: z
    .enum(['open', 'in_progress', 'pending_approval', 'resolved', 'closed'])
    .default('open'),
  confidentiality: z.enum(['branch', 'area']).default('branch'),
  title: optionalNote(),
  amount_requested: moneySchema,
  amount_assisted: moneySchema,
  assigned_to: optionalText(36),
  description: optionalNote(),
  outcome_notes: optionalNote(),
})

export type WelfareCaseForm = z.infer<typeof welfareCaseFormSchema>

/**
 * Freeform case note (AFC-472). Written to welfare_case_events as
 * event_type `note`: `detail` is the short timeline summary, `body` the
 * long freeform text. Either may be sent; at least one is required so an
 * empty timeline row is never stored.
 */
export const welfareNoteFormSchema = z
  .object({
    detail: optionalNote(),
    body: optionalNote(),
  })
  .refine((value) => (value.detail ?? '') !== '' || (value.body ?? '') !== '', {
    message: 'Write a summary or a note',
    path: ['detail'],
  })

export type WelfareNoteForm = z.infer<typeof welfareNoteFormSchema>

const CONTRIBUTION_TYPES = ['cash', 'goods', 'service'] as const
const CONTRIBUTION_STATUSES = ['proposed', 'pending', 'approved', 'disbursed'] as const

/**
 * A contribution record against a welfare case. `amount` is optional because
 * goods and services may have no cash value; a cash contribution is checked
 * again in the route, where the error can point at the amount input.
 */
export const welfareContributionFormSchema = z.object({
  contribution_type: z.enum(CONTRIBUTION_TYPES).default('cash'),
  amount: moneySchema.optional(),
  description: optionalNote(),
  contributor: optionalText(200),
  status: z.enum(CONTRIBUTION_STATUSES).default('pending'),
})

export type WelfareContributionForm = z.infer<typeof welfareContributionFormSchema>
