import type { H3Event } from 'h3'
import {
  isMemberOnlyStaffRoles,
  primaryStaffRole,
  userStaffRoles,
  type AuthSession,
  type PortalUser,
} from '@afc/shared'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'
import { resolvePersonScopeHints } from './person-scope'
import { canonicalPortalRoles } from './custom-grants'
import { STUB_ACCESS_TOKEN, writeSession } from './session'

interface BridgePersonRow {
  id: string
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  status?: string | null
  branch?: string | null
}

interface BridgeUserRow {
  id: string
  email: string
  first_name: string | null
  staff_role: PortalUser['staffRole'] | null
  staff_roles?: string[] | null
  branch: string | null
  branch_ids: string[] | null
  department_ids: string[] | null
  person: string | null
  member_person: string | null
  area: string | null
  zone: string | null
  zone_ids: string[] | null
  status?: string | null
}

/**
 * Bridge a verified Telegram mini-app chat into a normal portal session so an
 * embedded module view (iframe inside the Telegram mini app) can call the
 * existing portal APIs as the linked staff/member account.
 *
 * Security: the caller must already have verified Telegram initData and
 * resolved a linked Directus user. The sealed cookie stores the literal
 * STUB_ACCESS_TOKEN marker (never an admin token); getPortalScope resolves the
 * server token and applies the same role/custom-grant/section/scope checks as
 * every other portal request. The session lives 8 hours like a member session.
 */
export async function issueTelegramPortalSession(
  event: H3Event,
  input: { userId: string },
): Promise<{ email: string; name: string }> {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  const accessToken = await directusAdminToken(event).catch(() => serverToken)
  if (!accessToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The portal session service is not configured',
      data: { code: 'telegram_portal_session_unavailable' },
    })
  }
  const response = await directusFetch<{ data: BridgeUserRow | null }>(
    event,
    `/users/${encodeURIComponent(input.userId)}`,
    {
      accessToken,
      query: {
        fields:
          'id,email,first_name,staff_role,staff_roles,branch,branch_ids,department_ids,person,member_person,area,zone,zone_ids,status',
      },
    },
  ).catch(() => ({ data: null }))
  const row = response.data
  if (!row || (row.status && row.status !== 'active')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The portal login linked to this Telegram chat is not active',
      data: { code: 'telegram_portal_login_inactive' },
    })
  }
  const rawRoles =
    Array.isArray(row.staff_roles) && row.staff_roles.length > 0
      ? row.staff_roles
      : row.staff_role
        ? [row.staff_role]
        : []
  const staffRoles = canonicalPortalRoles(
    userStaffRoles({
      staffRole: row.staff_role ?? 'none',
      staffRoles: rawRoles,
    }).map(String),
  )
  const primaryRole = staffRoles[0] ?? primaryStaffRole(staffRoles)
  const personId = row.person ?? row.member_person ?? null
  const memberOnly = isMemberOnlyStaffRoles(staffRoles.map(String)) && Boolean(personId)
  const needsHints =
    personId &&
    (memberOnly ||
      (!row.branch &&
        !(row.branch_ids ?? []).length &&
        !row.zone &&
        !(row.zone_ids ?? []).length &&
        !row.area))
  const hints = needsHints
    ? await resolvePersonScopeHints(event, serverToken || accessToken, personId).catch(
        () => ({ areaId: null, zoneId: null, branchId: null, level: null }),
      )
    : { areaId: null, zoneId: null, branchId: null, level: null }
  const branchIds = memberOnly ? [] : [...(row.branch_ids ?? [])]
  if (memberOnly) {
    if (hints.branchId) branchIds.push(hints.branchId)
  } else {
    if (row.branch && !branchIds.includes(row.branch)) branchIds.push(row.branch)
    if (hints.branchId && !branchIds.includes(hints.branchId)) {
      branchIds.push(hints.branchId)
    }
  }
  const zoneIds = memberOnly ? [] : [...(row.zone_ids ?? [])]
  if (memberOnly) {
    if (!hints.branchId && hints.zoneId) zoneIds.push(hints.zoneId)
  } else {
    if (row.zone && !zoneIds.includes(row.zone)) zoneIds.push(row.zone)
    if (hints.zoneId && !zoneIds.includes(hints.zoneId)) zoneIds.push(hints.zoneId)
  }
  if (zoneIds.length > 0) {
    const zoneBranches = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/branches',
      {
        accessToken: serverToken || accessToken,
        query: {
          fields: 'id',
          limit: -1,
          filter: { zone: { _in: zoneIds } },
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    for (const branch of zoneBranches.data ?? []) {
      const id = String(branch.id)
      if (!branchIds.includes(id)) branchIds.push(id)
    }
  }
  const user: PortalUser = {
    id: row.id,
    email: row.email,
    firstName: row.first_name,
    staffRole: primaryRole,
    staffRoles: staffRoles.map(String),
    branchId: memberOnly
      ? (hints.branchId ?? null)
      : (row.branch ?? hints.branchId ?? null),
    branchIds,
    departmentIds: row.department_ids ?? [],
    personId,
    areaId: memberOnly ? (hints.areaId ?? null) : (row.area ?? hints.areaId ?? null),
    zoneId: memberOnly
      ? hints.branchId
        ? null
        : (hints.zoneId ?? null)
      : (row.zone ?? hints.zoneId ?? null),
    zoneIds,
  }
  await sealTelegramPortalSession(event, user)
  return {
    email: row.email,
    name: [row.first_name].filter(Boolean).join(' ') || row.email,
  }
}

async function sealTelegramPortalSession(
  event: H3Event,
  user: PortalUser,
): Promise<void> {
  const now = Date.now()
  const session: AuthSession = {
    user,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 8 * 60 * 60 * 1000).toISOString(),
  }
  await writeSession(event, {
    accessToken: STUB_ACCESS_TOKEN,
    refreshToken: null,
    session,
  })
}

