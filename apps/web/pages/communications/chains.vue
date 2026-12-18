<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { TriggerChainView } from '~/components/WorkflowTriggerChain.vue'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import { SAMPLE_TRIGGER_CHAIN } from '~/utils/workflow-sample'

/**
 * Workflow trigger-chain preview (AFC-868, sample: Upon Joining a Group).
 *
 * Read-only renderer for the wait-then-send spine of one campaign: the
 * trigger pill plus one card per step with its wait label, channel icon,
 * weekday pill and sendable/held/blocked dot. The dots reuse the comms
 * consent and quiet-hours rules (same window and gates as the campaign
 * tick); step editing is not offered here — builder editing stays in
 * AFC-586 scope.
 *
 * Stated choice: the weekday pills are a PREVIEW from the anchor date
 * (default today), not a scheduled run. Before a campaign has steps the
 * spine says so instead of inventing nodes.
 */

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const router = useRouter()

const CHAIN_KEYS = [
  { label: 'New-visitor welcome drip', value: 'new_visitor_welcome_drip' },
  { label: 'New-convert drip', value: 'new_convert_drip' },
  { label: 'Newcomer weekly check-in', value: 'newcomer_weekly_checkin' },
]

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

const chainKey = ref(queryParam('key') ?? 'new_visitor_welcome_drip')
const anchorDay = ref(queryParam('anchor') ?? todayIso())

