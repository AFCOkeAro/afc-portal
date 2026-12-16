import { z } from 'zod'
import {
  branchCollectionScope,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import {
  generateAttendancePin,
  hashAttendancePin,
} from '../../../utils/attendance-weekly'

const schema = z.object({
  target: z.enum(['branches', 'zones']).default('branches'),
})

function publicSiteUrl(event: Parameters<typeof getPortalScope>[0]): string {
  const config = useRuntimeConfig(event)
  const configured = String(config.public?.siteUrl ?? config.siteUrl ?? '').trim()
  return configured.replace(/\/+$/, '')
}

async function assignPin(
  event: Parameters<typeof updateItem>[0],
  scope: Awaited<ReturnType<typeof getPortalScope>>,
  collection: 'branches' | 'zones',
  id: string,
  pin: string,
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await updateItem(event, scope, collection, id, {
        attendance_pin_hash: hashAttendancePin(pin),
      })
      return
    } catch (error) {
      const status =
        (error as { statusCode?: number; status?: number })?.statusCode ??
        (error as { status?: number })?.status
      if (status === 429 && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)))
        continue
      }
      throw error
    }
  }
}

/**
 * POST /api/attendance/sheets/access-codes — generate fresh standing PINs
 * for all branches (or zones) in scope in one action. Returns the public
 * weekly-sheet link and each code/PIN once so the admin can share/download.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parsed = schema.safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!parsed.success) throwValidation(parsed.error)
  const target = parsed.data.target
  const base = publicSiteUrl(event)
  const link = `${base}/attendance/weekly`

  try {
    if (target === 'branches') {
      requireCan(scope, 'branches', 'update')
      const rows = await listItems<Record<string, unknown>>(event, scope, 'branches', {
        filter: mergeFilters({ status: { _eq: 'active' } }, branchCollectionScope(scope)),
        fields: ['id', 'name', 'code', 'zone', 'area'],
        sort: 'name',
        limit: -1,
      })
      const data: Array<Record<string, unknown>> = []
      for (const row of rows.data) {
        const id = String(row.id)
        const pin = generateAttendancePin()
        await assignPin(event, scope, 'branches', id, pin)
        const code = typeof row.code === 'string' ? row.code : ''
        data.push({
          id,
          kind: 'branch',
          name: String(row.name ?? ''),
          code,
          pin,
          link: code ? `${link}?branch_code=${encodeURIComponent(code)}` : link,
        })
      }
      return {
        data: {
          target,
          public_link: link,
          generated_at: new Date().toISOString(),
          rows: data,
        },
      }
    }

    requireCan(scope, 'zones', 'update')
    const visibleZones = scope.isArea ? null : await scopeZoneIds(event, scope)
    const rows = await listItems<Record<string, unknown>>(event, scope, 'zones', {
      filter: mergeFilters(
        { status: { _eq: 'active' } },
        visibleZones ? { id: { _in: visibleZones } } : undefined,
      ),
      fields: ['id', 'name', 'code', 'area'],
      sort: 'name',
      limit: -1,
    })
    const data: Array<Record<string, unknown>> = []
    for (const row of rows.data) {
      const id = String(row.id)
      const pin = generateAttendancePin()
      await assignPin(event, scope, 'zones', id, pin)
      const code = typeof row.code === 'string' ? row.code : ''
      data.push({
        id,
        kind: 'zone',
        name: String(row.name ?? ''),
        code,
        pin,
        link: code ? `${link}?zone_code=${encodeURIComponent(code)}` : link,
      })
    }
    return {
      data: {
        target,
        public_link: link,
        generated_at: new Date().toISOString(),
        rows: data,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_access_code_store', '0152')
  }
})
