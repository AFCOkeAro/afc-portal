import { z } from 'zod'
import { campusStudentScopeFilter } from '../../utils/campus'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  getPortalScope,
  listItems,
  requireCan,
  scopeFilter,
  throwValidation,
} from '../../utils/portal'

const schema = z.object({
  raw_institution: z.string().trim().min(1, 'Raw institution is required').max(300),
  institution: z.string().uuid().nullish(),
  campus: z.string().trim().max(200).nullish(),
  status: z
    .enum(['matched', 'needs_call', 'called', 'no_answer', 'resolved'])
    .default('needs_call'),
  note: z.string().trim().max(2000).nullish(),
  apply: z.boolean().default(true),
})

/**
 * POST /api/campus/institution-matching — log a youth-leader match/call
 * report for a free-text institution value, and (when matched) apply the
 * canonical institution + campus to the scoped campus students from that
 * raw value.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const raw = form.raw_institution.trim()
  const institution = form.institution ?? null
  const campus = form.campus?.trim() || null
  const note = form.note?.trim() || null
  if (form.status === 'matched' && !institution) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose the institution before marking this record matched',
      data: {
        code: 'institution_required',
        fields: { institution: 'Choose an institution' },
      },
    })
  }

  const token = await directusAdminToken(event)
  const now = new Date().toISOString()

  if (institution) {
    const found = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/campus_institutions',
      {
        accessToken: token,
        query: { filter: { id: { _eq: institution } }, fields: 'id', limit: 1 },
      },
    ).catch(() => ({ data: [] }))
    if (!found.data?.[0]) {
      throw createError({
        statusCode: 422,
        statusMessage: 'That institution is not in the campus directory',
        data: {
          code: 'institution_not_found',
          fields: { institution: 'Choose a known institution' },
        },
      })
    }
  }

  // Scope-controlled student rows for this raw institution.
  const [people, students] = await Promise.all([
    listItems<{ id: string; institution: string | null }>(event, scope, 'people', {
      filter: scopeFilter(scope),
      fields: ['id', 'institution'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<{ id: string; institution: string | null }> })),
    listItems<Record<string, unknown>>(event, scope, 'campus_students', {
      filter: await campusStudentScopeFilter(event, scope, {}),
      fields: ['id', 'person', 'institution', 'campus', 'campus_match_status'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
  ])
  const personIds = new Set(
    (people.data ?? [])
      .filter((person) => String(person.institution ?? '').trim() === raw)
      .map((person) => String(person.id)),
  )
  const targetStudents = (students.data ?? []).filter((row) =>
    personIds.has(String(row.person ?? '')),
  )
  const studentIds = targetStudents.map((row) => String(row.id))

  // Save/upsert the report row.
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/campus_match_reports',
    {
      accessToken: token,
      query: {
        filter: { raw_institution: { _eq: raw } },
        fields: 'id',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  const reportPayload = {
    raw_institution: raw,
    institution,
    campus,
    status: form.status,
    note,
    student_count: studentIds.length,
    reported_by: scope.session.user.id,
    updated_at: now,
  }
  if (existing.data?.[0]) {
    await directusFetch(event, `/items/campus_match_reports/${existing.data[0].id}`, {
      method: 'PATCH',
      accessToken: token,
      body: reportPayload,
    })
  } else {
    await directusFetch(event, '/items/campus_match_reports', {
      method: 'POST',
      accessToken: token,
      body: reportPayload,
    })
  }

  let updatedStudents = 0
  if (form.apply && studentIds.length > 0 && form.status !== 'resolved') {
    const matchStatus = form.status === 'matched' ? 'matched' : 'needs_call'
    const body =
      form.status === 'matched'
        ? {
            institution,
            campus,
            campus_match_status: 'matched',
            campus_match_note: note,
            updated_at: now,
          }
        : {
            campus_match_status: matchStatus,
            campus_match_note: note,
            updated_at: now,
          }
    for (const id of studentIds) {
      try {
        await directusFetch(event, `/items/campus_students/${id}`, {
          method: 'PATCH',
          accessToken: token,
          body,
        })
        updatedStudents += 1
      } catch {
        // Continue with other students; the report is still saved.
      }
    }
  }

  return {
    data: {
      raw_institution: raw,
      status: form.status,
      institution,
      campus,
      note,
      matched_students: updatedStudents,
    },
  }
})