/** Same-page strip navigation (AFC-588 pattern): query-only, sync the form. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const keyNext = typeof next.key === 'string' ? next.key : null
    if (keyNext && keyNext !== chainKey.value) chainKey.value = keyNext
    const anchorNext = typeof next.anchor === 'string' ? next.anchor : null
    if (anchorNext && anchorNext !== anchorDay.value) anchorDay.value = anchorNext
  },
)

const query = computed(() => ({
  key: chainKey.value,
  anchor: new Date(`${anchorDay.value}T09:00:00Z`).toISOString(),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'workflow-trigger-chain',
  () =>
    api.get<{ data: TriggerChainView }>('/api/workflows/trigger-chain', {
      query: query.value,
    }),
  { watch: [query] },
)

const chain = computed(() => data.value?.data ?? null)

function applyFilters(): void {
  router.push({
    query: { ...route.query, key: chainKey.value, anchor: anchorDay.value },
  })
}

const permissions = usePermissions()
const canEditChain = computed(() => permissions.can(COLLECTIONS.communications, 'create'))
const editingStep = ref<Record<string, unknown> | null>(null)
const stepForm = ref({ name: '', wait: '', channelOn: true, active: true })
const stepSaving = ref(false)
const stepError = ref('')
const stepDone = ref('')

function openStepEdit(node: Record<string, unknown>): void {
  const wait = (node as { wait_days?: number | null }).wait_days
  editingStep.value = node
  stepForm.value = {
    name: String((node as { name?: unknown }).name ?? ''),
    wait: wait === null || wait === undefined ? '' : String(wait),
    channelOn: true,
    active: true,
  }
  stepError.value = ''
  stepDone.value = ''
}

async function saveStep(): Promise<void> {
  if (!editingStep.value) return
  stepSaving.value = true
  stepError.value = ''
  stepDone.value = ''
  try {
    const id = String(
      (editingStep.value as { step_id?: unknown; sequence?: unknown }).step_id ??
        (editingStep.value as { sequence?: unknown }).sequence ??
        '',
    )
    if (!id) {
      stepError.value = 'This step has no id to save to.'
      return
    }
    const wait = stepForm.value.wait.trim()
    await api.patch(`/api/workflows/trigger-chain/steps/${id}`, {
      name: stepForm.value.name.trim() || undefined,
      ...(wait === '' ? {} : { delay_value: wait }),
      channel_enabled: stepForm.value.channelOn,
      active: stepForm.value.active,
    })
    stepDone.value = 'Step saved. Preview refreshes from the same registry.'
    editingStep.value = null
    await refresh()
  } catch (cause) {
    stepError.value =
      (cause as { message?: string }).message ?? 'Could not save the step.'
  } finally {
    stepSaving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Workflow trigger chain"
      description="Wait-then-send spine for one campaign. Steps edit in place — name, wait, channel and gate — on the same registry the tick worker reads."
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
    <SectionHubTabs group="communications" active="/communications/chains" />

    <PermissionGate :collection="COLLECTIONS.communications" action="read">
      <div class="mb-4 grid max-w-2xl gap-3 sm:grid-cols-2">
        <UFormField label="Campaign">
          <USelect
            v-model="chainKey"
            :items="CHAIN_KEYS"
            class="w-full"
            @update:model-value="applyFilters()"
          />
        </UFormField>
        <UFormField label="Anchor date (preview only)">
          <UInput
            v-model="anchorDay"
            type="date"
            class="w-full"
            @update:model-value="applyFilters()"
          />
        </UFormField>
      </div>

      <UAlert
        v-if="error"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Could not load the trigger chain"
        :description="error.message"
      />

      <div v-if="pending" class="mt-8 flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <UCard v-else-if="chain">
        <template #header>
          <h2 class="text-base font-semibold" tabindex="-1">
            {{ chain.campaign_name }}
          </h2>
        </template>
        <p class="mb-4 text-xs text-gray-500 dark:text-gray-400">
          Preview from {{ anchorDay }} — weekday pills shift with the anchor and the Lagos
          quiet-hours rule. Not a scheduled run. Steps edit in place below.
        </p>
        <template v-if="chain.nodes.length > 0">
          <WorkflowTriggerChain :chain="chain" />
        </template>
        <template v-else>
          <UAlert
            class="mb-4"
            color="info"
            variant="subtle"
            title="Sample workflow preview"
            description="This journey has no configured steps yet. Here is the sample trigger-chain layout — purple trigger pill, dotted spine and wait-then-send cards. Add steps in the Builder to replace the sample with live configuration."
          />
          <WorkflowTriggerChain :chain="SAMPLE_TRIGGER_CHAIN" />
        </template>
        <div
          v-if="canEditChain"
          class="mt-4 border-t border-gray-100 pt-4 dark:border-gray-800"
        >
          <h3 class="text-sm font-semibold">Edit steps</h3>
          <ul class="mt-2 space-y-2">
            <li
              v-for="node in chain.nodes"
              :key="node.sequence"
              class="flex items-center justify-between gap-2 rounded-lg border border-gray-100 px-3 py-2 text-sm dark:border-gray-800"
            >
              <span class="min-w-0 truncate">
                <span class="font-mono text-xs text-gray-500">{{ node.sequence }}.</span>
                {{ node.name }}
                <span class="text-xs text-gray-500">· {{ node.wait_label }}</span>
              </span>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-pencil"
                :aria-label="`Edit step ${node.sequence}`"
                @click="openStepEdit(node as unknown as Record<string, unknown>)"
              />
            </li>
          </ul>
          <p v-if="stepDone" class="mt-2 text-sm text-green-700">{{ stepDone }}</p>
        </div>
      </UCard>

      <UModal v-model:open="editingStep" title="Edit chain step">
        <template #body>
          <div class="space-y-4">
            <UAlert
              v-if="stepError"
              color="error"
              variant="subtle"
              :description="stepError"
            />
            <UFormField label="Name" required>
              <UInput v-model="stepForm.name" class="w-full" />
            </UFormField>
            <UFormField label="Wait (days)" hint="Blank keeps the current wait">
              <UInput v-model="stepForm.wait" inputmode="numeric" class="w-full" />
            </UFormField>
            <UFormField label="Channel">
              <UCheckbox
                v-model="stepForm.channelOn"
                label="Channel enabled"
                name="step-channel"
              />
            </UFormField>
            <UFormField label="Active">
              <UCheckbox
                v-model="stepForm.active"
                label="Step active"
                name="step-active"
              />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="editingStep = null"
            />
            <UButton label="Save step" :loading="stepSaving" @click="saveStep" />
          </div>
        </template>
      </UModal>
    </PermissionGate>
  </div>
</template>
