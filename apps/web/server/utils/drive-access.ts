import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { parseWorkerRoleLabel, userHasStaffRole, userStaffRoles } from '@afc/shared'
import { directusFetch } from './directus'
import { automationToken } from './automation-rules'
import type { PortalScope } from './portal'

export interface DriveLinkRow {
  id: string
  label: string
  module: string
  folder_id: string
  description: string | null
  sort_order: number
  active: boolean
  access_mode: 'private' | 'role_based'
  allowed_audiences: string[]
  created_by?: string | null
  created_at?: string | null
  updated_at?: string | null
}

export interface DriveAccessPayload {
  link_id: string
  folder_id?: string
  file_id?: string
  exp?: number
  /** Event Drive tokens carry the event id; library tokens omit source. */
  source?: 'library' | 'event'
  event_id?: string
}

export function mapDriveLink(row: Record<string, unknown>): DriveLinkRow {
  const raw = row.allowed_audiences
  const audiences = Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === 'string' && raw.startsWith('{')
      ? raw
          .slice(1, -1)
          .split(',')
          .map((entry) => entry.replace(/^"|"$/g, '').trim())
          .filter(Boolean)
      : []
  return {
    id: String(row.id),
    label: String(row.label ?? ''),
    module: String(row.module ?? 'general'),
    folder_id: String(row.folder_id ?? ''),
    description:
      row.description === null || row.description === undefined
        ? null
        : String(row.description),
    sort_order: Number(row.sort_order ?? 0),
    active: row.active !== false,
    access_mode: row.access_mode === 'private' ? 'private' : 'role_based',
    allowed_audiences: audiences.length > 0 ? audiences : ['all_staff'],
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  }
}

/**
 * Resolve the signed-in user's Drive audiences from portal role, linked
 * person worker roles, youth officer records, youth profile leadership role
 * and active department leader links.
 */
export async function resolveDriveAudiences(
  event: H3Event,
  scope: PortalScope,
): Promise<Set<string>> {
  const audiences = new Set<string>()
  const roles = userStaffRoles(scope.session.user)
  if (roles.includes('super_admin')) {
    audiences.add('all_staff')
    audiences.add('area_admins')
  }
  if (roles.includes('area_admin')) audiences.add('area_admins')
  if (roles.includes('zone_admin')) audiences.add('zone_admins')
  if (roles.includes('branch_admin')) audiences.add('branch_admins')
  if (roles.includes('department_leader')) audiences.add('department_leaders')
  if (roles.includes('volunteer')) audiences.add('volunteers')

  const personId = scope.session.user.personId
  if (!personId) return audiences
  const token = await automationToken(event)

  // Worker roles + branch pastor designation.
  const [personRes, branchesRes] = await Promise.all([
    directusFetch<{ data: { worker_roles?: unknown } | null }>(
      event,
      `/items/people/${personId}`,
      { accessToken: token, query: { fields: 'worker_roles' } },
    ).catch(() => ({ data: null })),
    directusFetch<{ data: Array<{ id: string }> }>(event, '/items/branches', {
      accessToken: token,
      query: {
        filter: { pastor: { _eq: personId } },
        fields: 'id',
        limit: 1,
      },
    }).catch(() => ({ data: [] })),
  ])
  const workerRoles = Array.isArray(personRes.data?.worker_roles)
    ? (personRes.data?.worker_roles as unknown[]).map(String)
    : []
  const hasPastorWorkerRole = workerRoles.some(
    (label) => parseWorkerRoleLabel(label).role.toLowerCase() === 'pastor',
  )
  if (hasPastorWorkerRole || (branchesRes.data ?? []).length > 0) {
    audiences.add('pastors')
  }

  // Youth officers (active rows linked to the user's person).
  const [officersRes, profileRes, deptLeadersRes] = await Promise.all([
    directusFetch<{
      data: Array<{
        role?: string
        scope_level?: string
        is_zone_officer?: boolean
      }>
    }>(event, '/items/youth_officers', {
      accessToken: token,
      query: {
        filter: { person: { _eq: personId }, status: { _eq: 'active' } },
        fields: 'role,scope_level,is_zone_officer',
        limit: -1,
      },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ youth_leadership_role?: string | null }> }>(
      event,
      '/items/youth_profiles',
      {
        accessToken: token,
        query: {
          filter: { person: { _eq: personId } },
          fields: 'youth_leadership_role',
          limit: 1,
        },
      },
    ).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string }> }>(event, '/items/people_departments', {
      accessToken: token,
      query: {
        filter: {
          people: { _eq: personId },
          status: { _eq: 'active' },
          role: { _eq: 'leader' },
        },
        fields: 'id',
        limit: 1,
      },
    }).catch(() => ({ data: [] })),
  ])
  const officers = officersRes.data ?? []
  if (officers.length > 0) {
    audiences.add('youth_officers')
    const roles = new Set(officers.map((row) => String(row.role ?? '')))
    if (roles.has('youth_leader') || roles.has('youth_head')) {
      audiences.add('youth_leaders')
    }
    if (roles.has('youth_head')) audiences.add('youth_heads')
    if (
      officers.some(
        (row) =>
          row.scope_level === 'zone' ||
          row.scope_level === 'area' ||
          row.is_zone_officer === true,
      )
    ) {
      audiences.add('zonal_officers')
    }
  }
  const profileRole = String(
    profileRes.data?.[0]?.youth_leadership_role ?? '',
  ).toLowerCase()
  if (profileRole.includes('leader')) audiences.add('youth_leaders')
  if ((deptLeadersRes.data ?? []).length > 0) audiences.add('department_leaders')
  return audiences
}

