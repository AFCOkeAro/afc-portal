import type {
  AttendanceRecord,
  AttendanceSession,
  Blessing,
  BlessingEvent,
  BlessingRecipient,
  Branch,
  Celebration,
  CelebrationEvent,
  CustomFormFieldDef,
  Department,
  EventRecord,
  EventRegistration,
  Household,
  Person,
  ServiceAssignment,
  SundaySchoolClass,
  SundayService,
  SundayServiceEvent,
  Visitor,
  WelfareCase,
  YouthProfile,
  YouthProfileEvent,
} from '@afc/shared'

export interface BranchSummary {
  id: string
  name: string
  code: string
  branch_type: string
  status: string
  city?: string | null
  state?: string | null
  parent_branch?: string | null
  type_label?: string | null
  headquarters_type?: 'none' | 'zone' | 'area' | 'area_zone' | null
  zone?: string | null
  area?: string | null
  /** AFC-672: geo + contact for the merged Churches map/tooltips. */
  geo_lat?: number | null
  geo_lng?: number | null
  address?: string | null
  phone?: string | null
  email?: string | null
  pastor?: string | null
  pastor_name?: string | null
  /** Branch-configured Prayer Room slot labels (migration 0248). */
  prayer_room_time_1?: string | null
  prayer_room_time_2?: string | null
}

export interface ZoneSummary {
  id: string
  name: string
  code: string
  area: string | null
  status: string
  /** AFC-672: geo + contact for the merged Churches map/tooltips. */
  geo_lat?: number | null
  geo_lng?: number | null
  address?: string | null
  leader?: string | null
  leader_name?: string | null
}

export interface BscSummary {
  id: string
  name: string
  code: string
  parent_branch: string
  zone: string | null
  status: string
  /** AFC-672: geo + contact for the merged Churches map/tooltips. */
  geo_lat?: number | null
  geo_lng?: number | null
  address?: string | null
  location?: string | null
  leader?: string | null
  leader_name?: string | null
}

export interface BranchSectionWarning {
  section: string
  code: string
}

export interface BranchDetail extends Branch {
  people_count: number
  youth_count: number
  minor_count: number
  open_follow_ups: number
  open_welfare: number
  upcoming_events: number
  attendance_last_sunday: number
  attendance_last_30_days: number
  attendance_trend: DashboardAttendancePoint[]
  recent_people: PersonRow[]
  events: EventRow[]
  follow_ups: VisitorRow[]
  welfare_cases: WelfareCaseRow[]
  blessings_total: number
  blessings_breakdown: BlessingBreakdownRow[]
  warnings: BranchSectionWarning[]
}

export interface PersonRow extends Person {
  branch_name: string | null
  age: number | null
  title?: string | null
  suffix?: string | null
  weca_id?: string | null
  life_status?: string | null
  christian_experience?: string | null
  salvation_when?: string | null
  sanctification_when?: string | null
  holy_ghost_baptism_when?: string | null
  water_baptism_when?: string | null
  water_baptism_date?: string | null
  water_baptism_note?: string | null
  music_profile?: Record<string, unknown> | null
  conference_status?: string | null
  conference_status_updated_at?: string | null
  /** Active department names (list enrichment; empty without the grants). */
  department_names?: string[]
  notes?: string | null
  safeguarding_flag?: boolean | null
}

export interface PersonTimelineItem {
  id: string
  kind: 'attendance' | 'registration' | 'visitor' | 'welfare'
  title: string
  detail: string | null
  at: string | null
}

export interface PersonLeadershipRole {
  key: string
  label: string
  scope_level: 'area' | 'zone' | 'branch' | 'bsc' | 'conference_centre'
  scope_id: string
  scope_name: string
  href: string
  acting: boolean
}

export interface PersonDetail extends PersonRow {
  sundaySchoolAttendance?: {
    presentCount: number
    markedCount: number
    recent: Array<{
      date: string
      className: string | null
      teacherName: string | null
    }>
  } | null
  timeline: PersonTimelineItem[]
  household_name: string | null
  household_links?: Array<{ id: string; name: string | null; role: string }>
  departments: PersonDepartmentMembership[]
  leadership_roles?: PersonLeadershipRole[]
}

