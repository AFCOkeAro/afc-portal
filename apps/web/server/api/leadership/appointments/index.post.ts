import { z } from 'zod'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'

/**
 * POST /api/leadership/appointments — appoint a person to a leadership
 * office in a branch (0146). The visitor officer card uses this to resolve
 * the chicken-and-egg: an officer cannot be assigned until someone holds
 * the Welfare office, so the card appoints them where the work happens.
 *
 * Body: { user: <directus user id>, branch: <branch id>, position?: 'welfare' }
 * The user id resolves to its linked person (the same chain the visitor
 * validator walks), so the registry stores people, not user ids.
 */
const schema = z.object({
  user: z.string().uuid(),
  branch: z.string().uuid(),
  position: z.string().trim().max(40).default('welfare'),
})

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_appointments', 'create')

  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  try {
    // The caller must be able to write in that branch's scope: the branch
    // row only resolves when the scope filter says so.
    await findScopedItem(event, scope, 'branches', form.branch, {
      fields: ['id'],
      scope: scopeFilter(scope),
    })

    // user -> person (the validator's chain): the registry stores people.
    const adminToken = await directusAdminToken(event)
    const user = await directusFetch<{ data: { person?: string | null } }>(
      event,
      `/users/${form.user}`,
      { accessToken: adminToken, query: { fields: 'id,person' } },
    )
    const personId = user?.data?.person ? String(user.data.person) : null
    if (!personId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That user has no linked person record',
        data: { code: 'officer_not_verifiable' },
      })
    }

    // position id by key
    const positions = await listItems<{ id: string; key: string }>(
      event,
      scope,
      'leadership_positions',
      { filter: { key: { _eq: form.position } }, fields: ['id'], limit: 1 },
    )
    const positionRow = positions.data[0]
    if (!positionRow) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Unknown leadership position',
        data: { code: 'position_unknown' },
      })
    }

    // end any current appointment for the same person+position+branch first
    const current = await listItems<{ id: string }>(
      event,
      scope,
      'leadership_appointments',
      {
        filter: {
          _and: [
            { person: { _eq: personId } },
            { position: { _eq: positionRow.id } },
            { branch: { _eq: form.branch } },
            { status: { _eq: 'current' } },
          ],
        },
        fields: ['id'],
        limit: -1,
      },
    )
    const now = new Date().toISOString()
    for (const row of current.data) {
      await updateItem(event, scope, 'leadership_appointments', String(row.id), {
        status: 'ended',
        ended_at: now.slice(0, 10),
        updated_at: now,
      })
    }

    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'leadership_appointments',
      {
        person: personId,
        position: positionRow.id,
        scope_type: 'branch',
        branch: form.branch,
        status: 'current',
        started_at: now.slice(0, 10),
        created_by: scope.session.user.id,
      },
    )
    return { data: created }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
