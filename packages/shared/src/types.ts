/**
 * Domain types.
 *
 * Field names are the Directus snake_case field names from
 * `docs/planning/data-model.md`, not camelCase. They are types on the wire, and
 * renaming them at the boundary would mean a translation layer nobody specified.
 *
 * These are the rows the portal reads. They are deliberately narrow: a field is
 * only here if a page in the current scope renders it. Adding a field here is a
 * statement that the portal has a reason to hold it in the browser, which for
 * anything on the §10.1 restricted list is a decision to make deliberately.
 */
import type { StaffRole } from './auth'

export interface Branch {
  id: string
  name: string
  code: string
  slug: string | null
  branch_type:
    | 'area'
    | 'main'
    | 'branch'
    | 'satellite'
    | 'full_fledged'
    | 'afwc'
    | 'semi_formed'
    | 'worship_centre'
    | 'other'
  parent_branch: string | null
  /** Hierarchy parent (data-model-expansion §2.3, required for new rows). */
  zone: string | null
  /** Denormalised via zone (Flow-maintained, hierarchy.denorm). */
  area: string | null
  type_label: 'FFC' | 'AFWC' | null
  pastor: string | null
  /** True when the linked Branch Pastor is acting in the office. */
  pastor_acting?: boolean
  map_pin: Record<string, unknown> | null
  outdoor_photo: string | null
  year_founded: number | null
  notable_history: string | null
  address: string | null
  city: string | null
  state: string | null
  phone: string | null
  email: string | null
  status: 'active' | 'inactive'
  sort: number | null
}

/** Area — top of the hierarchy (data-model-expansion §2.1). */
export interface Area {
  id: string
  name: string
  code: string
  overseer: string | null
  /** True when the linked Area Overseer is acting in the office. */
  overseer_acting?: boolean
  address: string | null
  outdoor_photo: string | null
  status: 'active' | 'inactive'
  sort: number | null
}

/** Zone — six per area (data-model-expansion §2.2). */
export interface Zone {
  id: string
  area: string
  name: string
  code: string
  leader: string | null
  /** True when the linked Zonal Pastor/Leader is acting in the office. */
  leader_acting?: boolean
  address: string | null
  outdoor_photo: string | null
  year_started: number | null
  status: 'active' | 'inactive'
  sort: number | null
}

/** Bible Study Centre — a congregation under a parent branch (§2.4). */
export interface BibleStudyCentre {
  id: string
  name: string
  code: string
  parent_branch: string
  /** Denorm (Flow-maintained). */
  zone: string | null
  leader: string | null
  location: string | null
  address: string | null
  property_type: 'church' | 'school' | 'warehouse' | 'other' | null
  property_owner: string | null
  year_founded: number | null
  history: string | null
  average_attendance: number | null
  photo: string | null
  status: 'active' | 'inactive'
}

/** Conference Centre — a large meeting venue (§2.5). */
export interface ConferenceCentre {
  id: string
  name: string
  code: string
  zone: string | null
  branch: string | null
  location: string | null
  address: string | null
  leader: string | null
  avs_count: number | null
  elementary_count: number | null
  year_started: number | null
  headcount: number | null
  photo: string | null
  status: 'active' | 'inactive'
}

/** Sunday School class under a branch/zone (§2.6, UX round 4 levels).
 *
 * Level model: every branch member sits in one level class — Elementary
 * (2-13), Intermediate (13-18), Adult (18+), Sign Language, Nursing
 * Parent — optionally broken into sub-classes (language: Igbo / Yoruba /
 * Hausa; cohort: Intermediate Girls, Yoruba Odokunrin (Boys)). Levels are
 * conventions over class_name + parent class, not a migration: the level
 * and parent linkage ride `level` / `parent_class` fields when present and
 * fall back to name matching, so old rows keep working.
 */
export type SundaySchoolLevel = 'elementary' | 'junior' | 'senior'

export type SundaySchoolLanguage =
  'english' | 'yoruba' | 'igbo' | 'sign_language' | 'other'

