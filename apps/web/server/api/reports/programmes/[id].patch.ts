import { z } from 'zod'
import {
  ATTENDANCE_COST_BREAKDOWN_KEYS,
  ATTENDANCE_RETREAT_RALLY_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAMS,
  attendanceCostBreakdownSchema,
  specialProgrammeDateError,
} from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
} from '../../../utils/portal'
import { directusAdminToken } from '../../../utils/directus-admin'
import { listAreaBranchIds, resolveBranchAreaId } from '../../../utils/branch-area'
import { directusFetch } from '../../../utils/directus'

const ADMIN_ROLES = ['super_admin', 'area_admin', 'branch_admin', 'zone_admin']
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const nullableUuid = z
  .string()
  .regex(/^[0-9a-f-]{36}$/i, 'Choose a valid person')
  .nullable()
  .optional()

const bodySchema = z.object({
  service_date: z.string().regex(ISO_DATE, 'Date must be YYYY-MM-DD').optional(),
  special_program: z.enum(ATTENDANCE_SPECIAL_PROGRAMS).optional(),
  special_note: z.string().trim().max(500).nullable().optional(),
  primary_person: nullableUuid,
  secondary_person: nullableUuid,
  primary_name: z.string().trim().max(200).nullable().optional(),
  secondary_name: z.string().trim().max(200).nullable().optional(),
  linked_household: nullableUuid,
  cost_breakdown: attendanceCostBreakdownSchema.optional(),
  total_cost: z.coerce.number().min(0).max(1_000_000_000).optional(),
  feedback_template_id: z
    .string()
    .regex(/^[0-9a-f-]{36}$/i, 'Choose a valid feedback template')
    .nullable()
    .optional(),
  mark_married: z.boolean().optional(),
  create_household: z.boolean().optional(),
  household_name: z.string().trim().max(255).nullable().optional(),
  mark_deceased: z.boolean().optional(),
})

interface SheetRow {
  id: string
  branch: string | null
  zone: string | null
  kind: string
  service_date: string
  special_program: string | null
  special_note: string | null
  primary_person: string | null
  secondary_person: string | null
  primary_name: string | null
  secondary_name: string | null
  linked_household: string | null
  cost_breakdown?: Record<string, number> | null
  total_cost?: number | string | null
  feedback_template_id?: string | null
}

interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
  household?: string | null
}

