import { getOrganiserEventAccess, organiserFetch } from '../../../../utils/organiser'
import { throwStoreUnavailable } from '../../../../utils/portal'

const FIELDS = [
  'id',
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
  'created_at',
]

/**
 * GET /api/organiser/events/:id/feedback — event feedback for any assigned
 * organiser (plus the current feedback question settings). Organiser access
 * is verified by the collaborator row; reads use the server token.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  await getOrganiserEventAccess(event, id)
  try {
    const [result, eventResult] = await Promise.all([
      organiserFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/event_feedback',
        {
          query: {
            filter: { event: { _eq: id } },
            fields: FIELDS,
            sort: '-created_at',
            limit: -1,
          },
        },
      ),
      organiserFetch<{
        data: {
          feedback_questions?: unknown
          feedback_whatsapp_mode?: boolean | null
          feedback_enabled?: boolean | null
        }
      }>(event, `/items/events/${id}`, {
        query: {
          fields: 'feedback_questions,feedback_whatsapp_mode,feedback_enabled',
        },
      }).catch(() => ({
        data: {
          feedback_questions: [] as unknown,
          feedback_whatsapp_mode: false,
          feedback_enabled: false,
        },
      })),
    ])
    const rawRows = result.data ?? []
    const branchIds = [
      ...new Set(
        rawRows
          .map((row) => row.branch)
          .filter(
            (value): value is string => typeof value === 'string' && value.length > 0,
          ),
      ),
    ]
    const branchInfo = new Map<string, { name: string; zone: string | null }>()
    if (branchIds.length > 0) {
      const branches = await organiserFetch<{
        data: Array<{ id: string; name: string; zone: string | null }>
      }>(event, '/items/branches', {
        query: { filter: { id: { _in: branchIds } }, fields: 'id,name,zone', limit: -1 },
      }).catch(() => ({ data: [] }))
      for (const row of branches.data ?? []) {
        branchInfo.set(String(row.id), {
          name: String(row.name ?? ''),
          zone: row.zone ? String(row.zone) : null,
        })
      }
    }
    const zoneIds = [
      ...new Set(
        [
          ...rawRows.map((row) => row.zone),
          ...[...branchInfo.values()].map((info) => info.zone),
        ].filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
      ),
    ]
    const zoneNames = new Map<string, string>()
    if (zoneIds.length > 0) {
      const zones = await organiserFetch<{ data: Array<{ id: string; name: string }> }>(
        event,
        '/items/zones',
        {
          query: { filter: { id: { _in: zoneIds } }, fields: 'id,name', limit: -1 },
        },
      ).catch(() => ({ data: [] }))
      for (const row of zones.data ?? [])
        zoneNames.set(String(row.id), String(row.name ?? ''))
    }
    const feedbackQuestions = Array.isArray(eventResult.data?.feedback_questions)
      ? eventResult.data.feedback_questions
      : []
    return {
      data: rawRows.map((row) => {
        const branchId = row.branch ? String(row.branch) : null
        const info = branchId ? branchInfo.get(branchId) : undefined
        const zoneId = row.zone ? String(row.zone) : (info?.zone ?? null)
        return {
          ...row,
          id: String(row.id),
          branch: branchId,
          branch_name: info?.name ?? null,
          zone: zoneId,
          zone_name: zoneId ? (zoneNames.get(zoneId) ?? null) : null,
        }
      }),
      meta: {
        feedback_questions: feedbackQuestions,
        feedback_whatsapp_mode: eventResult.data?.feedback_whatsapp_mode === true,
        feedback_enabled: eventResult.data?.feedback_enabled === true,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'feedback_store', '0056')
  }
})
