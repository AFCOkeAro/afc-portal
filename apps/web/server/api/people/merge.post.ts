import { z } from 'zod'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import {
  ensureGuardianHousehold,
  validateGuardianForPerson,
} from '../../utils/guardian-household'

const mergeSchema = z.object({
  winner_id: z.string().trim().min(1),
  loser_id: z.string().trim().min(1),
})

/**
 * POST /api/people/merge — fold a duplicate person into the surviving record.
 *
 * People-only merge (owner-scoped): the loser's event registrations,
 * guardian references and household-head role move to the winner, then the
 * loser is archived — never deleted, so consent evidence and the Directus
 * activity trail stay on the archived row (retention forbids people DELETE
 * outright). A loser holding a member login is refused: moving logins would
 * silently re-home someone's account.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'update')
  requireCan(scope, 'event_registrations', 'update')
  requireCan(scope, 'households', 'update')

  const parsed = mergeSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const winnerId = parsed.data.winner_id
  const loserId = parsed.data.loser_id
  if (winnerId === loserId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A record cannot be merged into itself',
      data: { code: 'merge_same_record' },
    })
  }

  try {
    const [winner, loser] = await Promise.all([
      findScopedItem<{ id: string; status: string; household: string | null }>(
        event,
        scope,
        'people',
        winnerId,
        { fields: ['id', 'status', 'household'] },
      ),
      findScopedItem<{ id: string; status: string; household: string | null }>(
        event,
        scope,
        'people',
        loserId,
        { fields: ['id', 'status', 'household'] },
      ),
    ])
    if (winner.status === 'archived') {
      throw createError({
        statusCode: 409,
        statusMessage: 'The surviving record must be an active person',
        data: { code: 'merge_winner_archived' },
      })
    }

    // The login check runs on the server token, not the caller's grant: a
    // people editor may hold no user-directory read, and a missed login
    // would silently re-home someone's account. Existence only, no rows.
    const adminToken = await directusAdminToken(event)
    const logins = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/directus_users',
      {
        accessToken: adminToken,
        query: { filter: { person: { _eq: loserId } }, fields: 'id', limit: 1 },
      },
    )
    if ((logins.data ?? []).length > 0) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'That duplicate holds a member login — ask an admin before merging it',
        data: { code: 'merge_loser_has_login' },
      })
    }

    const registrations = await listItems<{ id: string }>(
      event,
      scope,
      'event_registrations',
      { filter: { person: { _eq: loserId } }, fields: ['id'], limit: -1 },
    )
    for (const row of registrations.data ?? []) {
      await updateItem(event, scope, 'event_registrations', String(row.id), {
        person: winnerId,
      })
    }

    const dependants = await listItems<{ id: string }>(event, scope, 'people', {
      filter: { guardian: { _eq: loserId } },
      fields: ['id'],
      limit: -1,
    })
    if ((dependants.data ?? []).length > 0) {
      await validateGuardianForPerson(event, adminToken, winnerId, null)
    }
    for (const row of dependants.data ?? []) {
      await updateItem(event, scope, 'people', String(row.id), {
        guardian: winnerId,
      })
      await ensureGuardianHousehold(event, adminToken, String(row.id), winnerId).catch(
        () => null,
      )
    }

    const headed = await listItems<{ id: string; household: string | null }>(
      event,
      scope,
      'households',
      {
        filter: { household_head: { _eq: loserId } },
        fields: ['id'],
        limit: -1,
      },
    )
    let householdId: string | null = null
    for (const row of headed.data ?? []) {
      householdId = String(row.id)
      await updateItem(event, scope, 'households', householdId, {
        household_head: winnerId,
      })
    }
    if (householdId && !winner.household && loser.household === householdId) {
      await updateItem(event, scope, 'people', winnerId, { household: householdId })
    }

    await updateItem(event, scope, 'people', loserId, { status: 'archived' })

    return {
      data: {
        winner: winnerId,
        loser: loserId,
        moved: {
          registrations: (registrations.data ?? []).length,
          guardians: (dependants.data ?? []).length,
          households: (headed.data ?? []).length,
        },
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'people', 'merge')
  }
})
