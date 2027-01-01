<script setup lang="ts">
import {
  COLLECTIONS,
  extractTokens,
  renderMessageTemplate,
  whatsappTemplateReady,
} from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * New Communication — configure → template → review (AFC-869).
 *
 * A three-step planner preview: recipients/medium/classification/schedule,
 * then template & message (WhatsApp must use an approved template), then a
 * final review. It writes nothing and sends nothing; real sends happen from
 * event messages and configured workflows.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()

const canCompose = computed(() => permissions.can(COLLECTIONS.communications, 'create'))

const step = ref<1 | 2 | 3>(1)
const stepError = ref('')
const DRAFT_KEY = 'afc:communications:new-draft:v1'
const draftReady = ref(false)
const draftSavedAt = ref<string | null>(null)
const draftRestored = ref(false)
const copyNotice = ref('')
let draftTimer: ReturnType<typeof setTimeout> | undefined

const name = ref('')
const list = ref('manual')
const topic = ref('general')

const listOptions = [
  { label: 'Manual Recipient List', value: 'manual' },
  { label: 'All members in my scope', value: 'all_members' },
  { label: 'My branch members', value: 'branch_members' },
]
function optionLabel(
  options: Array<{ label: string; value: string }>,
  value: string,
): string {
  return options.find((option) => option.value === value)?.label ?? value
}

const topicOptions = [
  { label: 'General', value: 'general' },
  { label: 'Service updates', value: 'service_updates' },
  { label: 'Events', value: 'events' },
  { label: 'Pastoral care', value: 'pastoral_care' },
  { label: 'Welfare', value: 'welfare' },
  { label: 'Youth', value: 'youth' },
]

type Medium = 'email' | 'sms' | 'whatsapp' | 'personal'
const medium = ref<Medium>('email')
const mediumLabel = computed(() =>
  medium.value === 'email'
    ? 'Email'
    : medium.value === 'sms'
      ? 'SMS'
      : medium.value === 'whatsapp'
        ? 'WhatsApp'
        : 'Personal Preference',
)

type Classification = 'personal' | 'bulk'
const classification = ref<Classification>('personal')

const scheduleMode = ref<'now' | 'later'>('now')
const scheduledAt = ref('')
const message = ref('Dear {{invitee_name}}, how are you doing?')
const templateId = ref<string | null>(null)
const messageBox = ref<HTMLTextAreaElement | null>(null)

function saveLocalDraft(): void {
  if (!import.meta.client) return
  const now = new Date().toISOString()
  const snapshot = {
    name: name.value,
    list: list.value,
    topic: topic.value,
    medium: medium.value,
    classification: classification.value,
    scheduleMode: scheduleMode.value,
    scheduledAt: scheduledAt.value,
    message: message.value,
    templateId: templateId.value,
    savedAt: now,
  }
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot))
    draftSavedAt.value = now
  } catch {
    // Storage is a convenience only.
  }
}
function restoreLocalDraft(): void {
  if (!import.meta.client) return
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY)
    if (!raw) return
    const draft = JSON.parse(raw) as Record<string, unknown>
    if (typeof draft.name === 'string') name.value = draft.name
    if (typeof draft.list === 'string') list.value = draft.list
    if (typeof draft.topic === 'string') topic.value = draft.topic
    if (
      draft.medium === 'email' ||
      draft.medium === 'sms' ||
      draft.medium === 'whatsapp' ||
      draft.medium === 'personal'
    ) {
      medium.value = draft.medium
    }
    if (draft.classification === 'personal' || draft.classification === 'bulk') {
      classification.value = draft.classification
    }
    if (draft.scheduleMode === 'now' || draft.scheduleMode === 'later') {
      scheduleMode.value = draft.scheduleMode
    }
    if (typeof draft.scheduledAt === 'string') scheduledAt.value = draft.scheduledAt
    if (typeof draft.message === 'string') message.value = draft.message
    if (typeof draft.templateId === 'string' || draft.templateId === null) {
      templateId.value = draft.templateId as string | null
    }
    if (typeof draft.savedAt === 'string') draftSavedAt.value = draft.savedAt
    draftRestored.value = true
  } catch {
    // Ignore malformed drafts.
  }
}
function clearLocalDraft(): void {
  if (import.meta.client) {
    try {
      window.localStorage.removeItem(DRAFT_KEY)
    } catch {
      // Ignore storage failures.
    }
  }
  draftSavedAt.value = null
  draftRestored.value = false
}
watch(
  [
    name,
    list,
    topic,
    medium,
    classification,
    scheduleMode,
    scheduledAt,
    message,
    templateId,
  ],
  () => {
    if (!draftReady.value) return
    clearTimeout(draftTimer)
    draftTimer = setTimeout(saveLocalDraft, 300)
  },
)
onMounted(() => {
  restoreLocalDraft()
  draftReady.value = true
})
onUnmounted(() => clearTimeout(draftTimer))

