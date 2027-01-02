<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import WorkflowRulePreview from '~/components/WorkflowRulePreview.vue'

interface RuleCondition {
  field: string
  operator: string
  value: string
  value2?: string
}
interface RuleAction {
  type: 'set_status' | 'add_to_group'
  field?: 'status' | 'membership_status'
  value?: string
  department?: string
  role?: string
}
interface RuleRow {
  id: string
  name: string
  description: string | null
  branch: string | null
  trigger_type: string
  conditions: RuleCondition[]
  condition_match: 'all' | 'any'
  if_actions: RuleAction[]
  else_actions: RuleAction[]
  status: string
  last_run_at: string | null
  last_run_summary: Record<string, unknown> | null
}
interface RunSummary {
  dry_run: boolean
  matched: number
  others: number
  actions_applied: number
  actions_skipped: number
  actions_failed: number
  samples: Array<{ id: string; name: string; branch: string | null; matched: boolean }>
  failures: string[]
}

const api = useApi()
const permissions = usePermissions()
const { branchOptions } = useBranchOptions()
const canManage = computed(() => permissions.can(COLLECTIONS.people, 'update'))

const {
  data: rulesData,
  pending,
  error,
  refresh,
} = await useAsyncData('automation-rules-list', () =>
  api
    .get<{ data: RuleRow[] }>('/api/automation-rules')
    .catch(() => ({ data: [] as RuleRow[] })),
)
const rules = computed<RuleRow[]>(() => rulesData.value?.data ?? [])

const { data: departmentsData } = await useAsyncData('automation-rules-departments', () =>
  api
    .get<{ data: Array<{ id: string; name: string }> }>('/api/departments', {
      query: { limit: 200, status: 'active' },
    })
    .catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
)
const departments = computed(() => departmentsData.value?.data ?? [])
const departmentOptions = computed(() =>
  departments.value.map((department: { id: string; name: string }) => ({
    label: department.name,
    value: department.id,
  })),
)
const departmentNames = computed<Record<string, string>>(() =>
  Object.fromEntries(
    departments.value.map((department: { id: string; name: string }) => [
      department.id,
      department.name,
    ]),
  ),
)
const branchNames = computed<Record<string, string>>(() =>
  Object.fromEntries(
    branchOptions.value.map((branch: { label: string; value: string }) => [
      branch.value,
      branch.label,
    ]),
  ),
)

const triggerOptions = [
  { label: 'Manual run', value: 'manual' },
  { label: 'When a person is added', value: 'person_created' },
  { label: 'When a person is updated', value: 'person_updated' },
  { label: 'Scheduled (manual run for now)', value: 'scheduled' },
]
const statusOptions = [
  { label: 'Draft', value: 'draft' },
  { label: 'Active', value: 'active' },
  { label: 'Paused', value: 'paused' },
]
const fieldOptions = [
  { label: 'Age', value: 'age' },
  { label: 'Person status', value: 'status' },
  { label: 'Membership status', value: 'membership_status' },
  { label: 'Person type', value: 'person_type' },
  { label: 'Gender', value: 'gender' },
  { label: 'Branch', value: 'branch' },
]
const personStatusOptions = [
  'active',
  'retired',
  'archived',
  'deceased',
  'left',
  'unknown',
  'disciplined',
].map((value) => ({ label: value.replaceAll('_', ' '), value }))
const membershipStatusOptions = [
  'member',
  'regular_attendee',
  'visitor',
  'youth',
  'child',
  'staff',
  'inactive',
].map((value) => ({ label: value.replaceAll('_', ' '), value }))
const personTypeOptions = ['member', 'visitor'].map((value) => ({
  label: value,
  value,
}))
const genderOptions = ['male', 'female', 'unspecified'].map((value) => ({
  label: value,
  value,
}))
const actionTypeOptions = [
  { label: 'Change status', value: 'set_status' },
  { label: 'Add to group / department', value: 'add_to_group' },
]
const actionFieldOptions = [
  { label: 'Person status', value: 'status' },
  { label: 'Membership status', value: 'membership_status' },
]
const roleOptions = ['member', 'assistant', 'secretary', 'treasurer'].map((value) => ({
  label: value,
  value,
}))

