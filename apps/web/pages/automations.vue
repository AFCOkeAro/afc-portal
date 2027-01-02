<script setup lang="ts">
import {
  COLLECTIONS,
  TASK_TEMPLATES,
  expandTaskTemplate,
  type TaskTemplate,
} from '@afc/shared'
import type { TriggerChainView } from '~/components/WorkflowTriggerChain.vue'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import WorkflowTriggerChain from '~/components/WorkflowTriggerChain.vue'
import AutomationRulesPanel from '~/components/AutomationRulesPanel.vue'
import { SAMPLE_TRIGGER_CHAIN } from '~/utils/workflow-sample'

/**
 * Automations studio — one page over the three existing automation
 * surfaces (AFC-586 campaigns, AFC-868 trigger-chain, task templates).
 *
 * Unified model, stated for review:
 * - TRIGGER = a campaign key plus its entry step. The key names the "when
 *   X happens" (upon_joining_group for the welcome drips, weekly cron for
 *   the memory verse, event windows for reminders). Only
 *   `upon_joining_group` has a first-class preview builder today; every
 *   other key previews through the same wait-then-send spine.
 * - STEPS = campaign_steps rows: wait (delay_type/value) → channel
 *   (WhatsApp/SMS/email, quiet-hours held to 08:00 unless the campaign is
 *   an operational-essential override) → gate (condition, worker-evaluated;
 *   entry/fallback/terminal flags). One registry backs the catalogue, the
 *   preview and the tick worker, so the three can never drift.
 * - ACTIONS = sends via the campaign tick (consent + template-approval
 *   gated, weekly cap, audited kill switch) OR task checklists fanned out
 *   to a branch via POST /api/tasks/from-template.
 *
 * Stated choices: reads reuse the existing endpoints, step edits reuse
 * PATCH /api/workflows/trigger-chain/steps/:id, and new journeys stay
 * board config (migration-gated like the catalogue) — this page never
 * invents a campaign-create endpoint. Status changes go through the
 * audited kill switch on the campaign detail page.
 */

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()
const { branchOptions } = useBranchOptions()

const canEditSteps = computed(() => permissions.can(COLLECTIONS.communications, 'create'))
const canApplyTasks = computed(() => permissions.can(COLLECTIONS.tasks, 'create'))

type StudioTab = 'journeys' | 'rules' | 'builder' | 'preview' | 'runs' | 'checklists'
const TAB_IDS: StudioTab[] = [
  'journeys',
  'rules',
  'builder',
  'preview',
  'runs',
  'checklists',
]

function queryTab(): StudioTab {
  const value = route.query.tab
  return typeof value === 'string' && (TAB_IDS as string[]).includes(value)
    ? (value as StudioTab)
    : 'journeys'
}
const activeTab = ref<StudioTab>(queryTab())
watch(
  () => route.query,
  (next: typeof route.query) => {
    const tab = next.tab
    if (typeof tab === 'string' && (TAB_IDS as string[]).includes(tab)) {
      activeTab.value = tab as StudioTab
    }
  },
)
function selectTab(tab: StudioTab): void {
  activeTab.value = tab
  router.push({ query: { ...route.query, tab } })
}
const studioTabs = [
  {
    label: 'Journeys',
    icon: 'i-lucide-workflow',
    slot: 'journeys' as const,
    value: 'journeys',
  },
  {
    label: 'IF / ELSE rules',
    icon: 'i-lucide-git-branch',
    slot: 'rules' as const,
    value: 'rules',
  },
  {
    label: 'Builder',
    icon: 'i-lucide-list-tree',
    slot: 'builder' as const,
    value: 'builder',
  },
  {
    label: 'Preview',
    icon: 'i-lucide-git-branch',
    slot: 'preview' as const,
    value: 'preview',
  },
  {
    label: 'Runs & guardrails',
    icon: 'i-lucide-shield-check',
    slot: 'runs' as const,
    value: 'runs',
  },
  {
    label: 'Checklists',
    icon: 'i-lucide-list-checks',
    slot: 'checklists' as const,
    value: 'checklists',
  },
]

/* ---- Journeys (campaign catalogue reads) ---- */

