import { z } from 'zod'
import type { H3Event } from 'h3'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { can } from '../../../utils/portal'
import {
  hasUsableCoordinates,
  insideNigeria,
  roundedCoordinate,
} from '../../../utils/location-coordinates'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
  type TelegramMiniAccess,
} from '../../../utils/telegram-mini-access'

const schema = z.object({
  kind: z.enum(['branch', 'bsc', 'school', 'household']),
  id: z.string().uuid('Choose a valid record'),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
})

type CoordinateKind = z.infer<typeof schema>['kind']

interface TargetRow {
  id: string
  name?: string | null
  branch?: string | null
  parent_branch?: string | null
  zone?: string | null
  status?: string | null
  geo_lat?: unknown
  geo_lng?: unknown
  latitude?: unknown
  longitude?: unknown
}

interface TargetContext {
  event: H3Event
  token: string
  access: TelegramMiniAccess
  form: z.infer<typeof schema>
  visibleBranchIds: Set<string>
}

interface ResolvedTarget {
  collection: string
  patch: Record<string, unknown>
}

function alreadySetError(): never {
  throw createError({
    statusCode: 409,
    statusMessage: 'This record already has coordinates',
    data: { code: 'coordinates_already_set' },
  })
}

function outOfScope(message: string, code: string): never {
  throw createError({
    statusCode: 403,
    statusMessage: message,
    data: { code },
  })
}

async function loadTarget(
  event: H3Event,
  token: string,
  collection: string,
  id: string,
  fields: string,
): Promise<TargetRow | null> {
  const res = await directusFetch<{ data: TargetRow | null }>(
    event,
    `/items/${collection}/${id}`,
    {
      accessToken: token,
      query: { fields },
    },
  ).catch(() => ({ data: null }))
  return res.data
}

async function visibleZoneSet(
  event: H3Event,
  token: string,
  access: TelegramMiniAccess,
  branchIds: Set<string>,
): Promise<Set<string>> {
  const zones = new Set<string>(access.scope.zoneIds)
  const res = await directusFetch<{ data: Array<{ id: string; zone?: string | null }> }>(
    event,
    '/items/branches',
    {
      accessToken: token,
      query: { fields: 'id,zone', limit: -1 },
    },
  ).catch(() => ({ data: [] as Array<{ id: string; zone?: string | null }> }))
  for (const row of res.data ?? []) {
    if (row.zone && (access.allBranches || branchIds.has(String(row.id)))) {
      zones.add(String(row.zone))
    }
  }
  return zones
}

async function resolveBranchTarget(
  context: TargetContext,
  latitude: number,
  longitude: number,
): Promise<ResolvedTarget> {
  const { event, token, access, form, visibleBranchIds } = context
  if (!access.allBranches && !visibleBranchIds.has(form.id)) {
    outOfScope('That branch is outside your scope', 'branch_out_of_scope')
  }
  const row = await loadTarget(
    event,
    token,
    'branches',
    form.id,
    'id,name,status,geo_lat,geo_lng',
  )
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
  if (hasUsableCoordinates(row.geo_lat, row.geo_lng)) alreadySetError()
  return { collection: 'branches', patch: { geo_lat: latitude, geo_lng: longitude } }
}

async function resolveBscTarget(
  context: TargetContext,
  latitude: number,
  longitude: number,
): Promise<ResolvedTarget> {
  const { event, token, access, form, visibleBranchIds } = context
  const row = await loadTarget(
    event,
    token,
    'bible_study_centres',
    form.id,
    'id,name,status,parent_branch,zone,geo_lat,geo_lng',
  )
  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Bible Study Centre not found',
    })
  }
  const zones = await visibleZoneSet(event, token, access, visibleBranchIds)
  const inScope =
    access.allBranches ||
    (row.parent_branch && visibleBranchIds.has(String(row.parent_branch))) ||
    (row.zone && zones.has(String(row.zone)))
  if (!inScope) {
    outOfScope('That Bible Study Centre is outside your scope', 'bsc_out_of_scope')
  }
  if (hasUsableCoordinates(row.geo_lat, row.geo_lng)) alreadySetError()
  return {
    collection: 'bible_study_centres',
    patch: { geo_lat: latitude, geo_lng: longitude },
  }
}

async function resolveSchoolTarget(
  context: TargetContext,
  latitude: number,
  longitude: number,
): Promise<ResolvedTarget> {
  const { event, token, access, form, visibleBranchIds } = context
  const row = await loadTarget(
    event,
    token,
    'outreach_locations',
    form.id,
    'id,name,status,branch,zone,geo_lat,geo_lng',
  )
  if (!row) throw createError({ statusCode: 404, statusMessage: 'School not found' })
  const zones = await visibleZoneSet(event, token, access, visibleBranchIds)
  const inScope =
    access.allBranches ||
    !row.branch ||
    visibleBranchIds.has(String(row.branch)) ||
    (row.zone && zones.has(String(row.zone)))
  if (!inScope) outOfScope('That school is outside your scope', 'school_out_of_scope')
  if (hasUsableCoordinates(row.geo_lat, row.geo_lng)) alreadySetError()
  return {
    collection: 'outreach_locations',
    patch: { geo_lat: latitude, geo_lng: longitude },
  }
}

async function resolveHouseholdTarget(
  context: TargetContext,
  latitude: number,
  longitude: number,
): Promise<ResolvedTarget> {
  const { event, token, access, form, visibleBranchIds } = context
  if (!(
    can(access.scope, 'households', 'read') ||
    access.isPastorLeader ||
    access.canManageNewcomers
  )) {
    outOfScope(
      'Your role cannot update household locations',
      'household_coordinates_forbidden',
    )
  }
  const row = await loadTarget(
    event,
    token,
    'households',
    form.id,
    'id,name,branch,latitude,longitude',
  )
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Household not found' })
  const inScope =
    access.allBranches || (row.branch && visibleBranchIds.has(String(row.branch)))
  if (!inScope) {
    outOfScope('That household is outside your scope', 'household_out_of_scope')
  }
  if (hasUsableCoordinates(row.latitude, row.longitude)) alreadySetError()
  return { collection: 'households', patch: { latitude, longitude } }
}

const TARGET_RESOLVERS: Record<
  CoordinateKind,
  (context: TargetContext, latitude: number, longitude: number) => Promise<ResolvedTarget>
> = {
  branch: resolveBranchTarget,
  bsc: resolveBscTarget,
  school: resolveSchoolTarget,
  household: resolveHouseholdTarget,
}

/** POST /api/telegram/mini/coordinates — save phone GPS for a missing record. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a record and enable phone location',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  if (!insideNigeria(form.latitude, form.longitude)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That phone location is outside Nigeria — check location services',
      data: { code: 'coordinates_outside_nigeria' },
    })
  }
  const token = await directusAdminToken(event)
  const latitude = roundedCoordinate(form.latitude)
  const longitude = roundedCoordinate(form.longitude)
  const context: TargetContext = {
    event,
    token,
    access,
    form,
    visibleBranchIds: new Set(access.branches.map((branch) => branch.id)),
  }
  const target = await TARGET_RESOLVERS[form.kind](context, latitude, longitude)
  try {
    await directusFetch(event, `/items/${target.collection}/${form.id}`, {
      method: 'PATCH',
      accessToken: token,
      body: target.patch,
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Could not save the phone location — try again',
      data: { code: 'coordinate_store_unavailable' },
    })
  }
  return { data: { kind: form.kind, id: form.id, latitude, longitude } }
})
