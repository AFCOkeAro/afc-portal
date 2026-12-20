import { conferenceCentrePatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  zoneScopeFilter,
} from '../../utils/portal'

/** PATCH /api/conference-centres/:id — edit centre leaders, address and notes. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'conference_centres', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A conference centre id is required',
    })
  }
  const parsed = conferenceCentrePatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (Object.values(form).every((value) => value === undefined)) {
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })
  }

  const predicate = scope.isArea
    ? undefined
    : scope.zoneIds.length > 0
      ? zoneScopeFilter(scope)
      : { branch: { _in: scope.branchIds } }
  try {
    await findScopedItem(event, scope, 'conference_centres', id, {
      fields: ['id'],
      scope: mergeFilters(scopeFilter(scope), predicate),
    })
    for (const personId of [
      form.leader,
      form.avs_coordinator,
      form.elementary_superintendent,
    ]) {
      if (personId) {
        await findScopedItem(event, scope, 'people', personId, {
          fields: ['id'],
        })
      }
    }
    const patch: Record<string, unknown> = {}
    if (form.leader !== undefined) patch.leader = form.leader
    if (form.avs_coordinator !== undefined) {
      patch.avs_coordinator = form.avs_coordinator
    }
    if (form.elementary_superintendent !== undefined) {
      patch.elementary_superintendent = form.elementary_superintendent
    }
    if (form.address !== undefined) {
      patch.address = form.address === null || form.address === '' ? null : form.address
    }
    if (form.location !== undefined) {
      patch.location =
        form.location === null || form.location === '' ? null : form.location
    }
    if (form.year_started !== undefined) patch.year_started = form.year_started
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'conference_centres',
      id,
      patch,
    )
    return { data: { ...updated, id: String(updated.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'conference_store', '0002')
  }
})