export interface PersonDepartmentMembership {
  id: string
  name: string
  role: string | null
  joined_at: string | null
  /** Area/zone parent for branch ministry children (migration 0245). */
  parent_department?: string | null
  /** Placement of the department row itself (differentiation by level). */
  branch: string | null
  zone: string | null
  area: string | null
  branch_name: string | null
  zone_name: string | null
  area_name: string | null
}

/** One week of per-person attendance history (AFC-597). */
export interface PersonAttendanceBucket {
  week_start: string
  sessions_held: number
  /** 1 when the person attended at least one scoped session that week. */
  present: number
}

export interface PersonAttendanceSession {
  id: string
  session_name: string
  session_date: string
  session_type: string
  href: string
}

/** GET /api/people/:id/attendance payload (AFC-597). */
export interface PersonAttendanceHistory {
  person: string
  weeks: number
  session_type: string | null
  from: string
  to: string
  buckets: PersonAttendanceBucket[]
  sessions: PersonAttendanceSession[]
  totals: {
    sessions_held: number
    sessions_attended: number
    weeks_present: number
    rate: number | null
  }
}

export interface HouseholdRow extends Household {
  branch_name: string | null
  member_count: number
  created_at?: string | null
  head_name?: string | null
  surnames?: string[]
  head_surname?: string | null
  spouse_surname?: string | null
  surname_mismatch?: boolean
  branch_ids?: string[]
  branch_names?: string[]
  mixed_branches?: boolean
  years_married?: number | null
}

export interface HouseholdMemberRow {
  id: string
  display_name: string
  first_name: string | null
  has_photo: boolean
  household_role: string | null
  gender: string
  is_minor: boolean | null
  phone: string | null
  branch: string | null
  branch_name?: string | null
  bsc: string | null
  membership_status: string
  status: string
  age: number | null
  is_head: boolean
  is_additional?: boolean
}

export interface HouseholdDetail extends HouseholdRow {
  head_name: string | null
  head_surname?: string | null
  spouse_name?: string | null
  spouse_surname?: string | null
  surname_mismatch?: boolean
  branch_ids?: string[]
  branch_names?: string[]
  mixed_branches?: boolean
  members: HouseholdMemberRow[]
}

export interface DepartmentRow extends Department {
  branch_name: string | null
  zone_name: string | null
  area_name: string | null
  zone_leader_name?: string | null
  area_leader_name?: string | null
  parent_name: string | null
  leader_name: string | null
  member_count: number
  children?: Array<{
    id: string
    name: string
    department_type: string
    branch_name: string | null
    zone_name: string | null
    area_name: string | null
  }>
}

export interface DepartmentMemberRow {
  id: string
  display_name: string
  role: string
  phone: string | null
  branch_name: string | null
  /** The member's placement in this department (junction branch/zone). */
  scope_branch_name: string | null
  scope_zone_name: string | null
  membership_status: string
  status: string
  /** Junction status (active / inactive) for the membership row. */
  member_status: string
  joined_at: string | null
}

export interface DepartmentDetail extends DepartmentRow {
  members: DepartmentMemberRow[]
}

export interface ManagementTeamLeader {
  person: string
  display_name: string
  role: string
  phone: string | null
  branch_name: string | null
}

export interface ManagementTeamEntry {
  department: string
  department_name: string
  department_type: string | null
  code: string | null
  level: 'branch' | 'zone' | 'area'
  leaders: ManagementTeamLeader[]
}

export interface RegistrationRow extends EventRegistration {
  person_name: string | null
  /** AFC-1355: derived from the linked person's person_type. */
  visitor?: boolean
  /** Linked person's sex, for the attendance breakdown. */
  gender?: 'male' | 'female' | 'unspecified' | null
  checked_in_at?: string | null
  check_in_method?: string | null
  accommodation_needed?: boolean | null
}

export interface EventRow extends EventRecord {
  branch_name: string | null
  registered_count: number
  confirmed_count: number
  attended_count: number
}

export interface EventDetail extends EventRow {
  registrations: RegistrationRow[]
  blessings: BlessingRow[]
  blessings_total: number
}

export interface AttendanceSessionRow extends AttendanceSession {
  branch_name: string | null
  /** Special programme key for special-programme sessions (Dec 2026). */
  special_program?: string | null
  /** Programme/service type key for the Services list program-type column. */
  program_type?: string | null
  records_count: number
  newcomers_count?: number
  blessings_count?: number
  conference_centres?: string[]
  bsc_name?: string | null
}

