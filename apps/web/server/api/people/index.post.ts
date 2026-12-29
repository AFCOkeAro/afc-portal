import { personFormNeedsGuardian, personFormSchema, toPersonPayload } from '@afc/shared'
import {
  ageFromDob,
  createItem,
  findScopedItem,
  getPortalScope,
  requireCan,
  resolveBranch,
  throwValidation,
} from '../../utils/portal'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  ensureGuardianHousehold,
  validateGuardianForPerson,
} from '../../utils/guardian-household'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'create')

  const parsed = personFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  if (personFormNeedsGuardian(form)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A guardian is required for a person under 18',
      data: {
        code: 'validation_error',
        fields: { guardian: 'Add a guardian before saving a minor' },
      },
    })
  }

  const branch = resolveBranch(scope, form.branch)
  const age = ageFromDob(form.date_of_birth)
  const adminToken = await directusAdminToken(event).catch(() => scope.token)
  if (form.guardian) {
    await findScopedItem(event, scope, 'people', form.guardian, { fields: ['id'] })
    await validateGuardianForPerson(event, adminToken, form.guardian, null)
  }
  const created = await createItem<Record<string, unknown>>(event, scope, 'people', {
    ...toPersonPayload({ ...form, branch: branch ?? undefined }),
    is_minor: age !== null && age < 18,
    status: 'active',
  })
  const createdId = String(created.id)
  const household = form.guardian
    ? await ensureGuardianHousehold(event, adminToken, createdId, form.guardian).catch(
        () => null,
      )
    : null

  return {
    data: {
      ...created,
      id: createdId,
      ...(household ? { household: household.householdId } : {}),
    },
  }
})
