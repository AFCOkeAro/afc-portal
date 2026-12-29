import type { H3Event } from 'h3'
import {
  ACCESS_SECTIONS,
  readableCollections,
  sectionsForCollection,
  sortGrants,
  userStaffRoles,
  writableCollections,
  type Grant,
} from '@afc/shared'
import { grantsForRole } from '@afc/shared/role-matrix'
import { buildModules } from './admin-catalog'
import {
  applyOverrides,
  canonicalPortalRoles,
  customGrantsForRole,
  isBuiltInRole,
  overridesForRole,
  type RoleOverride,
} from './custom-grants'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'
import { sectionAllowedForRoles } from './section-access'
import { sendTelegramText, telegramConfigFromRuntime } from './telegram'

export interface LinkedTelegramAccount {
  chat_id: string
  source: 'person' | 'user' | 'both'
  person_id: string | null
  person_name: string | null
  user_id: string | null
  user_name: string | null
  email: string | null
  status: string | null
  roles: string[]
  role_label: string
  modules: string[]
  readable: string[]
  writable: string[]
  permissions: string[]
  sections: Record<string, boolean>
  chat_label: string | null
  chat_username: string | null
  telegram_updated_at: string | null
}

interface PersonLinkRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  email?: string | null
  status?: string | null
  telegram_chat_id?: string | null
  updated_at?: string | null
}

interface UserLinkRow {
  id: string
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  staff_role?: string | null
  staff_roles?: string[] | null
  telegram_chat_id?: string | null
  person?: string | null
  member_person?: string | null
  status?: string | null
}

interface BotChatRow {
  chat_id: string
  label?: string | null
  username?: string | null
  updated_at?: string | null
}

function personName(row: PersonLinkRow): string {
  return (
    String(row.preferred_name ?? '').trim() ||
    [row.first_name, row.last_name].filter(Boolean).join(' ').trim() ||
    'Unnamed person'
  )
}

function userName(row: UserLinkRow): string {
  return (
    [row.first_name, row.last_name].filter(Boolean).join(' ').trim() ||
    String(row.email ?? '').trim() ||
    'Staff user'
  )
}

async function serverTokenFor(event: H3Event, token?: string): Promise<string> {
  if (token) return token
  const configured = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (configured) return configured
  return directusAdminToken(event)
}

/**
 * Effective portal access for a linked user's staff roles. Mirrors
 * /api/me/permissions (built-in matrix + custom Directus roles + overrides +
 * section gates) without needing a session for that person.
 */
export async function effectiveAccessForRoles(
  event: H3Event,
  rolesInput: readonly string[],
): Promise<{
  roles: string[]
  modules: string[]
  readable: string[]
  writable: string[]
  permissions: string[]
  sections: Record<string, boolean>
}> {
  const roles = canonicalPortalRoles(rolesInput.map(String)).filter(
    (role) => role !== 'none',
  )
  const merged = new Map<string, Grant>()
  const allOverrides: RoleOverride[] = []
  const customGrantsAll: Grant[] = []
  for (const role of roles) {
    const overrides = await overridesForRole(event, role).catch(() => [])
    allOverrides.push(...overrides)
    let roleGrants: Grant[]
    if (isBuiltInRole(role)) {
      roleGrants = applyOverrides(grantsForRole(role as never), overrides)
    } else {
      const custom = await customGrantsForRole(event, role).catch(() => [] as Grant[])
      customGrantsAll.push(...custom)
      roleGrants = applyOverrides(custom, overrides)
    }
    for (const grant of roleGrants) {
      merged.set(`${grant.collection}:${grant.action}`, grant)
    }
  }
  const sections: Record<string, boolean> = {}
  for (const section of ACCESS_SECTIONS) {
    sections[section.key] = sectionAllowedForRoles(section.key, roles, allOverrides, {
      customGrants: customGrantsAll,
    })
  }
  const grants = sortGrants([...merged.values()]).filter((grant) =>
    sectionsForCollection(grant.collection).every((key) => sections[key] !== false),
  )
  const modules = buildModules()
    .filter((module) =>
      grants.some(
        (grant) =>
          grant.action === 'read' && module.collections.includes(grant.collection),
      ),
    )
    .map((module) => module.label)
  return {
    roles: roles.length > 0 ? roles : ['none'],
    modules,
    readable: readableCollections(grants),
    writable: writableCollections(grants),
    permissions: grants.map((grant) => `${grant.collection}:${grant.action}`),
    sections,
  }
}

