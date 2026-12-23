import type { H3Event } from 'h3'
import { grantsForRole } from '@afc/shared/role-matrix'
import {
  clearOverride,
  forgetRoleGrantCaches,
  isProtectedRole,
  policiesForRole,
  readOverride,
  staffRoleForDirectusRoleName,
  storedDirectusGrants,
  writeOverride,
} from './custom-grants'
import { directusFetch } from './directus'
import { readRolePermissionState } from './role-config'
import { sectionOverrideCollection } from './section-access'

/**
 * Role configuration snapshots + rollback (Phase 1 completion).
 *
 * Snapshots are append-only rows in permission_audit_log (event_type
 * 'role_snapshot') storing the effective grant set and section overrides.
 * Restore diffs the current role against the snapshot and applies only the
 * changed triples/sections through the same Directus + role-override paths
 * the role editor uses, then records 'role_snapshot_rollback' in the audit
 * trail. No new table or migration is needed.
 */
export interface RoleSnapshotGrant {
  collection: string
  action: string
  granted: boolean
  filter: unknown
}

export interface RoleSnapshotSection {
  key: string
  effect: 'grant' | 'revoke' | null
}

export interface RoleSnapshotConfig {
  grants: RoleSnapshotGrant[]
  sections: RoleSnapshotSection[]
}

export interface RoleSnapshotSummary {
  id: string
  created_at: string
  summary: string
  actor_id: string | null
  grants_count: number
  sections_overridden: number
}

export interface RoleSnapshotRow {
  id: string
  created_at: string
  event_type: string
  summary: string
  actor_id: string | null
  detail: Record<string, unknown> | null
}

const SNAPSHOT_EVENT = 'role_snapshot'
const ROLLBACK_EVENT = 'role_snapshot_rollback'

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function normalizeSnapshotConfig(raw: unknown): RoleSnapshotConfig {
  const detail = asRecord(raw)
  const config = asRecord(detail.config ?? raw)
  const grantsRaw = Array.isArray(config.grants) ? config.grants : []
  const sectionsRaw = Array.isArray(config.sections) ? config.sections : []
  const grants: RoleSnapshotGrant[] = []
  for (const entry of grantsRaw) {
    const row = asRecord(entry)
    if (typeof row.collection !== 'string' || typeof row.action !== 'string') continue
    grants.push({
      collection: row.collection,
      action: row.action,
      granted: row.granted === true,
      filter: row.filter ?? null,
    })
  }
  const sections: RoleSnapshotSection[] = []
  for (const entry of sectionsRaw) {
    const row = asRecord(entry)
    if (typeof row.key !== 'string') continue
    const effect = row.effect === 'grant' || row.effect === 'revoke' ? row.effect : null
    sections.push({ key: row.key, effect })
  }
  return { grants, sections }
}

