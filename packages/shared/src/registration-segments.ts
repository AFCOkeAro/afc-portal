/**
 * Registration communication segments (AFC-1352; multi-tag 0129).
 *
 * One source for the list filter, the compose modal and the server route, so
 * "who is in this segment" cannot drift between the preview and the send.
 *
 * Segments read only fields the registrations list already carries:
 * `registration_status` for check-in/no-show and `participant_category` plus
 * `extra_categories` for speakers/senior friends/volunteers. A row belongs to
 * a tag segment when the primary category OR any secondary tag names it, so a
 * volunteer who also speaks appears under both. "Selected" is resolved by the
 * caller against the selected ids; it is not a property of a row.
 */
import type { EventRegistration, ParticipantCategory } from './types'
import { isParticipantCategory } from './types'

export const REGISTRATION_SEGMENTS = [
  'selected',
  'all',
  'checked_in',
  'no_show',
  'speaker',
  'guest',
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
  guest: 'Guests / Assistants',
  senior_friend: 'Senior friends',
  volunteer: 'Volunteers',
}

/** True when the row belongs to the segment. "selected" returns false here. */
export function registrationMatchesSegment(
  row: Pick<EventRegistration, 'registration_status'> & {
    participant_category?: ParticipantCategory | null
    extra_categories?: ParticipantCategory[] | null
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
    case 'guest':
    case 'senior_friend':
    case 'volunteer':
      if (row.participant_category === segment) return true
      return Array.isArray(row.extra_categories) && row.extra_categories.includes(segment)
    case 'selected':
      return false
  }
}

/** True for an array of known participant tags (0129 multi-tag writes). */
export function isParticipantCategoryArray(
  value: unknown,
): value is ParticipantCategory[] {
  return Array.isArray(value) && value.every((tag) => isParticipantCategory(tag))
}