function operatorsFor(field: string): Array<{ label: string; value: string }> {
  return field === 'age'
    ? [
        { label: 'at least (≥)', value: 'gte' },
        { label: 'at most (≤)', value: 'lte' },
        { label: 'between', value: 'between' },
        { label: 'equals', value: 'equals' },
        { label: 'not equals', value: 'not_equals' },
      ]
    : [
        { label: 'equals', value: 'equals' },
        { label: 'not equals', value: 'not_equals' },
      ]
}
function valueOptionsFor(field: string) {
  if (field === 'status') return personStatusOptions
  if (field === 'membership_status') return membershipStatusOptions
  if (field === 'person_type') return personTypeOptions
  if (field === 'gender') return genderOptions
  if (field === 'branch') return branchOptions.value
  return []
}
function actionValueOptions(field: string | undefined) {
  return field === 'status' ? personStatusOptions : membershipStatusOptions
}

const actionError = ref('')
const showBuilder = ref(false)
const editing = ref<RuleRow | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  name: '',
  description: '',
  branch: '',
  trigger_type: 'manual',
  condition_match: 'all' as 'all' | 'any',
  conditions: [] as RuleCondition[],
  if_actions: [] as RuleAction[],
  else_actions: [] as RuleAction[],
  status: 'draft',
})

function openCreate(): void {
  editing.value = null
  formError.value = ''
  Object.assign(form, {
    name: '',
    description: '',
    branch: '',
    trigger_type: 'manual',
    condition_match: 'all',
    conditions: [],
    if_actions: [],
    else_actions: [],
    status: 'draft',
  })
  showBuilder.value = true
}
function openEdit(rule: RuleRow): void {
  editing.value = rule
  formError.value = ''
  Object.assign(form, {
    name: rule.name,
    description: rule.description ?? '',
    branch: rule.branch ?? '',
    trigger_type: rule.trigger_type,
    condition_match: rule.condition_match,
    conditions: rule.conditions.map((condition) => ({ ...condition })),
    if_actions: rule.if_actions.map((action) => ({ ...action })),
    else_actions: rule.else_actions.map((action) => ({ ...action })),
    status: rule.status,
  })
  showBuilder.value = true
}
function addCondition(): void {
  form.conditions.push({ field: 'age', operator: 'gte', value: '18' })
}
function removeCondition(index: number): void {
  form.conditions.splice(index, 1)
}
function changeConditionField(index: number, field: string): void {
  const condition = form.conditions[index]
  if (!condition) return
  condition.field = field
  condition.operator = field === 'age' ? 'gte' : 'equals'
  condition.value =
    field === 'age'
      ? '18'
      : field === 'status'
        ? 'active'
        : field === 'membership_status'
          ? 'member'
          : field === 'person_type'
            ? 'visitor'
            : field === 'gender'
              ? 'male'
              : (branchOptions.value[0]?.value ?? '')
  condition.value2 = undefined
}
function addAction(list: RuleAction[]): void {
  list.push({ type: 'set_status', field: 'membership_status', value: 'member' })
}
function removeAction(list: RuleAction[], index: number): void {
  list.splice(index, 1)
}
function changeActionType(action: RuleAction, type: string): void {
  if (type === 'add_to_group') {
    action.type = 'add_to_group'
    action.field = undefined
    action.value = undefined
    action.department = departmentOptions.value[0]?.value ?? ''
    action.role = 'member'
  } else {
    action.type = 'set_status'
    action.field = 'membership_status'
    action.value = 'member'
    action.department = undefined
    action.role = undefined
  }
}
function changeActionField(action: RuleAction, field: string): void {
  action.field = field as 'status' | 'membership_status'
  action.value = field === 'status' ? 'active' : 'member'
}

async function saveRule(): Promise<void> {
  formError.value = ''
  if (form.name.trim() === '') {
    formError.value = 'Give the rule a name.'
    return
  }
  saving.value = true
  try {
    const payload = {
      ...(editing.value ? { id: editing.value.id } : {}),
      name: form.name.trim(),
      description: form.description.trim() || null,
      branch: form.branch || null,
      trigger_type: form.trigger_type,
      conditions: form.conditions,
      condition_match: form.condition_match,
      if_actions: form.if_actions,
      else_actions: form.else_actions,
      status: form.status,
    }
    await api.post('/api/automation-rules', payload)
    showBuilder.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the automation rule.'
  } finally {
    saving.value = false
  }
}

