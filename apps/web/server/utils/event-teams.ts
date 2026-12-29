/**
 * Event team allocation (2026-12-04 board batch).
 *
 * Teams are created after registration. The palette names are precious stones
 * with a colour, so a team is easy to call out at a bonding activity:
 * "Jasper — Red". Auto-assignment shuffles and round-robins, so each team
 * receives an equal share and the order carries no meaning.
 */
export interface TeamPaletteEntry {
  name: string
  color_name: string
  color_hex: string
}

export const TEAM_PALETTE: readonly TeamPaletteEntry[] = [
  { name: 'Jasper', color_name: 'Red', color_hex: '#C0392B' },
  { name: 'Topaz', color_name: 'Gold', color_hex: '#D4A017' },
  { name: 'Emerald', color_name: 'Green', color_hex: '#1E8449' },
  { name: 'Sapphire', color_name: 'Blue', color_hex: '#1F4E9C' },
  { name: 'Amethyst', color_name: 'Purple', color_hex: '#7D3C98' },
  { name: 'Onyx', color_name: 'Black', color_hex: '#1C1C1C' },
  { name: 'Ruby', color_name: 'Crimson', color_hex: '#9B111E' },
  { name: 'Pearl', color_name: 'White', color_hex: '#F5F5F5' },
  { name: 'Turquoise', color_name: 'Teal', color_hex: '#1ABC9C' },
  { name: 'Carnelian', color_name: 'Orange', color_hex: '#D35400' },
  { name: 'Peridot', color_name: 'Lime', color_hex: '#9ACD32' },
  { name: 'Lapis', color_name: 'Indigo', color_hex: '#283593' },
]

export function shuffled<T>(rows: readonly T[]): T[] {
  const copy = [...rows]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    const value = copy[index]!
    copy[index] = copy[swap]!
    copy[swap] = value
  }
  return copy
}

export interface TeamForAssignment {
  id: string
  gender_scope: 'mixed' | 'male' | 'female'
}

export interface PersonForAssignment {
  id: string
  gender: 'male' | 'female' | 'unknown'
}

/**
 * Return registration id -> team id. Teams are filled round-robin after a
 * shuffle; male/female scopes only receive that gender, mixed teams receive
 * everyone, and unknown-gender rows only go to mixed teams.
 */
export function assignTeams(
  registrations: readonly PersonForAssignment[],
  teams: readonly TeamForAssignment[],
): Map<string, string> {
  const result = new Map<string, string>()
  const mixed = teams.filter((team) => team.gender_scope === 'mixed')
  const male = teams.filter((team) => team.gender_scope === 'male')
  const female = teams.filter((team) => team.gender_scope === 'female')
  const pools = new Map<string, PersonForAssignment[]>()
  for (const row of shuffled(registrations)) {
    const bucket =
      row.gender === 'male'
        ? male.length > 0
          ? 'male'
          : 'mixed'
        : row.gender === 'female'
          ? female.length > 0
            ? 'female'
            : 'mixed'
          : 'mixed'
    const list = pools.get(bucket) ?? []
    list.push(row)
    pools.set(bucket, list)
  }
  for (const [bucket, rows] of pools) {
    const available = bucket === 'male' ? male : bucket === 'female' ? female : mixed
    if (available.length === 0) continue
    rows.forEach((row, index) => {
      result.set(row.id, available[index % available.length]!.id)
    })
  }
  return result
}

export interface ImmediateTeamRow {
  id: string
  name: string | null
  color_name: string | null
  gender_scope: 'mixed' | 'male' | 'female'
  sort: number | null
}

/** Team display for tickets and emails, e.g. "Jasper – Red". */
export function teamDisplayName(
  row: Pick<ImmediateTeamRow, 'name' | 'color_name'>,
): string {
  const name = String(row.name ?? '').trim()
  if (!name) return ''
  const colour = String(row.color_name ?? '').trim()
  return colour ? `${name} – ${colour}` : name
}

/**
 * Teams one registration may join. Male sees male/mixed, female sees
 * female/mixed, unknown prefers mixed but falls back to every team — public
 * forms collect no gender, so unknown must still land somewhere.
 */
export function eligibleTeams(
  teams: readonly ImmediateTeamRow[],
  gender: string | null | undefined,
): ImmediateTeamRow[] {
  const g = String(gender ?? '')
    .trim()
    .toLowerCase()
  if (g === 'male') {
    const pool = teams.filter(
      (t) => t.gender_scope === 'male' || t.gender_scope === 'mixed',
    )
    return pool.length > 0 ? pool : [...teams]
  }
  if (g === 'female') {
    const pool = teams.filter(
      (t) => t.gender_scope === 'female' || t.gender_scope === 'mixed',
    )
    return pool.length > 0 ? pool : [...teams]
  }
  const mixed = teams.filter((t) => t.gender_scope === 'mixed')
  return mixed.length > 0 ? mixed : [...teams]
}

/**
 * Pure picker for immediate assignment: smallest eligible team wins, random
 * among ties so a signup burst spreads. Null when there are no teams.
 */
export function pickImmediateTeam(
  teams: readonly ImmediateTeamRow[],
  counts: ReadonlyMap<string, number>,
  gender: string | null | undefined,
  random: () => number = Math.random,
): ImmediateTeamRow | null {
  const pool = eligibleTeams(teams, gender)
  if (pool.length === 0) return null
  let min = Number.POSITIVE_INFINITY
  for (const team of pool) {
    const count = counts.get(team.id) ?? 0
    if (count < min) min = count
  }
  const tied = pool.filter((team) => (counts.get(team.id) ?? 0) === min)
  if (tied.length === 0) return null
  if (tied.length === 1) return tied[0]!
  const pick = Math.floor(random() * tied.length)
  return tied[Math.min(pick, tied.length - 1)]!
}