/**
 * Bridge a Telegram-linked person with positional module access but no
 * Directus user row. The sealed session carries no real token and resolves
 * only the positional grants scoped to that person's branch/zone/area.
 */
export async function issueTelegramPersonPortalSession(
  event: H3Event,
  input: { personId: string; fallbackName?: string },
): Promise<{ email: string; name: string }> {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  const accessToken =
    (await directusAdminToken(event).catch(() => serverToken)) || serverToken
  if (!accessToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The portal session service is not configured',
      data: { code: 'telegram_portal_session_unavailable' },
    })
  }
  const row = await directusFetch<{ data: BridgePersonRow | null }>(
    event,
    `/items/people/${encodeURIComponent(input.personId)}`,
    {
      accessToken,
      query: { fields: 'id,email,first_name,last_name,preferred_name,status,branch' },
    },
  )
    .then((res) => res.data)
    .catch(() => null)
  if (!row || (row.status && row.status !== 'active')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The linked person record is not active',
      data: { code: 'telegram_person_inactive' },
    })
  }
  const hints = await resolvePersonScopeHints(
    event,
    serverToken || accessToken,
    input.personId,
  ).catch(() => ({ areaId: null, zoneId: null, branchId: null, level: null }))
  const email = row.email ? String(row.email) : ''
  const firstName = row.preferred_name || row.first_name || null
  const name =
    [firstName, row.last_name].filter(Boolean).join(' ').trim() ||
    input.fallbackName ||
    'Portal user'
  const user: PortalUser = {
    id: input.personId,
    email,
    firstName,
    staffRole: 'none',
    staffRoles: ['none'],
    branchId: hints.branchId ?? null,
    branchIds: hints.branchId ? [hints.branchId] : [],
    departmentIds: [],
    personId: input.personId,
    areaId: hints.areaId ?? null,
    zoneId: hints.branchId ? null : (hints.zoneId ?? null),
    zoneIds: !hints.branchId && hints.zoneId ? [hints.zoneId] : [],
  }
  await sealTelegramPortalSession(event, user)
  return { email, name }
}
