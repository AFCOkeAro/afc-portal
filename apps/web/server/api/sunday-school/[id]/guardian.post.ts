import { z } from 'zod'
import { findSundayClass } from '../../../utils/sunday-school'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  ensureGuardianHousehold,
  validateGuardianForPerson,
} from '../../../utils/guardian-household'

const schema = z.object({
  person: z.string().uuid(),
  guardian: z.string().uuid().nullish(),
})

/**
 * POST /api/sunday-school/:id/guardian — link (or clear) an enrolled
 * student's parent/guardian for elementary class visibility. The student
 * must be enrolled in this class; both people sit in the caller's scope.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'update')
  requireCan(scope, 'people', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A class id is required' })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  await findSundayClass(event, scope, id)
  const enrol = await listItems<{ id: string }>(
    event,
    scope,
    'sunday_school_enrolments',
    {
      filter: mergeFilters(
        { class: { _eq: id }, person: { _eq: form.person } },
        scopeFilter(scope),
      ),
      fields: ['id'],
      limit: 1,
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  if (!enrol.data[0]) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That person is not enrolled in this class',
      data: { code: 'not_enrolled', fields: { person: 'Not enrolled in this class' } },
    })
  }
  const adminToken = await directusAdminToken(event).catch(() => scope.token)
  if (form.guardian) {
    await findScopedItem(event, scope, 'people', form.guardian, { fields: ['id'] })
    await validateGuardianForPerson(event, adminToken, form.guardian, form.person)
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'people',
    form.person,
    { guardian: form.guardian ?? null },
  )
  if (form.guardian) {
    await ensureGuardianHousehold(event, adminToken, form.person, form.guardian).catch(
      () => null,
    )
  }
  return { data: { id: String(updated.id), guardian: form.guardian ?? null } }
})
