import { directusFetch } from '../../utils/directus'
import { initiativeToken } from '../../utils/youth-initiatives'

/** GET /api/public/mindshift-feedback — public list of MINDShift months open for feedback. */
export default defineEventHandler(async (event) => {
  const token = await initiativeToken(event)
  const res = await directusFetch<{
    data: Array<{
      id: string
      month: string
      theme: string | null
      status: string
      feedback_questions?: unknown
    }>
  }>(event, '/items/youth_mindshift_months', {
    accessToken: token,
    query: {
      fields: 'id,month,theme,status,feedback_questions',
      sort: '-month',
      limit: 24,
    },
  }).catch(() => ({ data: [] }))
  return {
    data: (res.data ?? []).map((row) => ({
      id: String(row.id),
      month: String(row.month ?? '').slice(0, 10),
      theme: row.theme ?? null,
      status: row.status ?? 'planned',
      feedback_questions: Array.isArray(row.feedback_questions)
        ? row.feedback_questions
        : [],
    })),
  }
})
