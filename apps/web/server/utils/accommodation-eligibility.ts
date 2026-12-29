import type { H3Event } from 'h3'
import { roomEligibilityIssues } from '@afc/shared'
import { directusFetch } from './directus'

export interface EligibilityRegistration {
  id: string
  name: string
  person: string | null
  date_of_birth: string | null
  age_group: string
  participant_category: string
  extra_categories: string[]
  gender: string | null
}

export async function eventEligibilityDate(
  event: H3Event,
  token: string,
  eventId: string,
): Promise<Date> {
  try {
    const row = await directusFetch<{ data: { start_at?: string | null } | null }>(
      event,
      `/items/events/${eventId}`,
      { accessToken: token, query: { fields: 'start_at' } },
    )
    const value = row.data?.start_at
    if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
      return new Date(value)
    }
  } catch {
    // Fall back to today when the event start cannot be read.
  }
  return new Date()
}

export async function loadEligibilityRegistrations(
  event: H3Event,
  token: string,
  eventId: string,
  registrationIds: string[],
): Promise<Map<string, EligibilityRegistration>> {
  const out = new Map<string, EligibilityRegistration>()
  if (registrationIds.length === 0) return out
  const rows = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_registrations',
    {
      accessToken: token,
      query: {
        filter: { event: { _eq: eventId }, id: { _in: registrationIds } },
        fields:
          'id,person,registrant_first_name,registrant_last_name,gender,date_of_birth,age_group,participant_category,extra_categories',
        limit: -1,
      },
    },
  )
  const personIds = [
    ...new Set(
      (rows.data ?? [])
        .map((row) => row.person)
        .filter((value): value is string => typeof value === 'string' && value !== ''),
    ),
  ]
  const genders = new Map<string, string | null>()
  if (personIds.length > 0) {
    try {
      const people = await directusFetch<{
        data: Array<{ id: string; gender: string | null }>
      }>(event, '/items/people', {
        accessToken: token,
        query: { filter: { id: { _in: personIds } }, fields: 'id,gender', limit: -1 },
      })
      for (const person of people.data ?? []) {
        genders.set(String(person.id), person.gender ?? null)
      }
    } catch {
      // Gender lookup failure leaves gender unknown; eligibility refuses it.
    }
  }
  for (const row of rows.data ?? []) {
    const person = typeof row.person === 'string' && row.person ? row.person : null
    const linkedGender = person ? (genders.get(person) ?? null) : null
    const registrationGender =
      row.gender === 'male' || row.gender === 'female' ? String(row.gender) : null
    const gender =
      linkedGender && linkedGender.toLowerCase() !== 'unspecified'
        ? linkedGender
        : (registrationGender ?? linkedGender)
    out.set(String(row.id), {
      id: String(row.id),
      name:
        `${String(row.registrant_first_name ?? '').trim()} ${String(
          row.registrant_last_name ?? '',
        ).trim()}`.trim() || 'Unnamed',
      person,
      date_of_birth:
        typeof row.date_of_birth === 'string' && row.date_of_birth.trim()
          ? row.date_of_birth.trim()
          : null,
      age_group: String(row.age_group ?? 'unknown'),
      participant_category: String(row.participant_category ?? 'participant'),
      extra_categories: Array.isArray(row.extra_categories)
        ? row.extra_categories.map(String)
        : [],
      gender,
    })
  }
  return out
}

export function eligibilityIssuesForRoom(
  room: {
    gender?: string | null
    age_group?: string | null
    participant_category?: string | null
    participant_categories?: unknown
  },
  person: EligibilityRegistration,
  at: Date,
): string[] {
  return roomEligibilityIssues({
    room,
    person: {
      gender: person.gender,
      date_of_birth: person.date_of_birth,
      age_group: person.age_group,
      participant_category: person.participant_category,
      extra_categories: person.extra_categories,
    },
    at,
  })
}