export interface ServiceRow extends SundayService {
  branch_name: string | null
}

export interface ServiceAssignmentRow extends ServiceAssignment {
  person_name: string | null
}

export interface ServiceDetail extends ServiceRow {
  preacher_name: string | null
  assignments: ServiceAssignmentRow[]
  assignment_count: number
  events: SundayServiceEvent[]
  blessings: BlessingRow[]
  blessings_total: number
}

/** Blessing list/detail row (AFC-474): the shared Blessing plus resolved scope names. */
export interface BlessingRow extends Blessing {
  branch_name: string | null
  zone_name: string | null
}

export interface BlessingBreakdownRow {
  blessing_type: string
  /** Single count per type (AFC-671, no male/female split). */
  count: number
}

export interface BlessingDetail extends BlessingRow {
  events: BlessingEvent[]
  recipients: BlessingRecipientRow[]
  standalone_recipients: BlessingRecipientRow[]
}

/** Individual blessing row (AFC-671): the shared recipient plus a resolved name when known. */
export interface BlessingRecipientRow extends BlessingRecipient {
  person_name?: string | null
}

/** Per-event budget line (AFC-825): latest row per category wins (resolved in the route). */
export interface BudgetRow {
  id: string
  event: string
  category_key: string
  amount?: string | number | null
  notes?: string | null
  recorded_by?: string | null
  created_at: string
}

/** Per-event expense row (AFC-801): the 0044 columns as the list route returns them. */
export interface ExpenseRow {
  id: string
  event: string
  branch: string | null
  zone: string | null
  category: string
  category_other_label: string | null
  /** Decimal string (numeric(12,2) is not a float); absent for non-finance roles. */
  amount?: string | number | null
  currency: string
  /** Where the spend came from (0138, widened 0169); older cached rows may omit it. */
  funding_source?:
    | 'parent_church'
    | 'youth_group'
    | 'individual'
    | 'offering'
    | 'registration_fees'
    | 'other'
    | null
  spent_on: string
  /** Fund allocation drawn against (0170); null = general spend. */
  allocation_id?: string | null
  /** Resolved submitter display name (0169+); absent when unresolved. */
  recorded_by_name?: string | null
  /** Person who did the transaction (0260); falls back to recorded_by_name. */
  transaction_by_name?: string | null
  receipt: string | null
  notes?: string | null
  recorded_by: string | null
  created_at: string
}

/** Event income row (0169): money received, by source. */
/** Fund allocation row (0170): funds released to a named leader. */
export interface EventAllocationRow {
  id: string
  event: string
  branch: string | null
  zone: string | null
  holder_person: string | null
  holder_label: string
  /** Evidence file id (0171); null when no receipt was attached. */
  attachment_id?: string | null
  amount?: string | number | null
  currency: string
  purpose: string
  allocated_on: string
  reference?: string | null
  notes?: string | null
  transaction_by_name?: string | null
  recorded_by?: string | null
  recorded_by_name?: string | null
  created_at: string
}

export interface EventIncomeRow {
  id: string
  event: string
  branch: string | null
  zone: string | null
  source: string
  source_other_label: string | null
  /** Decimal string (numeric(12,2)); absent for non-finance roles. */
  amount?: string | number | null
  currency: string
  received_on: string
  reference?: string | null
  notes?: string | null
  transaction_by_name?: string | null
  receipt?: string | null
  recorded_by: string | null
  recorded_by_name?: string | null
  created_at: string
}

/** Departmental return row (0301): excess returned by a department. */
export interface DepartmentalReturnRow {
  id: string
  event: string
  branch: string | null
  zone: string | null
  department_label: string
  category_key: string
  amount?: string | number | null
  currency: string
  returned_on: string
  reference?: string | null
  notes?: string | null
  transaction_by_name?: string | null
  receipt?: string | null
  recorded_by?: string | null
  recorded_by_name?: string | null
  created_at?: string
}

/** Event settlement row (0169): excess funds retired back. */
export interface EventSettlementRow {
  id: string
  event: string
  branch: string | null
  zone: string | null
  retired_to: string
  retired_to_label: string
  category_key?: string | null
  voided_at?: string | null
  void_reason?: string | null
  amount?: string | number | null
  currency: string
  retired_on: string
  reference?: string | null
  notes?: string | null
  transaction_by_name?: string | null
  recorded_by: string | null
  recorded_by_name?: string | null
  created_at: string
}

