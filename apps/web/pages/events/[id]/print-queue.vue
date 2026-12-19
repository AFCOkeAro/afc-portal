<script setup lang="ts">
import {
  DEFAULT_BADGE_TEMPLATE,
  normalizeBadgeExtraLines,
  type BadgeExtraLine,
} from '@afc/shared'
import BadgeLayout from '~/components/BadgeLayout.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const id = String(route.params.id ?? '')

interface PrintAgent {
  id: string
  event: string
  label: string
  status: 'active' | 'retired'
  last_seen_at: string | null
  created_at: string | null
  retired_at: string | null
  online: boolean
}
interface PrintJob {
  id: string
  registration: string | null
  ticket_code: string
  participant_name: string
  event_name: string | null
  branch_name?: string | null
  team_name?: string | null
  room_code?: string | null
  category_name?: string | null
  status: 'queued' | 'printing' | 'printed' | 'failed' | 'cancelled'
  is_reprint: boolean
  attempts: number
  last_error: string | null
  source: string
  created_at: string
  claimed_at: string | null
  printed_at: string | null
}

const agents = ref<PrintAgent[]>([])
const jobs = ref<PrintJob[]>([])
const counts = ref({ queued: 0, printing: 0, printed: 0, failed: 0 })
const loading = ref(false)
const error = ref('')
const notice = ref('')
const newLabel = ref('Badge print desk')
const creating = ref(false)
const createdToken = ref('')
const createdLabel = ref('')
const reprintingId = ref('')

interface BadgeTemplate {
  label_width_mm: number
  label_height_mm: number
  qr_x_mm: number
  qr_y_mm: number
  qr_cell: number
  name_x_mm: number
  name_y_mm: number
  name_font: string
  name_font_family: string
  name_bold: boolean
  show_event: boolean
  show_name: boolean
  show_qr: boolean
  show_code: boolean
  show_branch: boolean
  show_team: boolean
  show_category: boolean
  extra_lines: BadgeExtraLine[]
}
const badgeTemplate = reactive<BadgeTemplate>({
  ...DEFAULT_BADGE_TEMPLATE,
  extra_lines: [],
})
const savingTemplate = ref(false)
const fontOptions = [
  { label: 'Small (1)', value: '1' },
  { label: 'Compact (2)', value: '2' },
  { label: 'Normal (3)', value: '3' },
  { label: 'Large (4)', value: '4' },
  { label: 'Extra large (5)', value: '5' },
]
async function loadTemplate(): Promise<void> {
  try {
    const res = await api.get<{ data: Partial<BadgeTemplate> }>(
      `/api/events/${id}/print-template`,
    )
    const data = res.data ?? {}
    Object.assign(badgeTemplate, data)
    badgeTemplate.extra_lines = normalizeBadgeExtraLines(data.extra_lines)
  } catch {
    // Defaults remain if the template store is unavailable.
  }
}
async function saveTemplate(): Promise<void> {
  savingTemplate.value = true
  error.value = ''
  notice.value = ''
  try {
    await api.put(`/api/events/${id}/print-template`, { ...badgeTemplate })
    notice.value = 'Badge layout saved — the print agent and badge page now use it.'
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Could not save the badge layout'
  } finally {
    savingTemplate.value = false
  }
}

async function refresh(): Promise<void> {
  try {
    const [agentsRes, jobsRes] = await Promise.all([
      api.get<{ data: PrintAgent[] }>(`/api/events/${id}/print-agents`),
      api.get<{
        data: PrintJob[]
        meta?: { counts?: typeof counts.value }
      }>(`/api/events/${id}/print-jobs`),
    ])
    agents.value = agentsRes.data ?? []
    jobs.value = jobsRes.data ?? []
    counts.value = jobsRes.meta?.counts ?? counts.value
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Could not load the badge print queue'
  }
}

