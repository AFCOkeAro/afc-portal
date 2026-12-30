import {
  fetchBranchNames,
  getOrganiserEventAccess,
  organiserFetch,
  organiserToken,
} from '../../../utils/organiser'
import { speakerDisplayNames } from '../../../utils/session-speakers'
import { attachFinanceActorNames } from '../../../utils/finance-actors'

/**
 * GET /api/organiser/events/:id — one assigned event with its allowed-area
 * data. Each area block is null unless the organiser's areas include it;
 * the server never sends data outside the granted areas.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  const { areas, readOnly, event: eventRow, branch } = access
  const branches = await fetchBranchNames(event)

  let registrations: Array<Record<string, unknown>> | null = null
  if (areas.includes('registration')) {
    const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_registrations',
      {
        query: {
          filter: { event: { _eq: id } },
          fields:
            'id,registrant_first_name,registrant_last_name,email,phone,age_group,branch,registration_status,ticket_code,participant_category,checked_in_at,created_at,source',
          sort: 'registrant_last_name,registrant_first_name',
          limit: -1,
        },
      },
    )
    let rawRegistrations = res.data ?? []
    if (access.youthScope) {
      const allowed = new Set(access.youthScope.branchIds)
      const eventBranch = access.branch
      rawRegistrations = rawRegistrations.filter((row) => {
        if (typeof row.branch === 'string' && row.branch) return allowed.has(row.branch)
        if (eventBranch) return allowed.has(eventBranch)
        return access.youthScope?.includeUnassigned === true
      })
    }
    registrations = rawRegistrations.map((row) => ({
      ...row,
      id: String(row.id),
      branch_name:
        typeof row.branch === 'string' && row.branch
          ? (branches.get(row.branch) ?? null)
          : null,
    }))
  }

  let speakers: Array<Record<string, unknown>> | null = null
  if (areas.includes('speakers')) {
    const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_speakers',
      {
        query: {
          filter: { event: { _eq: id } },
          fields:
            'id,person,external_name,status,special_requests,bio,email,phone,sex,created_at',
          sort: 'created_at',
          limit: 200,
        },
      },
    )
    const personIds = [
      ...new Set(
        (res.data ?? [])
          .map((row) => row.person)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    ]
    const names = new Map<string, string>()
    if (personIds.length > 0) {
      const people = await organiserFetch<{
        data: Array<{
          id: string
          first_name?: string | null
          last_name?: string | null
          preferred_name?: string | null
        }>
      }>(event, '/items/people', {
        query: {
          filter: { id: { _in: personIds } },
          fields: 'id,first_name,last_name,preferred_name',
          limit: 200,
        },
      }).catch(() => ({ data: [] }))
      for (const p of people.data ?? []) {
        const name = [p.preferred_name || p.first_name, p.last_name]
          .filter(Boolean)
          .join(' ')
          .trim()
        if (name) names.set(String(p.id), name)
      }
    }
    speakers = (res.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
      person_name:
        typeof row.person === 'string' ? (names.get(row.person) ?? null) : null,
    }))
  }

  let resources: Array<Record<string, unknown>> | null = null
  if (areas.includes('resources')) {
    const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_resources',
      {
        query: {
          filter: { event: { _eq: id } },
          fields:
            'id,title,source_type,kind,url,file_id,status,visibility,allowed_roles,session_id,created_at,speaker,speaker_name_override',
          sort: '-created_at',
          limit: 200,
        },
      },
    )
    const resourceRows: Array<Record<string, unknown>> = (res.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    }))
    const resourceSpeakerIds = [
      ...new Set(
        resourceRows
          .map((row) => (row.speaker ? String(row.speaker) : ''))
          .filter(Boolean),
      ),
    ]
    const speakerNames = await speakerDisplayNames(
      event,
      await organiserToken(event),
      resourceSpeakerIds,
    )
    resources = resourceRows.map((row) => {
      const override =
        typeof row.speaker_name_override === 'string'
          ? row.speaker_name_override.trim()
          : ''
      return {
        ...row,
        speaker_name:
          override ||
          (row.speaker ? (speakerNames.get(String(row.speaker)) ?? 'Speaker') : null),
      }
    })
  }

  let sessions: Array<Record<string, unknown>> | null = null
  if (areas.includes('schedule')) {
    const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/attendance_sessions',
      {
        query: {
          filter: { event: { _eq: id } },
          fields:
            'id,session_name,session_date,session_type,start_time,end_time,venue,summary,public_visible,requires_checkout,speaker,headcount_total,status',
          sort: 'session_date,start_time',
          limit: -1,
        },
      },
    )
    const list = (res.data ?? []).map((row) => ({ ...row, id: String(row.id) }))
    const sessionIds = list.map((row) => String(row.id))
    const activitiesBySession = new Map<string, Array<Record<string, unknown>>>()
    if (sessionIds.length > 0) {
      const acts = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/session_activities',
        {
          query: {
            filter: { session: { _in: sessionIds } },
            fields: 'id,session,activity_type,title,position,duration_minutes,notes',
            sort: 'position',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] }))
      for (const row of acts.data ?? []) {
        const key = String(row.session)
        const listFor = activitiesBySession.get(key) ?? []
        listFor.push({ ...row, id: String(row.id) })
        activitiesBySession.set(key, listFor)
      }
    }
    sessions = list.map((row) => ({
      ...row,
      activities: activitiesBySession.get(String(row.id)) ?? [],
    }))
  }

  let finance: Record<string, unknown> | null = null
  if (areas.includes('budget')) {
    const [budgets, expenses, income, categories] = await Promise.all([
      organiserFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/event_budgets',
        {
          query: {
            filter: { event: { _eq: id } },
            fields: 'id,event,category_key,amount,notes,recorded_by,created_at',
            sort: '-created_at',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] })),
      organiserFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/event_expenses',
        {
          query: {
            filter: { event: { _eq: id } },
            fields:
              'id,event,category,category_other_label,amount,currency,funding_source,spent_on,allocation_id,receipt,notes,transaction_by_name,recorded_by,created_at',
            sort: '-spent_on',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] })),
      organiserFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/event_income',
        {
          query: {
            filter: { _and: [{ event: { _eq: id } }, { voided_at: { _null: true } }] },
            fields:
              'id,event,source,source_other_label,amount,currency,received_on,reference,notes,transaction_by_name,receipt,recorded_by,created_at',
            sort: '-received_on',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] })),
      organiserFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/expense_categories',
        {
          query: {
            filter: { active: { _eq: true } },
            fields: 'key,label,sort',
            sort: 'sort',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] })),
    ])
    const seen = new Set<string>()
    const latestBudgets = (budgets.data ?? []).filter((row) => {
      const key = String(row.category_key)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    const financeExpenses = (expenses.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    }))
    const financeIncome = (income.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    }))
    await Promise.all([
      attachFinanceActorNames(event, financeExpenses),
      attachFinanceActorNames(event, financeIncome),
    ])
    finance = {
      budgets: latestBudgets.map((row) => ({ ...row, id: String(row.id) })),
      expenses: financeExpenses,
      income: financeIncome,
      categories: categories.data ?? [],
    }
  }

  let announcements: Array<Record<string, unknown>> | null = null
  if (areas.includes('announcements')) {
    const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_announcements',
      {
        query: {
          filter: { event: { _eq: id } },
          fields:
            'id,event,title,body,category,pinned,is_active,published_at,expires_at,created_at',
          sort: ['-pinned', '-published_at'],
          limit: 100,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    announcements = (res.data ?? []).map((row) => ({ ...row, id: String(row.id) }))
  }

  return {
    data: {
      event: {
        ...eventRow,
        branch_name: branch ? (branches.get(branch) ?? null) : null,
      },
      areas,
      read_only_areas: readOnly,
      access_via: access.youthScope ? 'youth_officer' : 'organiser',
      officer_scope: access.youthScope?.label ?? null,
      registrations,
      speakers,
      resources,
      sessions,
      finance,
      announcements,
    },
  }
})