/** Youth directory row (AFC-476): the shared YouthProfile plus resolved names. */
export interface YouthRow extends YouthProfile {
  person_name: string | null
  branch_name: string | null
}

export interface YouthDetail extends YouthRow {
  person_is_minor: boolean | null
  mentor_name?: string | null
  poc_name?: string | null
  events: YouthProfileEvent[]
  previous_branches: Array<Record<string, unknown>>
  milestones: Array<Record<string, unknown>>
}

/** Celebrations feed row (AFC-476): the shared Celebration plus resolved names. */
export interface CelebrationRow extends Celebration {
  person_name: string | null
  person_is_minor: boolean | null
  branch_name: string | null
  zone_name: string | null
}

export interface CelebrationDetail extends CelebrationRow {
  events: CelebrationEvent[]
}

export interface AttendanceDetail extends AttendanceSessionRow {
  records: (AttendanceRecord & { person_name: string | null })[]
}

export interface VisitorRow extends Visitor {
  branch_name: string | null
  person_name: string | null
}

export interface WelfareContribution {
  id: string
  case: string
  contribution_type: 'cash' | 'goods' | 'service'
  amount: string | null
  description: string | null
  contributor: string | null
  contributed_at: string | null
  status: 'pending' | 'approved' | 'disbursed'
  approved_by: string | null
  approved_at: string | null
}

export interface WelfareEvent {
  id: string
  case: string
  event_type: string
  summary: string
  /** Freeform note text (AFC-472); null for non-note audit rows. */
  body: string | null
  /** Short summary under the spec field name; mirrors summary. */
  detail: string | null
  actor: string | null
  created_at: string | null
}

export interface WelfareReportGroup {
  status: string
  category: string
  priority: string
  count: number
}

export interface WelfareReport {
  groups: WelfareReportGroup[]
  totals: {
    cases: number
    open: number
  }
  filters: {
    branch: string | null
    confidentiality: string | null
    status: string | null
    category: string | null
    priority: string | null
  }
}

export interface WelfareCaseRow extends WelfareCase {
  branch_name: string | null
  person_name: string | null
  contribution_total: string
  event_count: number
}

export interface WelfareDetail extends WelfareCaseRow {
  contributions: WelfareContribution[]
  events: WelfareEvent[]
}

/** One row of the dashboard "new registrations" lists. */
export interface DashboardRecentJoin {
  id: string
  name: string
  /** member_since when the record carries one, else the creation day. */
  date: string | null
  branch_name: string | null
}

export interface DashboardAttendanceByType {
  type: string
  label: string
  frequency: number
  avg: number | null
  priorAvg: number | null
}

export interface DashboardAttendancePoint {
  date: string
  total: number
  branch_name: string | null
}

/** Sunday School class row (AFC-577): the shared class plus the resolved branch name. */
export interface SundaySchoolClassRow extends SundaySchoolClass {
  branch_name: string | null
}

/** Recent Sunday School attendance session (AFC-577): sessions are the only
 * dated Sunday School records the model holds, so the widget shows recent
 * sessions rather than a schedule that does not exist. */
export interface DashboardSundaySession {
  id: string
  session_date: string
  total: number
  branch_name: string | null
}

/**
 * One upcoming greeting (AFC-577). Birthday rows come from month/day matches
 * on people.date_of_birth; celebration rows from the celebrations feed. The
 * payload carries the occurrence date (YYYY-MM-DD), a display name, and the
 * age being turned (integer only — no DOB or birth year ever leaves the
 * server; people DOB stays a §10.1 restricted read).
 */
export interface DashboardCelebrationItem {
  kind: 'celebration' | 'birthday'
  id: string
  name: string
  label: string
  /** Occurrence inside the next-30-day window (YYYY-MM-DD). */
  date: string
  branch_name: string | null
  /** Age being turned at this occurrence; null when unknowable. */
  turning_age: number | null
  person_is_minor: boolean | null
  href: string
}