export interface SundaySchoolClass {
  id: string
  class_name: string
  branch: string | null
  /** Denorm (Flow-maintained). */
  zone: string | null
  /** Legacy standing teacher; weekly registers carry the teacher of the day. */
  teacher: string | null
  students_count: number | null
  status: 'active' | 'inactive'
  /** Section (0149): elementary 2-12, junior 13-17, senior 18+. */
  level?: SundaySchoolLevel | null
  /** Inclusive age band for strict enrolment; null = unbounded on that side. */
  age_min?: number | null
  age_max?: number | null
  language?: SundaySchoolLanguage | string | null
  /** Who the class is for: all, male or female. */
  gender?: 'all' | 'male' | 'female' | null
  /** Area-wide classes carry area + null branch (placement parity). */
  area?: string | null
  parent_class?: string | null
}

export interface SundaySchoolRegister {
  id: string
  class: string
  branch: string | null
  zone: string | null
  service_date: string
  teacher_person: string | null
  notes: string | null
  created_at?: string | null
}

export interface SundaySchoolEnrolment {
  id: string
  person: string
  class: string
  branch: string | null
  zone: string | null
  enrolled_at?: string | null
}

export interface SundaySchoolAttendanceRow {
  id: string
  register: string
  person: string
  branch: string | null
  zone: string | null
  present: boolean
}

/** AVS centre — a weekday/school-based outreach centre (§2.7). */
export interface AvsCentre {
  id: string
  centre_name: string
  branch: string
  address: string | null
  school_contact_name: string | null
  school_contact_phone: string | null
  contact_person: string | null
  status: 'regular' | 'paused'
  type: 'primary' | 'secondary' | 'others' | null
  notes: string | null
  photo: string | null
}

/**
 * Campus institution reference only (data-model-expansion §7.1 lite).
 * Full campus care stays in Slice 5; this row exists so a branch/zone page
 * can name the institution without forking the student model.
 */
export interface CampusInstitution {
  id: string
  name: string
  town: string | null
  state: string | null
  coordinator: string | null
  notes: string | null
  status: 'active' | 'inactive'
}

export interface Department {
  id: string
  name: string
  code: string | null
  /** Level above (0167): branch dept -> zone dept -> area dept. */
  parent_department?: string | null
  department_type:
    | 'youth'
    | 'teens'
    | 'worship'
    | 'welfare'
    | 'outreach'
    | 'children'
    | 'media'
    | 'ushering'
    | 'admin'
    | 'group'
    | 'music'
    | 'security'
    | 'kitchen'
    | 'sanitation'
    | 'library'
    | 'elementary'
  /** Null means an area-wide department (data-model §2.2). */
  branch: string | null
  /** Zone scope (AFC-593, migration 0027). Null unless zone-level. */
  zone: string | null
  /** Area scope (AFC-593, migration 0027). Set for area-level rows incl. Groups 1-4. */
  area: string | null
  leader_person: string | null
  /** True when the linked Department/Group Leader is acting in the office. */
  leader_acting?: boolean
  /** Additional member role names configured for this department (0239). */
  custom_roles?: string[] | null
  description: string | null
  status: 'active' | 'inactive'
  funds_enabled?: boolean
}

export type MembershipStatus =
  'member' | 'regular_attendee' | 'visitor' | 'youth' | 'child' | 'staff' | 'inactive'

