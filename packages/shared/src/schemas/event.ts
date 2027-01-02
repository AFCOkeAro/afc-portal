/**
 * Events.
 *
 * `start_at` before `end_at` is a cross-field rule, so it lives in
 * `superRefine` rather than on either field. A single-field rule would let a
 * form submit a service that ends before it starts.
 */
import { z } from 'zod'
import {
  dateSchema,
  dateTimeSchema,
  moneySchema,
  optionalNote,
  optionalText,
} from './common'

const EVENT_TYPES = [
  'service',
  'summit',
  'camp',
  'training',
  'outreach',
  'social',
  'youth',
  'other',
] as const

const CURRENCIES = ['NGN', 'USD', 'GBP'] as const

/**
 * AFC-871 per-section visibility. `login`/`custom` are stored marks that
 * fail closed on the signed-out surface (the public feed predicate is
 * `= 'public'` only); `custom` has no audience model behind it yet, so it
 * never serves publicly until a reviewed slice models the audience.
 */
export const SECTION_VISIBILITIES = [
  'draft',
  'private',
  'public',
  'login',
  'custom',
] as const

export type SectionVisibility = (typeof SECTION_VISIBILITIES)[number]

export const EVENT_PRIVATE_ROLE_OPTIONS = [
  { value: 'super_admin', label: 'Super admin' },
  { value: 'area_admin', label: 'Area admin' },
  { value: 'zone_admin', label: 'Zone admin' },
  { value: 'branch_admin', label: 'Branch admin' },
  { value: 'registration_assistant', label: 'Registration assistant' },
  { value: 'registration_desk', label: 'Registration desk' },
  { value: 'department_leader', label: 'Department leader' },
  { value: 'volunteer', label: 'Volunteer' },
] as const

