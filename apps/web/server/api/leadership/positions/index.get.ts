import {
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
} from '../../../utils/portal'

export interface LeadershipPositionListRow {
  id: string
  key: string
  name: string
  notes: string | null
  sort_order: number
  is_active: boolean
}

/** GET /api/leadership/positions — all configured offices (assignable or retired). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_positions', 'read')

  try {
    const rows = await listItems<Record<string, unknown>>(
      event,
      scope,
      'leadership_positions',
      {
        fields: ['id', 'key', 'name', 'notes', 'sort_order', 'is_active'],
        sort: 'sort_order,name',
        limit: -1,
      },
    )
    const data: LeadershipPositionListRow[] = rows.data
      .map((row) => ({
        id: String(row.id),
        key: String(row.key ?? ''),
        name: String(row.name ?? ''),
        notes: (row.notes as string | null) ?? null,
        sort_order: Number(row.sort_order ?? 0),
        is_active: row.is_active !== false,
      }))
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
