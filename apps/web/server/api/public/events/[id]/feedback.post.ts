import { feedbackFormSchema } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'

/**
 * POST /api/public/events/:id/feedback — fan feedback for a public event
 * (AFC-828 phase 2).
 *
 * SECURITY LENS (the /api/register contract, repeated because it is
 * load-bearing here too):
 *
 * 1. NO SESSION and no server token. The write rides the public-scoped
 *    token (`NUXT_DIRECTUS_PUBLIC_TOKEN`), whose Directus policy is the
 *    public role's. A field allowlist is the only thing standing between
 *    the internet and the collection, so the body is projected onto exactly
 *    the submission keys before the write.
 * 2. SERVER-SIDE VISIBILITY FILTER. The event must be visibility=public
 *    (and published) or the route 404s exactly like a missing event —
 *    internal programmes never accept public words.
 * 3. VALIDATE, THEN PROJECT. The shared schema validates; only name,
 *    message, rating and contact reach Directus.
 *
 * NOT IMPLEMENTED, DELIBERATELY (same note as /api/register): shared-store
 * rate limiting needs a CTO topology decision; a per-instance limiter
 * would be worse than none behind more than one worker.
 */
const SUBMISSION_KEYS = [
  'event',
  'branch',
  'zone',
  'name',
  'message',
  'rating',
  'contact',
  'answers',
  'ticket_code',
  'registration',
] as const

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const publicToken = String(config.directusPublicToken ?? '')
  if (!publicToken) {
    throw createError({
      statusCode: 503,
      statusMessage:
        'NUXT_DIRECTUS_PUBLIC_TOKEN is not configured. The feedback form is closed.',
      data: { code: 'feedback_unavailable' },
    })
  }
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const parsed = feedbackFormSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and submit again',
      data: { code: 'invalid_feedback' },
    })
  }
  const form = parsed.data

  const eventRow = await directusFetch<{ data: Record<string, unknown>[] }>(
    event,
    '/items/events',
    {
      method: 'GET',
      accessToken: publicToken,
      query: {
        filter: {
          id: { _eq: id },
          visibility: { _eq: 'public' },
          is_series: { _eq: false },
        },
        fields: 'id,status,branch,feedback_questions',
        limit: 1,
      },
    },
  ).then((response) => response.data[0] ?? null)
  if (!eventRow || eventRow.status !== 'published') {
    throw createError({
      statusCode: 404,
      statusMessage: 'That event is not open for feedback',
      data: { code: 'event_not_open' },
    })
  }

  let zone: string | null = null
  const branch =
    typeof eventRow.branch === 'string' && eventRow.branch !== '' ? eventRow.branch : null
  if (branch) {
    const parent = await directusFetch<{ data: Array<{ zone: unknown }> }>(
      event,
      '/items/branches',
      {
        method: 'GET',
        accessToken: publicToken,
        query: { filter: { id: { _eq: branch } }, fields: 'zone', limit: 1 },
      },
    )
      .then((response) => response.data[0] ?? null)
      .catch(() => null)
    const raw = parent?.zone
    zone = typeof raw === 'string' && raw.length > 0 ? raw : null
  }

  // 0172: optional ticket linking + configured-question answers. The
  // ticket lookup rides the same public token; a miss stores the code
  // unlinked rather than refusing the feedback.
  let registrationId: string | null = null
  let linkedName: string | null = null
  const ticketCode = form.ticket_code?.trim() || null
  if (ticketCode) {
    try {
      // Narrow server-token read (id + names only, code+event filter):
      // the public role cannot read registrations, and linking is the
      // entire point of supplying the code. No other fields cross.
      const serverToken = String(config.directusServerToken ?? '')
      const found = await directusFetch<{
        data: Array<{
          id: string
          registrant_first_name: string | null
          registrant_last_name: string | null
        }>
      }>(event, '/items/event_registrations', {
        accessToken: serverToken || publicToken,
        query: {
          filter: {
            _and: [{ ticket_code: { _eq: ticketCode } }, { event: { _eq: id } }],
          },
          fields: 'id,registrant_first_name,registrant_last_name',
          limit: 1,
        },
      })
      const row = found.data?.[0]
      if (row) {
        registrationId = String(row.id)
        linkedName =
          `${row.registrant_first_name ?? ''} ${row.registrant_last_name ?? ''}`.trim() ||
          null
      }
    } catch {
      // Unlinked is fine — feedback still counts.
    }
  }
  const questionKeys = new Set(
    (Array.isArray(eventRow.feedback_questions)
      ? (eventRow.feedback_questions as Array<Record<string, unknown>>)
      : []
    )
      .map((q) => String(q?.key ?? ''))
      .filter(Boolean),
  )
  const answers: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(form.answers ?? {})) {
    if (questionKeys.has(key)) answers[key] = value
  }

  const body: Record<string, unknown> = {
    event: id,
    branch,
    zone,
    name: form.name?.trim() || linkedName,
    message: form.message?.trim() || null,
    rating: form.rating ?? null,
    contact: form.contact?.trim() || null,
    answers: Object.keys(answers).length > 0 ? answers : null,
    ticket_code: ticketCode,
    registration: registrationId,
  }
  for (const key of Object.keys(body)) {
    if (!(SUBMISSION_KEYS as readonly string[]).includes(key)) delete body[key]
  }
  const created = await directusFetch<{ data: { id: string } }>(
    event,
    '/items/event_feedback',
    {
      method: 'POST',
      accessToken: publicToken,
      body,
    },
  )
  return { data: { id: created?.data?.id ? String(created.data.id) : null } }
})
