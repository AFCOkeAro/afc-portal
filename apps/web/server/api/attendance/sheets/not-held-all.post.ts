import type { H3Event } from 'h3'
import { isSundayDateKey } from '@afc/shared'
import { WEEKLY_SERVICES, type WeeklyServiceDef } from '../../../utils/attendance-weekly'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import { getPortalScope, type PortalScope } from '../../../utils/portal'

interface BranchRow {
  id: string
  zone: string | null
}

interface SessionRow {
  id: string
  sheet_id: string | null
  sheet_service_key: string | null
  session_type: string | null
}

interface CountRow {
  id: string
  session: string
  count: number
}

interface ExistingState {
  sheetByBranch: Map<string, string>
  sessionBySheetService: Map<string, string>
  sessionBySheetType: Map<string, string>
  countsToZero: CountRow[]
}

interface SheetCreationResult {
  sheetByBranch: Map<string, string>
  created: number
  updated: number
}

interface WriteResult {
  created: number
  updated: number
}

/**
 * POST /api/attendance/sheets/not-held-all
 *
 * Area administrators can mark one Sunday as not held for every active branch
 * (for example the three August Sundays occupied by the annual camp meeting).
 * Each branch gets a Sunday sheet plus not-held sessions for every weekly
 * Sunday service, with existing counts zeroed (append-only counts are not
 * deleted). Existing sheet ids are preserved.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  assertAreaAdmin(scope)
  const serviceDate = resolveServiceDate(await readBody(event).catch(() => ({})))
  const token = (await directusAdminToken(event).catch(() => '')) || scope.token
  const branches = await loadActiveBranches(event, token)
  if (branches.length === 0) return emptyResult(serviceDate)
  const state = await loadExistingState(event, token, branches, serviceDate)
  const sheets = await ensureSheets(event, token, branches, serviceDate, state)
  const sessions = await ensureSessions(
    event,
    token,
    branches,
    serviceDate,
    sheets.sheetByBranch,
    state,
  )
  const countsZeroed = await zeroCounts(event, token, state.countsToZero)
  return {
    data: {
      service_date: serviceDate,
      branches: branches.length,
      sheets_created: sheets.created,
      sheets_updated: sheets.updated,
      sessions_created: sessions.created,
      sessions_updated: sessions.updated,
      counts_zeroed: countsZeroed,
    },
  }
})

function assertAreaAdmin(scope: PortalScope): void {
  const roles = scope.roles.map(String)
  const isAreaAdmin = roles.some(
    (role) => role === 'super_admin' || role === 'area_admin',
  )
  if (!scope.isArea || !isAreaAdmin) {
    throw createError({
      statusCode: 403,
      statusMessage:
        'Only an area administrator can mark a Sunday not held for all branches',
      data: { code: 'area_admin_required' },
    })
  }
}

function resolveServiceDate(body: { service_date?: unknown } | null): string {
  const serviceDate =
    body && typeof body.service_date === 'string' ? body.service_date.trim() : ''
  if (!isSundayDateKey(serviceDate)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose a Sunday date in YYYY-MM-DD format',
      data: { code: 'not_a_sunday' },
    })
  }
  if (serviceDate > new Date().toISOString().slice(0, 10)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Attendance cannot be marked not held for a future date',
      data: { code: 'future_date' },
    })
  }
  return serviceDate
}

function emptyResult(serviceDate: string) {
  return {
    data: {
      service_date: serviceDate,
      branches: 0,
      sheets_created: 0,
      sheets_updated: 0,
      sessions_created: 0,
      sessions_updated: 0,
      counts_zeroed: 0,
    },
  }
}

async function loadActiveBranches(event: H3Event, token: string): Promise<BranchRow[]> {
  const response = await directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
    accessToken: token,
    query: { fields: 'id,zone', filter: { status: { _eq: 'active' } }, limit: -1 },
  })
  return response.data ?? []
}

async function loadExistingState(
  event: H3Event,
  token: string,
  branches: BranchRow[],
  serviceDate: string,
): Promise<ExistingState> {
  const branchIds = branches.map((branch) => String(branch.id))
  const sheets = await directusFetch<{ data: Array<{ id: string; branch: string }> }>(
    event,
    '/items/attendance_sheets',
    {
      accessToken: token,
      query: {
        fields: 'id,branch',
        filter: {
          _and: [
            { kind: { _eq: 'sunday' } },
            { service_date: { _eq: serviceDate } },
            { branch: { _in: branchIds } },
          ],
        },
        limit: -1,
      },
    },
  )
  const sheetByBranch = new Map(
    (sheets.data ?? []).map((row) => [String(row.branch), String(row.id)]),
  )
  const sheetIds = [...sheetByBranch.values()]
  const sessions = sheetIds.length ? await loadSheetSessions(event, token, sheetIds) : []
  const sessionBySheetService = new Map<string, string>()
  const sessionBySheetType = new Map<string, string>()
  for (const session of sessions) {
    if (!session.sheet_id) continue
    const sheetId = String(session.sheet_id)
    if (session.sheet_service_key) {
      sessionBySheetService.set(`${sheetId}|${session.sheet_service_key}`, session.id)
    }
    if (session.session_type) {
      sessionBySheetType.set(`${sheetId}|${session.session_type}`, session.id)
    }
  }
  const sessionIds = sessions.map((session) => String(session.id))
  const counts = sessionIds.length ? await loadCounts(event, token, sessionIds) : []
  return {
    sheetByBranch,
    sessionBySheetService,
    sessionBySheetType,
    countsToZero: counts.filter((row) => Number(row.count ?? 0) !== 0),
  }
}

async function loadSheetSessions(
  event: H3Event,
  token: string,
  sheetIds: string[],
): Promise<SessionRow[]> {
  const response = await directusFetch<{ data: SessionRow[] }>(
    event,
    '/items/attendance_sessions',
    {
      accessToken: token,
      query: {
        filter: { sheet_id: { _in: sheetIds } },
        fields: 'id,sheet_id,sheet_service_key,session_type',
        limit: -1,
      },
    },
  )
  return response.data ?? []
}

async function loadCounts(
  event: H3Event,
  token: string,
  sessionIds: string[],
): Promise<CountRow[]> {
  const response = await directusFetch<{ data: CountRow[] }>(
    event,
    '/items/attendance_counts',
    {
      accessToken: token,
      query: {
        filter: { session: { _in: sessionIds } },
        fields: 'id,session,count',
        limit: -1,
      },
    },
  )
  return response.data ?? []
}

async function ensureSheets(
  event: H3Event,
  token: string,
  branches: BranchRow[],
  serviceDate: string,
  state: ExistingState,
): Promise<SheetCreationResult> {
  const sheetByBranch = new Map(state.sheetByBranch)
  const missing = branches.filter((branch) => !sheetByBranch.has(String(branch.id)))
  const created = await Promise.all(
    missing.map(async (branch) => {
      const response = await directusFetch<{ data: { id: string } }>(
        event,
        '/items/attendance_sheets',
        {
          method: 'POST',
          accessToken: token,
          body: {
            branch: branch.id,
            zone: branch.zone ?? null,
            kind: 'sunday',
            service_date: serviceDate,
            source: 'staff',
            approval_status: 'approved',
            bible_study_submitted: false,
            teachers_conference_submitted: false,
          },
        },
      )
      return [String(branch.id), String(response.data.id)] as const
    }),
  )
  for (const [branchId, sheetId] of created) sheetByBranch.set(branchId, sheetId)
  return {
    sheetByBranch,
    created: created.length,
    updated: branches.length - created.length,
  }
}

function sessionBody(
  branch: BranchRow,
  serviceDate: string,
  sheetId: string,
  service: WeeklyServiceDef,
): Record<string, unknown> {
  return {
    branch: branch.id,
    zone: branch.zone ?? null,
    session_date: serviceDate,
    session_type: service.sessionType,
    session_name: service.sessionName,
    sheet_id: sheetId,
    sheet_service_key: service.key,
    held: false,
    is_special: false,
    special_note: null,
    public_visible: false,
    requires_checkout: false,
    recorded_at: new Date().toISOString(),
    headcount_total: 0,
  }
}

async function ensureSessions(
  event: H3Event,
  token: string,
  branches: BranchRow[],
  serviceDate: string,
  sheetByBranch: Map<string, string>,
  state: ExistingState,
): Promise<WriteResult> {
  const writes: Array<Promise<unknown>> = []
  let created = 0
  let updated = 0
  for (const branch of branches) {
    const branchId = String(branch.id)
    const sheetId = sheetByBranch.get(branchId) ?? ''
    for (const service of WEEKLY_SERVICES) {
      const existingId =
        state.sessionBySheetService.get(`${sheetId}|${service.key}`) ??
        state.sessionBySheetType.get(`${sheetId}|${service.sessionType}`) ??
        ''
      const body = sessionBody(branch, serviceDate, sheetId, service)
      if (existingId) {
        updated += 1
        writes.push(
          directusFetch(event, `/items/attendance_sessions/${existingId}`, {
            method: 'PATCH',
            accessToken: token,
            body,
          }),
        )
      } else {
        created += 1
        writes.push(
          directusFetch(event, '/items/attendance_sessions', {
            method: 'POST',
            accessToken: token,
            body,
          }),
        )
      }
    }
  }
  await runWrites(writes)
  return { created, updated }
}

async function runWrites(writes: Array<Promise<unknown>>): Promise<void> {
  if (writes.length === 0) return
  const batch = writes.splice(0, 20)
  await Promise.all(batch)
  await runWrites(writes)
}

async function zeroCounts(
  event: H3Event,
  token: string,
  counts: CountRow[],
): Promise<number> {
  const writes = counts.map((count) =>
    directusFetch(event, `/items/attendance_counts/${count.id}`, {
      method: 'PATCH',
      accessToken: token,
      body: { count: 0 },
    }),
  )
  await runWrites(writes)
  return counts.length
}

// Keep the PortalScope type used in helper signatures visible to Vue TS tooling.
export type NotHeldAllScope = PortalScope
