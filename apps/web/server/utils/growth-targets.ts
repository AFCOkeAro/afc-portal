import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

export interface GrowthTargetRecord {
  id: string
  branchId: string
  branchName: string
  zoneName: string | null
  year: number
  attendance_target: number
  newcomers_target: number
  blessings_target: number
  special_program_attendance_target: number
}

export interface GrowthBranchTargetComparison extends GrowthTargetRecord {
  attendance_actual: number
  newcomers_actual: number
  blessings_actual: number
  special_program_attendance_actual: number
  attendance_variance: number
  newcomers_variance: number
  blessings_variance: number
  special_program_attendance_variance: number
  attendance_pct: number | null
  newcomers_pct: number | null
  blessings_pct: number | null
  special_program_attendance_pct: number | null
  achievement_pct: number | null
  status: 'met' | 'near' | 'below' | 'no_target'
}

export interface GrowthBranchLite {
  id: string
  name: string
  zone: string | null
  area: string | null
}

interface TargetActual {
  attendance: number
  newcomers: number
  blessings: number
  specialProgramAttendance: number
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function achievement(actual: number, target: number): number | null {
  return target > 0 ? round1((actual / target) * 100) : null
}

function pctSet(target: GrowthTargetRecord, actual: TargetActual) {
  return {
    attendance_pct: achievement(actual.attendance, target.attendance_target),
    newcomers_pct: achievement(actual.newcomers, target.newcomers_target),
    blessings_pct: achievement(actual.blessings, target.blessings_target),
    special_program_attendance_pct: achievement(
      actual.specialProgramAttendance,
      target.special_program_attendance_target,
    ),
  }
}

function statusFor(pcts: Array<number | null>): GrowthBranchTargetComparison['status'] {
  const present = pcts.filter((value): value is number => value !== null)
  if (present.length === 0) return 'no_target'
  const lowest = Math.min(...present)
  if (lowest >= 100) return 'met'
  if (lowest >= 80) return 'near'
  return 'below'
}

export function buildTargetComparison(
  target: GrowthTargetRecord,
  actual: TargetActual,
): GrowthBranchTargetComparison {
  const pcts = pctSet(target, actual)
  const present = Object.values(pcts).filter((value): value is number => value !== null)
  return {
    ...target,
    attendance_actual: actual.attendance,
    newcomers_actual: actual.newcomers,
    blessings_actual: actual.blessings,
    special_program_attendance_actual: actual.specialProgramAttendance,
    attendance_variance: round1(actual.attendance - target.attendance_target),
    newcomers_variance: round1(actual.newcomers - target.newcomers_target),
    blessings_variance: round1(actual.blessings - target.blessings_target),
    special_program_attendance_variance: round1(
      actual.specialProgramAttendance - target.special_program_attendance_target,
    ),
    ...pcts,
    achievement_pct:
      present.length > 0
        ? round1(present.reduce((sum, value) => sum + value, 0) / present.length)
        : null,
    status: statusFor(Object.values(pcts)),
  }
}

export async function loadScopeBranchRows(
  event: H3Event,
  scope: PortalScope,
): Promise<GrowthBranchLite[]> {
  const token = await directusAdminToken(event)
  const res = await directusFetch<{ data: GrowthBranchLite[] }>(
    event,
    '/items/branches',
    {
      accessToken: token,
      query: { fields: 'id,name,zone,area', sort: 'name', limit: -1 },
    },
  ).catch(() => ({ data: [] as GrowthBranchLite[] }))
  const rows = res.data ?? []
  if (scope.isArea) {
    if (scope.areaId && !scope.roles.includes('super_admin')) {
      return rows.filter((row) => String(row.area ?? '') === scope.areaId)
    }
    return rows
  }
  const allowed = new Set(scope.branchIds.map(String))
  return rows.filter((row) => allowed.has(String(row.id)))
}

export async function requireGrowthBranchInScope(
  event: H3Event,
  scope: PortalScope,
  branchId: string,
): Promise<GrowthBranchLite> {
  const rows = await loadScopeBranchRows(event, scope)
  const row = rows.find((entry) => String(entry.id) === branchId)
  if (!row) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  return row
}

function mapTargetRows(rows: Array<Record<string, unknown>>): GrowthTargetRecord[] {
  return rows.map((row) => {
    const branch = (row.branch ?? {}) as
      | { name?: string | null; zone?: { name?: string | null } | string | null }
      | string
      | null
    const branchRel = branch && typeof branch === 'object' ? branch : null
    const zoneRel =
      branchRel?.zone && typeof branchRel.zone === 'object' ? branchRel.zone : null
    return {
      id: String(row.id),
      branchId: String(row.branch),
      branchName: String(branchRel?.name ?? 'Branch'),
      zoneName: zoneRel?.name ? String(zoneRel.name) : null,
      year: Number(row.year ?? 0),
      attendance_target: Number(row.attendance_target ?? 0),
      newcomers_target: Number(row.newcomers_target ?? 0),
      blessings_target: Number(row.blessings_target ?? 0),
      special_program_attendance_target: Number(
        row.special_program_attendance_target ?? 0,
      ),
    }
  })
}

const TARGET_FIELDS =
  'id,branch,year,attendance_target,newcomers_target,blessings_target,special_program_attendance_target,branch.name,branch.zone.name'

async function fetchTargetRows(
  event: H3Event,
  token: string,
  filter: Record<string, unknown>,
): Promise<Array<Record<string, unknown>>> {
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/growth_targets',
    {
      accessToken: token,
      query: { filter, fields: TARGET_FIELDS, sort: 'year,branch', limit: -1 },
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  return res.data ?? []
}

function chunkIds(ids: string[]): string[][] {
  const chunks: string[][] = []
  for (let index = 0; index < ids.length; index += 100) {
    chunks.push(ids.slice(index, index + 100))
  }
  return chunks
}

export async function loadGrowthTargets(
  event: H3Event,
  branchIds: string[],
  years: number[],
): Promise<GrowthTargetRecord[]> {
  const ids = [...new Set(branchIds.filter(Boolean))]
  if (ids.length === 0 || years.length === 0) return []
  const token = await directusAdminToken(event).catch(() => '')
  if (!token) return []
  const results = await Promise.all(
    chunkIds(ids).map((chunk) =>
      fetchTargetRows(event, token, {
        branch: { _in: chunk },
        year: { _in: years },
      }),
    ),
  )
  return mapTargetRows(results.flat())
}

export async function loadGrowthTargetRowsForScope(
  event: H3Event,
  scope: PortalScope,
  year?: number,
): Promise<GrowthTargetRecord[]> {
  const token = await directusAdminToken(event)
  const branches = await loadScopeBranchRows(event, scope)
  const ids = branches.map((row) => String(row.id))
  if (ids.length === 0) return []
  const yearFilter = year && Number.isInteger(year) ? { year: { _eq: year } } : {}
  const results = await Promise.all(
    chunkIds(ids).map((chunk) =>
      fetchTargetRows(event, token, { branch: { _in: chunk }, ...yearFilter }),
    ),
  )
  return mapTargetRows(results.flat())
}