interface TemplateRow {
  id: string
  key: string
  channel: string
  category: string
  approval_status: string
  provider_template_id: string | null
  body: string
  variables: string[]
}

const templateChannels = computed<string[]>(() =>
  medium.value === 'personal' ? ['sms', 'email'] : [medium.value],
)

const { data: templates, pending: templatesPending } = await useAsyncData(
  'communication-templates',
  async () => {
    const results = await Promise.all(
      templateChannels.value.map((channel: string) =>
        api
          .get<{ data: TemplateRow[] }>('/api/communications/templates', {
            query: { channel },
          })
          .catch(() => ({ data: [] as TemplateRow[] })),
      ),
    )
    const seen = new Set<string>()
    const rows: TemplateRow[] = []
    for (const result of results) {
      for (const row of result.data ?? []) {
        if (seen.has(row.id)) continue
        seen.add(row.id)
        rows.push({ ...row, channel: row.channel || medium.value })
      }
    }
    return { data: rows }
  },
  { watch: [() => templateChannels.value.join(',')] },
)

const selectedTemplate = computed(
  () => templates.value?.data.find((t: TemplateRow) => t.id === templateId.value) ?? null,
)
const approvedWhatsappCount = computed(
  () =>
    (templates.value?.data ?? []).filter(
      (t: TemplateRow) => t.channel === 'whatsapp' && t.approval_status === 'approved',
    ).length,
)
const templateItems = computed(() => {
  const rows = [...(templates.value?.data ?? [])].sort(
    (a: TemplateRow, b: TemplateRow) => {
      if (medium.value === 'whatsapp') {
        const aOk = a.approval_status === 'approved' ? 0 : 1
        const bOk = b.approval_status === 'approved' ? 0 : 1
        if (aOk !== bOk) return aOk - bOk
      }
      return a.key.localeCompare(b.key)
    },
  )
  return rows.map((template: TemplateRow) => ({
    label: `${medium.value === 'personal' ? `${template.channel.toUpperCase()} · ` : ''}${template.key} — ${template.approval_status}`,
    value: template.id,
    disabled: medium.value === 'whatsapp' && template.approval_status !== 'approved',
  }))
})

watch(medium, () => {
  templateId.value = null
  stepError.value = ''
})

function pickTemplate(id: unknown) {
  const nextId = typeof id === 'string' && id !== '' ? id : null
  templateId.value = nextId
  const found = templates.value?.data.find((t: TemplateRow) => t.id === nextId) ?? null
  if (found) message.value = found.body
  stepError.value = ''
}

function insertToken(token: string) {
  const snippet = `{{${token}}}`
  const el = messageBox.value
  if (!el) {
    message.value += (message.value && !message.value.endsWith(' ') ? ' ' : '') + snippet
    return
  }
  const start = el.selectionStart ?? message.value.length
  const end = el.selectionEnd ?? message.value.length
  message.value = message.value.slice(0, start) + snippet + message.value.slice(end)
  nextTick(() => {
    el.focus()
    const pos = start + snippet.length
    el.setSelectionRange(pos, pos)
  })
}

const SAMPLE_VALUES: Record<string, string> = {
  invitee_name: 'Adaeze Okafor',
  first_name: 'Adaeze',
  branch_name: 'Ikeja',
}

const draftPreview = computed(() => renderMessageTemplate(message.value, SAMPLE_VALUES))

const draftUnknown = computed(() => {
  const allowed = new Set(selectedTemplate.value?.variables ?? [])
  if (allowed.size === 0) return [] as string[]
  return extractTokens(message.value).filter((name) => !allowed.has(name))
})

const whatsappCheck = computed(() =>
  medium.value !== 'whatsapp'
    ? null
    : whatsappTemplateReady({
        templateBody: selectedTemplate.value?.body ?? null,
        approvalStatus: selectedTemplate.value?.approval_status ?? null,
        providerTemplateId: selectedTemplate.value?.provider_template_id ?? null,
        allowedVariables: selectedTemplate.value?.variables ?? [],
        values: SAMPLE_VALUES,
      }),
)

