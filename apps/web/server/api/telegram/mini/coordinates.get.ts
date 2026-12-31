import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { can } from '../../../utils/portal'
import {
  coordinateNumber,
  hasUsableCoordinates,
} from '../../../utils/location-coordinates'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
  type TelegramMiniAccess,
} from '../../../utils/telegram-mini-access'

interface CoordinateRow {
  id: string
  name?: string | null
  code?: string | null
  category?: string | null
  address?: string | null
  address_1?: string | null
  location?: string | null
  city?: string | null
  state?: string | null
  branch?: string | null
  parent_branch?: string | null
  zone?: string | null
  status?: string | null
  geo_lat?: number | string | null
  geo_lng?: number | string | null
  latitude?: number | string | null
  longitude?: number | string | null
}

type CoordinateKind = 'branch' | 'bsc' | 'school' | 'household'
interface CoordinateItem {
  kind: CoordinateKind
  id: string
  name: string
  code: string | null
  category: string | null
  detail: string
  branch: string | null
  branch_name: string | null
  latitude: number | null
  longitude: number | null
  missing: boolean
}

interface CoordinateData {
  branches: CoordinateRow[]
  branchNameById: Map<string, string>
  visibleBranchIds: Set<string>
  visibleZoneIds: Set<string>
  bscs: CoordinateRow[]
  schools: CoordinateRow[]
  households: CoordinateRow[]
  householdsAllowed: boolean
}

function joinDetail(parts: Array<unknown>): string {
  return parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(', ')
}

function itemFromRow(
  kind: CoordinateKind,
  row: CoordinateRow,
  branchName: string | null,
  latValue: unknown,
  lngValue: unknown,
): CoordinateItem {
  const address =
    kind === 'branch'
      ? joinDetail([row.address, row.city, row.state])
      : kind === 'bsc'
        ? joinDetail([row.address, row.location])
        : kind === 'school'
          ? joinDetail([row.address])
          : joinDetail([row.address, row.address_1, row.city, row.state])
  return {
    kind,
    id: String(row.id),
    name: String(row.name ?? (kind === 'household' ? 'Household' : 'Location')),
    code: row.code ? String(row.code) : null,
    category: row.category ? String(row.category) : null,
    detail: address || branchName || '',
    branch: row.branch
      ? String(row.branch)
      : row.parent_branch
        ? String(row.parent_branch)
        : null,
    branch_name: branchName,
    latitude: coordinateNumber(latValue),
    longitude: coordinateNumber(lngValue),
    missing: !hasUsableCoordinates(latValue, lngValue),
  }
}

function householdsAllowed(access: TelegramMiniAccess): boolean {
  return (
    can(access.scope, 'households', 'read') ||
    access.isPastorLeader ||
    access.canManageNewcomers
  )
}

interface CoordinateRows {
  branches: CoordinateRow[]
  bscs: CoordinateRow[]
  schools: CoordinateRow[]
  households: CoordinateRow[]
}

