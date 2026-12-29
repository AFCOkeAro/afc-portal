import { defaultHouseholdRole, normalizePersonTags, peopleBulkSchema } from '@afc/shared'
import {
  ageFromDob,
  createItem,
  findScopedItem,
  getPortalScope,
  requireCan,
  resolveBranch,
  throwValidation,
  updateItem,
} from '../../utils/portal'

interface BulkPerson {
  id: string
  first_name: string | null
  last_name: string | null
  date_of_birth: string | null
  status: string | null
  branch: string | null
  household: string | null
  tags: unknown
}

interface Skipped {
  id: string
  reason: string
}

/**
 * POST /api/people/bulk — multi-select actions from the people list.
 *
 * One route, four actions, all scope-checked per row (`findScopedItem`, so
 * a branch user can only touch their own people): create a household from
 * the selected, add/remove free tags, or archive. Out-of-scope or
 * already-archived rows are skipped with a named reason rather than
 * failing the whole submit — the response tells the UI exactly what
 * happened to every id.
 *
 * Household roles: the caller picks the head (must be an adult; a head
 * with no DOB counts as an adult, same as the wizard); everyone else
 * defaults by age (<18 child, else relative) and the office adjusts
 * spouse on review. The household branch follows the head.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'update')

  const parsed = peopleBulkSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  if (form.action === 'create-household') {
    requireCan(scope, 'households', 'create')
  }

  const acted: string[] = []
  const skipped: Skipped[] = []
  const rows = new Map<string, BulkPerson>()
  for (const id of form.person_ids) {
    try {
      const row = await findScopedItem<BulkPerson>(event, scope, 'people', id, {
        fields: [
          'id',
          'first_name',
          'last_name',
          'date_of_birth',
          'status',
          'branch',
          'household',
          'tags',
        ],
      })
      if (row.status !== 'active') {
        skipped.push({ id, reason: 'already archived' })
        continue
      }
      rows.set(id, row)
    } catch {
      skipped.push({ id, reason: 'outside your scope or missing' })
    }
  }

  const existingTags = (row: BulkPerson): string[] =>
    Array.isArray(row.tags)
      ? row.tags.filter((tag): tag is string => typeof tag === 'string')
      : []

  /**
   * Postgres array literal for the `people.tags` text[] column.
   *
   * Directus passes a JSON array through as the string '["a"]', which
   * Postgres rejects as a malformed array literal — writes must send the
   * '{a,b}' shape instead. Reads come back as real arrays and need no
   * handling. Elements are always double-quoted with backslash escapes so
   * tags carrying quotes or backslashes round-trip exactly.
   */
  function pgTextArray(tags: string[]): string {
    const cell = (tag: string): string =>
      `"${tag.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    return `{${tags.map(cell).join(',')}}`
  }

  if (form.action === 'archive') {
    for (const [id] of rows) {
      try {
        await updateItem(event, scope, 'people', id, { status: 'archived' })
        acted.push(id)
      } catch {
        skipped.push({ id, reason: 'could not archive' })
      }
    }
    return { data: { acted, skipped } }
  }

  if (form.action === 'add-tags' || form.action === 'remove-tags') {
    const tags = normalizePersonTags(form.tags)
    if (tags.length === 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Type at least one tag',
        data: { code: 'validation_error', fields: { tags: 'Type at least one tag' } },
      })
    }
    for (const [id, row] of rows) {
      try {
        const next =
          form.action === 'add-tags'
            ? normalizePersonTags([...existingTags(row), ...tags])
            : existingTags(row).filter((tag) => !tags.includes(tag.toLowerCase()))
        await updateItem(event, scope, 'people', id, { tags: pgTextArray(next) })
        acted.push(id)
      } catch {
        skipped.push({ id, reason: 'could not update tags' })
      }
    }
    return { data: { acted, skipped } }
  }

  // create-household: validate the head before writing anything.
  const head = rows.get(form.head_id)
  if (!head) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Pick the head from the selected people',
      data: {
        code: 'validation_error',
        fields: { head_id: 'Pick the head from the selected people' },
      },
    })
  }
  const headAge = ageFromDob(head.date_of_birth)
  if (headAge !== null && headAge < 18) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The head of household must be an adult',
      data: {
        code: 'validation_error',
        fields: { head_id: 'The head of household must be 18 or older' },
      },
    })
  }
  if (head.household) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The head already belongs to a household — unlink them first',
      data: {
        code: 'validation_error',
        fields: { head_id: 'The head already belongs to a household' },
      },
    })
  }
  // A person belongs to at most one household: anyone already linked stays
  // where they are instead of being silently re-homed by a bulk action.
  const freeRows = new Map<string, BulkPerson>()
  for (const [id, row] of rows) {
    if (row.household) {
      skipped.push({ id, reason: 'already in a household — unlink first' })
    } else {
      freeRows.set(id, row)
    }
  }
  if (freeRows.size === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Everyone selected already belongs to a household',
      data: {
        code: 'validation_error',
        fields: { person_ids: 'Select unlinked people' },
      },
    })
  }
  const branch = resolveBranch(scope, head.branch)
  const created = await createItem<{ id: string | number }>(event, scope, 'households', {
    name:
      form.household_name && form.household_name.trim().length > 0
        ? form.household_name.trim()
        : `${String(head.last_name ?? '').trim() || 'New'} family`,
    branch,
    status: 'active',
  })
  const householdId = String(created.id)
  const explicitRoles = form.action === 'create-household' ? (form.roles ?? {}) : {}
  for (const [id, row] of freeRows) {
    try {
      await updateItem(event, scope, 'people', id, {
        household: householdId,
        household_role:
          id === form.head_id
            ? 'head_of_household'
            : (explicitRoles[id] ?? defaultHouseholdRole(row.date_of_birth)),
      })
      acted.push(id)
    } catch {
      skipped.push({ id, reason: 'could not link to household' })
    }
  }
  try {
    await updateItem(event, scope, 'households', householdId, {
      household_head: form.head_id,
    })
  } catch {
    // The family and its links already stand; the head pointer is fixed
    // on the household page.
  }
  return { data: { acted, skipped, household_id: householdId } }
})
