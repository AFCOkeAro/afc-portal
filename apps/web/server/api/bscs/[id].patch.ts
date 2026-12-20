import { bscPatchSchema } from '@afc/shared'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  zoneScopeFilter,
} from '../../utils/portal'

/** PATCH /api/bscs/:id — change a Bible Study Centre leader (or address). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'bible_study_centres', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A Bible Study Centre id is required',
    })
  }
  const parsed = bscPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.leader === undefined && form.address === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })
  }
  const predicate = scope.isArea
    ? undefined
    : scope.zoneIds.length > 0
      ? zoneScopeFilter(scope)
      : { parent_branch: { _in: scope.branchIds } }
  try {
    const centre = await findScopedItem<{
      id: string
      parent_branch?: string | null
      zone?: string | null
    }>(event, scope, 'bible_study_centres', id, {
      fields: ['id', 'parent_branch', 'zone'],
      scope: predicate ?? {},
    })
    if (form.leader) {
      const token = await directusAdminToken(event).catch(() => scope.token)
      const person = await directusFetch<{
        data: { id: string; branch?: string | null } | null
      }>(event, `/items/people/${form.leader}`, {
        accessToken: token,
        query: { fields: 'id,branch' },
      }).catch(() => ({ data: null }))
      if (!person.data) {
        throw createError({
          statusCode: 404,
          statusMessage: 'That person was not found',
          data: { code: 'person_not_found' },
        })
      }
      if (!scope.isArea) {
        const branchZone = async (branchId: string | null | undefined) => {
          if (!branchId) return null
          const branch = await directusFetch<{
            data: { zone?: string | null } | null
          }>(event, `/items/branches/${branchId}`, {
            accessToken: token,
            query: { fields: 'zone' },
          }).catch(() => ({ data: null }))
          return branch.data?.zone ? String(branch.data.zone) : null
        }
        const centreZone =
          (centre.zone ? String(centre.zone) : null) ??
          (await branchZone(centre.parent_branch))
        const personZone = await branchZone(person.data.branch)
        if (!centreZone || !personZone || centreZone !== personZone) {
          throw createError({
            statusCode: 422,
            statusMessage:
              'Choose a Bible Study Centre leader whose branch is in the same zone',
            data: {
              code: 'leader_zone_mismatch',
              fields: { leader: 'Pick a person from a branch in this zone' },
            },
          })
        }
      }
    }
    const patch: Record<string, unknown> = {}
    if (form.leader !== undefined) patch.leader = form.leader
    if (form.address !== undefined) {
      patch.address = form.address === null || form.address === '' ? null : form.address
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'bible_study_centres',
      id,
      patch,
    )
    return { data: { ...updated, id: String(updated.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'bsc_store', '0002')
  }
})
