import { directusFetch } from './directus'
import { findScopedItem, type PortalScope } from './portal'

/**
 * Validate a multi-speaker set: every booking must exist and belong to the
 * programme event. Returns the de-duplicated ids. Mirrors the legacy
 * single-speaker event check so one bad booking fails the write, never
 * half-links it.
 */
export async function assertSpeakersForEvent(
  event: Parameters<typeof directusFetch>[0],
  scope: PortalScope,
  speakerIds: unknown,
  eventId: string | null,
): Promise<string[]> {
  const ids = [
    ...new Set((Array.isArray(speakerIds) ? speakerIds : []).map(String).filter(Boolean)),
  ]
  if (ids.length === 0) return []
  if (!eventId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose the programme before linking speakers',
      data: { code: 'speaker_without_event' },
    })
  }
  for (const speakerId of ids) {
    const speaker = await findScopedItem<{ id: string; event: string }>(
      event,
      scope,
      'event_speakers',
      speakerId,
      { fields: ['id', 'event'] },
    )
    if (String(speaker.event) !== String(eventId)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That speaker is booked for a different programme',
        data: { code: 'speaker_event_mismatch' },
      })
    }
  }
  return ids
}

/**
 * Multi-speaker junction helpers (0130). Sessions and programme items each
 * carry a set of event_speakers; the legacy single speaker columns mirror
 * the first selection for older readers. All reads/writes here run on the
 * server administrator token — callers gate (portal requireCan) and scope
 * (event check) before touching these helpers.
 */

export async function readSessionSpeakers(
  event: Parameters<typeof directusFetch>[0],
  accessToken: string,
  sessionIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>()
  if (sessionIds.length === 0) return map
  const response = await directusFetch<{
    data: Array<{ session: string; speaker: string }>
  }>(event, '/items/attendance_session_speakers', {
    accessToken,
    query: {
      filter: { session: { _in: [...new Set(sessionIds)] } },
      fields: 'session,speaker',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ session: string; speaker: string }> }))
  for (const row of response.data ?? []) {
    const key = String(row.session)
    const list = map.get(key) ?? []
    list.push(String(row.speaker))
    map.set(key, list)
  }
  return map
}

export async function writeSessionSpeakers(
  event: Parameters<typeof directusFetch>[0],
  accessToken: string,
  sessionId: string,
  speakerIds: string[],
): Promise<void> {
  const existing = await directusFetch<{
    data: Array<{ id: string | number; speaker: string }>
  }>(event, '/items/attendance_session_speakers', {
    accessToken,
    query: { filter: { session: { _eq: sessionId } }, fields: 'id,speaker', limit: -1 },
  }).catch(() => ({ data: [] as Array<{ id: string | number; speaker: string }> }))
  const ids = [...new Set(speakerIds.map(String).filter(Boolean))]
  const oldBySpeaker = new Map(
    (existing.data ?? []).map((row) => [String(row.speaker), String(row.id)]),
  )
  for (const speaker of ids) {
    if (oldBySpeaker.has(speaker)) continue
    await directusFetch(event, '/items/attendance_session_speakers', {
      method: 'POST',
      accessToken,
      body: { session: sessionId, speaker },
    })
  }
  for (const [speaker, rowId] of oldBySpeaker) {
    if (ids.includes(speaker)) continue
    await directusFetch(event, `/items/attendance_session_speakers/${rowId}`, {
      method: 'DELETE',
      accessToken,
    })
  }
}

/**
 * Display names for a set of speaker bookings: the external name, else the
 * linked person's name. Used by the public schedule so it never leaks a raw
 * booking id.
 */
export async function speakerDisplayNames(
  event: Parameters<typeof directusFetch>[0],
  accessToken: string,
  speakerIds: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const ids = [...new Set(speakerIds.map(String).filter(Boolean))]
  if (ids.length === 0) return names
  const rows = await directusFetch<{
    data: Array<{ id: string; external_name: string | null; person: string | null }>
  }>(event, '/items/event_speakers', {
    accessToken,
    query: { filter: { id: { _in: ids } }, fields: 'id,external_name,person', limit: -1 },
  }).catch(() => ({
    data: [] as Array<{
      id: string
      external_name: string | null
      person: string | null
    }>,
  }))
  const personIds = [
    ...new Set((rows.data ?? []).map((row) => String(row.person ?? '')).filter(Boolean)),
  ]
  let people = new Map<string, string>()
  if (personIds.length > 0) {
    const fetched = await directusFetch<{
      data: Array<{
        id: string
        first_name: string | null
        last_name: string | null
        preferred_name: string | null
      }>
    }>(event, '/items/people', {
      accessToken,
      query: {
        filter: { id: { _in: personIds } },
        fields: 'id,first_name,last_name,preferred_name',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        first_name: string | null
        last_name: string | null
        preferred_name: string | null
      }>,
    }))
    people = new Map(
      (fetched.data ?? []).map((row) => [
        String(row.id),
        [row.preferred_name || row.first_name, row.last_name].filter(Boolean).join(' ') ||
          'Speaker',
      ]),
    )
  }
  for (const row of rows.data ?? []) {
    const external = String(row.external_name ?? '').trim()
    names.set(
      String(row.id),
      external ||
        (row.person ? (people.get(String(row.person)) ?? 'Speaker') : 'Speaker'),
    )
  }
  return names
}

export async function readActivitySpeakers(
  event: Parameters<typeof directusFetch>[0],
  accessToken: string,
  activityIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>()
  if (activityIds.length === 0) return map
  const response = await directusFetch<{
    data: Array<{ activity: string; speaker: string }>
  }>(event, '/items/session_activity_speakers', {
    accessToken,
    query: {
      filter: { activity: { _in: [...new Set(activityIds)] } },
      fields: 'activity,speaker',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ activity: string; speaker: string }> }))
  for (const row of response.data ?? []) {
    const key = String(row.activity)
    const list = map.get(key) ?? []
    list.push(String(row.speaker))
    map.set(key, list)
  }
  return map
}

export async function writeActivitySpeakers(
  event: Parameters<typeof directusFetch>[0],
  accessToken: string,
  activityId: string,
  speakerIds: string[],
): Promise<void> {
  const existing = await directusFetch<{
    data: Array<{ id: string | number; speaker: string }>
  }>(event, '/items/session_activity_speakers', {
    accessToken,
    query: { filter: { activity: { _eq: activityId } }, fields: 'id,speaker', limit: -1 },
  }).catch(() => ({ data: [] as Array<{ id: string | number; speaker: string }> }))
  const ids = [...new Set(speakerIds.map(String).filter(Boolean))]
  const oldBySpeaker = new Map(
    (existing.data ?? []).map((row) => [String(row.speaker), String(row.id)]),
  )
  for (const speaker of ids) {
    if (oldBySpeaker.has(speaker)) continue
    await directusFetch(event, '/items/session_activity_speakers', {
      method: 'POST',
      accessToken,
      body: { activity: activityId, speaker },
    })
  }
  for (const [speaker, rowId] of oldBySpeaker) {
    if (ids.includes(speaker)) continue
    await directusFetch(event, `/items/session_activity_speakers/${rowId}`, {
      method: 'DELETE',
      accessToken,
    })
  }
}
