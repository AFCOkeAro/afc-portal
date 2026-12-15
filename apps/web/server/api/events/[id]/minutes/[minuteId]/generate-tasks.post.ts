import { createError } from 'h3'
import {
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../../../utils/portal'

interface ParsedAction {
  title: string
  dueDate: string | null
  priority: 'low' | 'normal' | 'high' | 'urgent'
  blocked: string | null
  assigneeName: string | null
}

function parseAction(line: string): ParsedAction | null {
  const match = /^[-*]\s*\[ \]\s*(.+)$/.exec(line.trim())
  if (!match) return null
  let text = match[1] ?? ''
  const due = /(?:due[:\s]+)(\d{4}-\d{2}-\d{2})/i.exec(text)?.[1] ?? null
  const priorityRaw =
    /(?:priority[:\s]+)(low|normal|high|urgent)/i.exec(text)?.[1]?.toLowerCase() ??
    'normal'
  const blocked = /(?:block(?:ed)?[:\s]+)(.+)$/i.exec(text)?.[1]?.trim() ?? null
  const person = /@([A-Za-z][A-Za-z .'-]{1,80})/.exec(text)?.[1]?.trim() ?? null
  text = text
    .replace(/@[A-Za-z][A-Za-z .'-]{1,80}/g, '')
    .replace(/(?:due[:\s]+)\d{4}-\d{2}-\d{2}/gi, '')
    .replace(/(?:priority[:\s]+)(low|normal|high|urgent)/gi, '')
    .replace(/(?:block(?:ed)?[:\s]+).+$/gi, '')
    .replace(/[|·-]+$/g, '')
    .trim()
  if (!text) return null
  return {
    title: text.slice(0, 200),
    dueDate:
      due && /^\d{4}-\d{2}-\d{2}$/.test(due) && !Number.isNaN(Date.parse(due))
        ? due
        : null,
    priority: ['low', 'normal', 'high', 'urgent'].includes(priorityRaw)
      ? (priorityRaw as ParsedAction['priority'])
      : 'normal',
    blocked,
    assigneeName: person,
  }
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  requireCan(scope, 'tasks', 'create')
  const id = getRouterParam(event, 'id')
  const minuteId = getRouterParam(event, 'minuteId')
  if (!id || !minuteId)
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and minute ids are required',
    })
  const eventRow = await findScopedItem<{
    id: string
    branch: string | null
    title: string
  }>(event, scope, 'events', id, {
    fields: ['id', 'branch', 'title'],
    scope: eventScopeFilter(scope),
  })
  const minute = await findScopedItem<{
    id: string
    body_markdown: string
    title: string
  }>(event, scope, 'event_minutes', minuteId, {
    fields: ['id', 'body_markdown', 'title'],
  })
  // Area-wide events have no branch (Dec 2026): tasks still generate,
  // unbranched, and @Name resolution widens to the caller's scope. The
  // old hard refusal is what surfaced as the generic generation error.

  const actions = minute.body_markdown
    .split('\n')
    .map(parseAction)
    .filter((row): row is ParsedAction => row !== null)
  if (actions.length === 0) {
    return { data: { created: 0, tasks: [] } }
  }

  // Resolve @Name against people in the event branch. An unmatched name leaves
  // the task assigned to the author, with the name kept in the description.
  const people = await listItems<{ id: string; first_name: string; last_name: string }>(
    event,
    scope,
    'people',
    {
      filter: eventRow.branch
        ? { branch: { _eq: eventRow.branch }, status: { _eq: 'active' } }
        : { status: { _eq: 'active' } },
      fields: ['id', 'first_name', 'last_name'],
      limit: -1,
    },
  )
  const byName = new Map(
    people.data.map((person) => [
      `${person.first_name} ${person.last_name}`.toLowerCase(),
      String(person.id),
    ]),
  )

  const tasks = []
  for (const action of actions) {
    const personId = action.assigneeName
      ? (byName.get(action.assigneeName.toLowerCase()) ?? null)
      : null
    const task = await createItem<Record<string, unknown>>(event, scope, 'tasks', {
      title: action.title,
      description: [
        `From planning minutes: ${minute.title}`,
        action.assigneeName && !personId
          ? `Unmatched assignee: ${action.assigneeName}`
          : '',
        action.blocked ? `Blocked: ${action.blocked}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      assignee_person: personId,
      assignee_user: personId ? null : scope.session.user.id,
      branch: eventRow.branch,
      due_date: action.dueDate,
      status: action.blocked ? 'blocked' : 'todo',
      priority: action.priority,
      related_type: 'event',
      related_id: id,
      created_by: scope.session.user.id,
    })
    tasks.push({ id: String(task.id), title: action.title })
  }
  return { data: { created: tasks.length, tasks } }
})