interface JourneyLastRun {
  id: string
  status: string
  window_start: string | null
  sent_count: number
  delivered_count: number
  failed_count: number
}
interface JourneyRow {
  id: string
  key: string
  name: string
  purpose: string
  campaign_type: string
  consent_policy: string
  status: string
  branch: string | null
  step_count: number
  last_run: JourneyLastRun | null
}

const statusFilter = ref('all')
const {
  data: journeysData,
  pending: journeysPending,
  error: journeysError,
  refresh: refreshJourneys,
} = await useAsyncData<{ data: JourneyRow[] }>(
  'automations-journeys',
  () =>
    api.get<{ data: JourneyRow[] }>('/api/campaigns', {
      query: statusFilter.value === 'all' ? {} : { status: statusFilter.value },
    }),
  { watch: [statusFilter] },
)
const journeys = computed<JourneyRow[]>(() => journeysData.value?.data ?? [])
const journeyItems = computed(() =>
  journeys.value.map((j: JourneyRow) => ({ label: `${j.name} (${j.key})`, value: j.id })),
)

/* ---- Builder + Runs (campaign detail reads, step edits) ---- */

interface BuilderStep {
  id: string
  sequence: number
  name: string
  delay_type: string
  delay_value: string | null
  channel_key: string
  channel_enabled: boolean | null
  template_key: string | null
  template_approval_status: string | null
  template_provider_id: string | null
  condition: Record<string, unknown>
  max_sends_per_person: number | null
  is_entry_step: boolean
  is_fallback_step: boolean
  is_terminal: boolean
  active: boolean
}
interface DetailRun {
  id: string
  status: string
  window_start: string | null
  sent_count: number
  delivered_count: number
  failed_count: number
}
interface JourneyDetail {
  id: string
  key: string
  name: string
  purpose: string
  campaign_type: string
  consent_policy: string
  status: string
  branch: string | null
  max_sends_per_person_per_week: number
  fallback_sms_after_hours: number
  quiet_hours_override: boolean
  paused_at: string | null
  paused_by: string | null
  pause_reason: string | null
  steps: BuilderStep[]
  runs: DetailRun[]
  consent_gate_preview:
    | {
        has_run: true
        run_id: string
        window_start: string | null
        audience_size: number
        eligible_count: number
        excluded_count: number
        excluded_reasons: Record<string, number>
      }
    | { has_run: false }
}

const selectedJourneyId = ref<string>('')
watch(journeys, (rows: JourneyRow[]) => {
  if (!selectedJourneyId.value && rows.length > 0) {
    selectedJourneyId.value = rows[0]?.id ?? ''
  }
})
const {
  data: detailData,
  pending: detailPending,
  error: detailError,
  refresh: refreshDetail,
} = await useAsyncData<{ data: JourneyDetail | null }>(
  'automations-journey-detail',
  () =>
    selectedJourneyId.value
      ? api.get<{ data: JourneyDetail }>(`/api/campaigns/${selectedJourneyId.value}`)
      : Promise.resolve({ data: null as JourneyDetail | null }),
  { watch: [selectedJourneyId] },
)
const detail = computed<JourneyDetail | null>(() => detailData.value?.data ?? null)
const detailPreview = computed(
  () => detail.value?.consent_gate_preview ?? { has_run: false as const },
)

const editingStepId = ref<string | null>(null)
const stepForm = ref({ name: '', wait: '', active: true })
const stepSaving = ref(false)
const stepError = ref('')
const stepDone = ref('')