export const eventFormSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(200),
    summary: optionalText(500),
    description: optionalNote(),
    /** Public guidelines page and the short bullets shown before registering. */
    guidelines_url: optionalText(500),
    guidelines_summary: optionalText(2000),
    event_type: z.enum(EVENT_TYPES).default('other'),
    audience: z.enum(['all', 'youth']).default('all'),
    /** Physical events carry a venue; virtual events carry a meeting link. */
    event_mode: z.enum(['physical', 'virtual', 'hybrid']).default('physical'),
    /** Virtual meeting URL. Required when event_mode is virtual. */
    meeting_link: optionalText(500),
    /** Omitted for an area-wide event (data-model §3.1). */
    branch: optionalText(36),
    start_at: dateTimeSchema,
    end_at: dateTimeSchema,
    location: optionalText(255),
    address: optionalNote(),
    /** Absent means unlimited capacity. */
    capacity: z.coerce.number().int().min(0).optional(),
    /** Residential event opens the Accommodation tab (AFC-1369). */
    is_residential: z.boolean().default(false),
    /**
     * One-location event (batch 171): an area-wide event held once at a
     * single venue rather than in every branch. Branch-by-branch
     * completeness trackers should not mark the other branches missing.
     */
    single_location: z.boolean().default(false),
    waitlist_enabled: z.boolean().default(false),
    registration_opens_at: dateTimeSchema
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    registration_closes_at: dateTimeSchema
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    /**
     * Check-in windows (migration 0247): open event check-in N minutes before
     * start (blank = any time); close session check-in N minutes after the
     * session starts; hide ended sessions N minutes after they end unless
     * the session requires a return scan.
     */
    checkin_opens_minutes_before: z.preprocess(
      (value) =>
        value === '' || value === null || value === undefined ? undefined : value,
      z.coerce.number().int().min(0).max(10080).optional(),
    ),
    session_checkin_cutoff_minutes_after_start: z.coerce
      .number()
      .int()
      .min(0)
      .max(1440)
      .default(30),
    session_list_hide_minutes_after_end: z.coerce
      .number()
      .int()
      .min(0)
      .max(1440)
      .default(30),
    fee_amount: moneySchema,
    currency: z.enum(CURRENCIES).default('NGN'),
    // AFC-830: charging is opt-in per event. The fee/currency fields below
    // only render when this is on; the route stores whatever the form
    // sends, so an off event simply never sends a fee.
    payments_enabled: z.boolean().default(false),
    requires_guardian_consent: z.boolean().default(false),
    collect_medical: z.boolean().default(false),
    age_min: z.coerce.number().int().min(0).optional(),
    age_max: z.coerce.number().int().min(0).optional(),
    visibility: z.enum(['public', 'branch', 'internal']).default('branch'),
    /** Invite-a-Friend switch for this event (0183; default on). */
    invite_a_friend_enabled: z.boolean().default(true),
    /** Private event: only selected staff roles (plus super_admin) can access it. */
    is_private: z.boolean().default(false),
    private_roles: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
    status: z.enum(['draft', 'published', 'closed', 'cancelled']).default('draft'),
    /**
     * AFC-871: per-section marks. Fail-closed default `private`; the 0045
     * backfill opens them on already-public events. Staff editors set each
     * section explicitly; the public feed serves a section only at `public`.
     */
    registration_visibility: z.enum(SECTION_VISIBILITIES).default('private'),
    speakers_visibility: z.enum(SECTION_VISIBILITIES).default('private'),
    resources_visibility: z.enum(SECTION_VISIBILITIES).default('private'),
    schedule_visibility: z.enum(SECTION_VISIBILITIES).default('private'),
    /** Recurring series (0100). The parent is created by the route. */
    recurrence: z.enum(['none', 'weekly', 'monthly']).default('none'),
    // The form sends '' when recurrence is none. Normalise it before the
    // date regex, or every edit of a non-recurring event fails validation.
    recurrence_until: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      dateSchema.optional(),
    ),
    /** 'none' means no registration list, but feedback and attendance still apply. */
    registration_mode: z.enum(['list', 'none']).default('list'),
    feedback_enabled: z.boolean().default(false),
    /** Collect participant feedback through WhatsApp replies (Dec 2026). */
    feedback_whatsapp_mode: z.boolean().default(false),
    /** Per-event feedback questions (0172); loose records like sections. */
    feedback_questions: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
    /** Per-day unit-report questions (0174); loose records like sections. */
    report_fields: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
    /**
     * AFC-871 slice 2: programme section content (staff-managed jsonb
     * arrays). Optional so existing drafts validate and older staff forms
     * that omit the keys cannot wipe stored sections; toEventPayload only
     * sends the keys the form actually carries. No relational behaviour
     * behind these yet — no per-speaker registration, no stock counts.
     */
    speakers: z.array(z.record(z.string(), z.unknown())).optional(),
    resources: z.array(z.record(z.string(), z.unknown())).optional(),
    schedule: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .superRefine((form, ctx) => {
    if (Date.parse(form.end_at) <= Date.parse(form.start_at)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_at'],
        message: 'The event must end after it starts',
      })
    }
    if (form.registration_opens_at && form.registration_closes_at) {
      if (
        Date.parse(form.registration_closes_at) <= Date.parse(form.registration_opens_at)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['registration_closes_at'],
          message: 'Registration must close after it opens',
        })
      }
    }
    if (form.age_min !== undefined && form.age_max !== undefined) {
      if (form.age_max < form.age_min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['age_max'],
          message: 'The maximum age must not be below the minimum age',
        })
      }
    }
    if (form.recurrence !== 'none' && !form.recurrence_until) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recurrence_until'],
        message: 'Choose the date the series ends',
      })
    }
    if (form.recurrence_until) {
      const startDay = new Date(form.start_at).toISOString().slice(0, 10)
      if (form.recurrence_until < startDay) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['recurrence_until'],
          message: 'The series must end on or after its first occurrence',
        })
      }
    }
    if (form.event_mode === 'virtual' && !form.meeting_link?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['meeting_link'],
        message: 'Add the meeting link for a virtual event',
      })
    }
    if (form.is_private && form.private_roles.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['private_roles'],
        message: 'Pick at least one role that can access this private event',
      })
    }
  })

export type EventForm = z.infer<typeof eventFormSchema>
export type EventFormInput = z.input<typeof eventFormSchema>

