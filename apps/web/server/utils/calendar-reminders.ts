import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'

export interface CalendarReminderRow {
  id: string
  title: string
  notes: string | null
  category: string
  branch: string | null
  zone: string | null
  area: string | null
  start_date: string
  end_date: string | null
  recurrence: string
  interval_count: number | null
  weekday: number | null
  day_of_month: number | null
  nth: number | null
  month: number | null
  start_time: string | null
  location: string | null
  is_active: boolean
  paused_from: string | null
  paused_until: string | null
  created_by: string | null
  created_at: string | null
  updated_at: string | null
}

export interface CalendarReminderExceptionRow {
  id: string
  reminder: string
  occurrence_date: string
  action: 'moved' | 'cancelled'
  moved_to: string | null
  moved_time: string | null
  note: string | null
  created_by: string | null
  created_at: string | null
}

const REMINDER_FIELDS = [
  'id',
  'title',
  'notes',
  'category',
  'branch',
  'zone',
  'area',
  'start_date',
  'end_date',
  'recurrence',
  'interval_count',
  'weekday',
  'day_of_month',
  'nth',
  'month',
  'start_time',
  'location',
  'is_active',
  'paused_from',
  'paused_until',
  'created_by',
  'created_at',
  'updated_at',
].join(',')

const EXCEPTION_FIELDS = [
  'id',
  'reminder',
  'occurrence_date',
  'action',
  'moved_to',
  'moved_time',
  'note',
  'created_by',
  'created_at',
].join(',')

export async function loadCalendarReminderRows(
  event: H3Event,
): Promise<CalendarReminderRow[]> {
  const token = await directusAdminToken(event)
  const res = await directusFetch<{ data: CalendarReminderRow[] }>(
    event,
    '/items/calendar_reminders',
    {
      accessToken: token,
      query: {
        fields: REMINDER_FIELDS,
        sort: ['start_date', 'title'],
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as CalendarReminderRow[] }))
  return res.data ?? []
}

export async function loadCalendarReminderExceptions(
  event: H3Event,
  reminderIds?: string[],
): Promise<CalendarReminderExceptionRow[]> {
  const token = await directusAdminToken(event)
  const query: Record<string, unknown> = {
    fields: EXCEPTION_FIELDS,
    sort: ['occurrence_date'],
    limit: -1,
  }
  if (reminderIds && reminderIds.length > 0) {
    query.filter = { reminder: { _in: reminderIds } }
  }
  const res = await directusFetch<{ data: CalendarReminderExceptionRow[] }>(
    event,
    '/items/calendar_reminder_exceptions',
    { accessToken: token, query },
  ).catch(() => ({ data: [] as CalendarReminderExceptionRow[] }))
  return res.data ?? []
}

interface BranchScopeRow {
  id: string
  zone: string | null
  area: string | null
}

interface ZoneScopeRow {
  id: string
  area: string | null
}

export interface ReminderScopeIndex {
  branchIds: Set<string>
  zoneIds: Set<string>
  areaIds: Set<string>
  all: boolean
}

/** Resolve the branches/zones/areas a non-area scope covers. */
export async function reminderScopeIndex(
  event: H3Event,
  scope: PortalScope,
): Promise<ReminderScopeIndex> {
  const index: ReminderScopeIndex = {
    branchIds: new Set(scope.branchIds),
    zoneIds: new Set(scope.zoneIds),
    areaIds: new Set(scope.areaId ? [scope.areaId] : []),
    all: scope.isArea,
  }
  if (scope.isArea) return index
  const token = await directusAdminToken(event)
  if (index.branchIds.size > 0) {
    const branches = await directusFetch<{ data: BranchScopeRow[] }>(
      event,
      '/items/branches',
      {
        accessToken: token,
        query: {
          filter: { id: { _in: [...index.branchIds] } },
          fields: 'id,zone,area',
          limit: 200,
        },
      },
    ).catch(() => ({ data: [] as BranchScopeRow[] }))
    for (const row of branches.data ?? []) {
      if (row.zone) index.zoneIds.add(String(row.zone))
      if (row.area) index.areaIds.add(String(row.area))
    }
  }
  if (index.zoneIds.size > 0) {
    const zones = await directusFetch<{ data: ZoneScopeRow[] }>(event, '/items/zones', {
      accessToken: token,
      query: {
        filter: { id: { _in: [...index.zoneIds] } },
        fields: 'id,area',
        limit: 200,
      },
    }).catch(() => ({ data: [] as ZoneScopeRow[] }))
    for (const row of zones.data ?? []) {
      if (row.area) index.areaIds.add(String(row.area))
    }
  }
  return index
}

/** Whether a reminder applies to this caller's scope (branch/zone/area/global). */
export function reminderAppliesToScope(
  row: Pick<CalendarReminderRow, 'branch' | 'zone' | 'area'>,
  index: ReminderScopeIndex,
): boolean {
  if (index.all) return true
  if (row.branch) return index.branchIds.has(String(row.branch))
  if (row.zone) return index.zoneIds.has(String(row.zone))
  if (row.area) return index.areaIds.has(String(row.area))
  return true
}

export interface ReminderScopeInput {
  branch?: string | null
  zone?: string | null
  area?: string | null
}

/**
 * Validate + normalise the branch/zone/area placement of a reminder.
 * Branch reminders carry the branch's zone/area denorm so every scope check
 * and calendar filter stays simple; global reminders are area/super only.
 */
export async function resolveReminderPlacement(
  event: H3Event,
  scope: PortalScope,
  input: ReminderScopeInput,
): Promise<{ branch: string | null; zone: string | null; area: string | null }> {
  const branchId = input.branch ? String(input.branch) : null
  const zoneId = input.zone ? String(input.zone) : null
  const areaId = input.area ? String(input.area) : null
  const token = await directusAdminToken(event)
  if (branchId) {
    if (!scope.isArea && !scope.branchIds.includes(branchId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    const branch = await directusFetch<{
      data: { id: string; zone: string | null; area: string | null } | null
    }>(event, `/items/branches/${branchId}`, {
      accessToken: token,
      query: { fields: 'id,zone,area' },
    }).catch(() => ({ data: null }))
    if (!branch.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Branch not found',
        data: { code: 'branch_not_found' },
      })
    }
    return {
      branch: branchId,
      zone: branch.data.zone ? String(branch.data.zone) : null,
      area: branch.data.area ? String(branch.data.area) : null,
    }
  }
  if (zoneId) {
    if (!scope.isArea && !scope.zoneIds.includes(zoneId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
    const zone = await directusFetch<{
      data: { id: string; area: string | null } | null
    }>(event, `/items/zones/${zoneId}`, {
      accessToken: token,
      query: { fields: 'id,area' },
    }).catch(() => ({ data: null }))
    if (!zone.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Zone not found',
        data: { code: 'zone_not_found' },
      })
    }
    return {
      branch: null,
      zone: zoneId,
      area: zone.data.area ? String(zone.data.area) : null,
    }
  }
  if (areaId) {
    if (!scope.isArea) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Area-wide reminders are created by the area team',
        data: { code: 'area_out_of_scope' },
      })
    }
    return { branch: null, zone: null, area: areaId }
  }
  if (!scope.isArea) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose a branch or zone for this reminder',
      data: { code: 'reminder_scope_required' },
    })
  }
  return { branch: null, zone: null, area: null }
}
