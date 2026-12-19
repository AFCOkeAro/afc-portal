import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import type { TelegramConfig } from './telegram'
import { parseChatIds } from './telegram'

export interface TelegramReportRecipient {
  chatId: string
  name: string
  scopeLabel: string
  branchIds: string[] | null
  source: 'profile' | 'env'
  personId: string | null
}

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  telegram_chat_id: string | null
  branch: string | null
}

interface BranchRow {
  id: string
  name: string
  zone: string | null
  area: string | null
  pastor: string | null
}

interface ZoneRow {
  id: string
  name: string
  leader: string | null
  area: string | null
}

interface AreaRow {
  id: string
  name: string
  overseer: string | null
}

interface OfficerRow {
  person: string
  role: string | null
  scope_level: string
  area: string | null
  zone: string | null
  branch: string | null
  status: string | null
}

function personDisplay(row: PersonRow): string {
  return [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || 'Pastor'
}

/**
 * Resolve every Telegram recipient and the branch scope their profile covers.
 *
 * Priority: area youth officer / area overseer → zone youth officer / zone
 * leader → branch youth officer / branch pastor → the person's home branch.
 * A profile chat id is scoped to that branch / zone / area; env chat ids keep
 * the legacy church-wide report. Duplicate chat ids keep the profile scope.
 */
export async function loadTelegramRecipients(
  event: H3Event,
  token: string,
  config: TelegramConfig,
): Promise<TelegramReportRecipient[]> {
  const recipients: TelegramReportRecipient[] = []
  if (token) {
    const [people, branches, zones, areas, officers] = await Promise.all([
      directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: {
            _and: [{ status: { _eq: 'active' } }, { telegram_chat_id: { _nnull: true } }],
          },
          fields: 'id,first_name,last_name,telegram_chat_id,branch',
          limit: -1,
        },
      }).catch(() => ({ data: [] as PersonRow[] })),
      directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
        accessToken: token,
        query: { fields: 'id,name,zone,area,pastor', limit: -1 },
      }).catch(() => ({ data: [] as BranchRow[] })),
      directusFetch<{ data: ZoneRow[] }>(event, '/items/zones', {
        accessToken: token,
        query: { fields: 'id,name,leader,area', limit: -1 },
      }).catch(() => ({ data: [] as ZoneRow[] })),
      directusFetch<{ data: AreaRow[] }>(event, '/items/areas', {
        accessToken: token,
        query: { fields: 'id,name,overseer', limit: -1 },
      }).catch(() => ({ data: [] as AreaRow[] })),
      directusFetch<{ data: OfficerRow[] }>(event, '/items/youth_officers', {
        accessToken: token,
        query: {
          filter: { status: { _eq: 'active' } },
          fields: 'person,role,scope_level,area,zone,branch,status',
          limit: -1,
        },
      }).catch(() => ({ data: [] as OfficerRow[] })),
    ])
    const branchesById = new Map(branches.data.map((b) => [String(b.id), b]))
    const branchIdsForArea = (areaId: string) =>
      branches.data.filter((b) => b.area === areaId).map((b) => String(b.id))
    const branchIdsForZone = (zoneId: string) =>
      branches.data.filter((b) => b.zone === zoneId).map((b) => String(b.id))
    const used = new Set<string>()
    for (const person of people.data) {
      const chatId = String(person.telegram_chat_id ?? '').trim()
      if (!/^-?\d{6,20}$/.test(chatId) || used.has(chatId)) continue
      const personId = String(person.id)
      const name = personDisplay(person)
      const personOfficers = officers.data.filter((row) => row.person === personId)
      const areaOfficer = personOfficers.find(
        (row) => row.scope_level === 'area' && row.area,
      )
      const overseenArea = areas.data.find((row) => row.overseer === personId)
      if (areaOfficer?.area || overseenArea?.id) {
        const areaId = String(areaOfficer?.area ?? overseenArea!.id)
        const areaName = areas.data.find((row) => row.id === areaId)?.name ?? 'Area'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${areaName} (Area)`,
          branchIds: branchIdsForArea(areaId),
          source: 'profile',
          personId,
        })
        used.add(chatId)
        continue
      }
      const zoneOfficer = personOfficers.find(
        (row) => row.scope_level === 'zone' && row.zone,
      )
      const ledZone = zones.data.find((row) => row.leader === personId)
      if (zoneOfficer?.zone || ledZone?.id) {
        const zoneId = String(zoneOfficer?.zone ?? ledZone!.id)
        const zoneName = zones.data.find((row) => row.id === zoneId)?.name ?? 'Zone'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${zoneName} (Zone)`,
          branchIds: branchIdsForZone(zoneId),
          source: 'profile',
          personId,
        })
        used.add(chatId)
        continue
      }
      const branchOfficer = personOfficers.find(
        (row) => row.scope_level === 'branch' && row.branch,
      )
      const pastoredBranch = branches.data.find((row) => row.pastor === personId)
      const branchId = String(
        branchOfficer?.branch ?? pastoredBranch?.id ?? person.branch ?? '',
      )
      if (branchId) {
        const branchName = branchesById.get(branchId)?.name ?? 'Branch'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${branchName} (Branch)`,
          branchIds: [branchId],
          source: 'profile',
          personId,
        })
        used.add(chatId)
      }
    }
  }
  const envIds = [
    ...new Set([
      ...parseChatIds(config.pastorChatIds.join(',')),
      ...parseChatIds(config.chatId),
    ]),
  ]
  for (const chatId of envIds) {
    if (recipients.some((r) => r.chatId === chatId)) continue
    recipients.push({
      chatId,
      name: 'Church-wide',
      scopeLabel: 'All branches',
      branchIds: null,
      source: 'env',
      personId: null,
    })
  }
  return recipients
}