/**
 * Is registration open right now?
 *
 * `registration_open` is described in data-model §3.1 as "derived from window,
 * but overridable". An override is the staff member's decision and wins; with no
 * override the window decides.
 */
export function isRegistrationOpen(
  event: {
    registration_open?: boolean
    registration_opens_at?: string | null
    registration_closes_at?: string | null
  },
  now: Date = new Date(),
): boolean {
  if (typeof event.registration_open === 'boolean') return event.registration_open
  const opens = event.registration_opens_at
  const closes = event.registration_closes_at
  if (!opens && !closes) return true
  const at = now.getTime()
  if (opens && at < Date.parse(opens)) return false
  if (closes && at > Date.parse(closes)) return false
  return true
}

/** Does a person of this age fall inside the event's eligibility window? */
export function isAgeEligible(
  event: { age_min?: number | null; age_max?: number | null },
  age: number | null,
): boolean {
  if (age === null) return true
  if (event.age_min != null && age < event.age_min) return false
  if (event.age_max != null && age > event.age_max) return false
  return true
}

export function toEventPayload(form: EventForm): Record<string, unknown> {
  return {
    title: form.title,
    summary: form.summary ?? null,
    description: form.description ?? null,
    guidelines_url: form.guidelines_url ?? null,
    guidelines_summary: form.guidelines_summary ?? null,
    event_type: form.event_type,
    audience: form.audience,
    event_mode: form.event_mode,
    meeting_link:
      form.event_mode === 'virtual' || form.event_mode === 'hybrid'
        ? (form.meeting_link ?? null)
        : null,
    branch: form.branch ?? null,
    start_at: form.start_at,
    end_at: form.end_at,
    // A virtual event has no venue and no seat count. Clear both even if a
    // stale form still carries values from before the mode was switched.
    location: form.event_mode === 'virtual' ? null : (form.location ?? null),
    address: form.event_mode === 'virtual' ? null : (form.address ?? null),
    capacity: form.event_mode === 'virtual' ? null : (form.capacity ?? null),
    waitlist_enabled: form.waitlist_enabled,
    registration_opens_at: form.registration_opens_at ?? null,
    registration_closes_at: form.registration_closes_at ?? null,
    checkin_opens_minutes_before: form.checkin_opens_minutes_before ?? null,
    session_checkin_cutoff_minutes_after_start:
      form.session_checkin_cutoff_minutes_after_start ?? 30,
    session_list_hide_minutes_after_end: form.session_list_hide_minutes_after_end ?? 30,
    fee_amount: form.fee_amount,
    currency: form.currency,
    payments_enabled: form.payments_enabled,
    requires_guardian_consent: form.requires_guardian_consent,
    collect_medical: form.collect_medical,
    is_residential: form.event_mode === 'virtual' ? false : form.is_residential,
    single_location: form.single_location === true,
    age_min: form.age_min ?? null,
    age_max: form.age_max ?? null,
    visibility: form.is_private ? 'internal' : form.visibility,
    invite_a_friend_enabled: form.invite_a_friend_enabled,
    is_private: form.is_private,
    private_roles: form.is_private ? form.private_roles : [],
    status: form.status,
    registration_visibility: form.registration_visibility,
    speakers_visibility: form.speakers_visibility,
    resources_visibility: form.resources_visibility,
    schedule_visibility: form.schedule_visibility,
    recurrence: form.recurrence,
    recurrence_until: form.recurrence_until ?? null,
    registration_mode: form.registration_mode,
    feedback_enabled: form.feedback_enabled,
    feedback_whatsapp_mode: form.feedback_whatsapp_mode,
    ...(form.feedback_questions !== undefined
      ? { feedback_questions: form.feedback_questions }
      : {}),
    ...(form.report_fields !== undefined ? { report_fields: form.report_fields } : {}),
    // AFC-871 slice 2: only send section arrays the form actually carries,
    // so an older staff form that knows nothing about sections cannot wipe
    // them to [] by omitting the keys.
    ...(form.speakers !== undefined ? { speakers: form.speakers } : {}),
    ...(form.resources !== undefined ? { resources: form.resources } : {}),
    ...(form.schedule !== undefined ? { schedule: form.schedule } : {}),
  }
}
