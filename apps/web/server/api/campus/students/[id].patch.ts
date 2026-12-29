import { z } from 'zod'
import {
  assertNyscTransition,
  assertPairingPerson,
  CAMPUS_STUDENT_FIELDS,
  campusStudentScopeFilter,
  isLevelProgression,
  stripStudent,
} from '../../../utils/campus'
import { assertOfficerHomeBranch } from '../../../utils/youth-officers'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const studentPatchSchema = z.object({
  institution: z.string().uuid().nullish(),
  campus: z.string().trim().max(200).nullish(),
  campus_match_status: z.enum(['unmatched', 'matched', 'needs_call']).optional(),
  campus_match_note: z.string().trim().max(2000).nullish(),
  course: z.string().max(200).nullish(),
  admission_year: z.number().int().min(1900).max(2100).nullish(),
  level: z
    .enum([
      'freshman',
      'sophomore',
      'junior',
      'senior',
      'final_year',
      'graduated',
      'other',
    ])
    .optional(),
  graduation_year: z.number().int().min(1900).max(2100).nullish(),
  coordinator: z.string().uuid().nullish(),
  mentor_person: z.string().uuid().nullish(),
  poc_person: z.string().uuid().nullish(),
  home_officer: z.string().uuid().nullish(),
  afcf_handshake_status: z
    .enum(['not_contacted', 'contacted', 'connected', 'active', 'declined'])
    .optional(),
  afcmf_linked: z.boolean().optional(),
  afcf_handshake_date: z.string().date().nullish(),
  school_branch: z.string().max(200).nullish(),
  checkin_date: z.string().date().nullish(),
  nysc_status: z
    .enum([
      'not_deployed',
      'waiting_callup',
      'deployed',
      'serving',
      'completed',
      'exempt',
    ])
    .optional(),
  nysc_deployment: z.string().max(300).nullish(),
  next_checkup_date: z.string().date().nullish(),
  status: z.enum(['active', 'inactive', 'graduated']).optional(),
  notes: z.string().max(2000).nullish(),
})

/**
 * PATCH /api/campus/students/:id — undergraduate progression, check-ups,
 * AFCF handshake, NYSC deployment (US-C4 AC1, US-C5).
 *
 * Level moves never regress (freshman → … → final_year → graduated;
 * `other` is unordered and always allowed). NYSC moves are validated
 * against the seeded `nysc_status_transitions` graph — a skip-step move
 * (e.g. not_deployed → serving) is a 400. Branch/zone/person/institution
 * links are immutable here (a transfer is a new row or an office matter,
 * not an edit). financial_support_total is never accepted.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A student id is required',
      data: { code: 'validation_error' },
    })
  }

  const parsed = studentPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const scopeFilter = await campusStudentScopeFilter(event, scope, {})
  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'campus_students',
    id,
    { fields: CAMPUS_STUDENT_FIELDS, scope: scopeFilter },
  ).catch(() => {
    throw createError({
      statusCode: 404,
      statusMessage: 'That student was not found in your scope',
      data: { code: 'not_found' },
    })
  })

  if (form.institution !== undefined && form.institution !== null) {
    const adminToken = await directusAdminToken(event)
    const institution = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/campus_institutions',
      {
        accessToken: adminToken,
        query: {
          filter: { id: { _eq: form.institution } },
          fields: 'id',
          limit: 1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    if (!institution.data?.[0]) {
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
  if (
    form.level &&
    !isLevelProgression(typeof row.level === 'string' ? row.level : null, form.level)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: `Level cannot regress from ${row.level} to ${form.level}`,
      data: {
        code: 'invalid_level_transition',
        fields: { level: `Cannot move from ${row.level} to ${form.level}` },
      },
    })
  }

  if (form.mentor_person !== undefined && form.mentor_person !== null) {
    await assertPairingPerson(event, scope, form.mentor_person, 'mentor_person')
  }
  if (form.poc_person !== undefined && form.poc_person !== null) {
    await assertPairingPerson(event, scope, form.poc_person, 'poc_person')
  }

  if (form.home_officer !== undefined && form.home_officer !== null) {
    await assertOfficerHomeBranch(
      event,
      scope,
      form.home_officer,
      row.branch ? String(row.branch) : null,
    )
  }

  if (
    form.nysc_status &&
    typeof row.nysc_status === 'string' &&
    form.nysc_status !== row.nysc_status
  ) {
    await assertNyscTransition(event, scope, row.nysc_status, form.nysc_status)
  }

  const body: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  }
  for (const key of [
    'institution',
    'campus',
    'campus_match_status',
    'campus_match_note',
    'course',
    'admission_year',
    'level',
    'graduation_year',
    'coordinator',
    'mentor_person',
    'poc_person',
    'home_officer',
    'afcf_handshake_status',
    'afcf_handshake_date',
    'afcmf_linked',
    'school_branch',
    'checkin_date',
    'nysc_status',
    'nysc_deployment',
    'next_checkup_date',
    'status',
    'notes',
  ] as const) {
    if (form[key] !== undefined) body[key] = form[key]
  }

  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'campus_students',
    id,
    body,
  )

  return { data: stripStudent(scope, { ...updated, id: String(updated.id ?? id) }) }
})
