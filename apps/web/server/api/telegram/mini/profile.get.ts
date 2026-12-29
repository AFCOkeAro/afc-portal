import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'
import { buildHierarchyProfile, type ProfileKind } from '../../../utils/hierarchy-profile'

const KINDS: ProfileKind[] = ['area', 'zone', 'branch']

/**
 * GET /api/telegram/mini/profile?kind=&id=&year=&compare_year=
 * Branch, zone and area progress profile scoped to the linked Telegram
 * account. Only units inside the recipient's own scope are selectable; the
 * profile collector repeats the scope predicates fail-closed.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store, max-age=0')
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canViewProfile || !access.profileUnit) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot view a progress profile',
      data: { code: 'forbidden' },
    })
  }
  const query = getQuery(event)
  const kind =
    typeof query.kind === 'string' && KINDS.includes(query.kind as ProfileKind)
      ? (query.kind as ProfileKind)
      : access.profileUnit.kind
  const id = typeof query.id === 'string' && query.id ? query.id : access.profileUnit.id
  const target = access.profileUnits.find((unit) => unit.kind === kind && unit.id === id)
  if (!target) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That profile is outside your scope',
      data: { code: 'profile_out_of_scope' },
    })
  }
  const year =
    typeof query.year === 'string' && /^\d{4}$/.test(query.year)
      ? Number(query.year)
      : undefined
  const compareYear =
    typeof query.compare_year === 'string' && /^\d{4}$/.test(query.compare_year)
      ? Number(query.compare_year)
      : undefined
  try {
    const profile = await buildHierarchyProfile(
      event,
      access.scope,
      target.kind,
      target.id,
      year,
      undefined,
      undefined,
      compareYear,
    )
    return {
      data: {
        profile,
        target,
        units: access.profileUnits,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'The profile store is unavailable',
      data: { code: 'profile_unavailable' },
    })
  }
})