export interface Person {
  id: string
  first_name: string
  last_name: string
  preferred_name: string | null
  other_names: string | null
  gender: 'male' | 'female' | 'unspecified'
  /** Null for records created without one. Restricted read — §10.1. */
  date_of_birth: string | null
  /** Derived from DOB by a Flow, never hand-edited (data-model §2.3). */
  is_minor: boolean | null
  phone: string | null
  email: string | null
  address: string | null
  household: string | null
  /** Member's place in the family (AFC-590, migration 0026). Null for rows
   *  written before the wizard. */
  household_role: 'head_of_household' | 'spouse' | 'child' | 'relative' | null
  branch: string | null
  /** Home Bible Study Centre (AFC-771, migration 0041). Null when unset. */
  bsc: string | null
  membership_status: MembershipStatus
  member_since: string | null
  guardian: string | null
  consent_data: boolean
  consent_media: boolean
  consent_signed_at: string | null
  /** Last annual "still correct" confirmation (AFC-1367). Null = never. */
  profile_verified_at?: string | null
  status:
    'active' | 'archived' | 'deceased' | 'left' | 'unknown' | 'disciplined' | 'retired'
  /** Portrait slot (AFC-864): Directus file id, served proxied. Null when unset. */
  photo_file: string | null
  /** HQ portal worker id (worker register WID, migration 0127). Reserved as
   *  the join key for the future HQ integration; never hand-edited. */
  hq_worker_id?: string | null
  /** Directus creation stamp. Selected only where recency is rendered. */
  created_at?: string | null
  /** Member-supplied overwrite awaiting office verification (migration 0133).
   *  Set by the membership intake and member self-service routes whenever
   *  submitted values replace stored ones; cleared by staff after review. */
  profile_review_pending?: boolean | null
  /** When the pending review flag was last raised. */
  profile_review_at?: string | null
  /** Staff free tags for bulk triage (migration 0132). Lowercase, deduped. */
  tags?: string[] | null
  /** Worker departments with appointment year from the church register
   *  (migration 0136), e.g. ["Teacher (2019)"]. Stamped on worker-claim
   *  approval; backfilled by WID match. */
  worker_roles?: string[] | null
  /** Welcome-email confirm link clicked. Null = unverified (migration 0139). */
  email_verified_at?: string | null
  /** WhatsApp delivery receipt reached this number. Null = unverified. */
  phone_verified_at?: string | null
  /** Hard-bounced email (migration 0258). Sending is blocked until corrected. */
  email_bounced?: boolean
  email_bounced_at?: string | null
  email_bounce_type?: 'hard' | 'mailbox_full' | 'soft' | null
  email_bounce_code?: string | null
  email_bounce_reason?: string | null
  email_bounce_address?: string | null
  /** Telegram personal chat id for scoped pastor reports (Dec 2026). */
  telegram_chat_id?: string | null
  telegram_report_mode?: 'staff' | 'full' | 'youth_only' | 'none' | null
  /** Membership profile (AFC-1355). Optional on old rows. */
  alternate_phone?: string | null
  address_house_number?: string | null
  address_street?: string | null
  address_bus_stop?: string | null
  address_landmark?: string | null
  address_lga?: string | null
  address_city?: string | null
  address_state?: string | null
  address_country?: string | null
  address_latitude?: number | string | null
  address_longitude?: number | string | null
  marital_status?: string | null
  marriage_date?: string | null
  occupation?: string | null
  years_experience?: number | null
  employment_status?: string | null
  education_level?: string | null
  primary_level?: string | null
  secondary_level?: string | null
  secondary_department?: string | null
  post_secondary_status?: string | null
  post_secondary_level?: string | null
  sunday_school_class?: string | null
  sunday_school_class_updated_at?: string | null
  education_class_as_of?: string | null
  undergraduate_level?: string | null
  admission_year?: number | null
  course_of_study?: string | null
  institution?: string | null
  graduation_year?: number | null
  post_tertiary_status?: string | null
  member_origin?: string | null
  other_area?: string | null
  other_branch?: string | null
  person_type?: 'visitor' | 'member' | null
  professional_status?: string | null
}

export interface Household {
  id: string
  name: string | null
  branch: string | null
  /** Denorm for scoping (data-model-expansion §4.1, Flow-maintained). */
  zone: string | null
  household_head: string | null
  address: string | null
  /** Structured address (AFC-771); legacy `address` stays the readable copy. */
  address_1: string | null
  address_2: string | null
  city: string | null
  state: string | null
  zip: string | null
  country: string | null
  /** Decimal degrees; staff-only read via the household read grant. */
  latitude: number | null
  longitude: number | null
  phone: string | null
  primary_contact: string | null
  notes: string | null
  /** Couples' wedding date (data-model-expansion §4.1). */
  wedding_date: string | null
  /** Single-parent household tag (0182). */
  single_parent?: boolean | null
  status: 'active' | 'archived'
  /** Portrait slot (AFC-864): Directus file id, served proxied. Null when unset. */
  photo_file: string | null
}