function openStepEdit(step: BuilderStep): void {
  editingStepId.value = step.id
  stepForm.value = {
    name: step.name,
    wait: step.delay_value ?? '',
    active: step.active,
  }
  stepError.value = ''
  stepDone.value = ''
}
async function saveStep(): Promise<void> {
  if (!editingStepId.value) return
  stepSaving.value = true
  stepError.value = ''
  stepDone.value = ''
  try {
    const wait = stepForm.value.wait.trim()
    await api.patch(`/api/workflows/trigger-chain/steps/${editingStepId.value}`, {
      name: stepForm.value.name.trim() || undefined,
      ...(wait === '' ? {} : { delay_type: 'delay_days', delay_value: wait }),
      active: stepForm.value.active,
    })
    stepDone.value = 'Step saved — catalogue, preview and tick read the same row.'
    editingStepId.value = null
    await refreshDetail()
  } catch (cause) {
    stepError.value =
      (cause as { message?: string }).message ?? 'Could not save the step.'
  } finally {
    stepSaving.value = false
  }
}
function conditionText(step: BuilderStep): string {
  const entries = Object.entries(step.condition ?? {})
  if (entries.length === 0) return 'Always runs'
  return JSON.stringify(step.condition)
}
function stepFlags(step: BuilderStep): string {
  const flags: string[] = []
  if (step.is_entry_step) flags.push('entry')
  if (step.is_fallback_step) flags.push('fallback')
  if (step.is_terminal) flags.push('terminal')
  return flags.length > 0 ? flags.join(' · ') : '—'
}

/* ---- Preview (trigger-chain reads) ---- */

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}
const previewKey = ref('new_visitor_welcome_drip')
const anchorDay = ref(todayIso())
const previewQuery = computed(() => ({
  key: previewKey.value,
  anchor: new Date(`${anchorDay.value}T09:00:00Z`).toISOString(),
}))
const previewItems = computed(() => {
  const fromJourneys = journeys.value.map((j: JourneyRow) => ({
    label: j.name,
    value: j.key,
  }))
  const seeds = [
    { label: 'New-visitor welcome drip', value: 'new_visitor_welcome_drip' },
    { label: 'New-convert drip', value: 'new_convert_drip' },
    { label: 'Newcomer weekly check-in', value: 'newcomer_weekly_checkin' },
  ]
  const seen = new Set(fromJourneys.map((i: { label: string; value: string }) => i.value))
  return [...fromJourneys, ...seeds.filter((s) => !seen.has(s.value))]
})
const {
  data: chainData,
  pending: chainPending,
  error: chainError,
  refresh: refreshChain,
} = await useAsyncData(
  'automations-trigger-chain',
  () =>
    api.get<{ data: TriggerChainView }>('/api/workflows/trigger-chain', {
      query: previewQuery.value,
    }),
  { watch: [previewQuery] },
)
const chain = computed(() => chainData.value?.data ?? null)

/* ---- Checklists (task templates fan out to tasks; editable via 0272) ---- */

const openTemplate = ref<string | null>(null)
const applyForm = ref<Record<string, { branch: string; baseDate: string }>>({})
const applying = ref(false)
const applyError = ref('')
const applyDone = ref('')

const { data: checklistTemplatesData, refresh: refreshChecklistTemplates } = useAsyncData<
  TaskTemplate[]
>(
  'automations-task-templates',
  async () => {
    try {
      const res = await api.get<{ data: TaskTemplate[] }>('/api/tasks/templates')
      return res.data ?? []
    } catch {
      return [...TASK_TEMPLATES]
    }
  },
  { default: () => [...TASK_TEMPLATES] },
)
const checklistTemplates = computed<TaskTemplate[]>(() => {
  const rows = checklistTemplatesData.value
  return rows && rows.length > 0 ? rows : [...TASK_TEMPLATES]
})
const canEditChecklist = computed(() => permissions.can(COLLECTIONS.tasks, 'update'))
const editTemplateOpen = ref(false)
const editTemplateId = ref('')
const editTemplateSaving = ref(false)
const editTemplateError = ref('')
const editTemplateForm = ref<{
  label: string
  description: string
  steps: Array<{ title: string; priority: string; dueOffsetDays: number | null }>
}>({ label: '', description: '', steps: [] })