export function stableJson(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sameFilter(left: unknown, right: unknown): boolean {
  return stableJson(left ?? null) === stableJson(right ?? null)
}

async function ensurePolicy(
  event: H3Event,
  adminToken: string,
  roleId: string,
  roleName: string,
): Promise<string> {
  const existing = await policiesForRole(event, adminToken, roleId)
  if (existing.length > 0) return existing[0]!
  const policy = await directusFetch<{ data: { id: string } }>(event, '/policies', {
    accessToken: adminToken,
    method: 'POST',
    body: { name: `${roleName} policy`, app_access: true, admin_access: false },
  })
  await directusFetch(event, '/access', {
    accessToken: adminToken,
    method: 'POST',
    body: { role: roleId, policy: policy.data.id },
  })
  return policy.data.id
}

async function createPermissionRow(
  event: H3Event,
  adminToken: string,
  policy: string,
  collection: string,
  action: string,
  filter: unknown,
): Promise<string> {
  const created = await directusFetch<{ data: { id: string } }>(event, '/permissions', {
    accessToken: adminToken,
    method: 'POST',
    body: {
      policy,
      collection,
      action,
      fields: ['*'],
      ...(filter !== null && filter !== undefined ? { permissions: filter } : {}),
    },
  })
  return created.data.id
}

async function deleteStoredRows(
  event: H3Event,
  adminToken: string,
  roleId: string,
  collection: string,
  action: string,
): Promise<Array<Record<string, unknown>>> {
  const rows = await storedDirectusGrants(event, adminToken, roleId, collection, action)
  for (const row of rows) {
    await directusFetch(event, `/permissions/${row.id}`, {
      accessToken: adminToken,
      method: 'DELETE',
    })
  }
  return rows.map((row) => ({
    id: row.id,
    policy: row.policy,
    collection: row.collection,
    action: row.action,
    fields: row.fields,
    permissions: row.permissions,
  }))
}

export async function captureRoleSnapshot(
  event: H3Event,
  adminToken: string,
  roleId: string,
  roleName: string,
  actorId: string | null,
): Promise<{ id: string; config: RoleSnapshotConfig }> {
  const state = await readRolePermissionState(event, adminToken, roleId, roleName)
  const config: RoleSnapshotConfig = {
    grants: state.permissions.map((row) => ({
      collection: row.collection,
      action: row.action,
      granted: row.granted,
      filter: row.filter ?? null,
    })),
    sections: state.sections.map((row) => ({
      key: row.key,
      effect: row.override,
    })),
  }
  const created = await directusFetch<{ data: { id: string } }>(
    event,
    '/items/permission_audit_log',
    {
      accessToken: adminToken,
      method: 'POST',
      body: {
        actor_id: actorId,
        target_user_id: null,
        event_type: SNAPSHOT_EVENT,
        summary: `Role snapshot — ${roleName}`.slice(0, 500),
        detail: { role_id: roleId, role_name: roleName, config },
      },
    },
  )
  return { id: created.data.id, config }
}

export async function loadRoleSnapshots(
  event: H3Event,
  adminToken: string,
  roleId: string,
): Promise<RoleSnapshotSummary[]> {
  const res = await directusFetch<{ data: RoleSnapshotRow[] }>(
    event,
    '/items/permission_audit_log',
    {
      accessToken: adminToken,
      query: {
        filter: { event_type: { _eq: SNAPSHOT_EVENT } },
        fields: 'id,created_at,event_type,summary,actor_id,detail',
        sort: '-created_at',
        limit: 200,
      },
    },
  ).catch(() => ({ data: [] as RoleSnapshotRow[] }))
  const rows: RoleSnapshotSummary[] = []
  for (const row of res.data ?? []) {
    const detail = asRecord(row.detail)
    if (String(detail.role_id ?? '') !== roleId) continue
    const config = normalizeSnapshotConfig(row.detail)
    rows.push({
      id: row.id,
      created_at: row.created_at,
      summary: row.summary,
      actor_id: row.actor_id,
      grants_count: config.grants.filter((grant) => grant.granted).length,
      sections_overridden: config.sections.filter((section) => section.effect !== null)
        .length,
    })
  }
  return rows
}

export async function restoreRoleSnapshot(
  event: H3Event,
  options: {
    adminToken: string
    roleId: string
    roleName: string
    snapshotId: string
    actorId: string | null
  },
): Promise<{ restored: true; snapshot_id: string; changes: string[] }> {
  const { adminToken, roleId, roleName, snapshotId, actorId } = options
  const snapshot = await directusFetch<{ data: RoleSnapshotRow | null }>(
    event,
    `/items/permission_audit_log/${snapshotId}`,
    {
      accessToken: adminToken,
      query: { fields: 'id,created_at,event_type,summary,actor_id,detail' },
    },
  ).catch(() => null)
  const row = snapshot?.data ?? null
  if (!row || row.event_type !== SNAPSHOT_EVENT) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Role snapshot not found',
      data: { code: 'snapshot_not_found' },
    })
  }
  const detail = asRecord(row.detail)
  if (String(detail.role_id ?? '') !== roleId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That snapshot belongs to a different role',
      data: { code: 'snapshot_role_mismatch' },
    })
  }
  const config = normalizeSnapshotConfig(row.detail)
  const builtIn = isProtectedRole(roleName)
  const staffKey = builtIn
    ? (staffRoleForDirectusRoleName(roleName) ?? roleName)
    : roleName
  const current = await readRolePermissionState(event, adminToken, roleId, roleName)
  const changes: string[] = []

  // Restore section group gates first (same section:<key> override rows).
  const currentSections = new Map(
    current.sections.map((section) => [section.key, section.override]),
  )
  const wantedSections = new Map(
    config.sections.map((section) => [section.key, section.effect]),
  )
  for (const section of current.sections) {
    const wanted = wantedSections.has(section.key)
      ? (wantedSections.get(section.key) ?? null)
      : null
    const have = currentSections.get(section.key) ?? null
    if (wanted === have) continue
    const collection = sectionOverrideCollection(section.key)
    if (wanted === null) {
      await clearOverride(event, staffKey, collection, 'read')
    } else {
      await writeOverride(event, staffKey, collection, 'read', wanted, null, actorId)
    }
    changes.push(`section:${section.key} → ${wanted ?? 'default'}`)
  }

  const currentByKey = new Map(
    current.permissions.map((entry) => [`${entry.collection}:${entry.action}`, entry]),
  )
  const snapshotByKey = new Map(
    config.grants.map((entry) => [`${entry.collection}:${entry.action}`, entry]),
  )
  const keys = [...new Set([...currentByKey.keys(), ...snapshotByKey.keys()])].sort()

  for (const key of keys) {
    const [collection = '', action = ''] = key.split(':')
    if (!collection || !action) continue
    const desired = snapshotByKey.get(key)
    const have = currentByKey.get(key)
    const wantGranted = desired?.granted === true
    const desiredFilter = desired?.filter ?? null
    if (!wantGranted && !have?.granted) continue
    if (wantGranted && have?.granted && sameFilter(have.filter ?? null, desiredFilter)) {
      continue
    }
    changes.push(`${wantGranted ? 'grant' : 'revoke'} ${collection}:${action}`)
    const matrixGrants = grantsForRole(staffKey as never).some(
      (grant) => grant.collection === collection && grant.action === action,
    )

    if (!builtIn) {
      if (wantGranted) {
        await deleteStoredRows(event, adminToken, roleId, collection, action)
        await clearOverride(event, staffKey, collection, action)
        const policy = await ensurePolicy(event, adminToken, roleId, roleName)
        await createPermissionRow(
          event,
          adminToken,
          policy,
          collection,
          action,
          desiredFilter,
        )
      } else {
        await deleteStoredRows(event, adminToken, roleId, collection, action)
        await clearOverride(event, staffKey, collection, action)
      }
      continue
    }

    // Built-in roles only reach here for super admins (route gate).
    if (wantGranted) {
      const prior = await readOverride(event, staffKey, collection, action)
      if (prior?.effect === 'revoke') {
        const deleted = Array.isArray((prior.snapshot as { deleted?: unknown })?.deleted)
          ? (prior.snapshot as { deleted: Array<Record<string, unknown>> }).deleted
          : []
        for (const old of deleted) {
          await directusFetch(event, '/permissions', {
            accessToken: adminToken,
            method: 'POST',
            body: {
              policy: old.policy,
              collection: old.collection,
              action: old.action,
              fields: old.fields ?? ['*'],
              ...(old.permissions ? { permissions: old.permissions } : {}),
            },
          })
        }
        await clearOverride(event, staffKey, collection, action)
      }
      const stored = await storedDirectusGrants(
        event,
        adminToken,
        roleId,
        collection,
        action,
      )
      const storedFilter = stored.length > 0 ? (stored[0]?.permissions ?? null) : null
      if (stored.length === 0 || !sameFilter(storedFilter, desiredFilter)) {
        const deleted = await deleteStoredRows(
          event,
          adminToken,
          roleId,
          collection,
          action,
        )
        const needsRow = desiredFilter !== null || !matrixGrants
        if (needsRow) {
          const policy = await ensurePolicy(event, adminToken, roleId, roleName)
          const id = await createPermissionRow(
            event,
            adminToken,
            policy,
            collection,
            action,
            desiredFilter,
          )
          if (!matrixGrants) {
            await writeOverride(
              event,
              staffKey,
              collection,
              action,
              'grant',
              { created: [id], deleted },
              actorId,
            )
          }
        } else if (!matrixGrants && deleted.length > 0) {
          await writeOverride(
            event,
            staffKey,
            collection,
            action,
            'grant',
            { created: [], deleted },
            actorId,
          )
        }
      }
    } else {
      const deleted = await deleteStoredRows(
        event,
        adminToken,
        roleId,
        collection,
        action,
      )
      await writeOverride(
        event,
        staffKey,
        collection,
        action,
        'revoke',
        { deleted, created: [] },
        actorId,
      )
    }
  }
  forgetRoleGrantCaches(staffKey)

  await directusFetch(event, '/items/permission_audit_log', {
    accessToken: adminToken,
    method: 'POST',
    body: {
      actor_id: actorId,
      target_user_id: null,
      event_type: ROLLBACK_EVENT,
      summary: `Restored role snapshot — ${roleName}`.slice(0, 500),
      detail: { role_id: roleId, role_name: roleName, snapshot_id: snapshotId, changes },
    },
  }).catch(() => null)
  return { restored: true, snapshot_id: snapshotId, changes }
}
