import { directusFetch } from './directus'
import { pickImmediateTeam, teamDisplayName, type ImmediateTeamRow } from './event-teams'

/**
 * Immediate team assignment (board request 2026-12-05).
 *
 * Every registration lands on a team at create time so the ticket email and
 * the WhatsApp ticket can name the team immediately — no waiting for the
 * Teams tab. The Teams tab stays the manual override (reassign at any time).
 *
 * Balance rule: smallest eligible team wins; ties break randomly so a burst
 * of simultaneous signups spreads instead of piling onto one team.
 * Gender rule lives in eligibleTeams (event-teams.ts).
 *
 * Best-effort by design: any store failure returns null and the caller
 * falls back to the old hold behaviour. Never throws.
 */

export interface AssignedTeam {
  teamId: string
  teamName: string
}

/**
 * Assign one registration to the smallest eligible team.
 * Returns the assignment, or null when there are no teams / the row already
 * has a team (returns the existing team's display) / any store read fails.
 * Never throws.
 */
export async function assignImmediateTeam(
  event: Parameters<typeof directusFetch>[0],
  options: {
    eventId: string
    registrationId: string
    gender?: string | null
    serverToken: string
  },
): Promise<AssignedTeam | null> {
  try {
    const { eventId, registrationId, serverToken } = options
    if (!eventId || !registrationId || !serverToken) return null

    const teamsResponse = await directusFetch<{ data: ImmediateTeamRow[] }>(
      event,
      '/items/event_teams',
      {
        accessToken: serverToken,
        query: {
          filter: { event: { _eq: eventId } },
          fields: 'id,name,color_name,gender_scope,sort',
          sort: 'sort,name',
          limit: -1,
        },
      },
    ).catch(() => null)
    const teams = teamsResponse?.data ?? []
    if (teams.length === 0) return null

    // Already assigned (manual or an earlier attempt)? Keep it.
    const existing = await directusFetch<{ data: Array<{ team: string | null }> }>(
      event,
      '/items/event_registrations',
      {
        accessToken: serverToken,
        query: { filter: { id: { _eq: registrationId } }, fields: 'team', limit: 1 },
      },
    ).catch(() => null)
    const existingTeamId = existing?.data?.[0]?.team ?? null
    if (existingTeamId) {
      const current = teams.find((t) => t.id === existingTeamId) ?? null
      if (current) {
        const display = teamDisplayName(current)
        if (display) return { teamId: current.id, teamName: display }
      }
      try {
        const teamRow = await directusFetch<{
          data: { name: string | null; color_name: string | null }
        }>(event, `/items/event_teams/${existingTeamId}`, {
          accessToken: serverToken,
          query: { fields: 'name,color_name' },
        }).catch(() => null)
        const display = teamRow?.data ? teamDisplayName(teamRow.data) : ''
        if (display) return { teamId: existingTeamId, teamName: display }
      } catch {
        return null
      }
      return null
    }

    const counts = new Map<string, number>()
    try {
      const ids = teams.map((t) => t.id)
      const members = await directusFetch<{ data: Array<{ team: string | null }> }>(
        event,
        '/items/event_registrations',
        {
          accessToken: serverToken,
          query: {
            filter: {
              event: { _eq: eventId },
              team: { _in: ids },
              registration_status: { _nin: ['cancelled'] },
            },
            fields: 'team',
            limit: -1,
          },
        },
      ).catch(() => null)
      for (const row of members?.data ?? []) {
        if (!row.team) continue
        counts.set(row.team, (counts.get(row.team) ?? 0) + 1)
      }
    } catch {
      // Unreadable counts fail closed: do not guess.
      return null
    }

    const picked = pickImmediateTeam(teams, counts, options.gender ?? null)
    if (!picked) return null
    const display = teamDisplayName(picked)
    if (!display) return null

    await directusFetch(event, `/items/event_registrations/${registrationId}`, {
      method: 'PATCH',
      accessToken: serverToken,
      body: { team: picked.id, team_assigned_at: new Date().toISOString() },
    }).catch(() => null)

    return { teamId: picked.id, teamName: display }
  } catch {
    return null
  }
}
