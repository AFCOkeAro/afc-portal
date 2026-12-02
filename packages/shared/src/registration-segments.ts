/**
 * Registration communication segments (AFC-1352).
 *
 * One source for the list filter, the compose modal and the server route, so
 * "who is in this segment" cannot drift between the preview and the send.
 *
 * Segments read only fields the registrations list already carries:
 * `registration_status` for check-in/no-show and `participant_category` for
 * speakers/senior friends/volunteers. "Selected" is resolved by the caller
 * against the selected ids; it is not a property of a row.
 */
import type { EventRegistration, ParticipantCategory } from './types'

export const REGISTRATION_SEGMENTS = [
  'selected',
  'all',
  'checked_in',
  'no_show',
  'speaker',
  'senior_friend',
  'volunteer',
] as const

export type RegistrationSegment = (typeof REGISTRATION_SEGMENTS)[number]

export const REGISTRATION_SEGMENT_LABELS: Record<RegistrationSegment, string> = {
  selected: 'Selected registrations',
  all: 'All registrations',
  checked_in: 'Checked in',
  no_show: 'No-shows',
  speaker: 'Speakers',
  senior_friend: 'Senior friends',
  volunteer: 'Volunteers',
}

/** True when the row belongs to the segment. "selected" returns false here. */
export function registrationMatchesSegment(
  row: Pick<EventRegistration, 'registration_status'> & {
    participant_category?: ParticipantCategory | null
  },
  segment: RegistrationSegment,
): boolean {
  switch (segment) {
    case 'all':
      return true
    case 'checked_in':
      return row.registration_status === 'attended'
    case 'no_show':
      return row.registration_status === 'no_show'
    case 'speaker':
      return row.participant_category === 'speaker'
    case 'senior_friend':
      return row.participant_category === 'senior_friend'
    case 'volunteer':
      return row.participant_category === 'volunteer'
    case 'selected':
      return false
  }
}