async function deleteRule(rule: RuleRow): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Delete the automation rule "${rule.name}"?`)
  ) {
    return
  }
  actionError.value = ''
  try {
    await api.remove(`/api/automation-rules/${rule.id}`)
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not delete the rule.'
  }
}

const runRule = ref<RuleRow | null>(null)
const showRun = computed({
  get: () => runRule.value !== null,
  set: (open: boolean) => {
    if (!open) runRule.value = null
  },
})
const runSummary = ref<RunSummary | null>(null)
const runLoading = ref(false)
const runError = ref('')

function openRun(rule: RuleRow): void {
  runRule.value = rule
  runSummary.value = null
  runError.value = ''
  void previewRule()
}
async function previewRule(): Promise<void> {
  if (!runRule.value) return
  runLoading.value = true
  runError.value = ''
  try {
    const response = await api.post<{ data: RunSummary }>(
      `/api/automation-rules/${runRule.value.id}/run`,
      { confirm: false },
    )
    runSummary.value = response.data
  } catch (cause) {
    runError.value =
      (cause as { message?: string }).message ?? 'Could not preview matching people.'
  } finally {
    runLoading.value = false
  }
}
async function applyRule(): Promise<void> {
  if (!runRule.value) return
  const matched = runSummary.value?.matched ?? 0
  const others = runSummary.value?.others ?? 0
  const elseCount = runRule.value.else_actions.length > 0 ? others : 0
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `Apply "${runRule.value.name}" to ${matched} matching person(s)${elseCount > 0 ? ` and ${elseCount} non-matching person(s) via the ELSE branch` : ''}?`,
    )
  ) {
    return
  }
  runLoading.value = true
  runError.value = ''
  try {
    const response = await api.post<{ data: RunSummary }>(
      `/api/automation-rules/${runRule.value.id}/run`,
      { confirm: true },
    )
    runSummary.value = response.data
    await refresh()
  } catch (cause) {
    runError.value =
      (cause as { message?: string }).message ?? 'Could not run the automation rule.'
  } finally {
    runLoading.value = false
  }
}

function statusColor(status: string): 'success' | 'warning' | 'neutral' {
  if (status === 'active') return 'success'
  if (status === 'paused') return 'warning'
  return 'neutral'
}
</script>

<template>
  <div>
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold" tabindex="-1">IF / ELSE automation rules</h2>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-300">
          Workflows are not only for messages. Branch on a condition and apply actions
          such as changing a person's status or membership status, or adding them to a
          group/department. Preview matches before applying.
        </p>
      </div>
      <UButton
        v-if="canManage"
        icon="i-lucide-plus"
        label="New rule"
        @click="openCreate"
      />
    </div>

    <UAlert
      v-if="error"
      class="mt-3"
      color="error"
      variant="subtle"
      title="Could not load automation rules"
      :description="error.message"
    />
    <UAlert
      v-if="actionError"
      class="mt-3"
      color="error"
      variant="subtle"
      :description="actionError"
    />
    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-8"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <EmptyState
      v-else-if="rules.length === 0"
      class="mt-4"
      title="No IF / ELSE rules yet"
      description="Create a rule to branch on age, status, membership status, person type, gender or branch, then change status or add people to a group/department."
    />
    <div v-else class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard v-for="rule in rules" :key="rule.id">
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">{{ rule.name }}</h3>
              <p v-if="rule.description" class="mt-0.5 text-xs text-gray-500">
                {{ rule.description }}
              </p>
              <p class="mt-0.5 text-xs text-gray-500">
                Scope:
                {{
                  rule.branch ? (branchNames[rule.branch] ?? rule.branch) : 'All branches'
                }}
              </p>
            </div>
            <UBadge :color="statusColor(rule.status)" variant="subtle">
              {{ rule.status }}
            </UBadge>
          </div>
        </template>
        <WorkflowRulePreview
          :rule="rule"
          :branch-names="branchNames"
          :department-names="departmentNames"
        />
        <div
          class="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 dark:border-gray-800"
        >
          <UButton
            v-if="canManage"
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-pencil"
            label="Edit"
            @click="openEdit(rule)"
          />
          <UButton
            v-if="canManage"
            size="xs"
            icon="i-lucide-play"
            label="Preview & run"
            @click="openRun(rule)"
          />
          <UButton
            v-if="canManage"
            size="xs"
            color="error"
            variant="ghost"
            icon="i-lucide-trash-2"
            label="Delete"
            @click="deleteRule(rule)"
          />
          <span v-if="rule.last_run_at" class="ml-auto text-xs text-gray-500">
            Last run {{ rule.last_run_at.slice(0, 10) }}
            <template v-if="rule.last_run_summary">
              · matched {{ rule.last_run_summary.matched ?? 0 }}
            </template>
          </span>
        </div>
      </UCard>
    </div>

    <UModal
      v-model:open="showBuilder"
      :title="editing ? 'Edit IF / ELSE rule' : 'New IF / ELSE rule'"
      :dismissible="false"
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            v-if="formError"
            color="error"
            variant="subtle"
            :description="formError"
          />
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Rule name" required>
              <UInput
                v-model="form.name"
                placeholder="e.g. Assign new adults to membership"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Trigger">
              <USelect
                v-model="form.trigger_type"
                :items="triggerOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Description">
              <UInput v-model="form.description" class="w-full" />
            </UFormField>
            <UFormField
              label="Branch scope"
              hint="Blank = all branches (area staff only)"
            >
              <USelect
                v-model="form.branch"
                :items="[{ label: 'All branches', value: '' }, ...branchOptions]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Status">
              <USelect v-model="form.status" :items="statusOptions" class="w-full" />
            </UFormField>
            <UFormField label="Condition match">
              <USelect
                v-model="form.condition_match"
                :items="[
                  { label: 'Match ALL conditions (AND)', value: 'all' },
                  { label: 'Match ANY condition (OR)', value: 'any' },
                ]"
                class="w-full"
              />
            </UFormField>
          </div>

          <section class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">IF — conditions</h3>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-plus"
                label="Add condition"
                @click="addCondition"
              />
            </div>
            <p v-if="form.conditions.length === 0" class="mt-2 text-xs text-gray-500">
              No conditions: the rule matches everyone in the selected branch scope.
            </p>
            <div v-else class="mt-3 space-y-2">
              <div
                v-for="(condition, index) in form.conditions"
                :key="`condition-${index}`"
                class="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]"
              >
                <USelect
                  :model-value="condition.field"
                  :items="fieldOptions"
                  aria-label="Condition field"
                  @update:model-value="changeConditionField(index, String($event))"
                />
                <USelect
                  v-model="condition.operator"
                  :items="operatorsFor(condition.field)"
                  aria-label="Condition operator"
                />
                <USelect
                  v-if="valueOptionsFor(condition.field).length > 0"
                  v-model="condition.value"
                  :items="valueOptionsFor(condition.field)"
                  aria-label="Condition value"
                />
                <UInput
                  v-else
                  v-model="condition.value"
                  type="number"
                  min="0"
                  aria-label="Age value"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-trash-2"
                  aria-label="Remove condition"
                  @click="removeCondition(index)"
                />
                <UFormField
                  v-if="condition.field === 'age' && condition.operator === 'between'"
                  label="Maximum age"
                  class="sm:col-span-2"
                >
                  <UInput
                    v-model="condition.value2"
                    type="number"
                    min="0"
                    class="w-full"
                  />
                </UFormField>
              </div>
            </div>
          </section>

          <section class="rounded-lg border border-green-200 p-3 dark:border-green-900">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-sm font-semibold text-green-800 dark:text-green-200">
                THEN — actions when IF is true
              </h3>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-plus"
                label="Add action"
                @click="addAction(form.if_actions)"
              />
            </div>
            <p v-if="form.if_actions.length === 0" class="mt-2 text-xs text-gray-500">
              No YES actions yet.
            </p>
            <div v-else class="mt-3 space-y-2">
              <div
                v-for="(action, index) in form.if_actions"
                :key="`if-action-${index}`"
                class="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]"
              >
                <USelect
                  :model-value="action.type"
                  :items="actionTypeOptions"
                  aria-label="Action type"
                  @update:model-value="changeActionType(action, String($event))"
                />
                <template v-if="action.type === 'set_status'">
                  <USelect
                    :model-value="action.field"
                    :items="actionFieldOptions"
                    aria-label="Status field"
                    @update:model-value="changeActionField(action, String($event))"
                  />
                  <USelect
                    v-model="action.value"
                    :items="actionValueOptions(action.field)"
                    aria-label="Status value"
                  />
                </template>
                <template v-else>
                  <USelect
                    v-model="action.department"
                    :items="departmentOptions"
                    placeholder="Choose group/department"
                    aria-label="Department"
                  />
                  <USelect
                    v-model="action.role"
                    :items="roleOptions"
                    aria-label="Group role"
                  />
                </template>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-trash-2"
                  aria-label="Remove action"
                  @click="removeAction(form.if_actions, index)"
                />
              </div>
            </div>
          </section>

          <section class="rounded-lg border border-red-200 p-3 dark:border-red-900">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-sm font-semibold text-red-800 dark:text-red-200">
                ELSE — actions when IF is false (optional)
              </h3>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-plus"
                label="Add else action"
                @click="addAction(form.else_actions)"
              />
            </div>
            <p v-if="form.else_actions.length === 0" class="mt-2 text-xs text-gray-500">
              Do nothing for non-matching people.
            </p>
            <div v-else class="mt-3 space-y-2">
              <div
                v-for="(action, index) in form.else_actions"
                :key="`else-action-${index}`"
                class="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]"
              >
                <USelect
                  :model-value="action.type"
                  :items="actionTypeOptions"
                  aria-label="Else action type"
                  @update:model-value="changeActionType(action, String($event))"
                />
                <template v-if="action.type === 'set_status'">
                  <USelect
                    :model-value="action.field"
                    :items="actionFieldOptions"
                    aria-label="Else status field"
                    @update:model-value="changeActionField(action, String($event))"
                  />
                  <USelect
                    v-model="action.value"
                    :items="actionValueOptions(action.field)"
                    aria-label="Else status value"
                  />
                </template>
                <template v-else>
                  <USelect
                    v-model="action.department"
                    :items="departmentOptions"
                    placeholder="Choose group/department"
                    aria-label="Else department"
                  />
                  <USelect
                    v-model="action.role"
                    :items="roleOptions"
                    aria-label="Else group role"
                  />
                </template>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-trash-2"
                  aria-label="Remove else action"
                  @click="removeAction(form.else_actions, index)"
                />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            :disabled="saving"
            @click="showBuilder = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save rule"
            :loading="saving"
            @click="saveRule"
          />
        </div>
      </template>
    </UModal>

    <UModal :dismissible="false" v-model:open="showRun" title="Preview & run rule">
      <template #body>
        <div v-if="runRule" class="space-y-4">
          <WorkflowRulePreview
            :rule="runRule"
            :branch-names="branchNames"
            :department-names="departmentNames"
          />
          <UAlert
            v-if="runError"
            color="error"
            variant="subtle"
            :description="runError"
          />
          <div
            v-if="runLoading && !runSummary"
            role="status"
            aria-live="polite"
            aria-label="Loading"
            class="flex justify-center py-4"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-5 animate-spin text-gray-400"
            />
          </div>
          <template v-else-if="runSummary">
            <div class="grid grid-cols-3 gap-2 text-center">
              <div class="rounded-lg bg-green-50 p-2 dark:bg-green-950/30">
                <p class="text-xl font-bold tabular-nums">{{ runSummary.matched }}</p>
                <p class="text-xs text-gray-500">IF matched</p>
              </div>
              <div class="rounded-lg bg-red-50 p-2 dark:bg-red-950/30">
                <p class="text-xl font-bold tabular-nums">{{ runSummary.others }}</p>
                <p class="text-xs text-gray-500">ELSE (others)</p>
              </div>
              <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-900">
                <p class="text-xl font-bold tabular-nums">
                  {{ runSummary.actions_applied }}
                </p>
                <p class="text-xs text-gray-500">Actions applied</p>
              </div>
            </div>
            <UAlert
              v-if="!runSummary.dry_run && runSummary.actions_failed > 0"
              color="warning"
              variant="subtle"
              :description="`${runSummary.actions_failed} action(s) failed${runSummary.failures.length ? `: ${runSummary.failures.join('; ')}` : ''}`"
            />
            <p
              v-if="
                runRule.else_actions.length > 0 &&
                runSummary.others > 0 &&
                runSummary.dry_run
              "
              class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
            >
              ELSE actions will apply to {{ runSummary.others }} non-matching person(s).
            </p>
            <div v-if="runSummary.samples.length > 0">
              <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Sample people
              </p>
              <ul class="mt-1 space-y-1 text-sm">
                <li
                  v-for="sample in runSummary.samples"
                  :key="sample.id"
                  class="flex items-center gap-2"
                >
                  <UBadge
                    :color="sample.matched ? 'success' : 'neutral'"
                    variant="subtle"
                    size="xs"
                  >
                    {{ sample.matched ? 'IF' : 'ELSE' }}
                  </UBadge>
                  {{ sample.name }}
                </li>
              </ul>
            </div>
            <p
              v-if="!runSummary.dry_run"
              class="text-sm text-green-700 dark:text-green-300"
            >
              Actions applied: {{ runSummary.actions_applied }} · skipped
              {{ runSummary.actions_skipped }} · failed {{ runSummary.actions_failed }}.
            </p>
            <p v-else class="text-xs text-gray-500">
              Preview only — no records changed. Apply the rule when you are ready.
            </p>
          </template>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Close"
            @click="runRule = null"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-refresh-cw"
            label="Preview matches"
            :loading="runLoading"
            @click="previewRule"
          />
          <UButton
            v-if="canManage"
            icon="i-lucide-play"
            :label="runSummary && !runSummary.dry_run ? 'Run again' : 'Apply actions'"
            :loading="runLoading"
            @click="applyRule"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