function openChecklistEdit(template: TaskTemplate): void {
  editTemplateId.value = template.id
  editTemplateForm.value = {
    label: template.label,
    description: template.description,
    steps: template.steps.map((step) => ({
      title: step.title,
      priority: step.priority,
      dueOffsetDays: step.dueOffsetDays,
    })),
  }
  editTemplateError.value = ''
  editTemplateOpen.value = true
}
function addChecklistStep(): void {
  editTemplateForm.value.steps = [
    ...editTemplateForm.value.steps,
    { title: '', priority: 'normal', dueOffsetDays: null },
  ]
}
function removeChecklistStep(index: number): void {
  editTemplateForm.value.steps = editTemplateForm.value.steps.filter(
    (
      _step: { title: string; priority: string; dueOffsetDays: number | null },
      idx: number,
    ) => idx !== index,
  )
}
async function saveChecklistEdit(): Promise<void> {
  editTemplateError.value = ''
  if (editTemplateForm.value.label.trim() === '') {
    editTemplateError.value = 'Name the checklist.'
    return
  }
  if (editTemplateForm.value.steps.length === 0) {
    editTemplateError.value = 'Keep at least one step.'
    return
  }
  if (
    editTemplateForm.value.steps.some(
      (step: { title: string }) => step.title.trim() === '',
    )
  ) {
    editTemplateError.value = 'Each step needs a title.'
    return
  }
  editTemplateSaving.value = true
  try {
    await api.patch(`/api/tasks/templates/${editTemplateId.value}`, {
      label: editTemplateForm.value.label.trim(),
      description: editTemplateForm.value.description.trim(),
      steps: editTemplateForm.value.steps.map(
        (step: { title: string; priority: string; dueOffsetDays: number | null }) => {
          const offset = Number(step.dueOffsetDays)
          return {
            title: step.title.trim(),
            priority: (step.priority || 'normal') as 'low' | 'normal' | 'high' | 'urgent',
            dueOffsetDays:
              step.dueOffsetDays === null ||
              step.dueOffsetDays === undefined ||
              String(step.dueOffsetDays) === '' ||
              !Number.isFinite(offset)
                ? null
                : Math.trunc(offset),
          }
        },
      ),
    })
    editTemplateOpen.value = false
    await refreshChecklistTemplates()
  } catch (cause) {
    editTemplateError.value =
      (cause as { message?: string }).message ?? 'Could not save the checklist.'
  } finally {
    editTemplateSaving.value = false
  }
}

function draftFor(id: string): { branch: string; baseDate: string } {
  const found = applyForm.value[id]
  if (found) return found
  const draft = { branch: '', baseDate: '' }
  applyForm.value = { ...applyForm.value, [id]: draft }
  return draft
}
function stepsOf(template: TaskTemplate) {
  return expandTaskTemplate(template, null)
}
async function applyTemplate(id: string): Promise<void> {
  const draft = draftFor(id)
  if (draft.branch === '') {
    applyError.value = 'Choose the branch the tasks belong to.'
    return
  }
  applying.value = true
  applyError.value = ''
  applyDone.value = ''
  try {
    const res = await api.post<{ data: { created: number } }>(
      '/api/tasks/from-template',
      {
        template: id,
        branch: draft.branch,
        base_date: draft.baseDate === '' ? null : draft.baseDate,
      },
    )
    applyDone.value = `Created ${res.data.created} tasks.`
  } catch (cause) {
    applyError.value =
      (cause as { message?: string }).message ?? 'Could not apply the template'
  } finally {
    applying.value = false
  }
}

function statusColor(status: string): 'success' | 'warning' | 'neutral' | 'error' {
  if (status === 'active') return 'success'
  if (status === 'paused') return 'warning'
  if (status === 'failed' || status === 'blocked') return 'error'
  return 'neutral'
}
</script>