export interface EventRecord {
  id: string
  title: string
  slug: string | null
  summary: string | null
  description: string | null
  guidelines_url: string | null
  guidelines_summary: string | null
  event_type:
    'service' | 'summit' | 'camp' | 'training' | 'outreach' | 'social' | 'youth' | 'other'
  audience?: 'all' | 'youth'
  /** Physical (venue), virtual (meeting link) or hybrid (venue + link). */
  event_mode: 'physical' | 'virtual' | 'hybrid'
  /** Virtual meeting URL; null for physical events. */
  meeting_link: string | null
  /** Null is an area-wide event (data-model §3.1). */
  branch: string | null
  start_at: string
  end_at: string
  location: string | null
  address: string | null
  /** Null means unlimited capacity. */
  capacity: number | null
  /** Residential event: shows Accommodation and shares room details at check-in. */
  is_residential: boolean
  /** Area-wide event held at one location; skip branch-by-branch trackers (batch 171). */
  single_location?: boolean
  waitlist_enabled: boolean
  registration_open: boolean
  registration_opens_at: string | null
  registration_closes_at: string | null
  fee_amount: string | null
  currency: 'NGN' | 'USD' | 'GBP' | null
  payments_enabled: boolean
  requires_guardian_consent: boolean
  collect_medical: boolean
  age_min: number | null
  age_max: number | null
  visibility: 'public' | 'branch' | 'internal'
  invite_a_friend_enabled?: boolean
  is_private?: boolean
  private_roles?: string[]
  status: 'draft' | 'published' | 'closed' | 'cancelled'
  /**
   * AFC-871 per-section marks (migration 0045). Fail-closed default
   * `private`; the public feed serves a section only at `public`.
   */
  registration_visibility: 'draft' | 'private' | 'public' | 'login' | 'custom'
  speakers_visibility: 'draft' | 'private' | 'public' | 'login' | 'custom'
  resources_visibility: 'draft' | 'private' | 'public' | 'login' | 'custom'
  schedule_visibility: 'draft' | 'private' | 'public' | 'login' | 'custom'
  /**
   * Kiosk session picker scope (migration 0137). Optional until the column
   * lands everywhere: the kiosk and the event form both default to
   * `today_or_upcoming` when it is absent.
   */
  kiosk_session_scope?: 'today' | 'today_or_upcoming' | 'all_upcoming'
  /** Check-in window settings (migration 0247). */
  checkin_opens_minutes_before?: number | null
  session_checkin_cutoff_minutes_after_start?: number
  session_list_hide_minutes_after_end?: number
  /** AFC-871 programme sections (jsonb arrays, staff-managed). */
  speakers: Array<Record<string, unknown>>
  resources: Array<Record<string, unknown>>
  schedule: Array<Record<string, unknown>>
  /** Recurring series (0100). */
  series_id?: string | null
  is_series?: boolean
  recurrence?: 'none' | 'weekly' | 'monthly'
  recurrence_until?: string | null
  registration_mode?: 'list' | 'none'
  feedback_enabled?: boolean
  feedback_whatsapp_mode?: boolean
  feedback_questions?: Array<Record<string, unknown>>
  report_fields?: Array<Record<string, unknown>>
}

export type RegistrationStatus =
  'pending' | 'confirmed' | 'waitlisted' | 'cancelled' | 'attended' | 'no_show'

/**
 * How a registrant participates in the programme (AFC-1352).
 *
 * This is a staff-owned operational label, separate from the ticket status:
 * a speaker or volunteer still has a pending/confirmed/attended seat. The
 * list column and the comms segments both read this one field.
 */