async function createAgent(): Promise<void> {
  creating.value = true
  error.value = ''
  notice.value = ''
  try {
    const res = await api.post<{
      data: { agent: PrintAgent; token: string }
    }>(`/api/events/${id}/print-agents`, { label: newLabel.value })
    createdToken.value = res.data.token
    createdLabel.value = res.data.agent.label
    notice.value = `Print agent “${res.data.agent.label}” created. Copy the token now — it is shown once.`
    await refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not create print agent'
  } finally {
    creating.value = false
  }
}

async function retireAgent(agent: PrintAgent): Promise<void> {
  if (!confirm(`Retire print agent “${agent.label}”?`)) return
  error.value = ''
  notice.value = ''
  try {
    await api.remove(`/api/events/${id}/print-agents/${agent.id}`)
    notice.value = `Print agent “${agent.label}” retired.`
    await refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not retire print agent'
  }
}

async function reprint(job: PrintJob): Promise<void> {
  reprintingId.value = job.id
  error.value = ''
  notice.value = ''
  try {
    const res = await api.post<{
      data: { status: string }
      meta?: { duplicate?: boolean }
    }>(`/api/events/${id}/print-jobs`, {
      ticket_code: job.ticket_code,
      reprint: true,
    })
    notice.value = res.meta?.duplicate
      ? `Badge for ${job.participant_name} is already queued/printing.`
      : `Reprint queued for ${job.participant_name}.`
    await refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not queue reprint'
  } finally {
    reprintingId.value = ''
  }
}

function copyText(value: string, label: string): void {
  navigator.clipboard
    .writeText(value)
    .then(() => {
      notice.value = `${label} copied.`
    })
    .catch(() => {
      notice.value = `${label}: ${value}`
    })
}

function dryCommand(token: string): string {
  const origin = import.meta.client ? window.location.origin : ''
  return `node scripts/print-agent.mjs --server ${origin} --event ${id} --token ${token} --printer dry --out ./badge-out`
}
function lanCommand(token: string): string {
  const origin = import.meta.client ? window.location.origin : ''
  return `node scripts/print-agent.mjs --server ${origin} --event ${id} --token ${token} --printer lan --host 192.168.1.50 --port 9100`
}
function usbCommand(token: string): string {
  const origin = import.meta.client ? window.location.origin : ''
  return `node scripts/print-agent.mjs --server ${origin} --event ${id} --token ${token} --printer usb --device /dev/usb/lp0`
}

function badgeQrUrl(job: PrintJob): string {
  const params = new URLSearchParams({
    ticket: job.ticket_code,
    name: job.participant_name,
    event: job.event_name ?? '',
    branch: job.branch_name ?? '',
    team: job.team_name ?? '',
    room_code: job.room_code ?? '',
    category: job.category_name ?? '',
  })
  return `/events/${id}/badge?${params.toString()}`
}

function formatTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString()
}
function statusColor(
  status: PrintJob['status'],
): 'neutral' | 'warning' | 'info' | 'success' | 'error' {
  if (status === 'queued') return 'warning'
  if (status === 'printing') return 'info'
  if (status === 'printed') return 'success'
  if (status === 'failed') return 'error'
  return 'neutral'
}