const PERSON_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'household',
  'marital_status',
  'status',
  'life_status',
]

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function personDisplayName(row: PersonRow | null): string {
  if (!row) return ''
  return (
    String(row.preferred_name ?? '').trim() ||
    `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim() ||
    'Person'
  )
}

/**
 * PATCH /api/reports/programmes/:id — admin correction of a special programme:
 * date, programme type, topic/theme/names, linked people (wedding couple /
 * deceased), household creation for weddings, deceased status, and the
 * Feeding/Transport/Publicity/Misc cost breakdown + total.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sheets', 'update')
  if (!scope.roles.some((role: string) => ADMIN_ROLES.includes(role))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only an admin can edit special programme records',
      data: { code: 'admin_required' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A programme id is required' })
  }
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const body = parsed.data
  if (body.service_date !== undefined) {
    if (
      !ISO_DATE.test(body.service_date) ||
      Number.isNaN(new Date(`${body.service_date}T12:00:00Z`).getTime())
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Enter a valid programme date',
      })
    }
    if (body.service_date > new Date().toISOString().slice(0, 10)) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Special programme attendance cannot be moved into the future',
        data: { code: 'future_date' },
      })
    }
  }
  const existing = await findScopedItem<SheetRow>(event, scope, 'attendance_sheets', id, {
    fields: [
      'id',
      'branch',
      'zone',
      'kind',
      'service_date',
      'special_program',
      'special_note',
      'primary_person',
      'secondary_person',
      'primary_name',
      'secondary_name',
      'linked_household',
      'cost_breakdown',
      'total_cost',
      'feedback_template_id',
    ],
  })
  if (String(existing.kind) !== 'special') {
    throw createError({
      statusCode: 422,
      statusMessage: 'Only special programme sheets can be edited here',
      data: { code: 'not_special_programme' },
    })
  }
  const token = await directusAdminToken(event)
  const now = new Date().toISOString()
  const payload: Record<string, unknown> = { updated_at: now }

  if (body.service_date !== undefined) payload.service_date = body.service_date
  if (body.special_program !== undefined) payload.special_program = body.special_program
  if (body.special_note !== undefined) payload.special_note = cleanText(body.special_note)
  if (body.primary_person !== undefined) payload.primary_person = body.primary_person
  if (body.secondary_person !== undefined)
    payload.secondary_person = body.secondary_person
  if (body.primary_name !== undefined) payload.primary_name = cleanText(body.primary_name)
  if (body.secondary_name !== undefined) {
    payload.secondary_name = cleanText(body.secondary_name)
  }
  if (body.linked_household !== undefined) {
    payload.linked_household = body.linked_household
  }
  if (body.feedback_template_id !== undefined) {
    payload.feedback_template_id = body.feedback_template_id
  }

  const nextPrimaryPerson =
    body.primary_person !== undefined ? body.primary_person : existing.primary_person
  const nextSecondaryPerson =
    body.secondary_person !== undefined
      ? body.secondary_person
      : existing.secondary_person
  const nextPrimaryName =
    body.primary_name !== undefined ? cleanText(body.primary_name) : existing.primary_name
  const nextSecondaryName =
    body.secondary_name !== undefined
      ? cleanText(body.secondary_name)
      : existing.secondary_name
  const programme = body.special_program ?? existing.special_program ?? 'other'
  const sheetDate = body.service_date ?? String(existing.service_date).slice(0, 10)
  const dateError = specialProgrammeDateError(programme, sheetDate)
  if (dateError) {
    throw createError({
      statusCode: 422,
      statusMessage: dateError,
      data: { code: 'special_program_date' },
    })
  }
  const retreatRally = (ATTENDANCE_RETREAT_RALLY_PROGRAMS as readonly string[]).includes(
    programme,
  )
  const existingCost =
    existing.cost_breakdown && typeof existing.cost_breakdown === 'object'
      ? existing.cost_breakdown
      : {}
  const nextCost = body.cost_breakdown ?? existingCost
  const nextCostTotal =
    body.cost_breakdown !== undefined
      ? ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
          (sum, key) => sum + (Number(nextCost[key]) || 0),
          0,
        )
      : Number(body.total_cost ?? existing.total_cost ?? 0) ||
        ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
          (sum, key) => sum + (Number(nextCost[key]) || 0),
          0,
        )
  const nextFeedbackTemplateId =
    body.feedback_template_id !== undefined
      ? body.feedback_template_id
      : (existing.feedback_template_id ?? null)
  if (retreatRally) {
    if (nextCostTotal <= 0) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'Enter the full financial cost breakdown (Feeding, Transport, Publicity and Misc) for Retreats and Rally',
        data: { code: 'retreat_cost_required' },
      })
    }
    if (!nextFeedbackTemplateId) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Attach a feedback form template for this Retreat/Rally',
        data: { code: 'retreat_feedback_template_required' },
      })
    }
    const tpl = await directusFetch<{ data: { id: string } | null }>(
      event,
      `/items/feedback_templates/${nextFeedbackTemplateId}`,
      { accessToken: token, query: { fields: 'id' } },
    ).catch(() => ({ data: null }))
    if (!tpl.data) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Choose an existing feedback form template',
        data: { code: 'retreat_feedback_template_invalid' },
      })
    }
  }

  let areaBranchIds: string[] | null = null
  if (['wedding', 'funeral'].includes(String(programme)) && existing.branch) {
    const areaId = await resolveBranchAreaId(event, token, String(existing.branch))
    const ids = await listAreaBranchIds(event, token, areaId)
    areaBranchIds = ids.length > 0 ? ids : null
  }
  async function loadScopedPerson(
    personId: string | null,
    strict: boolean,
  ): Promise<PersonRow | null> {
    if (!personId) return null
    try {
      if (areaBranchIds) {
        const res = await directusFetch<{ data: PersonRow | null }>(
          event,
          `/items/people/${encodeURIComponent(personId)}`,
          { accessToken: token, query: { fields: PERSON_FIELDS } },
        )
        const row = res.data
        if (!row) {
          throw createError({
            statusCode: 404,
            statusMessage: 'That person was not found',
            data: { code: 'not_found' },
          })
        }
        if (row.branch && !areaBranchIds.includes(String(row.branch))) {
          throw createError({
            statusCode: 422,
            statusMessage:
              'A linked person must belong to the selected branch or its area',
            data: { code: 'special_person_branch_mismatch' },
          })
        }
        return row
      }
      return await findScopedItem<PersonRow>(event, scope, 'people', personId, {
        fields: PERSON_FIELDS,
      })
    } catch (error) {
      if (strict) throw error
      return null
    }
  }
  const primaryPerson = await loadScopedPerson(
    nextPrimaryPerson,
    body.primary_person !== undefined && body.primary_person !== null,
  )
  const secondaryPerson = await loadScopedPerson(
    nextSecondaryPerson,
    body.secondary_person !== undefined && body.secondary_person !== null,
  )

  if (body.cost_breakdown !== undefined) {
    const breakdown = Object.fromEntries(
      ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
        key,
        Number(body.cost_breakdown?.[key] ?? 0) || 0,
      ]),
    )
    payload.cost_breakdown = breakdown
    if (body.total_cost === undefined) {
      payload.total_cost = ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
        (sum, key) => sum + Number(breakdown[key] ?? 0),
        0,
      )
    }
  }
  if (body.total_cost !== undefined) {
    payload.total_cost = Math.max(0, Number(body.total_cost))
  }

  async function patchPerson(personId: string, fields: Record<string, unknown>) {
    await directusFetch(event, `/items/people/${encodeURIComponent(personId)}`, {
      method: 'PATCH',
      accessToken: token,
      body: { ...fields, updated_at: now },
    })
  }

  let linkedHousehold =
    body.linked_household !== undefined
      ? body.linked_household
      : existing.linked_household
  let householdAction: string | null = null
  let householdId: string | null = linkedHousehold

  if (programme === 'wedding' && body.create_household === true) {
    const primaryLabel = personDisplayName(primaryPerson) || nextPrimaryName || 'Groom'
    const secondaryLabel =
      personDisplayName(secondaryPerson) || nextSecondaryName || 'Bride'
    const householdName =
      cleanText(body.household_name) || `${primaryLabel} & ${secondaryLabel}`
    const sharedExisting =
      primaryPerson?.household &&
      secondaryPerson?.household &&
      primaryPerson.household === secondaryPerson.household
        ? primaryPerson.household
        : null
    if (!householdId && sharedExisting) householdId = sharedExisting
    if (householdId) {
      await directusFetch(event, `/items/households/${encodeURIComponent(householdId)}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          ...(cleanText(body.household_name)
            ? { name: cleanText(body.household_name) }
            : {}),
          wedding_date: sheetDate,
          household_head: nextPrimaryPerson ?? nextSecondaryPerson ?? null,
          updated_at: now,
        },
      }).catch(() => null)
      householdAction = 'updated'
    } else {
      const created = await directusFetch<{ data: { id: string | number } }>(
        event,
        '/items/households',
        {
          method: 'POST',
          accessToken: token,
          body: {
            name: householdName.slice(0, 255),
            branch: existing.branch,
            zone: existing.zone,
            wedding_date: sheetDate,
            household_head: nextPrimaryPerson ?? nextSecondaryPerson ?? null,
            single_parent: false,
            status: 'active',
            created_at: now,
            updated_at: now,
          },
        },
      )
      householdId = String(created.data.id)
      householdAction = 'created'
    }
    payload.linked_household = householdId
    linkedHousehold = householdId
    if (nextPrimaryPerson) {
      await patchPerson(nextPrimaryPerson, {
        household: householdId,
        household_role: 'head_of_household',
        marital_status: 'married',
      })
    }
    if (nextSecondaryPerson) {
      await patchPerson(nextSecondaryPerson, {
        household: householdId,
        household_role: 'spouse',
        marital_status: 'married',
      })
    }
  }

  if (programme === 'wedding' && body.mark_married === true) {
    for (const personId of [nextPrimaryPerson, nextSecondaryPerson]) {
      if (!personId) continue
      await patchPerson(personId, { marital_status: 'married' })
    }
  }
  if (programme === 'funeral' && body.mark_deceased === true && nextPrimaryPerson) {
    await patchPerson(nextPrimaryPerson, {
      status: 'deceased',
      life_status: 'deceased',
    })
  }

  await directusFetch(event, `/items/attendance_sheets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    accessToken: token,
    body: payload,
  })

  if (
    body.service_date !== undefined &&
    body.service_date !== String(existing.service_date).slice(0, 10)
  ) {
    const sessions = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/attendance_sessions',
      {
        accessToken: token,
        query: {
          filter: { sheet_id: { _eq: id } },
          fields: 'id',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    for (const session of sessions.data ?? []) {
      await directusFetch(
        event,
        `/items/attendance_sessions/${encodeURIComponent(String(session.id))}`,
        {
          method: 'PATCH',
          accessToken: token,
          body: { session_date: body.service_date },
        },
      )
    }
  }

  const updated = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/attendance_sheets/${encodeURIComponent(id)}`,
    {
      accessToken: token,
      query: { fields: '*' },
    },
  ).catch(() => ({ data: { id } as Record<string, unknown> }))
  return {
    data: updated.data,
    meta: {
      household_action: householdAction,
      household_id: householdId,
      linked_household: linkedHousehold,
    },
  }
})
