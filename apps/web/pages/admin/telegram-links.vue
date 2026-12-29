<script setup lang="ts">
import type { LinkedTelegramAccount } from '~/server/utils/telegram-linked'

/**
 * Telegram-linked accounts (super admin only). Shows every person/user chat
 * linked to the church bot, their staff roles, modules and effective portal
 * permissions. The API enforces super-admin access; non-super admins get a
 * fail-closed error rather than this roster.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const {
  data: response,
  pending,
  error,
  refresh,
} = await useAsyncData('admin-telegram-linked', () =>
  api.get<{
    data: LinkedTelegramAccount[]
    meta: { total: number; generated_at: string }
  }>('/api/admin/telegram-linked'),
)
const accounts = computed<LinkedTelegramAccount[]>(() => response.value?.data ?? [])
const generatedAt = computed(() => {
  const iso = response.value?.meta?.generated_at
  return iso ? new Date(iso).toLocaleString() : null
})
function displayName(account: LinkedTelegramAccount): string {
  const portal = account.person_name ?? account.user_name ?? 'Telegram chat'
  return account.chat_label ? `${portal} (${account.chat_label})` : portal
}
</script>

<template>
  <div>
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <UButton
        to="/admin/roles"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="Roles & permissions"
      />
      <UButton
        class="ml-auto"
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-refresh-cw"
        label="Refresh"
        @click="refresh()"
      />
    </div>

    <PageHeader
      title="Telegram-linked accounts"
      description="People and staff accounts linked to the church Telegram bot, with their roles, modules and effective permissions. Super-admin only."
    />

    <UAlert
      v-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      title="Could not load Telegram links"
      :description="error.message"
    />

    <div v-else-if="pending" class="mt-8 flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else>
      <div class="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-500">
        <span class="font-semibold text-gray-900 dark:text-white">
          {{ accounts.length }} linked
        </span>
        <span v-if="generatedAt">· generated {{ generatedAt }}</span>
      </div>

      <EmptyState
        v-if="accounts.length === 0"
        class="mt-6"
        title="No Telegram accounts linked yet"
        description="When someone links their chat with the bot (or a chat id is saved on their profile), they appear here with their roles and permissions."
      />

      <div v-else class="mt-4 space-y-3">
        <UCard v-for="account in accounts" :key="account.chat_id">
          <template #header>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <h2 class="text-base font-semibold">{{ displayName(account) }}</h2>
                <p class="text-xs text-gray-500">
                  {{ account.email || 'No email' }}
                  <span v-if="account.user_name"> · login {{ account.user_name }}</span>
                  <span v-if="account.chat_username">
                    · @{{ account.chat_username }}</span
                  >
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ account.source }}
                </UBadge>
                <UBadge
                  v-if="account.status"
                  :color="account.status === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                  size="xs"
                >
                  {{ account.status }}
                </UBadge>
              </div>
            </div>
          </template>

          <dl class="grid gap-3 text-sm md:grid-cols-2">
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Chat ID</dt>
              <dd class="mt-0.5 font-mono text-xs">{{ account.chat_id }}</dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">
                Linked / last bot activity
              </dt>
              <dd class="mt-0.5 text-xs">
                {{
                  account.telegram_updated_at
                    ? new Date(account.telegram_updated_at).toLocaleString()
                    : '—'
                }}
              </dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Roles</dt>
              <dd class="mt-1 flex flex-wrap gap-1">
                <UBadge
                  v-for="role in account.roles"
                  :key="role"
                  color="primary"
                  variant="subtle"
                  size="xs"
                >
                  {{ role }}
                </UBadge>
              </dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Modules</dt>
              <dd class="mt-1 flex flex-wrap gap-1">
                <UBadge
                  v-for="module in account.modules"
                  :key="module"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >
                  {{ module }}
                </UBadge>
                <span v-if="account.modules.length === 0" class="text-xs text-gray-500">
                  No modules
                </span>
              </dd>
            </div>
            <div class="md:col-span-2">
              <dt class="text-xs uppercase tracking-wide text-gray-500">
                Effective permissions ({{ account.permissions.length }})
              </dt>
              <dd class="mt-1 flex flex-wrap gap-1">
                <UBadge
                  v-for="permission in account.permissions"
                  :key="permission"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                  class="font-mono"
                >
                  {{ permission }}
                </UBadge>
                <span
                  v-if="account.permissions.length === 0"
                  class="text-xs text-gray-500"
                >
                  No portal permissions (member / no access)
                </span>
              </dd>
            </div>
          </dl>
        </UCard>
      </div>
    </template>
  </div>
</template>