export interface DashboardData {
  window?: { from: string; to: string }
  scope: {
    isArea: boolean
    label: string
    branchCount: number
  }
  metrics: {
    people: number
    upcomingEvents: number
    upcomingRegistrations: number
    attendanceCurrent: number
    attendancePrior: number
    attendanceByType: DashboardAttendanceByType[]
    openFollowUps: number
    openWelfare: number
    households: number
    unlinkedPeople: number
    sundaySchoolClasses: number
    sundaySchoolEnrolment: number
    upcomingCelebrations: number
  }
  attendanceTrend: DashboardAttendancePoint[]
  /** Newest active records (AFC dashboard recent-joiners): names are
   * directory data the reader already sees on the people list. */
  recentJoins: {
    people: DashboardRecentJoin[]
    households: DashboardRecentJoin[]
    households_visible: boolean
  }
  upcomingEvents: EventRow[]
  followUps: VisitorRow[]
  welfareCases: WelfareCaseRow[]
  branches: BranchSummary[]
  /** Family summary (AFC-577): folds the shared AFC-576 collector, so the
   * figures match GET /api/people/summary exactly. Zeroed with
   * households_visible false when the caller may not read households. */
  family: {
    households: number
    avg_members: number
    unlinked_people: number
    households_visible: boolean
  }
  /** Sunday School summary (AFC-577): class count + total enrolment from
   * sunday_school_classes plus recent sunday_school sessions. Visible only
   * to roles with the sunday_school_classes read grant. */
  sundaySchool: {
    classes: number
    enrolment: number
    visible: boolean
  }
  sundaySchoolClasses: SundaySchoolClassRow[]
  sundaySchoolSessions: DashboardSundaySession[]
  /** Next-30-day greetings (AFC-577): staff-only, same scoping as visitor
   * follow-ups. Empty unless the caller holds both the celebrations and the
   * visitors read grants. */
  upcomingCelebrations: DashboardCelebrationItem[]
  /** Per-section degradation warnings (AFC-639a, AFC-564 precedent): one
   * entry per aggregation section that failed and fell back to its empty
   * value. Core identity/scope stays fail-closed and never produces a
   * degraded 200. */
  warnings: BranchSectionWarning[]
}

export interface Paginated<T> {
  data: T[]
  meta: {
    total: number
    page: number
    limit: number
  }
}

export type AttendanceReportGroup = 'branch' | 'zone'

export type AttendanceReportPeriod =
  'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom'

/** One grouped row of the split contract: group x service x bucket x category. */
export interface AttendanceSplitRow {
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  service: string
  /** Date bucket for the period (week-start YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY, or day). */
  date: string
  category: string
  male: number
  female: number
  total: number
}

export interface AttendanceReportTotals {
  sessions: number
  male: number
  female: number
  total: number
}

export interface AttendanceReportCompare extends AttendanceReportTotals {
  from: string
  to: string
  has_data: boolean
  mode?: 'prior_year' | 'previous_period'
}

export interface AttendanceReportAdditions {
  /** Sum of Sunday sheet child dedication counts in the filtered range. */
  child_dedications: number
  /** Distinct branch Sundays marked Extended Sunday School. */
  extended_sunday_school_sessions: number
  /** Distinct branch Sundays with a combined class marker or Combined class row. */
  combined_class_sessions: number
}

export interface AttendanceBranchSummary {
  branch: string
  branch_name: string
  zone: string | null
  zone_name: string | null
  sessions: number
  male: number
  female: number
  total: number
  average: number
}

export interface AttendanceReport {
  rows: AttendanceSplitRow[]
  /** One row per visible branch with sum and average across the period. */
  summaries: AttendanceBranchSummary[]
  totals: AttendanceReportTotals
  additions: AttendanceReportAdditions
  /** Prior-year side of the compare toggle; null when the toggle is off. */
  compare: AttendanceReportCompare | null
  meta: {
    total: number
    page: number
    limit: number
  }
  filters: {
    from: string
    to: string
    branch: string | null
    zone: string | null
    zoneIds: string[] | null
    area: string | null
    session_type: string | null
    special_program: string | null
    group_by: AttendanceReportGroup
    period: AttendanceReportPeriod
    search?: string
    worship_only?: boolean
  }
}

/** A staff-built form definition (AFC-897). Schema fields are the ordered inputs. */
export interface CustomFormRow {
  id: string
  name: string
  module: string
  schema: {
    version: number
    fields: CustomFormFieldDef[]
  }
  created_at: string
}
