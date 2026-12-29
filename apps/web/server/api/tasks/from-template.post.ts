import { expandTaskTemplate, getTaskTemplate, taskFromTemplateSchema } from '@afc/shared'
import {
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  resolveBranch,
  scopeFilter,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { loadEffectiveTaskTemplates } from '../../utils/task-templates'
import { officeZoneScope, writeOfficeAudit } from '../../utils/office'
import {
  notifyTelegramPersonOrUser,
  telegramPortalLink,
} from '../../utils/telegram-notify'

/**
 * POST /api/tasks/from-template — apply a recurring checklist template
 * (AFC-668): marriage process, event programme, … Each step becomes an
 * ordinary task row with its due date offset from the base date, linked via
 * related_type/related_id when supplied. No schema change: templates live
 * in code (@afc/shared task-templates) and every row goes through the same
 * creation path, permission and audit trail as a manual task.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'tasks', 'create')

  const parsed = taskFromTemplateSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const baseTemplate = getTaskTemplate(form.template)
  if (!baseTemplate) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unknown template',
      data: { code: 'validation_error', fields: { template: 'Unknown template' } },
    })
  }
  // Edited checklist override (0272) wins over the built-in definition.
  const effective = await loadEffectiveTaskTemplates(event, scope).catch(() => [])
  const template = effective.find((entry) => entry.id === form.template) ?? baseTemplate

  // AFC-832: a template only attaches inside its own domain. A marriage
  // template linked to an event (or vice versa) fails closed here instead
  // of scattering mislabelled tasks. Unlinked applies (no related_id)
  // behave as before.
  let relatedBranch: string | null = null
  if (form.related_id) {
    if (template.relatedType === 'event') {
      const relatedEvent = await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'events',
        form.related_id,
        {
          fields: ['id', 'branch'],
          scope: eventScopeFilter(scope),
        },
      ).catch((error: unknown) => {
        if (error && typeof error === 'object' && 'statusCode' in error) throw error
        throwStoreUnavailable(error, 'event store', '0021')
      })
      relatedBranch =
        typeof relatedEvent?.branch === 'string' && relatedEvent.branch !== ''
          ? relatedEvent.branch
          : null
    } else if (template.relatedType === 'marriage') {
      await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'marriage_cases',
        form.related_id,
        { scope: { ...scopeFilter(scope), ...officeZoneScope(scope) } },
      ).catch((error: unknown) => {
        if (error && typeof error === 'object' && 'statusCode' in error) throw error
        throwStoreUnavailable(error, 'marriage store', '0035')
      })
    } else {
      throw createError({
        statusCode: 400,
        statusMessage: 'That template cannot attach to a record',
        data: {
          code: 'template_domain_unknown',
          fields: { template: 'Pick a supported template' },
        },
      })
    }
  }

  // Branch resolution (Dec 2026): explicit form branch wins, then the
  // related event's branch, then the caller's default. Area-wide events
  // legitimately resolve to null — their tasks are unbranched and the
  // event Planning list scopes by related_id, not branch.
  const branch = form.branch
    ? resolveBranch(scope, form.branch)
    : (relatedBranch ?? resolveBranch(scope, undefined))

  const zones = await scopeZoneIds(event, scope)
  const now = new Date().toISOString()
  const steps = expandTaskTemplate(template, form.base_date ?? null)
  const ids: string[] = []
  for (const step of steps) {
    const created = await createItem<Record<string, unknown>>(event, scope, 'tasks', {
      title: step.title,
      description: `From template: ${template.label}`,
      assignee_user: form.assignee_user ?? scope.session.user.id,
      assignee_person: form.assignee_person ?? null,
      branch,
      zone: branch ? (zones[0] ?? null) : null,
      due_date: step.due_date,
      status: 'todo',
      priority: step.priority,
      related_type: template.relatedType,
      related_id: form.related_id ?? null,
      created_by: scope.session.user.id,
      created_at: now,
      updated_at: now,
    })
    ids.push(String(created.id))
  }

  await writeOfficeAudit(event, scope, 'task_events', {
    task: ids[0] ?? null,
    event_type: 'template_applied',
    detail: `Template applied: ${template.label} (${ids.length} tasks)`,
    actor_user: scope.session.user.id,
    created_at: now,
  })

  if (ids.length > 0) {
    const assigneePerson = form.assignee_person ?? null
    const assigneeUser = form.assignee_user ?? scope.session.user.id
    void notifyTelegramPersonOrUser(
      event,
      { personId: assigneePerson, userId: assigneeUser },
      [
        `📋 ${ids.length} new task${ids.length === 1 ? '' : 's'} from template: ${template.label}`,
        ...steps
          .slice(0, 4)
          .map((step) => `• ${step.title} — due ${step.due_date ?? '—'}`),
        ...(steps.length > 4 ? [`…and ${steps.length - 4} more`] : []),
        `Open: ${telegramPortalLink(event, '/tasks')}`,
      ].join('\n'),
    ).catch(() => undefined)
  }

  return { data: { created: ids.length, ids } }
})
