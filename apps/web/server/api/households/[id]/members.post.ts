import { householdMemberLinkSchema } from '@afc/shared'
import { upsertHouseholdLink } from '../../../utils/household-links'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * POST /api/households/:id/members — link a person into the household.
 *
 * The link is the `people.household` M2O, so both grants are required: the
 * caller must be allowed to edit the household AND the person row. Moving a
 * person who already belongs to another household is a 409: unlink first, so
 * a mistyped id cannot silently re-home a child. An optional `role` stamps
 * `people.household_role` in the same write; `head_of_household` also names
 * the row on `households.household_head`, mirroring the wizard and Make-head.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'households', 'update')
  requireCan(scope, 'people', 'update')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A household id is required' })
  }
  // AFC-566: the household scope-gate hits the 0020 register; the link
  // itself moves people.household (0020 column). Map an unreadable store
  // to the named error, never a bare 500 — the 409 conflict and scope 404s
  // are deliberate 4xx and pass through untouched.
  try {
    const household = await findScopedItem<{
      id: string
      household_head?: string | null
    }>(event, scope, 'households', id, { fields: ['id', 'household_head'] })

    const parsed = householdMemberLinkSchema.safeParse(await readBody(event))
    if (!parsed.success) throwValidation(parsed.error)

    const person = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      parsed.data.person,
      { fields: ['id', 'household', 'household_role'] },
    )
    const current = person.household ? String(person.household) : null
    const role = parsed.data.role ?? null
    if (current !== null && current !== id) {
      const currentRole = person.household_role ? String(person.household_role) : ''
      const canAlsoBelong =
        currentRole === 'head_of_household' || currentRole === 'spouse'
      if (!canAlsoBelong) {
        throw createError({
          statusCode: 409,
          statusMessage:
            'A child or relative can only belong to one household — unlink them from their current household first',
          data: {
            code: 'household_conflict',
            fields: {
              person:
                'A child or relative can only maintain one household at a time. Unlink from the current household first.',
            },
          },
        })
      }
      if (role !== 'child' && role !== 'relative') {
        throw createError({
          statusCode: 400,
          statusMessage:
            'When the person already belongs to another household, choose Child or Relative for this additional link',
          data: {
            code: 'validation_error',
            fields: {
              role: 'Choose Child or Relative — only head/spouse members can keep an additional household link',
            },
          },
        })
      }
      await upsertHouseholdLink(event, {
        person: parsed.data.person,
        household: id,
        role,
        createdBy: scope.session.user.id,
      })
      return {
        data: {
          id: parsed.data.person,
          household: id,
          role,
          additional: true,
        },
      }
    }
    if (current === id && role === null) {
      return { data: { id: String(person.id), household: id } }
    }

    if (role === 'head_of_household' && current === id) {
      const activeMembers = await listItems<{
        id: string | number
        household_role: string | null
      }>(event, scope, 'people', {
        filter: { household: { _eq: id } },
        fields: ['id', 'household_role'],
        limit: -1,
      })
      const hasOtherSpouse = activeMembers.data.some(
        (member) =>
          String(member.id) !== String(person.id) && member.household_role === 'spouse',
      )
      for (const member of activeMembers.data) {
        if (
          String(member.id) !== String(person.id) &&
          member.household_role === 'head_of_household'
        ) {
          const nextRole = hasOtherSpouse ? 'relative' : 'spouse'
          await updateItem(event, scope, 'people', String(member.id), {
            household_role: nextRole,
            ...(nextRole === 'spouse' ? { marital_status: 'married' } : {}),
          })
        }
      }
    }
    const personBody: Record<string, unknown> = { household: id }
    if (role !== null) {
      personBody.household_role = role
      if (role === 'spouse' || role === 'head_of_household') {
        personBody.marital_status = 'married'
      }
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      parsed.data.person,
      personBody,
    )
    if (role === 'head_of_household') {
      await updateItem(event, scope, 'households', id, {
        household_head: String(person.id),
      })
    } else if (
      role !== null &&
      household.household_head &&
      String(household.household_head) === String(person.id)
    ) {
      await updateItem(event, scope, 'households', id, { household_head: null })
    }
    return { data: { id: String(updated.id), household: id } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'household_store', '0020')
  }
})