/** Every person/user with a linked Telegram chat, with effective access. */
export async function loadLinkedTelegramAccounts(
  event: H3Event,
  accessToken?: string,
): Promise<LinkedTelegramAccount[]> {
  const token = await serverTokenFor(event, accessToken)
  const [peopleRes, usersRes, chatsRes] = await Promise.all([
    directusFetch<{ data: PersonLinkRow[] }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { telegram_chat_id: { _nnull: true } },
        fields:
          'id,first_name,last_name,preferred_name,email,status,telegram_chat_id,updated_at',
        limit: -1,
      },
    }).catch(() => ({ data: [] as PersonLinkRow[] })),
    directusFetch<{ data: UserLinkRow[] }>(event, '/users', {
      accessToken: token,
      query: {
        fields:
          'id,email,first_name,last_name,staff_role,staff_roles,telegram_chat_id,person,member_person,status',
        limit: -1,
      },
    }).catch(() => ({ data: [] as UserLinkRow[] })),
    directusFetch<{ data: BotChatRow[] }>(event, '/items/telegram_bot_chats', {
      accessToken: token,
      query: { fields: 'chat_id,label,username,updated_at', limit: -1 },
    }).catch(() => ({ data: [] as BotChatRow[] })),
  ])
  const userByPerson = new Map<string, UserLinkRow>()
  for (const user of usersRes.data ?? []) {
    for (const personId of [user.person, user.member_person]) {
      if (personId && !userByPerson.has(String(personId))) {
        userByPerson.set(String(personId), user)
      }
    }
  }
  const chatMeta = new Map((chatsRes.data ?? []).map((row) => [String(row.chat_id), row]))
  type Draft = {
    chatId: string
    person?: PersonLinkRow
    user?: UserLinkRow
  }
  const drafts = new Map<string, Draft>()
  for (const person of peopleRes.data ?? []) {
    const chatId = String(person.telegram_chat_id ?? '').trim()
    if (!/^-?\d{6,20}$/.test(chatId)) continue
    drafts.set(chatId, {
      chatId,
      person,
      user: userByPerson.get(String(person.id)),
    })
  }
  for (const user of usersRes.data ?? []) {
    const chatId = String(user.telegram_chat_id ?? '').trim()
    if (!/^-?\d{6,20}$/.test(chatId)) continue
    const existing = drafts.get(chatId)
    if (existing) {
      drafts.set(chatId, {
        ...existing,
        user: existing.user ?? user,
      })
    } else {
      drafts.set(chatId, { chatId, user })
    }
  }
  const accounts: LinkedTelegramAccount[] = []
  for (const draft of drafts.values()) {
    const user = draft.user
    const roles = user
      ? canonicalPortalRoles(
          userStaffRoles({
            staffRole: user.staff_role ?? 'none',
            staffRoles: user.staff_roles ?? undefined,
          }).map(String),
        ).map(String)
      : ['none']
    const access = await effectiveAccessForRoles(event, roles)
    const meta = chatMeta.get(draft.chatId)
    const source: LinkedTelegramAccount['source'] =
      draft.person && user ? 'both' : draft.person ? 'person' : 'user'
    accounts.push({
      chat_id: draft.chatId,
      source,
      person_id: draft.person ? String(draft.person.id) : null,
      person_name: draft.person ? personName(draft.person) : null,
      user_id: user ? String(user.id) : null,
      user_name: user ? userName(user) : null,
      email:
        String(draft.person?.email ?? '').trim() ||
        String(user?.email ?? '').trim() ||
        null,
      status:
        String(draft.person?.status ?? '').trim() ||
        String(user?.status ?? '').trim() ||
        null,
      roles: access.roles,
      role_label: access.roles.join(', '),
      modules: access.modules,
      readable: access.readable,
      writable: access.writable,
      permissions: access.permissions,
      sections: access.sections,
      chat_label: meta?.label ?? null,
      chat_username: meta?.username ?? null,
      telegram_updated_at: meta?.updated_at ?? null,
    })
  }
  return accounts.sort((a, b) =>
    (a.person_name ?? a.user_name ?? a.chat_id).localeCompare(
      b.person_name ?? b.user_name ?? b.chat_id,
    ),
  )
}