export const PARTICIPANT_CATEGORIES = [
  'participant',
  'speaker',
  'guest',
  'senior_friend',
  'volunteer',
] as const

export type ParticipantCategory = (typeof PARTICIPANT_CATEGORIES)[number]

export const PARTICIPANT_CATEGORY_LABELS: Record<ParticipantCategory, string> = {
  participant: 'Participant',
  speaker: 'Speaker',
  guest: 'Guest / Assistant',
  senior_friend: 'Senior friend',
  volunteer: 'Volunteer',
}

export function isParticipantCategory(value: unknown): value is ParticipantCategory {
  return (
    typeof value === 'string' &&
    (PARTICIPANT_CATEGORIES as readonly string[]).includes(value)
  )
}

export interface EventRegistration {
  id: string
  event: string
  person: string | null
  registrant_first_name: string
  registrant_last_name: string
  gender?: 'male' | 'female' | 'unspecified' | null
  email: string | null
  phone: string | null
  date_of_birth: string | null
  age_group: 'adult' | 'youth' | 'teen' | 'child' | 'unknown'
  branch: string | null
  guardian_name: string | null
  guardian_phone: string | null
  guardian_email: string | null
  guardian_consent: boolean
  consent_signed_at: string | null
  /** Restricted read — §10.1. */
  medical_notes: string | null
  /** Restricted read — §10.1. */
  allergies: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  amount_expected: string | null
  amount_paid: string | null
  payment_status: 'not_required' | 'pending' | 'paid' | 'refunded' | null
  payment_reference: string | null
  ticket_code: string | null
  registration_status: RegistrationStatus
  participant_category: ParticipantCategory
  /** Secondary tags beyond the primary category (0129); may be absent on older reads. */
  extra_categories?: ParticipantCategory[] | null
  source: 'public_form' | 'staff'
  created_at: string
}

export type AttendanceSessionType =
  | 'sunday_service'
  | 'midweek'
  | 'event'
  | 'camp'
  | 'department'
  | 'sunday_school'
  | 'elementary'
  | 'devotional'
  | 'youth_service'
  | 'revival_service'
  | 'special'
  | 'breakout'
  | 'panel'
  | 'talk'
  | 'q_and_a'
  | 'workshop'
  | 'worship'
  | 'other'
  | 'prayer_room'
  | 'bible_study'
  | 'conference_centre'
  | 'meal'

export interface AttendanceSession {
  id: string
  branch: string | null
  /** Denorm for scoping (data-model-expansion §3.2, Flow-maintained). */
  zone: string | null
  /** Nullable BSC-level service (data-model-expansion §3.2). */
  bsc: string | null
  session_date: string
  session_type: AttendanceSessionType
  service: string | null
  event: string | null
  session_name: string
  start_time: string | null
  end_time: string | null
  venue: string | null
  speaker: string | null
  headcount_total: number | null
  headcount_men: number | null
  headcount_women: number | null
  headcount_children: number | null
  recorded_by: string | null
  recorded_at: string | null
}

export interface AttendanceRecord {
  id: string
  session: string
  person: string | null
  attendee_name: string | null
  attendance_category: 'member' | 'visitor' | 'child' | 'other' | null
  recorded_by: string | null
  recorded_at: string | null
}

/**
 * Sunday service header (data-model §4.3, AFC-473). `zone` is denorm via
 * branch (Flow services.denorm); `total_attendance` is copied from the
 * linked attendance session by Flow services.total, never hand-edited.
 * `service_type` is the §4.3 service set, not the §3.1 session set.
 */
