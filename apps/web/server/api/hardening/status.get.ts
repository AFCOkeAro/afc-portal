import {
  can,
  countItems,
  getPortalScope,
  listItems,
  requireCan,
} from '../../utils/portal'
import {
  EXCLUSION_REASONS,
  HARDENING_COLLECTIONS,
  MONITOR_CHECK_KEYS,
  queueDepthState,
  tickSloMet,
  tickSloPassing,
  tickSloRatio,
  type MonitorCheckKey,
} from '../../utils/hardening'
import { directusFetch } from '../../utils/directus'

/**
 * Hardening status (AFC-486, hardening_monitoring Flow).
 *
 * Read surface for the monitoring checks: latest monitor outcome per key,
 * the rate card, the tick SLO share measured over the monitor log, and the
 * queue depth (due-but-unprocessed enrollments). Permission-scoped: staff
 * with a communications read grant see it; branch staff see their own slice
 * note (the monitor log carries no branch column by design — checks are
 * area-wide, and branch staff read the shared outcome, never another
 * branch's rows).
 *
 * Tolerant reader: when migration 0015 is not applied yet (or the sibling
 * campaign tables are absent), the missing piece reports null with a
 * pending_migration note instead of failing the whole status. A status page
 * that 500s on a missing table is a monitor that needs monitoring.
 */

interface MonitorRow {
  id: string
  check_key: MonitorCheckKey
  ok: boolean
  detail: string | null
  recorded_at: string
}

interface RateRow {
  channel: string
  unit_cost: number | null
  currency: string
  effective_from: string
}