async function superAdminChatIds(event: H3Event, token: string): Promise<string[]> {
  const users = await directusFetch<{ data: UserLinkRow[] }>(event, '/users', {
    accessToken: token,
    query: {
      fields:
        'id,email,first_name,last_name,staff_role,staff_roles,telegram_chat_id,person,member_person,status',
      limit: -1,
    },
  }).catch(() => ({ data: [] as UserLinkRow[] }))
  const supers = (users.data ?? []).filter((user) => {
    if (user.status && !['active', 'published'].includes(String(user.status)))
      return false
    return userStaffRoles({
      staffRole: user.staff_role ?? 'none',
      staffRoles: user.staff_roles ?? undefined,
    }).includes('super_admin')
  })
  const personIds = [
    ...new Set(
      supers
        .flatMap((user) => [user.person, user.member_person])
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  ]
  const personChat = new Map<string, string>()
  if (personIds.length > 0) {
    const people = await directusFetch<{
      data: Array<{ id: string; telegram_chat_id?: string | null }>
    }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { id: { _in: personIds } },
        fields: 'id,telegram_chat_id',
        limit: personIds.length,
      },
    }).catch(() => ({
      data: [] as Array<{ id: string; telegram_chat_id?: string | null }>,
    }))
    for (const row of people.data ?? []) {
      const chatId = String(row.telegram_chat_id ?? '').trim()
      if (chatId) personChat.set(String(row.id), chatId)
    }
  }
  const ids = new Set<string>()
  for (const user of supers) {
    const direct = String(user.telegram_chat_id ?? '').trim()
    if (/^-?\d{6,20}$/.test(direct)) ids.add(direct)
    for (const personId of [user.person, user.member_person]) {
      const chatId = personId ? personChat.get(String(personId)) : undefined
      if (chatId && /^-?\d{6,20}$/.test(chatId)) ids.add(chatId)
    }
  }
  return [...ids]
}

/**
 * Notify every super-admin Telegram chat when someone links a Telegram chat.
 * Includes the linked account's staff roles and effective modules/read/write
 * permissions. Best-effort: a notification failure never breaks linking.
 */
export async function notifySuperAdminsTelegramLink(
  event: H3Event,
  input: {
    chatId: string
    source: 'person' | 'user'
    personId?: string | null
    userId?: string | null
  },
): Promise<number> {
  try {
    const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
    if (!cfg.token) return 0
    const token = await serverTokenFor(event)
    const accounts = await loadLinkedTelegramAccounts(event, token)
    const account =
      accounts.find((row) => row.chat_id === input.chatId) ??
      accounts.find(
        (row) =>
          (input.personId && row.person_id === String(input.personId)) ||
          (input.userId && row.user_id === String(input.userId)),
      )
    if (!account) return 0
    const chatIds = (await superAdminChatIds(event, token)).filter(
      (chatId) => chatId !== input.chatId,
    )
    if (chatIds.length === 0) return 0
    const lines = [
      '🔐 Telegram link update',
      '',
      [
        `${account.person_name ?? account.user_name ?? 'A user'} linked a Telegram chat.`,
        account.email ? `Email: ${account.email}` : null,
        account.user_name ? `Portal user: ${account.user_name}` : null,
        `Chat ID: ${account.chat_id}`,
      ]
        .filter((line): line is string => line !== null)
        .join('\n'),
      '',
      [
        `Roles: ${account.roles.length > 0 ? account.roles.join(', ') : 'none'}`,
        `Modules: ${account.modules.length > 0 ? account.modules.join(', ') : 'none'}`,
        `Permissions: ${account.permissions.length} grant(s)`,
      ].join('\n'),
      '',
      `Read access: ${account.readable.length > 0 ? account.readable.join(', ') : 'none'}`,
      '',
      `Write access: ${account.writable.length > 0 ? account.writable.join(', ') : 'none'}`,
    ]
    const text = lines.join('\n')
    let sent = 0
    for (const chatId of chatIds) {
      const results = await sendTelegramText(
        { token: cfg.token, pastorChatIds: [chatId], chatId: '' },
        text,
      ).catch(() => [])
      if (results.some((result) => result.ok)) sent += 1
    }
    return sent
  } catch {
    return 0
  }
}
