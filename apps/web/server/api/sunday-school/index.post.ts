import { sundaySchoolClassCreateSchema } from '@afc/shared'
import { branchPlacement, SUNDAY_SCHOOL_CLASS_FIELDS } from '../../utils/sunday-school'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  requireZoneInScope,
  resolveBranch,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'

/**
 * POST /api/sunday-school — create a Sunday School class (board Dec 2026).
 *
 * Branches create their own classes and link their own members; area staff
 * create area-wide (branch null) classes. Placement resolves here:
 * branch given -> zone/area inherit from the branch row; zone given ->
 * zonal class; neither -> area-wide (area staff only). Age band, level,
 * language and gender are stored verbatim for strict enrolment upstream.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'create')

  const parsed = sundaySchoolClassCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  try {
    let branch: string | null = null
    let zone: string | null = form.zone ?? null
    let area: string | null = form.area ?? null

    if (form.branch) {
      branch = resolveBranch(scope, form.branch)
      const placed = await branchPlacement(event, scope, branch)
      zone ??= placed.zone
      area ??= placed.area
    } else if (zone) {
      requireZoneInScope(scope, zone, await scopeZoneIds(event, scope))
      if (!area) {
        const zones = await listItems<{ area: string | null }>(event, scope, 'zones', {
          filter: { id: { _eq: zone } },
          fields: ['area'],
          limit: 1,
        })
        area = zones.data[0]?.area ? String(zones.data[0].area) : null
      }
    } else {
      if (!scope.isArea) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose a branch (or a zone in your scope) for this class',
          data: { code: 'class_branch_required', fields: { branch: 'Required' } },
        })
      }
      if (!area) {
        throw createError({
          statusCode: 422,
          statusMessage: 'An area-wide class needs its area',
          data: { code: 'class_area_required', fields: { area: 'Required' } },
        })
      }
      await findScopedItem(event, scope, 'areas', area, { fields: ['id'] })
    }

    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_classes',
      {
        class_name: form.class_name,
        branch,
        zone,
        area,
        level: form.level ?? null,
        age_min: form.age_min ?? null,
        age_max: form.age_max ?? null,
        language: form.language ?? null,
        gender: form.gender ?? 'all',
        teacher: null,
        students_count: 0,
        status: form.status ?? 'active',
      },
    )
    void SUNDAY_SCHOOL_CLASS_FIELDS
    return {
      data: {
        id: String(created.id),
        class_name: form.class_name,
        branch,
        zone,
        area,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
