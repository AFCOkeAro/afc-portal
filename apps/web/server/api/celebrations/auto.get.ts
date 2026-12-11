import {
  collectBirthdayItems,
  collectWeddingAnniversaryItems,
} from '../../utils/people-celebrations'
import { getPortalScope, listItems, requireCan } from '../../utils/portal'

/**
 * GET /api/celebrations/auto?kind=birthday|anniversary
 *   &date_from=&date_to=&branch=&zone=&page=&limit=
 *
 * Auto-pulled celebration lists (no manual celebration row needed):
 * - birthdays pull from people.date_of_birth (active people in scope);
 * - anniversaries pull from marriage_cases.wedding_date + households.
 * Both project recurring YYYY-MM-DD occurrences in the window (Feb 29
 * skipped in non-leap years) and carry the age being turned (birthdays and
 * wedding anniversaries alike — integer only, never a DOB or wedding year).
 * Branch filter narrows; zone filters via the branch register. Paginated
 * (25 default, 200 max), newest-occurrence-first is left to the client:
 * the feed ships oldest-first within the window.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'celebrations', 'read')
  const query = getQuery(event)
  const kind = String(query.kind ?? 'birthday')
  if (kind !== 'birthday' && kind !== 'anniversary') {
    throw createError({
      statusCode: 400,
      statusMessage: 'kind must be birthday or anniversary',
      data: { code: 'invalid_celebration_kind' },
    })
  }
  const today = new Date()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const dateFrom =
    typeof query.date_from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date_from)
      ? query.date_from
      : iso(today)
  const windowTo = new Date(today)
  windowTo.setDate(windowTo.getDate() + 30)
  const dateTo =
    typeof query.date_to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date_to)
      ? query.date_to
      : iso(windowTo)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 25))

  const birthItems =
    kind === 'birthday'
      ? await collectBirthdayItems(event, scope, dateFrom, dateTo)
      : []
  const annItems =
    kind === 'anniversary'
      ? await collectWeddingAnniversaryItems(event, scope, dateFrom, dateTo)
      : []

  // Attach branch names once (items carry branch ids).
  const branchIds = [
    ...new Set(
      [...birthItems, ...annItems]
        .map((item) => item.branch)
        .filter((value): value is string => typeof value === 'string' && value !== ''),
    ),
  ]
  const branchNames: Record<string, string> = {}
  if (branchIds.length > 0) {
    for (let i = 0; i < branchIds.length; i += 100) {
      const chunk = branchIds.slice(i, i + 100)
      try {
        const rows = await listItems<Record<string, unknown>>(event, scope, 'branches', {
          filter: { id: { _in: chunk } },
          fields: ['id', 'name'],
          limit: 100,
        })
        for (const row of rows.data) {
          branchNames[String(row.id)] = String(row.name ?? 'Unnamed')
        }
      } catch {
        // Names are display-only: an unreadable register still lists rows.
      }
    }
  }

  const branchFilter =
    typeof query.branch === 'string' && query.branch !== '' ? query.branch : null
  const zoneFilter =
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : null
  let zoneBranchIds: Set<string> | null = null
  if (zoneFilter) {
    try {
      const rows = await listItems<Record<string, unknown>>(event, scope, 'branches', {
        filter: { zone: { _eq: zoneFilter } },
        fields: ['id'],
        limit: 500,
      })
      zoneBranchIds = new Set(rows.data.map((row) => String(row.id)))
    } catch {
      zoneBranchIds = new Set()
    }
  }

  const shaped = [...birthItems, ...annItems]
    .filter((item) => !branchFilter || item.branch === branchFilter)
    .filter(
      (item) => !zoneBranchIds || (item.branch !== null && zoneBranchIds.has(item.branch)),
    )
    .map((item) => ({
      ...item,
      branch_name: item.branch ? (branchNames[item.branch] ?? null) : null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title))

  const total = shaped.length
  const start = (page - 1) * limit
  return {
    data: shaped.slice(start, start + limit),
    meta: {
      total,
      page,
      limit,
      pageCount: Math.max(1, Math.ceil(total / limit)),
    },
  }
})