export interface SundayService {
  id: string
  branch: string
  zone: string | null
  service_date: string
  service_time: string | null
  service_type: 'sunday' | 'midweek' | 'special' | 'camp'
  theme: string | null
  preacher: string | null
  expected_attendance: number | null
  total_attendance: number | null
  status: 'planned' | 'completed'
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/**
 * Roster row (data-model §4.4, AFC-473). `branch` is denorm from the
 * service for §10 scoping.
 */
export interface ServiceAssignment {
  id: string
  service: string
  person: string
  role:
    | 'worship_leader'
    | 'preacher'
    | 'usher'
    | 'media'
    | 'sound'
    | 'children'
    | 'welcome'
    | 'prayer'
    | 'offering'
    | 'communion'
  branch: string | null
  status: 'invited' | 'confirmed' | 'declined'
  notes: string | null
  created_by: string | null
  created_at: string
}

/** Explicit service audit (AFC-473; welfare_case_events precedent). */
export interface SundayServiceEvent {
  id: string
  service: string
  event_type: 'created' | 'assigned' | 'status_changed' | 'note'
  detail: string | null
  actor_user: string | null
  created_at: string
}

export type VisitorStatus = 'new' | 'follow_up' | 'converted' | 'closed' | 'declined'

/**
 * Newcomer journey fields (AFC-471, data-model-v4 §2.1 deltas). All optional
 * so rows written before the journey slice still parse; `follow_up_owner`
 * is the single owner field (the PRD `welfare_officer` maps to it -- no
 * second column by design). Status enum deliberately unchanged (see the
 * 0008 migration header): conversion sets `converted` + `person`.
 */
export interface VisitorJourney {
  journey_stage: string | null
  journey_stage_entered_at: string | null
  journey_started_at: string | null
  pack_checklist: string[]
  dropoff_outcome:
    | 'pending'
    | 'address_confirmed'
    | 'moved'
    | 'not_home'
    | 'declined'
    | 'wrong_number'
    | null
  dropoff_visited_at: string | null
  next_check_in_at: string | null
  last_contact_at: string | null
  last_contact_channel:
    'whatsapp' | 'sms' | 'phone' | 'visit' | 'in_person' | 'none' | null
  welfare_officer_assigned_at: string | null
}

export interface VisitorFollowUp {
  id: string
  visitor: string
  branch: string | null
  contact_at: string
  contact_channel: 'whatsapp' | 'sms' | 'phone' | 'visit' | 'in_person'
  outcome:
    | 'reached'
    | 'no_answer'
    | 'requested_visit'
    | 'needs_support'
    | 'declined'
    | 'moved'
    | 'wrong_number'
    | 'integrated'
  /** Restricted read -- data-model-v4 §5. */
  notes: string | null
  welfare_case: string | null
  next_step: string | null
  next_follow_up_at: string | null
  logged_by: string | null
  communication: string | null
}

export interface VisitorJourneyTransition {
  id: string
  visitor: string
  from_stage: string | null
  to_stage: string
  entered_at: string
  logged_by: string | null
  note: string | null
}

export interface Visitor extends Partial<VisitorJourney> {
  id: string
  branch: string | null
  visitor_first_name: string
  visitor_last_name: string
  email: string | null
  phone: string | null
  visit_date: string
  event: string | null
  age_group: 'adult' | 'youth' | 'teen' | 'child' | 'unknown'
  invited_by: string | null
  person: string | null
  status: VisitorStatus
  follow_up_owner: string | null
  next_follow_up_date: string | null
  notes: string | null
  address: string | null
  campaign: string | null
  source: string | null
  is_cross_branch_visit: boolean | null
}

export interface WelfareCase {
  id: string
  case_ref: string
  branch: string | null
  person: string | null
  category:
    'medical' | 'financial' | 'food' | 'housing' | 'bereavement' | 'education' | 'other'
  priority: 'low' | 'medium' | 'normal' | 'high' | 'urgent' | null
  status: 'open' | 'in_progress' | 'pending_approval' | 'resolved' | 'closed' | null
  /** Confidentiality scope (data-model §6.1, AFC-472): branch or area. */
  confidentiality: 'branch' | 'area' | null
  title: string | null
  amount_requested: string | null
  amount_assisted: string | null
  assigned_to: string | null
  /** Restricted read — §10.1. */
  description: string | null
  /** Restricted read — §10.1. */
  outcome_notes: string | null
  opened_at: string | null
  closed_at: string | null
}

/**
 * Welfare audit row (data-model §6.3, AFC-472). `detail` is the short
 * timeline summary; `body` the nullable freeform note text. `actor_user`
 * is the audit actor (auto-set to the session user by the portal routes).
 */
export interface WelfareCaseEvent {
  id: string
  case: string
  event_type:
    | 'created'
    | 'status_changed'
    | 'status'
    | 'updated'
    | 'assigned'
    | 'note'
    | 'contribution_added'
    | 'contribution'
    | 'contribution_status'
  detail: string | null
  body: string | null
  actor_user: string | null
  created_at: string | null
}

/** Directus user row projected onto the custom fields from data-model §7.1. */
export interface PortalUserRecord {
  id: string
  email: string
  first_name: string | null
  staff_role: StaffRole
  branch: string | null
  branch_ids: string[]
  department_ids: string[]
  person: string | null
  /** Area scope (data-model-expansion §8.5). */
  area: string | null
  /** Single-zone scope (data-model-expansion §8.5). */
  zone: string | null
  /** Multi-zone scope, Flow-synced (data-model-expansion §8.5). */
  zone_ids: string[]
}

/**
 * Delivery log + consent (AFC-479, data-model-v4 §4.6-§4.7, ADR-0009).
 * The single delivery-log header for every message: manual sends, campaign
 * sends, invite sends and welcome-form sends all land here.
 */
export interface Communication {
  id: string
  source_kind: 'manual' | 'campaign' | 'invite' | 'welcome_form' | 'birthday_webhook'
  campaign: string | null
  campaign_step: string | null
  campaign_run: string | null
  event_invite: string | null
  consent_policy: 'marketing_only' | 'operational_essential' | 'mixed' | null
  branch: string | null
  status: 'queued' | 'sending' | 'sent' | 'partial' | 'failed' | 'cancelled'
  estimated_cost: string | null
  created_by: string | null
  created_at: string | null
}

export type ConsentBasis =
  'explicit_opt_in' | 'guardian' | 'legitimate_interest' | 'inviter_vouched' | 'none'

export type ExclusionReason =
  | 'no_consent'
  | 'minor_no_guardian_consent'
  | 'opted_out'
  | 'invalid_contact'
  | 'dnc'
  | 'over_cap'

/**
 * One row per recipient. A send state (queued/sent/delivered/read) always
 * carries a real consent_basis; an excluded row carries basis 'none' plus an
 * exclusion_reason. contact_value, error_detail and provider_message_id are
 * restricted reads (data-model-v4 §5.1).
 */
export interface CommunicationRecipient {
  id: string
  communication: string
  contact_value: string | null
  contact_hash: string | null
  channel: 'whatsapp' | 'sms' | 'email'
  consent_basis: ConsentBasis
  message_rendered: string | null
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'excluded'
  exclusion_reason: ExclusionReason | null
  provider_message_id: string | null
  error_detail: string | null
  sent_at: string | null
  delivered_at: string | null
  read_at: string | null
  created_at: string | null
}

export interface MessageTemplate {
  id: string
  key: string
  channel: 'whatsapp' | 'sms' | 'email'
  category:
    | 'marketing'
    | 'operational'
    | 'event_invitation'
    | 'greeting'
    | 'memory_verse'
    | 'service_reminder'
    | 'fallback'
  rotation_key: string | null
  approval_status: 'draft' | 'submitted' | 'pending_provider' | 'approved' | 'rejected'
  provider_template_id: string | null
  body: string
  variables: string[]
  active: boolean
  branch: string | null
}

export interface ConsentRecord {
  id: string
  person: string | null
  contact_hash: string | null
  channel: 'whatsapp' | 'sms' | 'email'
  granted: boolean
  consent_type: 'channel' | 'marketing_invite'
  basis:
    | 'explicit_opt_in'
    | 'guardian'
    | 'legitimate_interest'
    | 'inviter_vouched'
    | 'not_applicable'
  related_invite: string | null
  method: 'paper' | 'digital' | 'verbal_recorded' | null
  expires_at: string | null
  captured_at: string | null
}