interface ReachablePreview {
  channel: string
  classification: string
  branch: string | null
  total_in_scope: number
  sms: { reachable: number; excluded_reasons: Record<string, number> }
  whatsapp: { reachable: number; excluded_reasons: Record<string, number> }
  email: { reachable: number; excluded_reasons: Record<string, number> }
  personal_preference: { reachable: number; via_sms: number; via_email: number }
  suppressions_verified: boolean
  gates_note: string
}

const previewQuery = computed(() => ({ classification: classification.value }))

const { data: preview, pending: previewPending } = await useAsyncData(
  'communication-reachable',
  () =>
    api.get<{ data: ReachablePreview }>('/api/communications/reachable', {
      query: previewQuery.value,
    }),
  { watch: [previewQuery] },
)

const { data: quota } = await useAsyncData('communication-quota', () =>
  api
    .get<{
      data: {
        daily_limit: number
        weekly_limit: number
        remaining_day: number
        remaining_week: number
      }
    }>('/api/invites/quota')
    .catch(() => null),
)

const { data: hardening } = await useAsyncData('communication-hardening', () =>
  api
    .get<{ data?: { paused?: boolean; reason?: string | null } }>('/api/hardening/status')
    .catch(() => null),
)

const killSwitchHeld = computed(() => hardening.value?.data?.paused === true)

function badgeFor(kind: Medium): string {
  if (previewPending.value || !preview.value) return '…'
  const data = preview.value.data
  if (kind === 'email') return String(data.email.reachable)
  if (kind === 'sms') return String(data.sms.reachable)
  if (kind === 'whatsapp') return String(data.whatsapp.reachable)
  return String(data.personal_preference.reachable)
}

function excludedSummary(kind: 'email' | 'sms' | 'whatsapp'): string {
  const reasons = preview.value?.data[kind].excluded_reasons ?? {}
  const entries = Object.entries(reasons)
  if (entries.length === 0) return 'Everyone in scope is reachable.'
  return entries
    .map(([reason, count]) => `${count} ${reason.replaceAll('_', ' ')}`)
    .join(' · ')
}

const nameError = computed(() =>
  name.value.trim() === '' ? 'Give the communication a name.' : '',
)

const laterError = computed(() => {
  if (scheduleMode.value !== 'later') return ''
  if (!scheduledAt.value) return 'Pick a date and time for Later.'
  const at = new Date(scheduledAt.value)
  if (Number.isNaN(at.getTime())) return 'That date and time is not valid.'
  if (at.getTime() <= Date.now()) return 'Later must be in the future.'
  return ''
})

function nextFromStep1(): void {
  stepError.value = ''
  if (nameError.value) {
    stepError.value = nameError.value
    return
  }
  if (laterError.value) {
    stepError.value = laterError.value
    return
  }
  step.value = 2
}

function nextFromStep2(): void {
  stepError.value = ''
  if (medium.value === 'whatsapp') {
    if (!templateId.value) {
      stepError.value = 'Pick an approved WhatsApp template before continuing.'
      return
    }
    if (whatsappCheck.value && !whatsappCheck.value.ready) {
      stepError.value = whatsappCheck.value.detail
      return
    }
  } else if (message.value.trim() === '') {
    stepError.value = 'Write a message or pick a template before continuing.'
    return
  }
  step.value = 3
}

function back(): void {
  stepError.value = ''
  if (step.value > 1) step.value = (step.value - 1) as 1 | 2
}
function goToStep(target: 1 | 2 | 3): void {
  if (target === step.value) return
  if (target > step.value) {
    if (step.value === 1) {
      nextFromStep1()
      if (step.value < 2) return
    }
    if (step.value === 2 && target === 3) {
      nextFromStep2()
      if (step.value < 3) return
    }
  }
  if (target < step.value) {
    stepError.value = ''
    step.value = target
  }
}
async function copyDraftPreview(): Promise<void> {
  try {
    await navigator.clipboard.writeText(draftPreview.value.text)
    copyNotice.value = 'Message copied to clipboard.'
    setTimeout(() => {
      copyNotice.value = ''
    }, 2500)
  } catch {
    copyNotice.value = 'Could not copy automatically — select the preview text to copy.'
  }
}

