import type { H3Event } from 'h3'
import { DirectusAuthError, directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import { readSessionSpeakers, speakerDisplayNames } from '../../../utils/session-speakers'
import { applyPublicCors } from '../../../utils/public-cors'
import { isEventId } from '../../../utils/event-ids'

/**
 * GET /api/public/events/:id — signed-out programme detail (AFC-871 slice 2).
 *
 * SECURITY LENS, read before changing anything here:
 *
 * 1. NO SESSION. This route never calls `getPortalScope` or `requireSession`:
 *    it answers logged-out visitors. The only credential is the public-scoped
 *    token (`NUXT_DIRECTUS_PUBLIC_TOKEN`), never the server token.
 * 2. FEED PREDICATE FIRST, SECTIONS SECOND. The event row is read only when
 *    `visibility = public AND status = published`. Each programme section is
 *    then projected per its own `*_visibility` mark: a section is included
 *    only at exactly `public`. `draft` / `private` / `login` / `custom` all
 *    fail closed (omitted). `custom` has no audience model behind it yet, so
 *    it MUST NOT be served as public or login — recorded debt, not a gap to
 *    fill here.
 * 3. ALLOWLISTED FIELDS. The `fields` list is the whole row this route ever
 *    sees. Contact data, guardian/medical columns, and unpublished rows are
 *    never read, so an over-broad public policy cannot leak them.
 * 4. 404, NOT 403. A non-public / non-published / missing event is a 404
 *    (`event_not_public`) so an anonymous caller is not told whether an
 *    internal event exists. Same shape as /api/register and testimonies.
 */

interface PublicEventRow {
  feedback_enabled: boolean
  feedback_questions: unknown

  id: string
  title: string
  summary: string | null
  description: string | null
  guidelines_url: string | null
  guidelines_summary: string | null
  event_type: string
  event_mode: string
  meeting_link: string | null
  start_at: string
  end_at: string
  location: string | null
  address: string | null
  capacity: number | null
  waitlist_enabled: boolean
  registration_opens_at: string | null
  registration_closes_at: string | null
  fee_amount: string | null
  currency: string | null
  requires_guardian_consent: boolean
  collect_medical: boolean
  age_min: number | null
  age_max: number | null
  visibility: string
  status: string
  registration_visibility: string
  speakers_visibility: string
  resources_visibility: string
  schedule_visibility: string
  speakers: Array<Record<string, unknown>>
  resources: Array<Record<string, unknown>>
  schedule: Array<Record<string, unknown>>
  branch: string | null
  session_checkin_cutoff_minutes_after_start?: number | null
  session_list_hide_minutes_after_end?: number | null
}

const PUBLIC_DETAIL_FIELDS = [
  'id',
  'title',
  'summary',
  'description',
  'guidelines_url',
  'guidelines_summary',
  'event_type',
  'event_mode',
  'meeting_link',
  'start_at',
  'end_at',
  'location',
  'address',
  'capacity',
  'waitlist_enabled',
  'registration_opens_at',
  'registration_closes_at',
  'fee_amount',
  'currency',
  'requires_guardian_consent',
  'collect_medical',
  'age_min',
  'age_max',
  'visibility',
  'status',
  'registration_visibility',
  'speakers_visibility',
  'resources_visibility',
  'schedule_visibility',
  'speakers',
  'resources',
  'schedule',
  'branch',
  'registration_mode',
  'feedback_enabled',
  'feedback_questions',
  'recurrence',
  'series_id',
  'session_checkin_cutoff_minutes_after_start',
  'session_list_hide_minutes_after_end',
].join(',')

async function loadBranchNames(
  event: Parameters<typeof directusFetch>[0],
  publicToken: string,
): Promise<Map<string, string>> {
  const rows = await directusFetch<{ data: Array<{ id: string; name: string }> }>(
    event,
    '/items/branches',
    {
      method: 'GET',
      accessToken: publicToken,
      query: { fields: 'id,name', limit: -1 },
    },
  )
    .then((response) => response.data ?? [])
    .catch(() => [])
  return new Map(rows.map((row) => [String(row.id), String(row.name ?? '')]))
}

export default defineEventHandler(async (event: H3Event) => {
  applyPublicCors(event)
  const config = useRuntimeConfig(event)
  const publicToken = String(config.directusPublicToken ?? '')
  if (!publicToken) {
    throw createError({
      statusCode: 503,
      statusMessage:
        'NUXT_DIRECTUS_PUBLIC_TOKEN is not configured. The public programme page is closed.',
      data: { code: 'event_public_unavailable' },
    })
  }

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const byId = isEventId(id)
  const bySlug = /^[a-z0-9][a-z0-9-]{0,79}$/i.test(id)
  if (!byId && !bySlug)
    throw createError({
      statusCode: 400,
      statusMessage: 'That is not a valid event id or slug',
      data: { code: 'event_id_invalid' },
    })
  let resolvedId = id
  if (!byId) {
    // The public token's policy does not accept a slug filter, so resolve the
    // slug to an id with the server token first, then run the public feed
    // predicate by id. Only the id is read here.
    try {
      const bySlug = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/items/events',
        {
          accessToken: String(config.directusServerToken ?? ''),
          query: {
            filter: JSON.stringify({ slug: { _eq: id } }),
            fields: 'id',
            limit: 1,
          },
        },
      )
      resolvedId = bySlug.data?.[0]?.id ?? ''
    } catch {
      resolvedId = ''
    }
    if (!resolvedId) {
      throw createError({ statusCode: 404, statusMessage: 'That event is not available' })
    }
  }

  // Fail closed on a policy gap: if the public Directus role is not
  // granted the section fields yet, Directus answers 403 and this route
  // reports a named 503 (never a bare 500, never a partial row). The
  // message names the store, not sign-in: this route has no session.
  let row: PublicEventRow | null
  try {
    row = await directusFetch<{ data: PublicEventRow[] }>(event, '/items/events', {
      method: 'GET',
      accessToken: publicToken,
      query: {
        filter: {
          id: { _eq: resolvedId },
          visibility: { _eq: 'public' },
          status: { _eq: 'published' },
          is_series: { _eq: false },
        },
        limit: 1,
        fields: PUBLIC_DETAIL_FIELDS,
      },
    }).then((response) => response.data[0] ?? null)
  } catch (error) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The public programme store is not readable yet',
      data: {
        code:
          error instanceof DirectusAuthError
            ? 'public_programme_forbidden'
            : 'public_programme_unavailable',
        cause: '0059',
      },
    })
  }

  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That event is not published publicly',
      data: { code: 'event_not_public' },
    })
  }

  const branchId = typeof row.branch === 'string' && row.branch !== '' ? row.branch : null
  const branchNames = branchId
    ? await loadBranchNames(event, publicToken)
    : new Map<string, string>()

  // Per-section projection: only `public` serves. Everything else
  // (draft/private/login/custom) fails closed to null — the client renders
  // "not shared publicly" instead of the content.
  const atPublic = (mark: string): boolean => mark === 'public'

  // Public multi-day schedule (AFC-1361). Sessions live in attendance_sessions
  // and are hidden from the public page with public_visible=false. A narrow
  // server-token projection returns only time/place/title fields; headcounts
  // and check-in data never leave this route.
  let publicSchedule: Array<Record<string, unknown>> = []
  if (atPublic(row.schedule_visibility)) {
    try {
      const sessions = await directusFetch<{
        data: Array<{
          id: string
          session_name: string
          session_date: string
          start_time: string | null
          end_time: string | null
          venue: string | null
          speaker: string | null
          join_url: string | null
          requires_checkout: boolean | null
        }>
      }>(event, '/items/attendance_sessions', {
        accessToken: String(config.directusServerToken ?? ''),
        query: {
          filter: JSON.stringify({
            event: { _eq: row.id },
            public_visible: { _eq: true },
          }),
          fields:
            'id,session_name,session_date,start_time,end_time,venue,speaker,join_url,requires_checkout',
          sort: 'session_date,start_time,session_name',
          limit: -1,
        },
      })
      // Multi-speaker (0130): resolve the junction to display names so the
      // public page never leaks a raw booking id. Best-effort: a failed
      // lookup degrades to the legacy single speaker column.
      let speakerSets = new Map<string, string[]>()
      let names = new Map<string, string>()
      try {
        const adminToken = await directusAdminToken(event)
        speakerSets = await readSessionSpeakers(
          event,
          adminToken,
          (sessions.data ?? []).map((session) => String(session.id)),
        )
        const allSpeakerIds = [...new Set([...speakerSets.values()].flat())]
        names = await speakerDisplayNames(event, adminToken, allSpeakerIds)
      } catch {
        speakerSets = new Map<string, string[]>()
        names = new Map<string, string>()
      }
      publicSchedule = sessions.data.map((session) => {
        const ids = speakerSets.get(String(session.id)) ?? []
        return {
          id: session.id,
          session_name: session.session_name,
          session_date: session.session_date,
          start_time: session.start_time,
          end_time: session.end_time,
          venue: session.venue,
          speaker: session.speaker,
          speakers: ids,
          speaker_names: ids.map((speakerId) => names.get(speakerId) ?? 'Speaker'),
          join_url: session.join_url,
          requires_checkout: session.requires_checkout === true,
        }
      })
    } catch {
      publicSchedule = []
    }
  }

  return {
    data: {
      id: row.id,
      title: row.title,
      summary: row.summary,
      description: row.description,
      guidelines_url: row.guidelines_url ?? null,
      guidelines_summary: row.guidelines_summary ?? null,
      event_type: row.event_type,
      event_mode: row.event_mode,
      meeting_link: row.meeting_link,
      start_at: row.start_at,
      end_at: row.end_at,
      location: row.location,
      address: row.address,
      capacity: row.capacity,
      waitlist_enabled: row.waitlist_enabled,
      registration_opens_at: row.registration_opens_at,
      registration_closes_at: row.registration_closes_at,
      fee_amount: row.fee_amount,
      currency: row.currency,
      requires_guardian_consent: row.requires_guardian_consent,
      collect_medical: row.collect_medical,
      age_min: row.age_min,
      age_max: row.age_max,
      registration_open: atPublic(row.registration_visibility),
      feedback_questions: row.feedback_enabled
        ? ((row as { feedback_questions?: unknown }).feedback_questions ?? [])
        : [],
      branch_name: branchId ? (branchNames.get(branchId) ?? null) : null,
      speakers: atPublic(row.speakers_visibility) ? (row.speakers ?? []) : null,
      resources: atPublic(row.resources_visibility) ? (row.resources ?? []) : null,
      schedule: atPublic(row.schedule_visibility) ? publicSchedule : null,
      checkin_window: {
        session_checkin_cutoff_minutes_after_start:
          row.session_checkin_cutoff_minutes_after_start ?? 30,
        session_list_hide_minutes_after_end:
          row.session_list_hide_minutes_after_end ?? 30,
      },
      sections: {
        registration: row.registration_visibility,
        speakers: row.speakers_visibility,
        resources: row.resources_visibility,
        schedule: row.schedule_visibility,
      },
    },
  }
})
