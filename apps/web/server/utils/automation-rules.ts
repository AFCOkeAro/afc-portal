import type { H3Event } from 'h3'
import { z } from 'zod'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'
import {
  ageFromDob,
  can,
  createItem,
  departmentScopeFilter,
  findScopedItem,
  listItems,
  mergeFilters,
  scopeFilter,
  updateItem,
  type PortalScope,
} from './portal'

export const AUTOMATION_PERSON_STATUSES = [
  'active',
  'archived',
  'deceased',
  'left',
  'unknown',
  'disciplined',
  'retired',
] as const
export const AUTOMATION_MEMBERSHIP_STATUSES = [
  'member',
  'regular_attendee',
  'visitor',
  'youth',
  'child',
  'staff',
  'inactive',
] as const
export const AUTOMATION_TRIGGER_TYPES = [
  'manual',
  'person_created',
  'person_updated',
  'scheduled',
] as const
export const AUTOMATION_CONDITION_FIELDS = [
  'age',
  'status',
  'membership_status',
  'person_type',
  'gender',
  'branch',
] as const

export const automationConditionSchema = z.object({
  field: z.enum(AUTOMATION_CONDITION_FIELDS),
  operator: z.enum(['equals', 'not_equals', 'gte', 'lte', 'between']),
  value: z.string().trim().min(1).max(120),
  value2: z.string().trim().max(120).optional(),
})

export const automationActionSchema = z.object({
  type: z.enum(['set_status', 'add_to_group']),
  field: z.enum(['status', 'membership_status']).optional(),
  value: z.string().trim().max(120).optional(),
  department: z.string().uuid().optional(),
  role: z.enum(['member', 'assistant', 'secretary', 'treasurer']).optional(),
})

export const automationRuleInputSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Give the rule a name').max(160),
  description: z.string().trim().max(600).nullish(),
  branch: z.string().uuid().nullish(),
  trigger_type: z.enum(AUTOMATION_TRIGGER_TYPES).default('manual'),
  conditions: z.array(automationConditionSchema).max(20).default([]),
  condition_match: z.enum(['all', 'any']).default('all'),
  if_actions: z.array(automationActionSchema).max(20).default([]),
  else_actions: z.array(automationActionSchema).max(20).default([]),
  status: z.enum(['draft', 'active', 'paused']).default('draft'),
})

export type AutomationCondition = z.infer<typeof automationConditionSchema>
export type AutomationAction = z.infer<typeof automationActionSchema>
export type AutomationRuleInput = z.infer<typeof automationRuleInputSchema>

export interface AutomationRuleRow extends Omit<AutomationRuleInput, 'id'> {
  id: string
  description: string | null
  branch: string | null
  created_at: string | null
  updated_at: string | null
  last_run_at: string | null
  last_run_summary: Record<string, unknown> | null
}

export async function automationToken(event: H3Event): Promise<string> {
  try {
    return await directusAdminToken(event)
  } catch {
    return String(useRuntimeConfig(event).directusServerToken ?? '')
  }
}

export function mapAutomationRule(row: Record<string, unknown>): AutomationRuleRow {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    description:
      row.description === null || row.description === undefined
        ? null
        : String(row.description),
    branch: row.branch ? String(row.branch) : null,
    trigger_type: String(
      row.trigger_type ?? 'manual',
    ) as AutomationRuleRow['trigger_type'],
    conditions: Array.isArray(row.conditions)
      ? (row.conditions as AutomationCondition[])
      : [],
    condition_match: (row.condition_match === 'any' ? 'any' : 'all') as 'all' | 'any',
    if_actions: Array.isArray(row.if_actions)
      ? (row.if_actions as AutomationAction[])
      : [],
    else_actions: Array.isArray(row.else_actions)
      ? (row.else_actions as AutomationAction[])
      : [],
    status: String(row.status ?? 'draft') as AutomationRuleRow['status'],
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
    last_run_at: row.last_run_at ? String(row.last_run_at) : null,
    last_run_summary:
      row.last_run_summary && typeof row.last_run_summary === 'object'
        ? (row.last_run_summary as Record<string, unknown>)
        : null,
  }
}