export function isDriveAdmin(scope: PortalScope): boolean {
  return scope.roles.some((role) => role === 'super_admin' || role === 'area_admin')
}

export function driveLinkAccessible(
  link: Pick<DriveLinkRow, 'allowed_audiences' | 'access_mode'>,
  audiences: Set<string>,
  isAdmin = false,
): boolean {
  if (isAdmin) return true
  if (link.access_mode === 'private') return false
  const allowed = Array.isArray(link.allowed_audiences) ? link.allowed_audiences : []
  if (allowed.length === 0 || allowed.includes('all_staff')) return true
  if (audiences.has('all_staff')) return true
  return allowed.some((audience) => audiences.has(audience))
}

function driveSecret(event: H3Event): string {
  const config = useRuntimeConfig(event)
  const secret = String(config.sessionSecret ?? process.env.NUXT_SESSION_SECRET ?? '')
  if (!secret) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Session secret is not configured for Drive access tokens',
      data: { code: 'drive_access_unavailable' },
    })
  }
  return secret
}

export function signDriveAccess(
  event: H3Event,
  payload: Omit<DriveAccessPayload, 'exp'>,
): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 12 * 3600 * 1000 }),
  ).toString('base64url')
  const sig = createHmac('sha256', driveSecret(event)).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyDriveAccess(
  event: H3Event,
  token: string,
): DriveAccessPayload | null {
  const [body, sig] = String(token ?? '').split('.')
  if (!body || !sig) return null
  try {
    const expected = createHmac('sha256', driveSecret(event)).update(body).digest()
    const provided = Buffer.from(sig, 'base64url')
    if (provided.length !== expected.length) return null
    if (!timingSafeEqual(provided, expected)) return null
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as DriveAccessPayload
    if (!payload?.link_id) return null
    if (payload.exp && payload.exp < Date.now()) return null
    return payload
  } catch {
    return null
  }
}

export async function fetchDriveLink(
  event: H3Event,
  id: string,
): Promise<DriveLinkRow | null> {
  const token = await automationToken(event)
  const res = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/drive_library_links/${id}`,
    { accessToken: token, query: { fields: '*' } },
  ).catch(() => ({ data: null }))
  return res.data ? mapDriveLink(res.data) : null
}

export async function listDriveLinks(event: H3Event): Promise<DriveLinkRow[]> {
  const token = await automationToken(event)
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/drive_library_links',
    {
      accessToken: token,
      query: { fields: '*', sort: 'module,sort_order,label', limit: -1 },
    },
  )
  return (res.data ?? []).map(mapDriveLink)
}

export async function driveLinkForFolder(
  event: H3Event,
  folderId: string,
  tokenPayload: DriveAccessPayload | null,
  scope: PortalScope,
  audiences: Set<string>,
): Promise<DriveLinkRow | null> {
  if (tokenPayload) {
    if (tokenPayload.folder_id !== folderId) return null
    const link = await fetchDriveLink(event, tokenPayload.link_id)
    if (!link) return null
    if (!link.active && !userHasStaffRole(scope.session.user, 'super_admin')) return null
    if (!driveLinkAccessible(link, audiences, isDriveAdmin(scope))) return null
    return link
  }
  const links = await listDriveLinks(event)
  const candidates = links.filter((link) => link.folder_id === folderId)
  const accessible = candidates.find(
    (link) =>
      (link.active || userHasStaffRole(scope.session.user, 'super_admin')) &&
      driveLinkAccessible(link, audiences, isDriveAdmin(scope)),
  )
  return accessible ?? null
}

export async function driveLinkForFile(
  event: H3Event,
  fileId: string,
  tokenPayload: DriveAccessPayload | null,
  scope: PortalScope,
  audiences: Set<string>,
): Promise<DriveLinkRow | null> {
  if (!tokenPayload) return null
  if (tokenPayload.file_id !== fileId) return null
  const link = await fetchDriveLink(event, tokenPayload.link_id)
  if (!link) return null
  if (!link.active && !userHasStaffRole(scope.session.user, 'super_admin')) return null
  if (!driveLinkAccessible(link, audiences, isDriveAdmin(scope))) return null
  return link
}
