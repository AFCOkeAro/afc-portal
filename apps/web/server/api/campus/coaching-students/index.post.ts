import { z } from 'zod'
import { COACHING_STUDENT_FIELDS, visibleProgrammeIds } from '../../../utils/campus'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const schema = z
  .object({
    programme: z.string().uuid('Choose a coaching programme'),
    person: z.string().uuid().nullish(),
    campus_student: z.string().uuid().nullish(),
    subjects: z.array(z.string().trim().min(1).max(200)).default([]),
    registration_date: z.string().date().nullish(),
    status: z.enum(['active', 'inactive']).default('active'),
  })
  .refine((form) => (form.person ? 1 : 0) + (form.campus_student ? 1 : 0) === 1, {
    message: 'Choose one student (person or campus student)',
    path: ['person'],
  })

/** POST /api/campus/coaching-students — enrol a student with their subject list (upsert). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'coaching_students', 'create')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  if (!scope.isArea) {
    const visible = await visibleProgrammeIds(event, scope)
    if (!visible.includes(form.programme)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That programme was not found in your scope',
        data: { code: 'not_found' },
      })
    }
  } else {
    await findScopedItem(event, scope, 'coaching_programmes', form.programme, {
      fields: ['id'],
    })
  }

  const identityFilter = form.person
    ? { person: { _eq: form.person } }
    : { campus_student: { _eq: form.campus_student } }
  const existing = await listItems<Record<string, unknown>>(
    event,
    scope,
    'coaching_students',
    {
      filter: { programme: { _eq: form.programme }, ...identityFilter },
      fields: COACHING_STUDENT_FIELDS,
      limit: 1,
    },
  )
  const now = new Date().toISOString()
  const existingRow = existing.data[0]
  if (existingRow) {
    const merged = [
      ...new Set([
        ...(Array.isArray(existingRow.subjects) ? existingRow.subjects : []),
        ...form.subjects,
      ]),
    ]
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'coaching_students',
      String(existingRow.id),
      {
        subjects: merged,
        status: form.status,
        ...(form.registration_date ? { registration_date: form.registration_date } : {}),
        updated_at: now,
      },
    )
    return { data: { ...updated, id: String(updated.id ?? existingRow.id) } }
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'coaching_students',
    {
      programme: form.programme,
      person: form.person ?? null,
      campus_student: form.campus_student ?? null,
      subjects: form.subjects,
      registration_date: form.registration_date ?? now.slice(0, 10),
      status: form.status,
      created_at: now,
      updated_at: now,
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