function startAnother(): void {
  step.value = 1
  stepError.value = ''
  name.value = ''
  templateId.value = null
  message.value = 'Dear {{invitee_name}}, how are you doing?'
  scheduleMode.value = 'now'
  scheduledAt.value = ''
  copyNotice.value = ''
  clearLocalDraft()
}
</script>

<template>
  <div>
    <PageHeader
      title="New Communication"
      description="Configure recipients and medium, choose a template, then review the message before anything is sent."
    />
    <SectionHubTabs group="admin" active="/communications/new" />

    <PermissionGate :collection="COLLECTIONS.communications" action="create">
      <UAlert
        v-if="killSwitchHeld"
        class="mb-4"
        color="warning"
        variant="subtle"
        title="Messaging is paused by the kill switch"
        :description="`Nothing can be sent until the pause is lifted${hardening?.data?.reason ? `: ${hardening.data.reason}` : ''}. You can still configure the draft below.`"
      />
      <UAlert
        class="mb-4"
        color="info"
        variant="subtle"
        title="Planner preview — nothing is sent from this page"
        description="Use these steps to configure recipients, pick a template (including approved WhatsApp templates) and review the message. Real sends happen from event messages and configured workflows; every send is tracked in Messages & deliveries."
      />

      <div class="mb-4 flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <span>Caps:</span>
        <span v-if="quota">
          {{ quota.data.remaining_day }} of {{ quota.data.daily_limit }} daily sends left,
          {{ quota.data.remaining_week }} of {{ quota.data.weekly_limit }} weekly.
        </span>
        <span v-else>cap read unavailable — the send-time check still applies.</span>
        <span>
          Quiet hours 20:00–07:00 Lagos shift sends to 08:00 unless the campaign is
          operational-essential.
        </span>
      </div>

      <ol class="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Communication steps">
        <li
          v-for="item in [
            { n: 1 as const, label: '1. Configure' },
            { n: 2 as const, label: '2. Choose template' },
            { n: 3 as const, label: '3. Review' },
          ]"
          :key="item.n"
        >
          <button
            type="button"
            class="rounded-full border px-3 py-1.5"
            :class="
              step === item.n
                ? 'border-primary-600 bg-primary-50 font-semibold text-primary-800 dark:bg-primary-950/40 dark:text-primary-200'
                : step > item.n
                  ? 'border-green-300 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950/30 dark:text-green-200'
                  : 'border-gray-200 text-gray-500 dark:border-gray-800'
            "
            :aria-current="step === item.n ? 'step' : undefined"
            @click="goToStep(item.n)"
          >
            {{ item.label }}
          </button>
        </li>
      </ol>
      <p class="mb-3 text-xs text-gray-500" role="status">
        <template v-if="draftRestored && draftSavedAt">
          Draft restored from this browser —
          {{ new Date(draftSavedAt).toLocaleString() }}. Nothing has been sent.
        </template>
        <template v-else-if="draftSavedAt">
          Draft auto-saved in this browser at
          {{ new Date(draftSavedAt).toLocaleTimeString() }}. Nothing has been sent.
        </template>
        <template v-else>
          Your draft is auto-saved in this browser. Nothing is sent from this page.
        </template>
      </p>

      <UAlert
        v-if="stepError"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Check this before continuing"
        :description="stepError"
      />

      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-base font-semibold" tabindex="-1">
              {{
                step === 1
                  ? 'Configure Communication'
                  : step === 2
                    ? 'Choose Template & Message'
                    : 'Review Communication'
              }}
            </h2>
            <UBadge color="primary" variant="subtle">
              {{ preview?.data.total_in_scope ?? '…' }} in scope
            </UBadge>
          </div>
        </template>

        <!-- STEP 1 -->
        <div v-if="step === 1" class="space-y-6">
          <section aria-label="Recipients">
            <h3 class="text-sm font-semibold">Recipients</h3>
            <div class="mt-2 grid gap-3 sm:grid-cols-2">
              <UFormField
                label="Communication Name"
                required
                :error="nameError || undefined"
              >
                <UInput
                  v-model="name"
                  placeholder="e.g. Easter service invitation"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Topic">
                <USelect v-model="topic" :items="topicOptions" class="w-full" />
              </UFormField>
            </div>
            <div class="mt-3 grid gap-3 sm:grid-cols-2">
              <UFormField label="Communication List" required>
                <USelect v-model="list" :items="listOptions" class="w-full" />
              </UFormField>
              <div class="flex items-end">
                <UButton
                  color="neutral"
                  variant="outline"
                  size="sm"
                  icon="i-lucide-eye"
                  label="View List"
                  to="/people"
                  target="_blank"
                  rel="noopener"
                />
              </div>
            </div>
          </section>

          <section aria-label="Medium">
            <h3 class="text-sm font-semibold">Medium</h3>
            <div
              class="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              role="radiogroup"
              aria-label="Medium"
            >
              <button
                v-for="option in [
                  {
                    value: 'email' as Medium,
                    icon: 'i-lucide-mail',
                    title: 'Email',
                    description: 'Send an email to everyone in your targeted segment.',
                  },
                  {
                    value: 'sms' as Medium,
                    icon: 'i-lucide-message-square-text',
                    title: 'SMS',
                    description: 'Send a text message to your targeted segment.',
                  },
                  {
                    value: 'whatsapp' as Medium,
                    icon: 'i-lucide-message-circle',
                    title: 'WhatsApp',
                    description: 'Send a WhatsApp message to consented contacts.',
                  },
                  {
                    value: 'personal' as Medium,
                    icon: 'i-lucide-user',
                    title: 'Personal Preference',
                    description: 'Notify each person via their best consented channel.',
                  },
                ]"
                :key="option.value"
                type="button"
                role="radio"
                :aria-checked="medium === option.value"
                class="rounded-xl border p-4 text-center transition"
                :class="
                  medium === option.value
                    ? 'border-orange-500 ring-1 ring-orange-500'
                    : 'border-gray-200 dark:border-gray-800'
                "
                @click="medium = option.value"
              >
                <UIcon :name="option.icon" class="mx-auto size-6" />
                <p class="mt-1 font-semibold">{{ option.title }}</p>
                <p class="mt-1 text-xs text-gray-500">{{ option.description }}</p>
                <p class="mt-2">
                  <UBadge color="primary" variant="subtle"
                    >Reachable Audience: {{ badgeFor(option.value) }}</UBadge
                  >
                </p>
              </button>
            </div>
            <p class="mt-2 text-xs text-gray-500">
              <span v-if="medium === 'personal' && preview">
                {{ preview.data.personal_preference.via_sms }} via SMS,
                {{ preview.data.personal_preference.via_email }} via email.
              </span>
              <span v-else-if="medium !== 'personal'">{{ excludedSummary(medium) }}</span>
              Counts exclude opt-outs, invalid contacts and minors without guardian
              consent{{
                classification === 'bulk'
                  ? ', plus everyone without an explicit opt-in'
                  : ''
              }}.
              <span v-if="preview && !preview.data.suppressions_verified">
                Suppression registry unread — counts unverified, the send-time check still
                applies.
              </span>
            </p>
          </section>

          <section aria-label="Message Classification">
            <h3 class="text-sm font-semibold">Message Classification</h3>
            <div
              class="mt-2 grid gap-3 sm:grid-cols-2"
              role="radiogroup"
              aria-label="Message Classification"
            >
              <button
                type="button"
                role="radio"
                :aria-checked="classification === 'personal'"
                class="rounded-xl border p-4 text-left transition"
                :class="
                  classification === 'personal'
                    ? 'border-orange-500 ring-1 ring-orange-500'
                    : 'border-gray-200 dark:border-gray-800'
                "
                @click="classification = 'personal'"
              >
                <p class="font-semibold">Personal / Need-to-Know</p>
                <p class="mt-1 text-xs text-gray-500">
                  Direct messages an individual expects or considers important or timely.
                  Reachable without a marketing opt-in; opt-outs and suppressions still
                  excluded.
                </p>
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="classification === 'bulk'"
                class="rounded-xl border p-4 text-left transition"
                :class="
                  classification === 'bulk'
                    ? 'border-orange-500 ring-1 ring-orange-500'
                    : 'border-gray-200 dark:border-gray-800'
                "
                @click="classification = 'bulk'"
              >
                <p class="font-semibold">Bulk / Marketing</p>
                <p class="mt-1 text-xs text-gray-500">
                  Marketing messages sent to large groups; regulated by law, and misuse
                  can cause fines and reputational harm. Requires an explicit opt-in per
                  recipient.
                </p>
              </button>
            </div>
          </section>

          <section aria-label="Schedule">
            <h3 class="text-sm font-semibold">Schedule</h3>
            <UFormField label="When to Send" required class="mt-2">
              <div class="flex items-center gap-4">
                <label class="flex items-center gap-1 text-sm">
                  <input v-model="scheduleMode" type="radio" value="now" /> Now
                </label>
                <label class="flex items-center gap-1 text-sm">
                  <input v-model="scheduleMode" type="radio" value="later" /> Later
                </label>
              </div>
            </UFormField>
            <UFormField
              v-if="scheduleMode === 'later'"
              label="Send at"
              :error="laterError || undefined"
              help="Inside 20:00–07:00 Lagos the send shifts to 08:00 unless operational-essential."
            >
              <UInput
                v-model="scheduledAt"
                type="datetime-local"
                class="w-full sm:max-w-xs"
              />
            </UFormField>
          </section>
        </div>

        <!-- STEP 2 -->
        <div v-else-if="step === 2" class="space-y-5">
          <section aria-label="Template">
            <h3 class="text-sm font-semibold">Template</h3>
            <p class="mt-1 text-xs text-gray-500">
              {{
                medium === 'whatsapp'
                  ? 'WhatsApp messages must use an approved template; the message text stays exactly as approved.'
                  : 'Pick a saved template to fill the message, or write your own below.'
              }}
            </p>
            <UFormField
              :label="
                medium === 'whatsapp'
                  ? 'WhatsApp template (compulsory)'
                  : 'Template (optional)'
              "
              :required="medium === 'whatsapp'"
              class="mt-2"
            >
              <USelect
                :model-value="templateId"
                :items="templateItems"
                :placeholder="
                  templatesPending
                    ? 'Loading templates…'
                    : medium === 'whatsapp'
                      ? 'Pick an approved WhatsApp template'
                      : 'Pick a template (optional)'
                "
                :loading="templatesPending"
                class="w-full"
                @update:model-value="pickTemplate($event)"
              />
            </UFormField>
            <p
              v-if="
                medium === 'whatsapp' && !templatesPending && approvedWhatsappCount === 0
              "
              class="mt-2 text-xs text-amber-600"
            >
              No approved WhatsApp templates are available yet. Ask the office to approve
              a WhatsApp template first.
            </p>
            <p
              v-if="selectedTemplate"
              class="mt-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-900 dark:text-gray-300"
            >
              Selected: <span class="font-semibold">{{ selectedTemplate.key }}</span> ·
              {{ selectedTemplate.channel }} · {{ selectedTemplate.approval_status }}
              <template v-if="selectedTemplate.provider_template_id">
                · provider id {{ selectedTemplate.provider_template_id }}
              </template>
            </p>
            <p
              v-if="whatsappCheck && !whatsappCheck.ready"
              class="mt-2 text-xs text-amber-600"
            >
              {{ whatsappCheck.detail }}
            </p>
            <p v-else-if="whatsappCheck" class="mt-2 text-xs text-green-600">
              {{ whatsappCheck.detail }}
            </p>
          </section>

          <section aria-label="Message">
            <h3 class="text-sm font-semibold">Message &amp; tokens</h3>
            <p class="mt-1 text-xs text-gray-500">
              Personalise with <code>{{ token }}</code> placeholders — they fill per
              recipient at send time.
            </p>
            <div class="mt-2 flex flex-wrap gap-1.5" aria-label="Insert token">
              <UButton
                v-for="token in ['invitee_name', 'first_name', 'branch_name']"
                :key="token"
                color="neutral"
                variant="outline"
                size="xs"
                icon="i-lucide-plus"
                :label="`{{${token}}}`"
                :disabled="medium === 'whatsapp'"
                :title="
                  medium === 'whatsapp'
                    ? 'WhatsApp uses the template text exactly as approved'
                    : `Insert {{${token}}}`
                "
                @click="insertToken(token)"
              />
            </div>
            <UFormField label="Message text" class="mt-2">
              <UTextarea
                ref="messageBox"
                v-model="message"
                :rows="4"
                :readonly="medium === 'whatsapp'"
                placeholder="Dear {{invitee_name}}, how are you doing?"
                class="w-full"
              />
            </UFormField>
            <p v-if="draftUnknown.length > 0" class="mt-1 text-xs text-amber-600">
              Unknown {{ draftUnknown.length === 1 ? 'token' : 'tokens' }} for the chosen
              template: {{ draftUnknown.join(', ') }}.
            </p>
            <div class="mt-2 rounded-xl bg-gray-50 p-3 text-sm dark:bg-gray-900">
              <p class="text-xs font-semibold text-gray-500">Preview</p>
              <p class="mt-1 whitespace-pre-wrap">{{ draftPreview.text }}</p>
              <p
                v-if="draftPreview.missing.length > 0"
                class="mt-1 text-xs text-gray-500"
              >
                Fills at send time: {{ draftPreview.missing.join(', ') }}.
              </p>
            </div>
          </section>
        </div>

        <!-- STEP 3 -->
        <div v-else class="space-y-4">
          <UAlert
            color="info"
            variant="subtle"
            title="Review complete — nothing has been sent"
            description="This page is a planner preview. Real sends happen from event messages and configured workflows; every send is tracked in Messages & deliveries."
          />
          <div class="grid gap-3 sm:grid-cols-2">
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">Communication</p>
              <p class="mt-1 font-semibold">{{ name || '—' }}</p>
              <p class="mt-1 text-xs text-gray-500">
                List: {{ optionLabel(listOptions, list) }} · Topic:
                {{ optionLabel(topicOptions, topic) }}
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">Medium & class</p>
              <p class="mt-1 font-semibold">{{ mediumLabel }}</p>
              <p class="mt-1 text-xs text-gray-500">
                {{
                  classification === 'bulk'
                    ? 'Bulk / Marketing'
                    : 'Personal / Need-to-know'
                }}
                · Reachable: {{ badgeFor(medium) }}
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">Schedule</p>
              <p class="mt-1 font-semibold">
                {{
                  scheduleMode === 'later'
                    ? new Date(scheduledAt).toLocaleString()
                    : 'Now'
                }}
              </p>
              <p class="mt-1 text-xs text-gray-500">
                Quiet hours 20:00–07:00 Lagos shift to 08:00 unless operational-essential.
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">Template</p>
              <p class="mt-1 font-semibold">
                {{ selectedTemplate?.key ?? 'No template selected' }}
              </p>
              <p v-if="selectedTemplate" class="mt-1 text-xs text-gray-500">
                {{ selectedTemplate.channel }} · {{ selectedTemplate.approval_status }}
              </p>
            </div>
          </div>
          <div class="rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-900">
            <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Message preview
            </p>
            <p class="mt-1 whitespace-pre-wrap">{{ draftPreview.text }}</p>
            <p v-if="draftPreview.missing.length > 0" class="mt-1 text-xs text-gray-500">
              Fills at send time: {{ draftPreview.missing.join(', ') }}.
            </p>
          </div>
          <p v-if="preview?.data.gates_note" class="text-xs text-gray-500">
            {{ preview.data.gates_note }}
          </p>
          <p v-if="copyNotice" class="text-xs text-green-700" role="status">
            {{ copyNotice }}
          </p>
        </div>

        <template #footer>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs text-gray-500">
              {{ preview?.data.gates_note ?? '' }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="step > 1"
                color="neutral"
                variant="outline"
                icon="i-lucide-arrow-left"
                label="Back"
                @click="back"
              />
              <UButton
                v-if="step === 1"
                color="primary"
                label="Next: Choose Template"
                icon="i-lucide-arrow-right"
                @click="nextFromStep1"
              />
              <UButton
                v-else-if="step === 2"
                color="primary"
                label="Next: Review"
                icon="i-lucide-arrow-right"
                @click="nextFromStep2"
              />
              <template v-else>
                <UButton
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-copy"
                  label="Copy message"
                  @click="copyDraftPreview"
                />
                <UButton
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-calendar-days"
                  label="Open event messages"
                  to="/events"
                />
                <UButton
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-workflow"
                  label="Open workflows"
                  to="/workflows"
                />
                <UButton
                  color="neutral"
                  variant="outline"
                  label="Start another"
                  @click="startAnother"
                />
                <UButton
                  color="primary"
                  label="Finish preview"
                  to="/communications/dashboard"
                />
              </template>
            </div>
          </div>
        </template>
      </UCard>

      <UAlert
        v-if="!canCompose"
        class="mt-4"
        color="warning"
        variant="subtle"
        title="No access"
        description="Your role cannot compose communications."
      />
    </PermissionGate>
  </div>
</template>
