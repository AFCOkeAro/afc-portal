<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const { user } = useAuth()
const isAreaAdmin = computed(() =>
  ['super_admin', 'area_admin'].includes(String(user.value?.staffRole ?? '')),
)

interface HardeningCheck {
  key: string
  ok: boolean | null
  detail: string | null
  recorded_at: string | null
}

interface HardeningStatus {
  checks: HardeningCheck[]
  queue_depth: number | null
  tick_slo_ratio: number | null
  rates: Array<{ channel: string; unit_cost: number | null; currency: string }> | null
  can_publish_rates: boolean
  pending_migration_0015: boolean
}

const { data, pending, error, refresh } = await useAsyncData('hardening-status', () =>
  api.get<HardeningStatus>('/api/hardening/status'),
)

const canPause = computed(() => permissions.can(COLLECTIONS.communications, 'create'))
const canPauseAll = computed(
  () => data.value?.can_publish_rates === true && canPause.value,
)
const pausing = ref(false)
const pauseError = ref<string | null>(null)
const pauseResult = ref<{
  paused: number
  paused_ids: string[]
  channels_disabled: string[]
  pause_drill_check_id: string | null
  announcement: { title: string; body: string }
} | null>(null)
const reason = ref('suspected wrong template — pause-all single action (AFC-525)')

/** Telegram pastor report status (Dec 2026): configured by env on the
 *  server (NUXT_TELEGRAM_*), never entered here — this card only reports
 *  readiness and can send a test message to every destination. */
interface TelegramStatus {
  configured: boolean
  tokenSet: boolean
  pastorCount: number
  profileCount?: number
  hasOpsChat: boolean
  destinationCount: number
  destinationHint: string | null
}
const { data: telegramStatus, refresh: refreshTelegram } = await useAsyncData(
  'hardening-telegram-status',
  () =>
    isAreaAdmin.value
      ? api
          .get<{ data: TelegramStatus }>('/api/admin/telegram-status')
          .then((res) => res.data)
      : Promise.resolve(null as TelegramStatus | null),
)
const telegramSending = ref(false)
const telegramTestResult = ref<string | null>(null)
const telegramTestError = ref<string | null>(null)
const telegramTestFailures = ref<
  Array<{ label?: string; chatHint?: string; error?: string }>
>([])
interface TelegramChat {
  chatId: string
  label: string
  username: string | null
  type: string
}
const telegramChats = ref<TelegramChat[]>([])
const telegramChatsLoading = ref(false)
const telegramChatsError = ref<string | null>(null)
const telegramCopied = ref<string | null>(null)
async function loadTelegramChats(): Promise<void> {
  telegramChatsLoading.value = true
  telegramChatsError.value = null
  try {
    const res = await api.get<{ data: TelegramChat[] }>('/api/admin/telegram-updates')
    telegramChats.value = res.data ?? []
  } catch (err) {
    telegramChatsError.value =
      err instanceof Error ? err.message : 'Could not load bot chats'
  } finally {
    telegramChatsLoading.value = false
  }
}
async function copyTelegramChat(chatId: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(chatId)
    telegramCopied.value = chatId
    setTimeout(() => {
      telegramCopied.value = null
    }, 2000)
  } catch {
    // leave visible for manual copy
  }
}
const telegramFailureText = computed(() =>
  telegramTestFailures.value
    .map(
      (f: { label?: string; chatHint?: string; error?: string }) =>
        `${f.label ?? 'Recipient'} (${f.chatHint ?? 'chat'}) — ${f.error ?? 'failed'}`,
    )
    .join(' · '),
)
async function sendTelegramTest(): Promise<void> {
  telegramSending.value = true
  telegramTestResult.value = null
  telegramTestError.value = null
  telegramTestFailures.value = []
  try {
    const res = await api.post<{
      data: {
        sent: number
        failed: number
        failures?: Array<{ label?: string; chatHint?: string; error?: string }>
      }
    }>('/api/admin/telegram-test')
    telegramTestFailures.value = res.data.failures ?? []
    telegramTestResult.value =
      `Test sent to ${res.data.sent} chat(s)` +
      (res.data.failed > 0 ? `, ${res.data.failed} failed` : '') +
      '.'
    await refreshTelegram()
  } catch (err) {
    telegramTestError.value =
      err instanceof Error ? err.message : 'Could not send the Telegram test.'
  } finally {
    telegramSending.value = false
  }
}
const disableChannels = ref(false)

