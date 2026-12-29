import { z } from 'zod'
import { syncExamSubjectsForCandidate } from '../../../utils/coaching'
import { directusFetch } from '../../../utils/directus'
import { YOUTH_EXAM_BODIES } from '@afc/shared'
import {
  campusOutcomeScopeFilter,
  EXAM_RESULT_FIELDS,
  stripResult,
} from '../../../utils/campus'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const schema = z.object({
  exam_body: z.enum(YOUTH_EXAM_BODIES).nullish(),
  exam_year: z.number().int().min(1900).max(2100).nullish(),
  scores: z.record(z.unknown()).optional(),
  aggregate: z.string().max(50).nullish(),
  status: z.enum(['pending', 'passed', 'failed', 'admitted', 'not_admitted']).optional(),
  institution: z.string().max(300).nullish(),
  course: z.string().max(200).nullish(),
  candidate_number: z.string().trim().max(80).nullish(),
})

/** PATCH /api/campus/results/:id — correct a WAEC/UTME/admission result. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'exam_results', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  const found = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'exam_results',
    id,
    {
      fields: EXAM_RESULT_FIELDS,
      scope: campusOutcomeScopeFilter(scope, ['campus_student', 'person']),
    },
  )
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const exam = String(found.exam ?? '')
  if (form.status !== undefined) {
    if (exam === 'admission' && ['passed', 'failed'].includes(form.status)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Admission results use admitted/not admitted',
        data: {
          code: 'validation_error',
          fields: { status: 'Use admitted or not admitted' },
        },
      })
    }
    if (exam !== 'admission' && ['admitted', 'not_admitted'].includes(form.status)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'WAEC/UTME results use passed/failed',
        data: { code: 'validation_error', fields: { status: 'Use passed or failed' } },
      })
    }
  }
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const key of [
    'exam_body',
    'exam_year',
    'scores',
    'aggregate',
    'status',
    'institution',
    'course',
    'candidate_number',
  ] as const) {
    if (form[key] !== undefined) body[key] = form[key]
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'exam_results',
    id,
    body,
  )
  if (form.scores !== undefined && (exam === 'waec' || exam === 'utme')) {
    let personId = found.person ? String(found.person) : null
    if (!personId && found.campus_student) {
      const student = await directusFetch<{ data: { person?: string | null } | null }>(
        event,
        `/items/campus_students/${String(found.campus_student)}`,
        { accessToken: scope.token, query: { fields: 'person' } },
      ).catch(() => ({ data: null }))
      personId = student.data?.person ? String(student.data.person) : null
    }
    await syncExamSubjectsForCandidate(event, scope, {
      personId,
      exam,
      scores: form.scores,
    })
  }
  return { data: stripResult(scope, { ...updated, id }) }
})
