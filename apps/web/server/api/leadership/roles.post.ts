import { leadershipRoleAssignmentSchema } from '@afc/shared'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import {
  assertYouthLeaderCandidate,
  resolveLeadershipScope,
  scopeFilterForLeadership,
  YOUTH_LEADER_POSITION_KEY,
} from '../../utils/leadership-roles'

/**
 * POST /api/leadership/roles — set, change, clear or mark acting a configured
 * Branch / Zone / Area leadership role (0238). One current holder per office
 * per scope: a new assignment ends the previous current row(s) first.
 *
 * Youth Leader is validated against the active Youth Officials register for
 * the same scope (board directive: "pick the one used in Youth Officials").
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_appointments', 'create')
  requireCan(scope, 'leadership_appointments', 'update')

  const parsed = leadershipRoleAssignmentSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  try {
    const placement = await resolveLeadershipScope(
      event,
      scope,
      form.scope_type,
      form.scope_id,
    )
    const positions = await listItems<{
      id: string
      key: string
      name: string
      is_active?: boolean | null
    }>(event, scope, 'leadership_positions', {
      filter: { key: { _eq: form.position_key } },
      fields: ['id', 'key', 'name', 'is_active'],
      limit: 1,
    })
    const position = positions.data[0]
    if (!position || position.is_active === false) {
      throw createError({
        statusCode: 422,
        statusMessage: 'That leadership role is not active or does not exist',
        data: {
          code: 'position_unknown',
          fields: { position_key: 'Choose an active leadership role' },
        },
      })
    }

    const now = new Date()
    const today = now.toISOString().slice(0, 10)
    const nowIso = now.toISOString()
    const currentRows = await listItems<{
      id: string
      person?: string | null
    }>(event, scope, 'leadership_appointments', {
      filter: {
        _and: [
          { status: { _eq: 'current' } },
          { position: { _eq: position.id } },
          scopeFilterForLeadership(placement),
        ],
      },
      fields: ['id', 'person'],
      limit: -1,
    })
    const endCurrent = async (): Promise<string[]> => {
      const ended: string[] = []
      for (const row of currentRows.data) {
        await updateItem(event, scope, 'leadership_appointments', String(row.id), {
          status: 'ended',
          ended_at: today,
          updated_at: nowIso,
        })
        ended.push(String(row.id))
      }
      return ended
    }

    if (!form.person) {
      const ended = await endCurrent()
      return {
        data: {
          cleared: true,
          position_key: position.key,
          scope_type: placement.scope_type,
          scope_id: placement.scope_id,
          ended,
        },
      }
    }

    const personRow = await findScopedItem<{
      id: string
      first_name?: string | null
      last_name?: string | null
      preferred_name?: string | null
    }>(event, scope, 'people', form.person, {
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
    })
    if (position.key === YOUTH_LEADER_POSITION_KEY) {
      await assertYouthLeaderCandidate(event, scope, placement, form.person)
    }
    const acting = form.acting === true
    const existingSame = currentRows.data.find(
      (row) => String(row.person ?? '') === form.person,
    )
    if (existingSame) {
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'leadership_appointments',
        String(existingSame.id),
        { acting, updated_at: nowIso },
      )
      return {
        data: {
          ...updated,
          id: String(existingSame.id),
          position_key: position.key,
          person: form.person,
          person_name:
            String(personRow.preferred_name ?? '').trim() ||
            [personRow.first_name, personRow.last_name]
              .filter(Boolean)
              .join(' ')
              .trim() ||
            null,
          acting,
        },
      }
    }
    await endCurrent()
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'leadership_appointments',
      {
        person: form.person,
        position: position.id,
        scope_type: placement.scope_type,
        branch: placement.branch,
        zone: placement.zone,
        area: placement.area,
        status: 'current',
        started_at: today,
        created_by: scope.session.user.id,
        acting,
        notes: null,
      },
    )
    return {
      data: {
        ...created,
        id: String(created.id),
        position_key: position.key,
        person: form.person,
        person_name:
          String(personRow.preferred_name ?? '').trim() ||
          [personRow.first_name, personRow.last_name].filter(Boolean).join(' ').trim() ||
          null,
        acting,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
