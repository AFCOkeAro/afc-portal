import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import { listHouseholdLinks } from '../../utils/household-links'
import {
  deleteItem,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  updateItem,
} from '../../utils/portal'

/**
 * DELETE /api/households/:id — delete an empty household outright.
 *
 * People rows are never hard-deleted (retention), but a household with no
 * members is just a container: removing it destroys no identity. The guard
 * is strict — any active member refuses with a 409 naming the count.
 * Archived leftovers are unlinked first so no row keeps pointing at a
 * household that no longer exists.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'households', 'delete')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A household id is required' })
  }

  try {
    await findScopedItem(event, scope, 'households', id, { fields: ['id'] })

    // Existence-only probe on the admin token: branch staff cannot read
    // every member's row, but nobody may delete a family that still has
    // one. Count only, no rows.
    const adminToken = await directusAdminToken(event)
    const active = await directusFetch<{ meta?: { filter_count?: number } }>(
      event,
      '/items/people',
      {
        accessToken: adminToken,
        query: {
          filter: { household: { _eq: id }, status: { _eq: 'active' } },
          limit: 1,
          meta: 'filter_count',
        },
      },
    ).catch(() => null)
    const activeCount =
      typeof active?.meta?.filter_count === 'number' ? active.meta.filter_count : 1
    const activeLinks = await listHouseholdLinks(event, {
      householdIds: [id],
      activeOnly: true,
    })
    const totalActive = activeCount + activeLinks.length
    if (totalActive > 0) {
      throw createError({
        statusCode: 409,
        statusMessage: `This household still has ${totalActive} active member${totalActive === 1 ? '' : 's'} — unlink them first`,
        data: { code: 'household_not_empty', fields: {} },
      })
    }

    // Unlink archived leftovers in scope, then drop the container.
    const archived = await listItems<{ id: string | number }>(event, scope, 'people', {
      filter: mergeFilters(
        { household: { _eq: id }, status: { _eq: 'archived' } },
        scopeFilter(scope),
      ),
      fields: ['id'],
      limit: -1,
    }).catch(() => null)
    for (const row of archived?.data ?? []) {
      await updateItem(event, scope, 'people', String(row.id), {
        household: null,
        household_role: null,
      }).catch(() => null)
    }

    await deleteItem(event, scope, 'households', id)
    return { data: { id, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'household_store', '0020')
  }
})