<template>
  <div>
    <PageHeader
      title="Automations"
      description="When X happens, do Y — step by step. Journeys (campaigns), wait-then-send timelines, run guardrails and task checklists in one studio."
    />
    <SectionHubTabs group="admin" active="/automations" />

    <UTabs
      :items="studioTabs"
      v-model="activeTab"
      @update:model-value="selectTab($event as StudioTab)"
    >
      <!-- Journeys: the campaign catalogue as trigger → steps → action -->
      <template #journeys>
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-base font-semibold" tabindex="-1">
                Journeys ({{ journeys.length }})
              </h2>
              <div class="ml-auto flex items-center gap-2">
                <USelect
                  v-model="statusFilter"
                  :items="[
                    { label: 'All statuses', value: 'all' },
                    { label: 'Active', value: 'active' },
                    { label: 'Paused', value: 'paused' },
                  ]"
                  size="sm"
                />
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  icon="i-lucide-refresh-cw"
                  label="Refresh"
                  @click="refreshJourneys()"
                />
              </div>
            </div>
          </template>
          <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
            Each journey is a trigger (the campaign key — joining a group, a weekly cron,
            an event window) plus its steps plus the send action. New journeys are board
            config shipped by migration, like the catalogue — ask in the
            <NuxtLink to="/campaigns" class="underline">campaign catalogue</NuxtLink>
            review; this studio builds and runs what exists.
          </p>
          <UAlert
            v-if="journeysError"
            color="error"
            variant="subtle"
            title="Could not load journeys"
            :description="journeysError.message"
          />
          <div v-else-if="journeysPending" class="flex justify-center py-10">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-gray-400"
            />
          </div>
          <p v-else-if="journeys.length === 0" class="text-sm text-gray-500">
            No journeys are seeded here yet.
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
                  <th class="px-3 py-2 font-medium">Journey</th>
                  <th class="px-3 py-2 font-medium">Trigger key</th>
                  <th class="px-3 py-2 font-medium">Status</th>
                  <th class="px-3 py-2 font-medium">Steps</th>
                  <th class="px-3 py-2 font-medium">Last run</th>
                  <th class="px-3 py-2 font-medium"><span class="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="j in journeys" :key="j.id">
                  <td class="px-3 py-2 font-medium">{{ j.name }}</td>
                  <td class="px-3 py-2 font-mono text-xs text-gray-500">{{ j.key }}</td>
                  <td class="px-3 py-2">
                    <UBadge :color="statusColor(j.status)" variant="subtle">{{
                      j.status
                    }}</UBadge>
                  </td>
                  <td class="px-3 py-2 tabular-nums">{{ j.step_count }}</td>
                  <td class="px-3 py-2 text-gray-500">
                    {{
                      j.last_run
                        ? `${j.last_run.status} · sent ${j.last_run.sent_count}`
                        : 'never run'
                    }}
                  </td>
                  <td class="px-3 py-2 text-right">
                    <UButton
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      label="Open"
                      :to="`/campaigns/${j.id}`"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>

      <!-- IF / ELSE rules: branching conditions + non-message actions -->
      <template #rules>
        <AutomationRulesPanel />
      </template>

      <!-- Builder: multi-step timeline editing on the shared registry -->
      <template #builder>
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-base font-semibold" tabindex="-1">Builder</h2>
              <USelect
                v-model="selectedJourneyId"
                :items="journeyItems"
                placeholder="Choose a journey…"
                size="sm"
                class="ml-auto min-w-64"
              />
            </div>
          </template>
          <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
            Wait → channel → gate per step, on the same rows the tick worker reads. Saving
            here moves the catalogue, the preview and the next run together.
          </p>
          <UAlert
            v-if="detailError"
            color="error"
            variant="subtle"
            title="Could not load the journey"
            :description="detailError.message"
          />
          <div v-else-if="detailPending" class="flex justify-center py-10">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-gray-400"
            />
          </div>
          <p v-else-if="!detail" class="text-sm text-gray-500">
            Choose a journey to edit its steps.
          </p>
          <ol v-else class="space-y-2">
            <li
              v-for="step in detail.steps"
              :key="step.id"
              class="rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
            >
              <div class="flex items-center gap-2">
                <span class="font-mono text-xs text-gray-500">{{ step.sequence }}</span>
                <span class="min-w-0 flex-1 truncate font-medium">{{ step.name }}</span>
                <UBadge
                  v-if="step.is_entry_step"
                  color="primary"
                  variant="subtle"
                  size="xs"
                >
                  entry · trigger fires here
                </UBadge>
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ step.delay_type
                  }}{{ step.delay_value ? ` ${step.delay_value}` : '' }}
                </UBadge>
                <UBadge color="neutral" variant="subtle" size="xs">{{
                  step.channel_key
                }}</UBadge>
                <UBadge
                  :color="step.active ? 'success' : 'neutral'"
                  variant="subtle"
                  size="xs"
                >
                  {{ step.active ? 'on' : 'off' }}
                </UBadge>
                <UButton
                  v-if="canEditSteps"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  :label="editingStepId === step.id ? 'Close' : 'Edit'"
                  @click="
                    editingStepId === step.id
                      ? (editingStepId = null)
                      : openStepEdit(step)
                  "
                />
              </div>
              <p class="mt-1 text-xs text-gray-500">
                Gate: {{ conditionText(step) }} · {{ stepFlags(step) }}
                <span v-if="step.template_approval_status">
                  · template {{ step.template_approval_status }}
                </span>
              </p>
              <div
                v-if="editingStepId === step.id"
                class="mt-2 grid gap-2 sm:grid-cols-2"
              >
                <UFormField label="Step name">
                  <UInput v-model="stepForm.name" class="w-full" />
                </UFormField>
                <UFormField label="Wait (days, blank keeps current)">
                  <UInput v-model="stepForm.wait" inputmode="numeric" class="w-full" />
                </UFormField>
                <div class="flex items-center gap-3">
                  <UCheckbox v-model="stepForm.active" label="Step active" />
                  <span class="text-xs text-gray-500">
                    Channel: {{ step.channel_key }} (fixed per step)
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <UButton
                    size="sm"
                    label="Save step"
                    :loading="stepSaving"
                    @click="saveStep()"
                  />
                  <span v-if="stepError" class="text-xs text-red-600">{{
                    stepError
                  }}</span>
                  <span v-if="stepDone" class="text-xs text-green-700">{{
                    stepDone
                  }}</span>
                </div>
              </div>
            </li>
          </ol>
          <p v-if="detail" class="mt-3 text-xs text-gray-500">
            Gates are worker-evaluated conditions (JSON on the row). Entry marks where the
            trigger fires; fallback runs when the channel is unavailable; terminal ends
            the journey. Template linkage never moves here.
          </p>
        </UCard>
      </template>

      <!-- Preview: trigger pill + wait-then-send spine -->
      <template #preview>
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-end gap-2">
              <h2 class="text-base font-semibold" tabindex="-1">Preview</h2>
              <UFormField label="Journey trigger" class="ml-auto min-w-64">
                <USelect v-model="previewKey" :items="previewItems" class="w-full" />
              </UFormField>
              <UFormField label="Anchor day">
                <UInput v-model="anchorDay" type="date" />
              </UFormField>
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-lucide-refresh-cw"
                label="Refresh"
                @click="refreshChain()"
              />
            </div>
          </template>
          <p class="mb-4 text-xs text-gray-500 dark:text-gray-400">
            Preview from {{ anchorDay }} — weekday pills shift with the anchor and the
            Lagos quiet-hours rule. Not a scheduled run. Weekday pills and sendable / held
            / blocked dots reuse the tick worker's consent and quiet-hours gates.
          </p>
          <UAlert
            v-if="chainError"
            color="error"
            variant="subtle"
            title="Could not load the preview"
            :description="chainError.message"
          />
          <div v-else-if="chainPending" class="flex justify-center py-10">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-gray-400"
            />
          </div>
          <template v-else-if="chain">
            <UAlert
              v-if="chain.nodes.length === 0"
              class="mb-4"
              color="info"
              variant="subtle"
              title="Sample workflow preview"
              description="No steps are configured for this journey yet — this is the sample trigger-chain layout. Configure steps in the Builder to replace it with live steps."
            />
            <WorkflowTriggerChain
              :chain="chain.nodes.length > 0 ? chain : SAMPLE_TRIGGER_CHAIN"
            />
          </template>
          <p v-else class="text-sm text-gray-500">No preview for this trigger yet.</p>
          <p class="mt-3 text-xs text-gray-500">
            Full step editing lives in the Builder tab; the read-only spine is on the
            <NuxtLink to="/communications/chains" class="underline"
              >workflow chain page</NuxtLink
            >.
          </p>
        </UCard>
      </template>

      <!-- Runs & guardrails: run log + consent gate + kill-switch state -->
      <template #runs>
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-base font-semibold" tabindex="-1">Runs &amp; guardrails</h2>
              <USelect
                v-model="selectedJourneyId"
                :items="journeyItems"
                placeholder="Choose a journey…"
                size="sm"
                class="ml-auto min-w-64"
              />
            </div>
          </template>
          <UAlert
            v-if="detail?.status === 'paused'"
            class="mb-4"
            color="warning"
            variant="subtle"
            title="Paused — the kill switch holds this journey"
            :description="`Paused${detail.paused_at ? ` at ${detail.paused_at}` : ''}${detail.pause_reason ? `: ${detail.pause_reason}` : ''}. Pending steps resume from next_step_at; nothing queued was deleted.`"
          />
          <div v-if="detail" class="mb-4 grid gap-3 text-sm sm:grid-cols-3">
            <div class="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-900">
              <p class="text-xs text-gray-500">Weekly cap per person</p>
              <p class="font-semibold tabular-nums">
                {{ detail.max_sends_per_person_per_week }}
              </p>
            </div>
            <div class="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-900">
              <p class="text-xs text-gray-500">SMS fallback after</p>
              <p class="font-semibold tabular-nums">
                {{ detail.fallback_sms_after_hours }}h
              </p>
            </div>
            <div class="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-900">
              <p class="text-xs text-gray-500">Quiet hours</p>
              <p class="font-semibold">
                {{
                  detail.quiet_hours_override
                    ? 'Operational-essential override'
                    : 'Held to 08:00'
                }}
              </p>
            </div>
          </div>
          <div v-if="detail && detailPreview.has_run" class="mb-4 text-sm">
            <p class="text-gray-600 dark:text-gray-300">
              Last consent gate: {{ detailPreview.eligible_count }} eligible of
              {{ detailPreview.audience_size }} ({{ detailPreview.excluded_count }}
              excluded).
            </p>
          </div>
          <div v-if="detail" class="overflow-x-auto">
            <table
              v-table-standard
              class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
            >
              <thead>
                <tr
                  class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  <th class="px-3 py-2 font-medium">Window</th>
                  <th class="px-3 py-2 font-medium">Status</th>
                  <th class="px-3 py-2 font-medium">Sent</th>
                  <th class="px-3 py-2 font-medium">Delivered</th>
                  <th class="px-3 py-2 font-medium">Failed</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="run in detail.runs" :key="run.id">
                  <td class="px-3 py-2 font-mono text-xs">
                    {{ run.window_start ?? '—' }}
                  </td>
                  <td class="px-3 py-2">
                    <UBadge :color="statusColor(run.status)" variant="subtle">{{
                      run.status
                    }}</UBadge>
                  </td>
                  <td class="px-3 py-2 tabular-nums">{{ run.sent_count }}</td>
                  <td class="px-3 py-2 tabular-nums">{{ run.delivered_count }}</td>
                  <td class="px-3 py-2 tabular-nums">{{ run.failed_count }}</td>
                </tr>
              </tbody>
            </table>
            <p v-if="detail.runs.length === 0" class="py-3 text-sm text-gray-500">
              No runs recorded yet.
            </p>
          </div>
          <p v-else class="text-sm text-gray-500">Choose a journey to see its runs.</p>
          <p class="mt-3 text-xs text-gray-500">
            Pausing is the audited kill switch on the
            <NuxtLink
              :to="detail ? `/campaigns/${detail.id}` : '/campaigns'"
              class="underline"
              >campaign detail page</NuxtLink
            >
            (area admin only) — pausing holds queued rows without deleting them.
          </p>
        </UCard>
      </template>

      <!-- Checklists: "steps to do something" fan out into tasks -->
      <template #checklists>
        <div class="grid gap-3 lg:grid-cols-2">
          <UCard v-for="template in checklistTemplates" :key="template.id">
            <template #header>
              <div class="flex w-full items-center gap-2">
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center gap-2 text-left"
                  @click="
                    openTemplate = openTemplate === template.id ? null : template.id
                  "
                >
                  <span class="font-semibold">{{ template.label }}</span>
                  <UBadge color="neutral" variant="subtle" class="ml-auto">
                    {{ template.steps.length }} steps
                  </UBadge>
                  <UIcon
                    :name="
                      openTemplate === template.id
                        ? 'i-lucide-chevron-up'
                        : 'i-lucide-chevron-down'
                    "
                    class="size-4 shrink-0 text-gray-400"
                  />
                </button>
                <UButton
                  v-if="canEditChecklist"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-pencil"
                  :aria-label="`Edit ${template.label}`"
                  @click="openChecklistEdit(template)"
                />
              </div>
            </template>
            <p class="text-sm text-gray-500">{{ template.description }}</p>
            <ol v-if="openTemplate === template.id" class="mt-3 space-y-1.5">
              <li
                v-for="(step, index) in stepsOf(template)"
                :key="index"
                class="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 text-sm dark:bg-gray-900"
              >
                <span class="font-mono text-xs text-gray-500">{{ index + 1 }}</span>
                <span class="min-w-0 flex-1 truncate">{{ step.title }}</span>
                <UBadge color="neutral" variant="subtle" size="xs">{{
                  step.priority
                }}</UBadge>
              </li>
            </ol>
            <div v-if="canApplyTasks" class="mt-3 flex flex-wrap items-end gap-2">
              <UFormField label="Branch" class="min-w-40 flex-1">
                <USelect
                  v-model="draftFor(template.id).branch"
                  :items="branchOptions"
                  placeholder="Choose a branch…"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Anchor date (optional)">
                <UInput v-model="draftFor(template.id).baseDate" type="date" />
              </UFormField>
              <UButton
                size="sm"
                label="Create tasks"
                :loading="applying"
                @click="applyTemplate(template.id)"
              />
            </div>
            <p v-if="applyError" class="mt-2 text-xs text-red-600">{{ applyError }}</p>
            <p v-if="applyDone" class="mt-2 text-xs text-green-700">{{ applyDone }}</p>
          </UCard>
        </div>
        <p class="mt-3 text-xs text-gray-500">
          Checklists are the staff half of automation: the same fan-out as the
          <NuxtLink to="/workflows" class="underline">workflows page</NuxtLink>, worked as
          tasks on the Tasks page.
        </p>
      </template>
    </UTabs>

    <UModal
      v-model:open="editTemplateOpen"
      title="Edit checklist"
      description="Changes apply to every future task run created from this checklist."
      :dismissible="false"
    >
      <template #body>
        <div class="space-y-3">
          <UFormField label="Checklist name" required>
            <UInput v-model="editTemplateForm.label" class="w-full" />
          </UFormField>
          <UFormField label="Description" required>
            <UTextarea v-model="editTemplateForm.description" :rows="2" class="w-full" />
          </UFormField>
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <p class="text-sm font-medium">Steps</p>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-plus"
                label="Add step"
                @click="addChecklistStep"
              />
            </div>
            <div
              v-for="(step, index) in editTemplateForm.steps"
              :key="index"
              class="grid gap-2 rounded-lg border border-gray-200 p-2 sm:grid-cols-[1fr_120px_110px_auto] dark:border-gray-800"
            >
              <UInput
                v-model="step.title"
                placeholder="Step title"
                :aria-label="`Step ${index + 1} title`"
              />
              <USelect
                v-model="step.priority"
                :items="[
                  { label: 'Low', value: 'low' },
                  { label: 'Normal', value: 'normal' },
                  { label: 'High', value: 'high' },
                  { label: 'Urgent', value: 'urgent' },
                ]"
                class="w-full"
                :aria-label="`Step ${index + 1} priority`"
              />
              <UInput
                v-model.number="step.dueOffsetDays"
                type="number"
                placeholder="Offset days"
                :aria-label="`Step ${index + 1} due offset days`"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                :aria-label="`Remove step ${index + 1}`"
                :disabled="editTemplateForm.steps.length <= 1"
                @click="removeChecklistStep(index)"
              />
            </div>
          </div>
          <p v-if="editTemplateError !== ''" class="text-sm text-red-600">
            {{ editTemplateError }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="editTemplateOpen = false"
          />
          <UButton
            label="Save checklist"
            icon="i-lucide-save"
            :loading="editTemplateSaving"
            @click="saveChecklistEdit"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
