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
  'source',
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
  const serverToken = String(config.directusServerToken ?? '')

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

  // Branch attribution: a branch event uses its own branch. An area-wide
  // event (branch null) can ask a branch-selector question; the chosen branch
  // is validated server-side and its zone is denormalised onto the feedback.
  const eventBranch =
    typeof eventRow.branch === 'string' && eventRow.branch !== '' ? eventRow.branch : null
  let branch: string | null = eventBranch
  if (!branch) {
    const questions = Array.isArray(eventRow.feedback_questions)
      ? (eventRow.feedback_questions as Array<Record<string, unknown>>)
      : []
    for (const question of questions) {
      if (question?.type !== 'branch') continue
      const answer = form.answers?.[String(question.key ?? '')]
      if (typeof answer === 'string' && answer.trim() !== '') {
        branch = answer.trim()
        break
      }
    }
  }
  let zone: string | null = null
  if (branch) {
    const parent = await directusFetch<{
      data: Array<{ id: string; zone: unknown; status?: string }>
    }>(event, '/items/branches', {
      method: 'GET',
      accessToken: serverToken || publicToken,
      query: {
        filter: { id: { _eq: branch }, status: { _eq: 'active' } },
        fields: 'id,zone,status',
        limit: 1,
      },
    })
      .then((response) => response.data[0] ?? null)
      .catch(() => null)
    if (!parent) {
      if (eventBranch === branch) {
        branch = eventBranch
      } else {
        throw createError({
          statusCode: 400,
          statusMessage: 'Choose a valid branch and submit again',
          data: { code: 'invalid_branch', fields: { branch: 'Choose a valid branch' } },
        })
      }
    } else {
      branch = String(parent.id)
      const raw = parent.zone
      zone = typeof raw === 'string' && raw.length > 0 ? raw : null
    }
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
  const configuredQuestions = Array.isArray(eventRow.feedback_questions)
    ? (eventRow.feedback_questions as Array<Record<string, unknown>>)
    : []
  const questionKeys = new Set<string>()
  for (const question of configuredQuestions) {
    const key = String(question?.key ?? '')
    if (!key) continue
    questionKeys.add(key)
    if (question?.allow_note === true) questionKeys.add(`${key}__note`)
  }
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
    source: 'form',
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