async function pauseAll(): Promise<void> {
  pausing.value = true
  pauseError.value = null
  pauseResult.value = null
  try {
    pauseResult.value = await api.post('/api/hardening/pause-all', {
      reason: reason.value,
      disable_channels: disableChannels.value,
    })
    await refresh()
  } catch (err) {
    pauseError.value = err instanceof Error ? err.message : 'Pause-all failed'
  } finally {
    pausing.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Hardening status"
      description="Queue depth, tick SLO, monitor checks and the single-action pause-all kill switch (rows held, never deleted)."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          @click="refresh()"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="admin" active="/hardening/status" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load hardening status"
      :description="error.message"
    />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <div v-else-if="data" class="grid gap-4">
      <UAlert
        v-if="data.pending_migration_0015"
        color="warning"
        variant="subtle"
        title="Monitor store pending"
        description="Migration 0015 has not applied here yet; checks report null instead of failing."
      />

      <div class="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Queue depth"
          :value="data.queue_depth === null ? 'unknown' : String(data.queue_depth)"
          hint="Due-but-unprocessed enrollments"
        />
        <StatCard
          label="Tick SLO share"
          :value="
            data.tick_slo_ratio === null
              ? 'unknown'
              : `${Math.round(data.tick_slo_ratio * 100)}%`
          "
          hint="Due steps beginning within 5 min"
        />
        <StatCard
          label="Checks reporting"
          :value="`${data.checks.filter((c: HardeningCheck) => c.ok !== null).length}/${data.checks.length}`"
          hint="Latest outcome per check key"
        />
      </div>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Monitor checks</h2>
        </template>
        <div class="overflow-x-auto">
          <table
            v-table-standard
            class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
          >
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-3 py-2 font-medium">Check</th>
                <th class="px-3 py-2 font-medium">Outcome</th>
                <th class="px-3 py-2 font-medium">Detail</th>
                <th class="px-3 py-2 font-medium">Recorded</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="check in data.checks" :key="check.key">
                <td class="px-3 py-2 font-medium">{{ check.key }}</td>
                <td class="px-3 py-2">
                  <UBadge
                    :color="
                      check.ok === null ? 'neutral' : check.ok ? 'success' : 'error'
                    "
                    variant="subtle"
                  >
                    {{ check.ok === null ? 'pending' : check.ok ? 'ok' : 'red' }}
                  </UBadge>
                </td>
                <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                  {{ check.detail ?? '—' }}
                </td>
                <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                  {{ check.recorded_at ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Channel rate card</h2>
        </template>
        <p v-if="!data.rates || data.rates.length === 0" class="text-sm text-gray-500">
          No channel rates published yet. A missing rate is reported as unset, never as
          zero.
        </p>
        <div v-else class="overflow-x-auto">
          <table
            v-table-standard
            class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
          >
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-3 py-2 font-medium">Channel</th>
                <th class="px-3 py-2 font-medium">Unit cost</th>
                <th class="px-3 py-2 font-medium">Currency</th>
                <th class="px-3 py-2 font-medium">Effective from</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="rate in data.rates" :key="rate.channel">
                <td class="px-3 py-2 font-medium capitalize">{{ rate.channel }}</td>
                <td class="px-3 py-2 tabular-nums">
                  {{ rate.unit_cost === null ? 'unset' : rate.unit_cost }}
                </td>
                <td class="px-3 py-2">{{ rate.currency }}</td>
                <td class="px-3 py-2">{{ rate.effective_from || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <PermissionGate :collection="COLLECTIONS.communications" action="create">
        <UCard v-if="canPauseAll">
          <template #header>
            <h2 class="font-semibold">Pause-all (single action)</h2>
          </template>
          <p class="text-sm text-gray-600 dark:text-gray-300">
            Pauses every active campaign and, when asked, disables the channel. Held rows
            are kept and resume from <code>next_step_at</code> — nothing is deleted. Logs
            <code>pause_drill</code> and returns the staff-channel announcement.
          </p>
          <div class="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
            <UInput v-model="reason" aria-label="Pause reason" class="w-full" />
            <UFormField label="Also disable channel">
              <USwitch v-model="disableChannels" />
            </UFormField>
          </div>
          <UButton
            class="mt-3"
            color="error"
            icon="i-lucide-octagon-pause"
            label="Pause all now"
            :loading="pausing"
            @click="pauseAll()"
          />
          <UAlert
            v-if="pauseError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Pause-all failed"
            :description="pauseError"
          />
          <UAlert
            v-if="pauseResult"
            class="mt-3"
            color="success"
            variant="subtle"
            :title="`Paused ${pauseResult.paused} campaign(s)`"
            :description="`${pauseResult.announcement.title}: ${pauseResult.announcement.body} · check ${pauseResult.pause_drill_check_id}`"
          />
        </UCard>
      </PermissionGate>

      <UCard v-if="isAreaAdmin" class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-base font-semibold" tabindex="-1">Telegram pastor report</h2>
            <UBadge
              :color="telegramStatus?.configured ? 'success' : 'warning'"
              variant="subtle"
            >
              {{ telegramStatus?.configured ? 'Configured' : 'Not configured' }}
            </UBadge>
          </div>
        </template>
        <p class="text-sm text-gray-600 dark:text-gray-300">
          Daily 06:00 report to each pastor's personal Telegram chat (Sunday: the
          next-7-days celebrations edition). The bot token and chat ids live in the server
          environment only — never type them into this page.
        </p>
        <div v-if="telegramStatus" class="mt-3 grid gap-2 text-sm sm:grid-cols-4">
          <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
            <p class="font-bold">{{ telegramStatus.tokenSet ? 'Set' : 'Missing' }}</p>
            <p class="text-xs text-gray-500">Bot token (NUXT_TELEGRAM_BOT_TOKEN)</p>
          </div>
          <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
            <p class="font-bold tabular-nums">{{ telegramStatus.profileCount ?? 0 }}</p>
            <p class="text-xs text-gray-500">Profile chat ids (scoped report)</p>
          </div>
          <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
            <p class="font-bold tabular-nums">{{ telegramStatus.pastorCount }}</p>
            <p class="text-xs text-gray-500">Env chat ids (legacy, all branches)</p>
          </div>
          <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
            <p class="font-bold">{{ telegramStatus.hasOpsChat ? 'Yes' : 'No' }}</p>
            <p class="text-xs text-gray-500">Ops/reporting chat also receives it</p>
          </div>
        </div>
        <p v-else-if="pending" class="mt-3 text-sm text-gray-500">Checking…</p>
        <ol
          class="mt-3 list-decimal space-y-1 pl-5 text-sm text-gray-600 dark:text-gray-300"
        >
          <li>
            In Telegram, message <strong>@BotFather</strong> → <code>/newbot</code> → copy
            the token; set it as <code>NUXT_TELEGRAM_BOT_TOKEN</code> in
            <code>/etc/afc-telegram.env</code> on the server.
          </li>
          <li>
            The pastor opens the bot and sends <code>/start</code>, then reads their
            numeric chat id from
            <code>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code>.
          </li>
          <li>
            Open the person's profile in People → paste the
            <strong>Telegram chat id</strong>
            and save it. Reports then go only to their branch, zone or area based on their
            leadership placement (or home branch).
          </li>
        </ol>
        <UAlert
          v-if="telegramTestError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Telegram test failed"
          :description="telegramTestError"
        />
        <UAlert
          v-if="telegramTestResult"
          class="mt-3"
          :color="telegramTestFailures.length > 0 ? 'warning' : 'success'"
          variant="subtle"
          :description="telegramTestResult"
        />
        <UAlert
          v-if="telegramTestFailures.length > 0"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Telegram delivery failures"
          :description="telegramFailureText"
        />
        <div class="mt-3 flex gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-send"
            label="Send test message"
            :loading="telegramSending"
            :disabled="!telegramStatus?.configured"
            @click="sendTelegramTest"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-search"
            label="Find recent bot chats"
            :loading="telegramChatsLoading"
            @click="loadTelegramChats()"
          />
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-refresh-cw"
            label="Refresh status"
            @click="refreshTelegram()"
          />
        </div>
        <UAlert
          v-if="telegramChatsError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not load Telegram chats"
          :description="telegramChatsError"
        />
        <div v-if="telegramChats.length > 0" class="mt-3 space-y-2">
          <p class="text-xs font-medium uppercase tracking-wide text-gray-500">
            Recent chats — copy an ID into the person's profile
          </p>
          <ul class="space-y-1">
            <li
              v-for="chat in telegramChats"
              :key="chat.chatId"
              class="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-gray-900"
            >
              <span class="font-medium">{{ chat.label }}</span>
              <span v-if="chat.username" class="text-xs text-gray-500"
                >@{{ chat.username }}</span
              >
              <code class="ml-auto text-xs">{{ chat.chatId }}</code>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :label="telegramCopied === chat.chatId ? 'Copied!' : 'Copy ID'"
                @click="copyTelegramChat(chat.chatId)"
              />
            </li>
          </ul>
        </div>
      </UCard>
    </div>
  </div>
</template>