async function latestPerKey(
  event: Parameters<typeof listItems>[0],
  scope: Parameters<typeof listItems>[1],
): Promise<{ rows: Partial<Record<MonitorCheckKey, MonitorRow>>; pending: boolean }> {
  const rows = {} as Partial<Record<MonitorCheckKey, MonitorRow>>
  try {
    const result = await listItems<MonitorRow>(
      event,
      scope,
      HARDENING_COLLECTIONS.monitorChecks,
      {
        fields: ['id', 'check_key', 'ok', 'detail', 'recorded_at'],
        sort: '-recorded_at',
        limit: 50,
      },
    )
    for (const row of result.data) {
      if (!rows[row.check_key]) rows[row.check_key] = row
    }
    return { rows, pending: false }
  } catch {
    return { rows, pending: true }
  }
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'communications', 'read')

  const { rows: latest, pending } = await latestPerKey(event, scope)

  let rates: RateRow[] | null = null
  let ratesPending = false
  try {
    const result = await listItems<RateRow>(
      event,
      scope,
      HARDENING_COLLECTIONS.costRates,
      {
        fields: ['channel', 'unit_cost', 'currency', 'effective_from'],
        sort: 'channel',
        limit: 10,
      },
    )
    rates = result.data
  } catch {
    ratesPending = true
  }

  // Queue depth: due-but-unprocessed enrollments. The campaign tables belong
  // to slice 4c (0006); when they are absent the depth is unknown, not zero
  // — reporting zero would claim the tick is idle when it may not exist.
  let queueDepth: number | null
  try {
    queueDepth = await countItems(event, scope, 'campaign_enrollments', {
      state: { _eq: 'active' },
      next_step_at: { _lte: '$NOW' },
    })
  } catch {
    queueDepth = null
  }

  // Tick SLO share over the recent tick_slo checks (pass ratio, not a guess).
  let sloRatio: number | null = null
  try {
    const result = await listItems<MonitorRow>(
      event,
      scope,
      HARDENING_COLLECTIONS.monitorChecks,
      {
        filter: { check_key: { _eq: 'tick_slo' } },
        fields: ['ok'],
        limit: 100,
      },
    )
    if (result.data.length > 0) {
      const met = result.data.filter((row) => row.ok).length
      sloRatio = tickSloRatio(met, result.data.length)
    }
  } catch {
    sloRatio = null
  }

  // Live checks so this page is functional even before the scheduled monitor
  // Flow writes its first row: each check is evaluated from real state and
  // falls back to the latest recorded row only where a live read is not
  // possible (pause_drill, which only exists after a pause-all run).
  const now = new Date().toISOString()
  const live: Partial<
    Record<
      MonitorCheckKey,
      { ok: boolean | null; detail: string | null; recorded_at: string | null }
    >
  > = {}

  // endpoint_health: Directus answers an authenticated identity read.
  try {
    await directusFetch<{ data?: { id?: string } }>(event, '/users/me', {
      accessToken: scope.token,
      query: { fields: 'id' },
    })
    live.endpoint_health = {
      ok: true,
      detail: 'Directus reachable; status route responded',
      recorded_at: now,
    }
  } catch (error) {
    live.endpoint_health = {
      ok: false,
      detail: `Directus check failed: ${
        error instanceof Error ? error.message : 'unreachable'
      }`.slice(0, 240),
      recorded_at: now,
    }
  }

  // queue_depth: due-but-unprocessed enrollments.
  if (queueDepth !== null) {
    const state = queueDepthState(queueDepth, 50, 200)
    live.queue_depth = {
      ok: state !== 'exceeded',
      detail: `${queueDepth} due enrollment(s) — ${state}`,
      recorded_at: now,
    }
  }

  // schedule_health + tick_slo + exclusions_audit from campaign run history.
  let activeCampaigns: number
  let activeKnown: boolean
  try {
    activeCampaigns = await countItems(event, scope, 'campaigns', {
      status: { _eq: 'active' },
    })
    activeKnown = true
  } catch {
    activeCampaigns = 0
    activeKnown = false
  }

  let runs: Array<{
    window_start: string
    started_at: string | null
    excluded_reasons: Record<string, unknown> | null
  }> | null
  try {
    const result = await listItems<{
      window_start: string
      started_at: string | null
      excluded_reasons: Record<string, unknown> | null
    }>(event, scope, 'campaign_runs', {
      fields: ['window_start', 'started_at', 'excluded_reasons'],
      sort: '-window_start',
      limit: 100,
    })
    runs = result.data
  } catch {
    runs = null
  }

  if (activeKnown) {
    if (activeCampaigns === 0) {
      live.schedule_health = {
        ok: true,
        detail: 'No active campaigns waiting for the tick',
        recorded_at: now,
      }
    } else if (!runs) {
      live.schedule_health = {
        ok: null,
        detail: `${activeCampaigns} active campaign(s); run history not readable`,
        recorded_at: now,
      }
    } else {
      const latestWindow = runs[0]?.window_start ? new Date(runs[0].window_start) : null
      const ageMinutes = latestWindow
        ? Math.round((Date.now() - latestWindow.getTime()) / 60000)
        : null
      const ok = ageMinutes !== null && ageMinutes <= 60
      live.schedule_health = {
        ok,
        detail:
          ageMinutes === null
            ? `${activeCampaigns} active campaign(s); no tick run recorded yet`
            : `${activeCampaigns} active campaign(s); latest tick window ${ageMinutes} min ago`,
        recorded_at: now,
      }
    }
  } else {
    live.schedule_health = {
      ok: null,
      detail: 'Campaign catalogue not readable for this account',
      recorded_at: now,
    }
  }

  let liveSlo: number | null = sloRatio
  if (runs && runs.length > 0) {
    const completed = runs.filter((row) => row.started_at !== null)
    const met = completed.filter((row) =>
      tickSloMet(new Date(row.window_start), new Date(row.started_at as string)),
    ).length
    liveSlo = tickSloRatio(met, completed.length)
    live.tick_slo = {
      ok: completed.length === 0 ? null : tickSloPassing(met, completed.length),
      detail:
        completed.length === 0
          ? 'No completed tick runs yet'
          : `${met}/${completed.length} runs within 5 minutes`,
      recorded_at: now,
    }
    const badReasons = new Set<string>()
    for (const row of runs) {
      if (!row.excluded_reasons || typeof row.excluded_reasons !== 'object') continue
      for (const key of Object.keys(row.excluded_reasons)) {
        if (!(EXCLUSION_REASONS as readonly string[]).includes(key)) badReasons.add(key)
      }
    }
    live.exclusions_audit = {
      ok: badReasons.size === 0,
      detail:
        badReasons.size === 0
          ? `All exclusion reasons in ${runs.length} run(s) are recognised`
          : `Unrecognised exclusion reason(s): ${[...badReasons].join(', ')}`,
      recorded_at: now,
    }
  } else if (runs) {
    if (!latest.tick_slo) {
      live.tick_slo = {
        ok: true,
        detail: 'No completed tick runs yet',
        recorded_at: now,
      }
    }
    if (!latest.exclusions_audit) {
      live.exclusions_audit = {
        ok: true,
        detail: 'No campaign runs to audit yet',
        recorded_at: now,
      }
    }
  }

  const checks = MONITOR_CHECK_KEYS.map((key) => {
    const override = live[key]
    if (override) return { key, ...override }
    return {
      key,
      ok: latest[key]?.ok ?? null,
      detail: latest[key]?.detail ?? null,
      recorded_at: latest[key]?.recorded_at ?? null,
    }
  })

  return {
    checks,
    queue_depth: queueDepth,
    tick_slo_ratio: liveSlo,
    rates,
    can_publish_rates: can(scope, 'communications', 'create') && scope.isArea,
    pending_migration_0015: pending || ratesPending,
  }
})