let timer: ReturnType<typeof setInterval> | null = null
onMounted(async () => {
  loading.value = true
  await Promise.all([refresh(), loadTemplate()])
  loading.value = false
  timer = setInterval(() => {
    void refresh()
  }, 3000)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div class="mx-auto max-w-6xl p-4">
    <PageHeader
      title="Badge print queue"
      description="Queue a 60×40mm QR + name badge from check-in; a local print agent prints it automatically — no PC operator needed once the agent is running."
    >
      <template #actions>
        <UButton
          :to="`/events/${id}`"
          color="neutral"
          variant="ghost"
          size="sm"
          label="Event"
        />
        <UButton
          :to="`/events/${id}/kiosk`"
          color="neutral"
          variant="ghost"
          size="sm"
          label="Kiosk"
          target="_blank"
        />
        <UButton
          :to="`/events/${id}/badge-creator`"
          color="neutral"
          variant="ghost"
          size="sm"
          label="Badge designer"
        />
      </template>
    </PageHeader>

    <UAlert
      v-if="error"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Something went wrong"
      :description="error"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />

    <div class="grid gap-4 lg:grid-cols-3">
      <UCard class="lg:col-span-2">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">Print agents</h2>
              <p class="text-xs text-gray-500">
                One active agent per printer/label stock. The agent polls this queue and
                prints automatically.
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-refresh-cw"
              label="Refresh"
              :loading="loading"
              @click="refresh"
            />
          </div>
        </template>
        <div class="flex flex-wrap items-end gap-2">
          <UFormField label="New agent label" class="min-w-52 flex-1">
            <UInput v-model="newLabel" class="w-full" aria-label="New agent label" />
          </UFormField>
          <UButton
            icon="i-lucide-plus"
            label="Create agent"
            :loading="creating"
            @click="createAgent"
          />
        </div>
        <p v-if="agents.length === 0" class="mt-3 text-sm text-gray-500">
          No print agent yet. Create one, then run the agent command on the venue
          laptop/Raspberry Pi.
        </p>
        <div v-else class="mt-3 overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-1.5 font-medium">Label</th>
                <th class="px-2 py-1.5 font-medium">Status</th>
                <th class="px-2 py-1.5 font-medium">Last seen</th>
                <th class="px-2 py-1.5 font-medium" />
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="agent in agents" :key="agent.id">
                <td class="px-2 py-2 font-medium">{{ agent.label }}</td>
                <td class="px-2 py-2">
                  <UBadge
                    :color="
                      agent.status === 'active'
                        ? agent.online
                          ? 'success'
                          : 'warning'
                        : 'neutral'
                    "
                    variant="subtle"
                    size="xs"
                  >
                    {{
                      agent.status === 'retired'
                        ? 'Retired'
                        : agent.online
                          ? 'Active — online'
                          : 'Active — offline'
                    }}
                  </UBadge>
                </td>
                <td class="px-2 py-2 text-xs text-gray-500">
                  {{
                    agent.last_seen_at
                      ? new Date(agent.last_seen_at).toLocaleString()
                      : 'Never'
                  }}
                </td>
                <td class="px-2 py-2 text-right">
                  <UButton
                    v-if="agent.status === 'active'"
                    size="xs"
                    color="error"
                    variant="ghost"
                    label="Retire"
                    @click="retireAgent(agent)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          v-if="createdToken"
          class="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40"
        >
          <p class="font-semibold">
            Token for “{{ createdLabel }}” — shown once, copy it now
          </p>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <code
              class="break-all rounded bg-white px-2 py-1 font-mono text-xs dark:bg-gray-900"
            >
              {{ createdToken }}
            </code>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-copy"
              label="Copy token"
              @click="copyText(createdToken, 'Token')"
            />
          </div>
          <div class="mt-3 space-y-2 text-xs">
            <div>
              <p class="font-semibold">Test dry run (writes .tspl files, no printer):</p>
              <code
                class="mt-1 block break-all rounded bg-white p-2 font-mono dark:bg-gray-900"
              >
                {{ dryCommand(createdToken) }}
              </code>
              <UButton
                class="mt-1"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-copy"
                label="Copy dry-run command"
                @click="copyText(dryCommand(createdToken), 'Dry-run command')"
              />
            </div>
            <div>
              <p class="font-semibold">
                Network printer with LAN port (raw TCP 9100 — use USB below if your 365B
                is USB-only):
              </p>
              <code
                class="mt-1 block break-all rounded bg-white p-2 font-mono dark:bg-gray-900"
              >
                {{ lanCommand(createdToken) }}
              </code>
              <UButton
                class="mt-1"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-copy"
                label="Copy LAN command"
                @click="copyText(lanCommand(createdToken), 'LAN command')"
              />
            </div>
            <div>
              <p class="font-semibold">
                USB-only printer — Linux device path (replace with printer name on
                Windows/macOS):
              </p>
              <code
                class="mt-1 block break-all rounded bg-white p-2 font-mono dark:bg-gray-900"
              >
                {{ usbCommand(createdToken) }}
              </code>
            </div>
            <div
              class="rounded-md border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900"
            >
              <p class="font-semibold">
                Running the agent on a laptop (no Raspberry Pi needed)
              </p>
              <ol class="mt-1 list-decimal space-y-1 pl-4">
                <li>
                  Install <strong>Node.js 18 or newer</strong> from
                  <span class="font-mono">nodejs.org</span> (Windows/macOS/Linux).
                </li>
                <li>
                  Download or clone the portal repository (or copy the
                  <span class="font-mono">scripts/print-agent.mjs</span> file).
                </li>
                <li>
                  Open a terminal in the repository folder and run the command for your
                  printer above. For a LAN printer on Windows/macOS/Linux use the
                  <strong>Network printer</strong> command unchanged.
                </li>
                <li>
                  Keep the laptop awake and on the same Wi-Fi/LAN as the printer while the
                  desk is printing. Use the <strong>dry run</strong> command first to
                  verify jobs arrive and <span class="font-mono">.tspl</span> files are
                  written.
                </li>
              </ol>
              <p class="mt-1">
                Windows USB printing: share the printer and use a raw TCP print queue
                (port 9100) or install a small print bridge; LAN printing is the simplest
                on a laptop. The agent has no extra npm dependencies.
              </p>
            </div>
          </div>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">
              Badge layout — {{ badgeTemplate.label_width_mm }}×{{
                badgeTemplate.label_height_mm
              }}mm
            </h2>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              label="Open designer"
              :to="`/events/${id}/badge-creator`"
            />
          </div>
        </template>
        <div class="overflow-auto rounded-lg bg-gray-100 p-3 dark:bg-gray-950">
          <div class="mx-auto w-max">
            <BadgeLayout
              event-name="Event badge"
              registrant-name="Participant Name"
              category="Youth"
              ticket-code="SAMPLE-TICKET"
              branch="Oke Aro"
              team="Gold"
              room-code="A1"
              room-name="Flat A1"
              :show-event="badgeTemplate.show_event"
              :show-name="badgeTemplate.show_name"
              :show-qr="badgeTemplate.show_qr"
              :show-code="badgeTemplate.show_code"
              :show-category="badgeTemplate.show_category"
              :label-width-mm="badgeTemplate.label_width_mm"
              :label-height-mm="badgeTemplate.label_height_mm"
              :qr-x="badgeTemplate.qr_x_mm"
              :qr-y="badgeTemplate.qr_y_mm"
              :qr-cell="badgeTemplate.qr_cell"
              :name-x="badgeTemplate.name_x_mm"
              :name-y="badgeTemplate.name_y_mm"
              :name-font="badgeTemplate.name_font"
              :name-font-family="badgeTemplate.name_font_family"
              :name-bold="badgeTemplate.name_bold"
              :show-branch="badgeTemplate.show_branch"
              :show-team="badgeTemplate.show_team"
              :extra-lines="badgeTemplate.extra_lines"
            />
          </div>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-2 text-xs">
          <UFormField label="Width (mm)">
            <UInput
              v-model.number="badgeTemplate.label_width_mm"
              type="number"
              min="20"
              max="150"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Height (mm)">
            <UInput
              v-model.number="badgeTemplate.label_height_mm"
              type="number"
              min="15"
              max="150"
              class="w-full"
            />
          </UFormField>
          <UFormField label="QR X (mm)">
            <UInput
              v-model.number="badgeTemplate.qr_x_mm"
              type="number"
              min="0"
              max="145"
              class="w-full"
            />
          </UFormField>
          <UFormField label="QR Y (mm)">
            <UInput
              v-model.number="badgeTemplate.qr_y_mm"
              type="number"
              min="0"
              max="145"
              class="w-full"
            />
          </UFormField>
          <UFormField label="QR size (cell)">
            <UInput
              v-model.number="badgeTemplate.qr_cell"
              type="number"
              min="2"
              max="12"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Name font">
            <USelect
              v-model="badgeTemplate.name_font"
              :items="fontOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Name X (mm)">
            <UInput
              v-model.number="badgeTemplate.name_x_mm"
              type="number"
              min="0"
              max="145"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Name Y (mm)">
            <UInput
              v-model.number="badgeTemplate.name_y_mm"
              type="number"
              min="0"
              max="145"
              class="w-full"
            />
          </UFormField>
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-4 text-sm">
          <label class="flex items-center gap-1.5">
            <input v-model="badgeTemplate.show_branch" type="checkbox" /> Branch
          </label>
          <label class="flex items-center gap-1.5">
            <input v-model="badgeTemplate.show_team" type="checkbox" /> Team
          </label>
          <UButton
            size="xs"
            icon="i-lucide-save"
            label="Save layout"
            :loading="savingTemplate"
            @click="saveTemplate"
          />
        </div>
        <p class="mt-2 text-xs text-gray-500">
          203dpi direct thermal label. Positions and size are in millimetres and apply to
          both the browser badge print and the local print agent (TSPL).
        </p>
        <div class="mt-3 grid grid-cols-2 gap-2 text-center text-sm">
          <div class="rounded-lg bg-amber-50 p-2 dark:bg-amber-950/30">
            <p class="text-lg font-bold tabular-nums">{{ counts.queued }}</p>
            <p class="text-xs text-gray-500">Queued</p>
          </div>
          <div class="rounded-lg bg-blue-50 p-2 dark:bg-blue-950/30">
            <p class="text-lg font-bold tabular-nums">{{ counts.printing }}</p>
            <p class="text-xs text-gray-500">Printing</p>
          </div>
          <div class="rounded-lg bg-green-50 p-2 dark:bg-green-950/30">
            <p class="text-lg font-bold tabular-nums">{{ counts.printed }}</p>
            <p class="text-xs text-gray-500">Printed</p>
          </div>
          <div class="rounded-lg bg-red-50 p-2 dark:bg-red-950/30">
            <p class="text-lg font-bold tabular-nums">{{ counts.failed }}</p>
            <p class="text-xs text-gray-500">Failed</p>
          </div>
        </div>
      </UCard>
    </div>

    <UCard class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Recent badge jobs</h2>
            <p class="text-xs text-gray-500">
              Queued from kiosk check-in or the staff check-in desk. Reprint creates a
              fresh job.
            </p>
          </div>
        </div>
      </template>
      <p v-if="jobs.length === 0" class="text-sm text-gray-500">
        No badge jobs yet. Check a participant in on the kiosk or check-in desk, then tap
        Print my badge.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-1.5 font-medium">Time</th>
              <th class="px-2 py-1.5 font-medium">Participant</th>
              <th class="px-2 py-1.5 font-medium">Ticket</th>
              <th class="px-2 py-1.5 font-medium">Status</th>
              <th class="px-2 py-1.5 font-medium">Attempts</th>
              <th class="px-2 py-1.5 font-medium" />
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="job in jobs" :key="job.id">
              <td class="px-2 py-2 text-xs text-gray-500">
                {{ formatTime(job.created_at) }}
              </td>
              <td class="px-2 py-2 font-medium">
                {{ job.participant_name }}
                <UBadge v-if="job.is_reprint" size="xs" color="neutral" variant="subtle">
                  reprint
                </UBadge>
              </td>
              <td class="px-2 py-2 font-mono text-xs">{{ job.ticket_code }}</td>
              <td class="px-2 py-2">
                <UBadge :color="statusColor(job.status)" variant="subtle" size="xs">
                  {{ job.status }}
                </UBadge>
                <p v-if="job.last_error" class="mt-1 text-xs text-red-600">
                  {{ job.last_error }}
                </p>
              </td>
              <td class="px-2 py-2 tabular-nums">{{ job.attempts }}</td>
              <td class="px-2 py-2 text-right">
                <div class="flex justify-end gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-qr-code"
                    label="QR"
                    :to="badgeQrUrl(job)"
                    target="_blank"
                    rel="noopener"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    label="Reprint"
                    :loading="reprintingId === job.id"
                    @click="reprint(job)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
