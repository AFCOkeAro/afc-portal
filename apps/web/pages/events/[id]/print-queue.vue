<script setup lang="ts">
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
  room_name?: string | null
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
const jobSearch = ref('')
const filteredJobs = computed(() => {
  const term = jobSearch.value.trim().toLowerCase()
  if (!term) return jobs.value
  return jobs.value.filter((job: PrintJob) =>
    [
      job.participant_name,
      job.ticket_code,
      job.room_name,
      job.room_code,
      job.branch_name,
      job.team_name,
      job.status,
      job.source,
    ]
      .map((value) => String(value ?? '').toLowerCase())
      .some((value) => value.includes(term)),
  )
})
const counts = ref({ queued: 0, printing: 0, printed: 0, failed: 0 })
const loading = ref(false)
const error = ref('')
const notice = ref('')
const newLabel = ref('Badge print desk')
const creating = ref(false)
const createdToken = ref('')
const createdLabel = ref('')
const reprintingId = ref('')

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

const agentOrigin = computed(() => (import.meta.client ? window.location.origin : ''))
const agentDownloadUrl = computed(() => `${agentOrigin.value}/api/print-agent.mjs`)
const agentDownloadCommand = computed(
  () => `curl -fsSL ${agentOrigin.value}/api/print-agent.mjs -o print-agent.mjs`,
)
const agentDownloadPowershell = computed(
  () =>
    `Invoke-WebRequest -Uri "${agentOrigin.value}/api/print-agent.mjs" -OutFile print-agent.mjs`,
)
function dryCommand(token: string): string {
  const origin = agentOrigin.value
  return `node print-agent.mjs --server ${origin} --event ${id} --token ${token} --printer dry --out ./badge-out`
}
function lanCommand(token: string): string {
  const origin = agentOrigin.value
  return `node print-agent.mjs --server ${origin} --event ${id} --token ${token} --printer lan --host 192.168.1.50 --port 9100`
}
function usbCommand(token: string): string {
  const origin = agentOrigin.value
  return `node print-agent.mjs --server ${origin} --event ${id} --token ${token} --printer usb --device /dev/usb/lp0`
}

function badgeQrUrl(job: PrintJob): string {
  const params = new URLSearchParams({
    ticket: job.ticket_code,
    name: job.participant_name,
    event: job.event_name ?? '',
    branch: job.branch_name ?? '',
    team: job.team_name ?? '',
    room_code: job.room_code ?? '',
    room_name: job.room_name ?? '',
    category: job.category_name ?? '',
  })
  return `/events/${id}/badge?${params.toString()}`
}

function roomLabel(job: PrintJob): string {
  const name = (job.room_name ?? '').trim()
  const code = (job.room_code ?? '').trim()
  if (name && code && !name.toLowerCase().includes(code.toLowerCase())) {
    return `${name} (${code})`
  }
  return name || code || '—'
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
  await refresh()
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

    <div class="grid gap-4">
      <UCard>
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
          <table v-table-standard class="min-w-full text-left text-sm">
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
            <a
              :href="agentDownloadUrl"
              download="print-agent.mjs"
              class="inline-flex min-h-8 items-center gap-1 rounded-md border border-gray-300 px-2 text-xs font-medium hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
            >
              <UIcon name="i-lucide-download" class="size-3.5" />
              Download print agent
            </a>
          </div>
          <div
            class="mt-3 rounded-md border border-gray-200 bg-white p-2 text-xs dark:border-gray-800 dark:bg-gray-900"
          >
            <p class="font-semibold">
              Download just the print agent (no repository clone needed)
            </p>
            <code
              class="mt-1 block break-all rounded bg-gray-50 p-2 font-mono dark:bg-gray-950"
            >
              {{ agentDownloadCommand }}
            </code>
            <p class="mt-1 text-gray-500">Windows PowerShell:</p>
            <code
              class="mt-1 block break-all rounded bg-gray-50 p-2 font-mono dark:bg-gray-950"
            >
              {{ agentDownloadPowershell }}
            </code>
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
                  Download only the single print-agent file from
                  <span class="font-mono">/api/print-agent.mjs</span> (use the
                  <strong>Download print agent</strong> button or the curl/PowerShell
                  command above). No repository clone or npm install is needed.
                </li>
                <li>
                  Open a terminal in the folder containing
                  <span class="font-mono">print-agent.mjs</span> and run the command for
                  your printer above. For a LAN printer on Windows/macOS/Linux use the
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
    </div>

    <div class="mt-6">
      <CollapsibleCard :default-open="false">
        <template #header>
          <div>
            <h2 class="text-base font-semibold">Badge designer &amp; test print</h2>
            <p class="text-xs text-gray-500">
              Collapsed by default — expand to edit the layout for the badge page and
              local print agent, then test print from the same screen.
            </p>
          </div>
        </template>
        <EventBadgeDesigner :event-id="id" />
      </CollapsibleCard>
    </div>

    <UCard class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 class="font-semibold">Recent badge jobs</h2>
            <p class="text-xs text-gray-500">
              Queued from kiosk check-in or the staff check-in desk. Reprint creates a
              fresh job.
            </p>
          </div>
          <UFormField label="Search badge jobs">
            <UInput
              v-model="jobSearch"
              icon="i-lucide-search"
              placeholder="Name, ticket, room, status…"
              class="w-64"
              aria-label="Search recent badge jobs"
            />
          </UFormField>
        </div>
      </template>
      <p v-if="jobs.length === 0" class="text-sm text-gray-500">
        No badge jobs yet. Check a participant in on the kiosk or check-in desk, then tap
        Print my badge.
      </p>
      <p v-else-if="filteredJobs.length === 0" class="text-sm text-gray-500">
        No badge jobs match “{{ jobSearch }}”.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-1.5 font-medium">Time</th>
              <th class="px-2 py-1.5 font-medium">Participant</th>
              <th class="px-2 py-1.5 font-medium">Ticket</th>
              <th class="px-2 py-1.5 font-medium">Room</th>
              <th class="px-2 py-1.5 font-medium">Status</th>
              <th class="px-2 py-1.5 font-medium">Attempts</th>
              <th class="px-2 py-1.5 font-medium" />
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="job in filteredJobs" :key="job.id">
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
              <td class="px-2 py-2 text-xs">{{ roomLabel(job) }}</td>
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