async function loadCoordinateRows(
  event: Parameters<typeof directusFetch>[0],
  token: string,
  allowHouseholds: boolean,
): Promise<CoordinateRows> {
  const [branchRes, bscRes, schoolRes, householdRes] = await Promise.all([
    directusFetch<{ data: CoordinateRow[] }>(event, '/items/branches', {
      accessToken: token,
      query: {
        fields: 'id,name,code,address,city,state,zone,status,geo_lat,geo_lng',
        sort: 'name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as CoordinateRow[] })),
    directusFetch<{ data: CoordinateRow[] }>(event, '/items/bible_study_centres', {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'active' } },
        fields: 'id,name,code,address,location,parent_branch,zone,status,geo_lat,geo_lng',
        sort: 'name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as CoordinateRow[] })),
    directusFetch<{ data: CoordinateRow[] }>(event, '/items/outreach_locations', {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'active' } },
        fields: 'id,name,category,address,branch,zone,status,geo_lat,geo_lng',
        sort: 'name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as CoordinateRow[] })),
    allowHouseholds
      ? directusFetch<{ data: CoordinateRow[] }>(event, '/items/households', {
          accessToken: token,
          query: {
            fields: 'id,name,branch,address,address_1,city,state,latitude,longitude',
            sort: 'name',
            limit: -1,
          },
        }).catch(() => ({ data: [] as CoordinateRow[] }))
      : Promise.resolve({ data: [] as CoordinateRow[] }),
  ])
  return {
    branches: branchRes.data ?? [],
    bscs: bscRes.data ?? [],
    schools: schoolRes.data ?? [],
    households: householdRes.data ?? [],
  }
}

function scopeCoordinateRows(
  rows: CoordinateRows,
  access: TelegramMiniAccess,
  allowHouseholds: boolean,
): CoordinateData {
  const visibleBranchIds = new Set(access.branches.map((branch) => branch.id))
  const visibleZoneIds = new Set<string>(access.scope.zoneIds)
  const branches: CoordinateRow[] = []
  for (const row of rows.branches) {
    if (!access.allBranches && !visibleBranchIds.has(String(row.id))) continue
    branches.push(row)
    if (row.zone) visibleZoneIds.add(String(row.zone))
  }
  return {
    branches,
    branchNameById: new Map(
      rows.branches.map((row) => [String(row.id), String(row.name ?? '')]),
    ),
    visibleBranchIds,
    visibleZoneIds,
    bscs: rows.bscs,
    schools: rows.schools,
    households: rows.households,
    householdsAllowed: allowHouseholds,
  }
}

function collectBranchItems(
  data: CoordinateData,
  access: TelegramMiniAccess,
  items: CoordinateItem[],
): void {
  for (const row of data.branches) {
    if (access.allBranches || data.visibleBranchIds.has(String(row.id))) {
      if (!hasUsableCoordinates(row.geo_lat, row.geo_lng)) {
        items.push(
          itemFromRow('branch', row, String(row.name ?? ''), row.geo_lat, row.geo_lng),
        )
      }
    }
  }
}

function collectBscItems(
  data: CoordinateData,
  access: TelegramMiniAccess,
): CoordinateItem[] {
  const items: CoordinateItem[] = []
  for (const row of data.bscs) {
    const inScope =
      access.allBranches ||
      (row.parent_branch && data.visibleBranchIds.has(String(row.parent_branch))) ||
      (row.zone && data.visibleZoneIds.has(String(row.zone)))
    if (!inScope || hasUsableCoordinates(row.geo_lat, row.geo_lng)) continue
    items.push(
      itemFromRow(
        'bsc',
        row,
        row.parent_branch
          ? (data.branchNameById.get(String(row.parent_branch)) ?? null)
          : null,
        row.geo_lat,
        row.geo_lng,
      ),
    )
  }
  return items
}

function collectSchoolItems(
  data: CoordinateData,
  access: TelegramMiniAccess,
): CoordinateItem[] {
  const items: CoordinateItem[] = []
  for (const row of data.schools) {
    const inScope =
      access.allBranches ||
      !row.branch ||
      data.visibleBranchIds.has(String(row.branch)) ||
      (row.zone && data.visibleZoneIds.has(String(row.zone)))
    if (!inScope || hasUsableCoordinates(row.geo_lat, row.geo_lng)) continue
    items.push(
      itemFromRow(
        'school',
        row,
        row.branch ? (data.branchNameById.get(String(row.branch)) ?? null) : 'Area-wide',
        row.geo_lat,
        row.geo_lng,
      ),
    )
  }
  return items
}

function collectHouseholdItems(
  data: CoordinateData,
  access: TelegramMiniAccess,
): CoordinateItem[] {
  if (!data.householdsAllowed) return []
  const items: CoordinateItem[] = []
  for (const row of data.households) {
    const inScope =
      access.allBranches || (row.branch && data.visibleBranchIds.has(String(row.branch)))
    if (!inScope || hasUsableCoordinates(row.latitude, row.longitude)) continue
    items.push(
      itemFromRow(
        'household',
        row,
        row.branch ? (data.branchNameById.get(String(row.branch)) ?? null) : null,
        row.latitude,
        row.longitude,
      ),
    )
  }
  return items
}

function coordinatePayload(data: CoordinateData, items: CoordinateItem[]) {
  return {
    items,
    households_allowed: data.householdsAllowed,
    counts: {
      branch: items.filter((item) => item.kind === 'branch').length,
      bsc: items.filter((item) => item.kind === 'bsc').length,
      school: items.filter((item) => item.kind === 'school').length,
      household: items.filter((item) => item.kind === 'household').length,
    },
  }
}

/**
 * GET /api/telegram/mini/coordinates
 * Missing-coordinate records in the linked member's church scope:
 * branches, Bible Study Centres, outreach schools and households.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  const token = await directusAdminToken(event)
  const allowHouseholds = householdsAllowed(access)
  const rows = await loadCoordinateRows(event, token, allowHouseholds)
  const data = scopeCoordinateRows(rows, access, allowHouseholds)
  const items: CoordinateItem[] = []
  collectBranchItems(data, access, items)
  items.push(...collectBscItems(data, access))
  items.push(...collectSchoolItems(data, access))
  items.push(...collectHouseholdItems(data, access))
  return { data: coordinatePayload(data, items) }
})
