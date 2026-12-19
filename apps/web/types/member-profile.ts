import type { ProfileFieldIssue } from '@afc/shared'

/** The member-facing profile projection returned by GET /api/member/me. */
export interface MemberYouthMilestone {
  id: string
  milestone_type: string | null
  milestone_date: string | null
  milestone_year: number | null
  church: string | null
  notes: string | null
}

export interface MemberYouthPreviousBranch {
  id: string
  branch_name: string | null
  role: string | null
  from_year: number | null
  to_year: number | null
}

export interface MemberYouthProfile {
  id: string
  education_level: string | null
  institution: string | null
  course: string | null
  study_level: string | null
  employment_status: string | null
  professional_status: string | null
  is_entrepreneur: boolean | null
  youth_leadership_role: string | null
  secondary_class: string | null
  secondary_department: string | null
  candidate_status: string | null
  checklist: unknown
  status: string | null
  updated_at: string | null
  milestones: MemberYouthMilestone[]
  previous_branches: MemberYouthPreviousBranch[]
}

export interface MemberProfile {
  id: string
  first_name: string | null
  last_name: string | null
  preferred_name: string | null
  other_names: string | null
  gender: string | null
  date_of_birth: string | null
  email: string | null
  phone: string | null
  alternate_phone: string | null
  membership_status: string | null
  member_since: string | null
  marital_status: string | null
  branch_name: string | null
  branch_code: string | null
  address_house_number: string | null
  address_street: string | null
  address_bus_stop: string | null
  address_landmark: string | null
  address_lga: string | null
  address_city: string | null
  address_state: string | null
  address_country: string | null
  address_latitude: number | null
  address_longitude: number | null
  profile_verified_at: string | null
  /** Office has not yet checked the latest member-supplied overwrite. */
  profile_review_pending: boolean | null
}

export interface MemberProfileStatus {
  complete: boolean
  missing_fields: ProfileFieldIssue[]
  verification_due: boolean
  needs_update: boolean
}

export interface MemberProfileResponse {
  profile: MemberProfile
  profile_status: MemberProfileStatus
  registrations: Array<{
    id: string
    ticket_code: string | null
    ticket_qr_data_url: string | null
    registration_status: string | null
    event_title: string | null
    event_start_at: string | null
    event_end_at: string | null
    event_location: string | null
  }>
  youth_profile: MemberYouthProfile | null
  open_events: Array<{
    id: string
    title: string
    start_at: string | null
    end_at: string | null
    location: string | null
  }>
}
