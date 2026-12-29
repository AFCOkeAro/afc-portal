<script setup lang="ts">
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
interface RuleView {
  name: string
  trigger_type: string
  conditions: RuleCondition[]
  condition_match: 'all' | 'any'
  if_actions: RuleAction[]
  else_actions: RuleAction[]
}
const props = withDefaults(
  defineProps<{
    rule: RuleView
    branchNames?: Record<string, string>
    departmentNames?: Record<string, string>
  }>(),
  { branchNames: () => ({}), departmentNames: () => ({}) },
)

const FIELD_LABELS: Record<string, string> = {
  age: 'Age',
  status: 'Person status',
  membership_status: 'Membership status',
  person_type: 'Person type',
  gender: 'Gender',
  branch: 'Branch',
}
const OPERATOR_LABELS: Record<string, string> = {
  equals: 'is',
  not_equals: 'is not',
  gte: 'at least',
  lte: 'at most',
  between: 'between',
}
const TRIGGER_LABELS: Record<string, string> = {
  manual: 'Manual run',
  person_created: 'When a person is added',
  person_updated: 'When a person is updated',
  scheduled: 'Scheduled',
}
const STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  archived: 'Archived',
  deceased: 'Deceased',
  left: 'Left',
  unknown: 'Unknown',
  disciplined: 'Disciplined',
  member: 'Member',
  regular_attendee: 'Regular attendee',
  visitor: 'Visitor',
  youth: 'Youth',
  child: 'Child',
  staff: 'Staff',
  inactive: 'Inactive',
  male: 'Male',
  female: 'Female',
  unspecified: 'Unspecified',
}

function conditionValue(condition: RuleCondition): string {
  if (condition.field === 'branch') {
    return props.branchNames[condition.value] ?? condition.value
  }
  const mapped = STATUS_LABELS[condition.value] ?? condition.value
  if (condition.operator === 'between') {
    return `${mapped} and ${STATUS_LABELS[condition.value2 ?? ''] ?? condition.value2 ?? ''}`
  }
  return mapped
}
function conditionText(condition: RuleCondition): string {
  return `${FIELD_LABELS[condition.field] ?? condition.field} ${OPERATOR_LABELS[condition.operator] ?? condition.operator} ${conditionValue(condition)}`
}
function actionText(action: RuleAction): string {
  if (action.type === 'set_status') {
    if (action.field === 'status') {
      return `Change person status to ${STATUS_LABELS[action.value ?? ''] ?? action.value}`
    }
    return `Change membership status to ${STATUS_LABELS[action.value ?? ''] ?? action.value}`
  }
  return `Add to group / department: ${props.departmentNames[action.department ?? ''] ?? action.department ?? '—'}`
}
const conditionSummary = computed(() => {
  if (props.rule.conditions.length === 0) return 'Everyone in scope'
  const joiner = props.rule.condition_match === 'any' ? ' OR ' : ' AND '
  return props.rule.conditions.map(conditionText).join(joiner)
})
</script>

<template>
  <div data-testid="workflow-rule-preview">
    <div class="flex items-center gap-3">
      <span
        class="inline-flex items-center gap-2 rounded-full bg-purple-600 px-4 py-2 text-sm font-semibold text-white"
      >
        <UIcon name="i-lucide-workflow" class="size-4" />
        Trigger: {{ TRIGGER_LABELS[rule.trigger_type] ?? rule.trigger_type }}
      </span>
    </div>
    <ol
      class="mt-2 space-y-4 border-l-2 border-dotted border-purple-300 pl-6 dark:border-purple-700"
    >
      <li class="relative">
        <span
          class="absolute -left-[31px] top-5 size-2.5 rounded-full bg-purple-600 ring-2 ring-white dark:ring-gray-900"
        />
        <div class="flex items-start gap-3">
          <span
            aria-hidden="true"
            class="mt-0.5 inline-flex size-8 shrink-0 rotate-45 items-center justify-center rounded-[6px] bg-purple-600 text-white"
          >
            <span class="-rotate-45 text-sm font-bold">?</span>
          </span>
          <div class="min-w-0">
            <p
              class="text-xs font-semibold uppercase tracking-wide text-purple-700 dark:text-purple-300"
            >
              IF
            </p>
            <p class="text-sm font-semibold text-gray-900 dark:text-white">
              {{ conditionSummary }}
            </p>
          </div>
        </div>
      </li>
      <li class="relative">
        <span
          class="absolute -left-[31px] top-5 size-2.5 rounded-full bg-green-500 ring-2 ring-white dark:ring-gray-900"
        />
        <UCard class="border-l-4 !border-l-green-500">
          <p
            class="text-xs font-semibold uppercase tracking-wide text-green-700 dark:text-green-300"
          >
            THEN (YES)
          </p>
          <p v-if="rule.if_actions.length === 0" class="mt-1 text-sm text-gray-500">
            No actions configured.
          </p>
          <ul v-else class="mt-1 space-y-1 text-sm">
            <li
              v-for="(action, index) in rule.if_actions"
              :key="`if-${index}`"
              class="flex items-center gap-1.5"
            >
              <UIcon name="i-lucide-arrow-right" class="size-3.5 text-green-600" />
              {{ actionText(action) }}
            </li>
          </ul>
        </UCard>
      </li>
      <li class="relative">
        <span
          class="absolute -left-[31px] top-5 size-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900"
        />
        <UCard class="border-l-4 !border-l-red-400">
          <p
            class="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-300"
          >
            ELSE (NO)
          </p>
          <p v-if="rule.else_actions.length === 0" class="mt-1 text-sm text-gray-500">
            Do nothing.
          </p>
          <ul v-else class="mt-1 space-y-1 text-sm">
            <li
              v-for="(action, index) in rule.else_actions"
              :key="`else-${index}`"
              class="flex items-center gap-1.5"
            >
              <UIcon name="i-lucide-arrow-right" class="size-3.5 text-red-500" />
              {{ actionText(action) }}
            </li>
          </ul>
        </UCard>
      </li>
    </ol>
  </div>
</template>