function validateAction(scope: PortalScope, action: AutomationAction): void {
  if (action.type === 'set_status') {
    if (!action.field || !action.value) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A status action needs a field and value',
        data: { code: 'invalid_action' },
      })
    }
    const allowed =
      action.field === 'status'
        ? (AUTOMATION_PERSON_STATUSES as readonly string[])
        : (AUTOMATION_MEMBERSHIP_STATUSES as readonly string[])
    if (!allowed.includes(action.value)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Unknown status value "${action.value}"`,
        data: { code: 'invalid_action_value' },
      })
    }
    if (!can(scope, 'people', 'update')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot change people status',
        data: { code: 'forbidden' },
      })
    }
    return
  }
  if (!action.department) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A group action needs a department/group',
      data: { code: 'invalid_action' },
    })
  }
  if (!can(scope, 'people_departments', 'create')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot add people to groups/departments',
      data: { code: 'forbidden' },
    })
  }
}

export function validateAutomationRuleScope(
  scope: PortalScope,
  input: AutomationRuleInput,
): void {
  if (!can(scope, 'people', 'update')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot manage automation rules',
      data: { code: 'forbidden' },
    })
  }
  if (input.branch) {
    if (!scope.isArea && !scope.branchIds.includes(input.branch)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
  } else if (!scope.isArea) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a branch for the rule',
      data: { code: 'branch_required', fields: { branch: 'Choose your branch' } },
    })
  }
  for (const condition of input.conditions) {
    if (condition.field === 'age') {
      if (
        !['equals', 'not_equals', 'gte', 'lte', 'between'].includes(condition.operator)
      ) {
        throw createError({
          statusCode: 400,
          statusMessage:
            'Age conditions use equals, not equals, at least, at most or between',
          data: { code: 'invalid_condition_operator' },
        })
      }
      if (!Number.isFinite(Number(condition.value))) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Age value must be a number',
          data: { code: 'invalid_condition_value' },
        })
      }
      if (
        condition.operator === 'between' &&
        (!condition.value2 || !Number.isFinite(Number(condition.value2)))
      ) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Between needs two numeric age values',
          data: { code: 'invalid_condition_value' },
        })
      }
    } else if (condition.operator !== 'equals' && condition.operator !== 'not_equals') {
      throw createError({
        statusCode: 400,
        statusMessage: 'Text conditions use equals or not equals',
        data: { code: 'invalid_condition_operator' },
      })
    }
  }
  for (const action of [...input.if_actions, ...input.else_actions]) {
    validateAction(scope, action)
  }
}

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  date_of_birth: string | null
  status: string | null
  membership_status: string | null
  person_type: string | null
  gender: string | null
  branch: string | null
}

function personName(person: PersonRow): string {
  return `${person.last_name ?? ''} ${person.first_name ?? ''}`.trim() || 'Unnamed'
}

function matchesCondition(person: PersonRow, condition: AutomationCondition): boolean {
  if (condition.field === 'age') {
    const age = ageFromDob(person.date_of_birth)
    if (age === null) return false
    const value = Number(condition.value)
    if (condition.operator === 'equals') return age === value
    if (condition.operator === 'not_equals') return age !== value
    if (condition.operator === 'gte') return age >= value
    if (condition.operator === 'lte') return age <= value
    if (condition.operator === 'between') {
      return age >= value && age <= Number(condition.value2 ?? value)
    }
    return false
  }
  const actual = String(
    (person as unknown as Record<string, unknown>)[condition.field] ?? '',
  )
  if (condition.operator === 'equals') return actual === condition.value
  if (condition.operator === 'not_equals') return actual !== condition.value
  return false
}

export function matchesAutomationRule(
  person: PersonRow,
  conditions: AutomationCondition[],
  match: 'all' | 'any',
): boolean {
  if (conditions.length === 0) return true
  return match === 'any'
    ? conditions.some((condition) => matchesCondition(person, condition))
    : conditions.every((condition) => matchesCondition(person, condition))
}

async function addPersonToGroup(
  event: H3Event,
  scope: PortalScope,
  person: PersonRow,
  action: AutomationAction,
): Promise<'applied' | 'skipped'> {
  const departmentId = String(action.department ?? '')
  const department = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'departments',
    departmentId,
    { fields: ['id', 'branch', 'zone'], scope: departmentScopeFilter(scope) },
  )
  const existing = await listItems<Record<string, unknown>>(
    event,
    scope,
    'people_departments',
    {
      filter: {
        _and: [{ departments: { _eq: departmentId } }, { people: { _eq: person.id } }],
      },
      fields: ['id', 'status', 'role'],
      limit: 1,
    },
  )
  const role = action.role ?? 'member'
  const row = existing.data[0]
  if (row && row.status === 'active') return 'skipped'
  if (row) {
    await updateItem(event, scope, 'people_departments', String(row.id), {
      status: 'active',
      role,
    })
    return 'applied'
  }
  let linkBranch = department.branch ? String(department.branch) : person.branch
  let linkZone = department.zone ? String(department.zone) : null
  if (!linkZone && linkBranch) {
    const branchRows = await listItems<{ zone: string | null }>(
      event,
      scope,
      'branches',
      {
        filter: { id: { _eq: linkBranch } },
        fields: ['zone'],
        limit: 1,
      },
    ).catch(() => ({ data: [] as Array<{ zone: string | null }> }))
    linkZone = branchRows.data[0]?.zone ? String(branchRows.data[0].zone) : null
  }
  if (!linkBranch && person.branch) linkBranch = person.branch
  await createItem<Record<string, unknown>>(event, scope, 'people_departments', {
    departments: departmentId,
    people: person.id,
    role,
    joined_at: new Date().toISOString().slice(0, 10),
    status: 'active',
    branch: linkBranch,
    zone: linkZone,
  })
  return 'applied'
}

export interface AutomationRunSummary {
  dry_run: boolean
  matched: number
  others: number
  actions_applied: number
  actions_skipped: number
  actions_failed: number
  samples: Array<{ id: string; name: string; branch: string | null; matched: boolean }>
  failures: string[]
}

export async function runAutomationRule(
  event: H3Event,
  scope: PortalScope,
  rule: AutomationRuleRow,
  confirm: boolean,
): Promise<AutomationRunSummary> {
  validateAutomationRuleScope(scope, rule)
  const filter = mergeFilters(
    rule.branch ? { branch: { _eq: rule.branch } } : undefined,
    scope.isArea ? undefined : scopeFilter(scope),
  )
  const peopleRes = await listItems<PersonRow>(event, scope, 'people', {
    filter,
    fields: [
      'id',
      'first_name',
      'last_name',
      'date_of_birth',
      'status',
      'membership_status',
      'person_type',
      'gender',
      'branch',
    ],
    limit: -1,
  })
  const people = peopleRes.data ?? []
  const matched: PersonRow[] = []
  const others: PersonRow[] = []
  for (const person of people) {
    if (matchesAutomationRule(person, rule.conditions, rule.condition_match)) {
      matched.push(person)
    } else {
      others.push(person)
    }
  }
  const summary: AutomationRunSummary = {
    dry_run: !confirm,
    matched: matched.length,
    others: others.length,
    actions_applied: 0,
    actions_skipped: 0,
    actions_failed: 0,
    samples: [
      ...matched.slice(0, 8).map((person) => ({
        id: person.id,
        name: personName(person),
        branch: person.branch,
        matched: true,
      })),
      ...others.slice(0, 4).map((person) => ({
        id: person.id,
        name: personName(person),
        branch: person.branch,
        matched: false,
      })),
    ],
    failures: [],
  }
  if (!confirm) return summary
  const applyActions = async (
    person: PersonRow,
    actions: AutomationAction[],
  ): Promise<void> => {
    for (const action of actions) {
      try {
        if (action.type === 'set_status') {
          await updateItem(event, scope, 'people', person.id, {
            [String(action.field)]: action.value,
          })
          summary.actions_applied += 1
        } else if (action.type === 'add_to_group') {
          const outcome = await addPersonToGroup(event, scope, person, action)
          if (outcome === 'applied') summary.actions_applied += 1
          else summary.actions_skipped += 1
        }
      } catch (cause) {
        summary.actions_failed += 1
        if (summary.failures.length < 5) {
          summary.failures.push(
            `${personName(person)}: ${(cause as { message?: string }).message ?? 'action failed'}`,
          )
        }
      }
    }
  }
  for (const person of matched) await applyActions(person, rule.if_actions)
  if (rule.else_actions.length > 0) {
    for (const person of others) await applyActions(person, rule.else_actions)
  }
  try {
    const token = await automationToken(event)
    await directusFetch(event, `/items/automation_rules/${rule.id}`, {
      method: 'PATCH',
      accessToken: token,
      body: {
        last_run_at: new Date().toISOString(),
        last_run_summary: summary,
        updated_at: new Date().toISOString(),
      },
    })
  } catch {
    // The run summary still returns even if the audit stamp fails.
  }
  return summary
}
