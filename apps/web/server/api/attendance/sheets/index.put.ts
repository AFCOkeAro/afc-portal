import {
  ATTENDANCE_COST_BREAKDOWN_KEYS,
  ATTENDANCE_RETREAT_RALLY_PROGRAMS,
  attendanceSheetPutSchema,
  formatFriendlyDate,
  isSundayDateKey,
  prayerRoomRowDefs,
  resolvePrayerRoomTimes,
  specialProgrammeDateError,
} from '@afc/shared'
import {
  assertWeeklyViewAccess,
  CONFERENCE_CENTRE_SERVICES,
  legacyHeadcounts,
  resolveWeeklyAccess,
  WEEKLY_SERVICES,
  weeklyFetch,
  type WeeklyCountRow,
} from '../../../utils/attendance-weekly'
import { assembleWeeklySheet } from './index.get'
import { throwStoreUnavailable, throwValidation } from '../../../utils/portal'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import { listAreaBranchIds, resolveBranchAreaId } from '../../../utils/branch-area'
import { checkCrossBranchVisit } from '../../../utils/member-check'
import { fetchTransferredOutIds } from '../../../utils/worker-availability'
import { applySpecialProgrammePeople } from '../../../utils/special-programme-people'

const SERVICE_BY_KEY = new Map(
  [...WEEKLY_SERVICES, ...CONFERENCE_CENTRE_SERVICES].map((s) => [s.key, s]),
)

/** Legacy single-form session types adopted when a full sheet is saved. */
const LEGACY_SESSION_TYPES_BY_SERVICE: Record<string, string[]> = {
  prayer_room: ['prayer_room', 'prayer_session'],
  sunday_school: ['sunday_school'],
  elementary: ['elementary'],
  devotional_adults: ['devotional', 'sunday_service'],
  afternoon_sunday_school: ['afternoon_sunday_school', 'sunday_school'],
  youth: ['youth_service'],
  revival: ['revival_service'],
  bible_study: ['bible_study', 'midweek'],
  special: ['special'],
}

/**
 * PUT /api/attendance/sheets — upsert one weekly sheet with all services
 * and counts in a single save (the usher-friendly path). Sunday and
 * Bible Study sheets are unique per branch+date; special-program sheets
 * create new unless an id is supplied. Each service syncs a legacy
 * attendance_sessions row (held/special flags + headcounts) so dashboards
 * and reports keep reading one grain. Counts replace per session;
 * total-only rows never coexist with a sex split (server drops total
 * when male/female figures exist, per the board rule).
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in or enter your branch PIN to save attendance',
      data: { code: 'weekly_access_required' },
    })
  }

  const parsed = attendanceSheetPutSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  await assertWeeklyViewAccess(event, access, form.branch)

  // Same future-date rule as finance: attendance cannot be posted ahead of today.
  if (form.service_date > new Date().toISOString().slice(0, 10)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Attendance cannot be recorded for a future date',
      data: { code: 'future_date' },
    })
  }

  // Sunday services default to (and must stay on) a Sunday; Bible Study
  // and special programs may be recorded on any day, with fixed-date
  // programmes locked to their calendar date.
  if (form.kind === 'sunday' && !isSundayDateKey(form.service_date)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Sunday services must be recorded on a Sunday',
      data: { code: 'not_a_sunday' },
    })
  }
  if (form.kind === 'special') {
    const dateError = specialProgrammeDateError(form.special_program, form.service_date)
    if (dateError) {
      throw createError({
        statusCode: 422,
        statusMessage: dateError,
        data: { code: 'special_program_date' },
      })
    }
  }

  // Sunday School must carry attendance rows. With a central/combined
  // class it is Adults + Children by male/female; otherwise at least one
  // class row with figures beside Teachers (board Dec 2026).
  if (form.kind === 'sunday') {
    const ss = form.services.find((svc) => svc.service_key === 'sunday_school')
    if (ss && ss.held) {
      const central =
        ss.central_class === true ||
        (!ss.rows.some((r) => r.category.startsWith('class:')) &&
          ss.rows.some((r) => r.category === 'adults' || r.category === 'children'))
      if (central) {
        const hasCentralFigures = ss.rows.some(
          (r) =>
            (r.category === 'adults' || r.category === 'children') &&
            (r.male != null || r.female != null || r.total != null),
        )
        if (!hasCentralFigures) {
          throw createError({
            statusCode: 422,
            statusMessage:
              'Central Sunday School needs Adults or Children attendance figures',
            data: { code: 'ss_central_row_required' },
          })
        }
      } else {
        const hasClassFigures = ss.rows.some(
          (r) =>
            r.category.startsWith('class:') &&
            (r.male != null || r.female != null || r.total != null),
        )
        if (!hasClassFigures) {
          throw createError({
            statusCode: 422,
            statusMessage:
              'Sunday School needs at least one class row with attendance, besides Teachers',
            data: { code: 'ss_class_row_required' },
          })
        }
      }
    }
  }

  const token = access.token
  try {
    // Resolve/create the sheet row.
    let sheetId: string | null = form.id ?? null
    if (sheetId && form.kind !== 'special') {
      const currentRes = await weeklyFetch<{
        data: Array<{ id: string; service_date?: string | null }>
      }>(event, token, `/items/attendance_sheets/${sheetId}`, {
        query: { fields: 'id,service_date' },
      }).catch(() => ({
        data: [] as Array<{ id: string; service_date?: string | null }>,
      }))
      const current = currentRes.data[0]
      if (
        current &&
        String(current.service_date ?? '') !== '' &&
        String(current.service_date).slice(0, 10) !== form.service_date
      ) {
        const conflict = await weeklyFetch<{ data: Array<{ id: string }> }>(
          event,
          token,
          '/items/attendance_sheets',
          {
            query: {
              filter: {
                _and: [
                  { id: { _neq: sheetId } },
                  { branch: { _eq: form.branch } },
                  { service_date: { _eq: form.service_date } },
                  { kind: { _eq: form.kind } },
                ],
              },
              fields: 'id',
              limit: 1,
            },
          },
        )
        if (conflict.data[0]) {
          throw createError({
            statusCode: 409,
            statusMessage:
              'A sheet already exists for that branch and date. Open that sheet instead of moving this one onto it.',
            data: { code: 'sheet_date_conflict', id: String(conflict.data[0].id) },
          })
        }
      }
    }
    let sheetZone: string | null = null
    let prayerRoomTimes: [string, string] = resolvePrayerRoomTimes()
    if (!sheetId && form.kind !== 'special') {
      const existing = await weeklyFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        token,
        '/items/attendance_sheets',
        {
          query: {
            filter: {
              _and: [
                { branch: { _eq: form.branch } },
                { service_date: { _eq: form.service_date } },
                { kind: { _eq: form.kind } },
              ],
            },
            limit: 1,
          },
        },
      )
      sheetId = existing.data[0] ? String(existing.data[0].id) : null
      sheetZone = existing.data[0]?.zone ? String(existing.data[0].zone) : null
    }
    const branchRow = await weeklyFetch<{
      data: Array<{
        zone: string | null
        area?: string | null
        prayer_room_time_1?: string | null
        prayer_room_time_2?: string | null
      }>
    }>(event, token, `/items/branches/${form.branch}`, {
      query: { fields: 'zone,area,prayer_room_time_1,prayer_room_time_2' },
    }).catch(() => ({
      data: [] as Array<{
        zone: string | null
        area?: string | null
        prayer_room_time_1?: string | null
        prayer_room_time_2?: string | null
      }>,
    }))
    let allowedSpecialBranchIds = [form.branch]
    if (
      form.kind === 'special' &&
      ['wedding', 'funeral'].includes(String(form.special_program ?? ''))
    ) {
      const areaLookupToken = await directusAdminToken(event).catch(() => token)
      const branchAreaId = await resolveBranchAreaId(event, areaLookupToken, form.branch)
      const ids = await listAreaBranchIds(event, areaLookupToken, branchAreaId)
      if (ids.length > 0) allowedSpecialBranchIds = ids
    }
    if (!sheetZone) sheetZone = branchRow.data[0]?.zone ?? null
    if (branchRow.data[0]) {
      prayerRoomTimes = resolvePrayerRoomTimes(
        branchRow.data[0].prayer_room_time_1,
        branchRow.data[0].prayer_room_time_2,
      )
    }

    let existingBlessingsTotal = 0
    let existingApprovalStatus: string | null = null
    let existingPrimaryPerson: string | null = null
    let existingSecondaryPerson: string | null = null
    let existingPrimaryName: string | null = null
    let existingSecondaryName: string | null = null
    let existingLinkedHousehold: string | null = null
    let existingFeedbackTemplateId: string | null = null
    if (sheetId) {
      const existingSheet = await weeklyFetch<{
        data: {
          salvation?: number | null
          sanctification?: number | null
          baptism_holy_ghost?: number | null
          healing?: number | null
          reanointing?: number | null
          other_count?: number | null
          approval_status?: string | null
          primary_person?: string | null
          secondary_person?: string | null
          primary_name?: string | null
          secondary_name?: string | null
          linked_household?: string | null
          feedback_template_id?: string | null
        } | null
      }>(event, token, `/items/attendance_sheets/${sheetId}`, {
        query: {
          fields:
            'salvation,sanctification,baptism_holy_ghost,healing,reanointing,other_count,approval_status,primary_person,secondary_person,primary_name,secondary_name,linked_household,feedback_template_id',
        },
      }).catch(() => ({ data: null }))
      const row = existingSheet.data
      existingBlessingsTotal =
        Number(row?.salvation ?? 0) +
        Number(row?.sanctification ?? 0) +
        Number(row?.baptism_holy_ghost ?? 0) +
        Number(row?.healing ?? 0) +
        Number(row?.reanointing ?? 0) +
        Number(row?.other_count ?? 0)
      existingApprovalStatus = row?.approval_status ?? null
      existingPrimaryPerson = row?.primary_person ?? null
      existingSecondaryPerson = row?.secondary_person ?? null
      existingPrimaryName = row?.primary_name ?? null
      existingSecondaryName = row?.secondary_name ?? null
      existingLinkedHousehold = row?.linked_household ?? null
      existingFeedbackTemplateId = row?.feedback_template_id ?? null
    }

    const manualTeachersConferenceSubmitted = form.teachers_conference_submitted === true
    const nowIso = new Date().toISOString()
    const costBreakdown = Object.fromEntries(
      ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
        key,
        Number(
          (form.cost_breakdown as Record<string, number | undefined> | undefined)?.[
            key
          ] ?? 0,
        ) || 0,
      ]),
    )
    const breakdownTotal = ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
      (sum, key) => sum + Number(costBreakdown[key] ?? 0),
      0,
    )
    const specialProgramme = form.special_program ?? 'other'
    const isRetreatRally =
      form.kind === 'special' &&
      (ATTENDANCE_RETREAT_RALLY_PROGRAMS as readonly string[]).includes(specialProgramme)
    if (isRetreatRally) {
      const rawCost = form.cost_breakdown as Record<string, unknown> | undefined
      const costIncomplete = ATTENDANCE_COST_BREAKDOWN_KEYS.some(
        (key) => rawCost?.[key] === undefined,
      )
      if (costIncomplete || breakdownTotal <= 0) {
        throw createError({
          statusCode: 422,
          statusMessage:
            'Enter the full financial cost breakdown (Feeding, Transport, Publicity and Misc) for Retreats and Rally',
          data: { code: 'retreat_cost_required' },
        })
      }
      if (!form.feedback_template_id) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Attach a feedback form template for this Retreat/Rally',
          data: { code: 'retreat_feedback_template_required' },
        })
      }
      const templateToken = await directusAdminToken(event).catch(() => token)
      const templateRow = await directusFetch<{
        data: { id: string } | null
      }>(event, `/items/feedback_templates/${form.feedback_template_id}`, {
        accessToken: templateToken,
        query: { fields: 'id' },
      }).catch(() => ({ data: null }))
      if (!templateRow.data) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose an existing feedback form template',
          data: { code: 'retreat_feedback_template_invalid' },
        })
      }
    }
    const formBlessingsTotal = form.blessings
      ? Number(form.blessings.salvation ?? 0) +
        Number(form.blessings.sanctification ?? 0) +
        Number(form.blessings.baptism_holy_ghost ?? 0) +
        Number(form.blessings.healing ?? 0) +
        Number(form.blessings.reanointing ?? 0) +
        Number(form.blessings.other_count ?? 0)
      : null
    const hasAttendance = form.services.some(
      (service) =>
        service.held &&
        service.rows.some(
          (row) =>
            Number(row.male ?? 0) + Number(row.female ?? 0) + Number(row.total ?? 0) > 0,
        ),
    )
    const effectiveBlessingsTotal =
      formBlessingsTotal !== null ? formBlessingsTotal : existingBlessingsTotal
    const isAdmin =
      access.via === 'staff' &&
      access.scope.roles.some(
        (role: string) => role === 'super_admin' || role === 'area_admin',
      )
    const todayKey = new Date().toISOString().slice(0, 10)
    const daysOld = Math.floor(
      (Date.parse(`${todayKey}T00:00:00Z`) -
        Date.parse(`${form.service_date}T00:00:00Z`)) /
        86_400_000,
    )
    const lateIncomplete = daysOld > 7 && (!hasAttendance || effectiveBlessingsTotal <= 0)
    const approvalStatus = lateIncomplete
      ? isAdmin
        ? 'approved'
        : 'pending'
      : existingApprovalStatus === 'pending' && !isAdmin
        ? 'pending'
        : 'approved'
    const sheetBody: Record<string, unknown> = {
      branch: form.branch,
      zone: sheetZone,
      kind: form.kind,
      service_date: form.service_date,
      special_program: form.kind === 'special' ? specialProgramme : null,
      special_note: form.special_note ?? null,
      ...(form.kind === 'special'
        ? {
            feedback_template_id:
              form.feedback_template_id ?? existingFeedbackTemplateId ?? null,
          }
        : {}),
      ...(form.kind === 'special' || form.cost_breakdown !== undefined
        ? { cost_breakdown: costBreakdown }
        : {}),
      ...(form.total_cost !== undefined
        ? { total_cost: Math.max(0, Number(form.total_cost)) }
        : form.kind === 'special' || form.cost_breakdown !== undefined
          ? { total_cost: breakdownTotal }
          : {}),
      ...(form.kind === 'conference_centre' && form.is_quarterly_combined !== undefined
        ? { is_quarterly_combined: form.is_quarterly_combined === true }
        : {}),
      approval_status: approvalStatus,
      approval_note:
        approvalStatus === 'pending'
          ? 'Attendance or blessings missing after one week — admin approval required.'
          : lateIncomplete && isAdmin
            ? 'Approved by admin on late save.'
            : null,
      ...(approvalStatus === 'approved' &&
      (lateIncomplete || existingApprovalStatus === 'pending')
        ? {
            approved_by: access.via === 'staff' ? access.userId : null,
            approved_at: nowIso,
          }
        : {}),
      source: access.via,
      submitted_by: access.via === 'staff' ? access.userId : null,
      bible_study_submitted: form.bible_study_submitted ?? false,
      updated_at: nowIso,
    }
    if (form.blessings !== undefined) {
      sheetBody.salvation = form.blessings.salvation ?? null
      sheetBody.sanctification = form.blessings.sanctification ?? null
      sheetBody.baptism_holy_ghost = form.blessings.baptism_holy_ghost ?? null
      sheetBody.healing = form.blessings.healing ?? null
      sheetBody.reanointing = form.blessings.reanointing ?? null
      sheetBody.other_count = form.blessings.other_count ?? null
      sheetBody.blessings_updated_at = nowIso
    }
    if (form.kind === 'special') {
      const nextPrimaryPerson =
        form.primary_person !== undefined ? form.primary_person : existingPrimaryPerson
      const nextSecondaryPerson =
        form.secondary_person !== undefined
          ? form.secondary_person
          : existingSecondaryPerson
      const nextPrimaryName =
        form.primary_name !== undefined ? form.primary_name : existingPrimaryName
      const nextSecondaryName =
        form.secondary_name !== undefined ? form.secondary_name : existingSecondaryName
      const specialPeople = await applySpecialProgrammePeople(
        event,
        await directusAdminToken(event),
        {
          branchId: form.branch,
          zoneId: sheetZone,
          sheetDate: form.service_date,
          programme: form.special_program ?? 'other',
          primaryPerson: nextPrimaryPerson,
          secondaryPerson: nextSecondaryPerson,
          primaryName: nextPrimaryName,
          secondaryName: nextSecondaryName,
          linkedHousehold: existingLinkedHousehold,
          markMarried: form.mark_married === true,
          createHousehold: form.create_household === true,
          householdName: form.household_name ?? null,
          markDeceased: form.mark_deceased === true,
          allowedBranchIds: allowedSpecialBranchIds,
        },
      )
      sheetBody.primary_person = nextPrimaryPerson
      sheetBody.secondary_person = nextSecondaryPerson
      sheetBody.primary_name = nextPrimaryName
      sheetBody.secondary_name = nextSecondaryName
      sheetBody.linked_household = specialPeople.linkedHousehold
    }
    sheetBody.teachers_conference_submitted = manualTeachersConferenceSubmitted
    if (form.child_dedications !== undefined) {
      for (const dedication of form.child_dedications) {
        if (!dedication.father_is_member && !dedication.father_name.trim()) {
          throw createError({
            statusCode: 422,
            statusMessage: 'Enter the father’s name or select a member',
            data: { code: 'child_dedication_father_required' },
          })
        }
        if (!dedication.mother_is_member && !dedication.mother_name.trim()) {
          throw createError({
            statusCode: 422,
            statusMessage: 'Enter the mother’s name or select a member',
            data: { code: 'child_dedication_mother_required' },
          })
        }
      }
      sheetBody.child_dedications = form.child_dedications
      sheetBody.child_dedication_count = form.child_dedications.reduce(
        (sum, row) => sum + row.children.length,
        0,
      )
    } else if (form.child_dedication_count !== undefined) {
      sheetBody.child_dedication_count = form.child_dedication_count
    }

    if (sheetId) {
      await weeklyFetch(event, token, `/items/attendance_sheets/${sheetId}`, {
        method: 'PATCH',
        body: sheetBody,
      })
    } else {
      const created = await weeklyFetch<{ data: { id: string } }>(
        event,
        token,
        '/items/attendance_sheets',
        { method: 'POST', body: sheetBody },
      )
      sheetId = created.data.id
    }

    // Services → sessions + counts.
    for (const service of form.services) {
      const def =
        SERVICE_BY_KEY.get(service.service_key) ??
        (service.service_key === 'bible_study'
          ? {
              key: 'bible_study',
              label: 'Bible Study',
              sessionType: 'bible_study',
              sessionName: 'Bible Study',
            }
          : service.service_key === 'special'
            ? {
                key: 'special',
                label: 'Special Program',
                sessionType: 'special',
                sessionName: 'Special Program',
              }
            : null)
      if (!def) continue

      const extendedSS =
        service.service_key === 'devotional_adults' &&
        service.extended_sunday_school === true
      const rows: WeeklyCountRow[] = extendedSS
        ? []
        : service.rows.map((r) => ({
            category: r.category,
            label: r.label ?? null,
            male: r.male ?? null,
            female: r.female ?? null,
            total: r.total ?? null,
          }))
      if (service.service_key === 'prayer_room') {
        const defs = prayerRoomRowDefs(prayerRoomTimes[0], prayerRoomTimes[1])
        for (const row of rows) {
          const match = defs.find((d) => d.category === row.category)
          if (match) row.label = match.label
        }
      }
      const headcounts = legacyHeadcounts(
        service.service_key,
        rows.length > 0
          ? rows
          : [{ category: 'adults', label: null, male: null, female: null, total: 0 }],
      )
      const specialNote = extendedSS
        ? 'Extended Sunday School'
        : (service.special_note ??
          (service.service_key === 'special' ? (form.special_note ?? null) : null))
      const centreId =
        service.service_key === 'bible_study' ? (service.centre_id ?? null) : null
      const centreLabel =
        service.service_key === 'bible_study' ? (service.centre_label ?? 'Church') : null

      const existingSessions = await weeklyFetch<{ data: Array<{ id: string }> }>(
        event,
        token,
        '/items/attendance_sessions',
        {
          query: {
            filter: {
              _and: [
                { sheet_id: { _eq: sheetId } },
                { sheet_service_key: { _eq: service.service_key } },
                ...(service.service_key === 'bible_study'
                  ? [centreId ? { bsc: { _eq: centreId } } : { bsc: { _null: true } }]
                  : []),
              ],
            },
            fields: 'id',
            limit: 1,
          },
        },
      )
      let existingSession = existingSessions.data[0]
      if (!existingSession) {
        const legacyTypes = LEGACY_SESSION_TYPES_BY_SERVICE[service.service_key] ?? []
        if (legacyTypes.length > 0) {
          const legacy = await weeklyFetch<{ data: Array<{ id: string }> }>(
            event,
            token,
            '/items/attendance_sessions',
            {
              query: {
                filter: {
                  _and: [
                    { branch: { _eq: form.branch } },
                    { session_date: { _eq: form.service_date } },
                    { sheet_id: { _null: true } },
                    { event: { _null: true } },
                    { session_type: { _in: legacyTypes } },
                  ],
                },
                fields: 'id',
                sort: '-recorded_at',
                limit: 1,
              },
            },
          ).catch(() => ({ data: [] as Array<{ id: string }> }))
          existingSession = legacy.data[0]
        }
      }
      const sessionBody: Record<string, unknown> = {
        branch: form.branch,
        zone: sheetZone,
        session_date: form.service_date,
        session_type: def.sessionType,
        bsc: centreId,
        session_name:
          service.service_key === 'bible_study'
            ? `${def.sessionName} — ${centreLabel ?? 'Church'}`
            : extendedSS
              ? def.sessionName
              : service.is_special && specialNote
                ? `${def.sessionName} — ${specialNote}`
                : def.sessionName,
        sheet_id: sheetId,
        sheet_service_key: service.service_key,
        held: extendedSS ? false : service.held,
        is_special: extendedSS ? true : service.is_special,
        young_people_service:
          service.service_key === 'revival' && service.young_people_service === true,
        preacher_name: service.preacher_name ?? null,
        sermon_topic: service.sermon_topic ?? null,
        lesson_number: service.lesson_number ?? null,
        lesson_title: service.lesson_title ?? null,
        youth_theme:
          service.service_key === 'youth' ? (service.youth_theme ?? null) : null,
        youth_anchor:
          service.service_key === 'youth' ? (service.youth_anchor ?? null) : null,
        special_note: specialNote,
        public_visible: false,
        requires_checkout: false,
        recorded_at: new Date().toISOString(),
        ...headcounts,
      }
      let sessionId: string
      if (existingSession) {
        sessionId = String(existingSession.id)
        await weeklyFetch(event, token, `/items/attendance_sessions/${sessionId}`, {
          method: 'PATCH',
          body: sessionBody,
        })
      } else {
        const created = await weeklyFetch<{ data: { id: string } }>(
          event,
          token,
          '/items/attendance_sessions',
          {
            method: 'POST',
            body: {
              ...sessionBody,
              recorded_by: access.via === 'staff' ? access.userId : null,
            },
          },
        )
        sessionId = created.data.id
      }

      // Counts: upsert per (category,label,sex); rows no longer submitted
      // are zeroed, never deleted (attendance_counts is append-only by
      // design — the DB control tests assert directus_app has no DELETE).
      const oldCounts = await weeklyFetch<{
        data: Array<{
          id: string
          category: string
          category_other_label: string | null
          sex: string | null
        }>
      }>(event, token, '/items/attendance_counts', {
        query: {
          filter: { session: { _eq: sessionId } },
          fields: 'id,category,category_other_label,sex',
          limit: -1,
        },
      })
      // The table's unique key is (session, category, sex); the label is
      // descriptive metadata, so match existing rows on category + sex and
      // refresh the label instead of inserting a duplicate.
      const oldByKey = new Map(
        oldCounts.data.map((c) => [`${c.category}|${c.sex ?? ''}`, String(c.id)]),
      )
      const submittedKeys = new Set<string>()
      if (service.held && !extendedSS) {
        for (const row of rows) {
          const hasSplit = row.male != null || row.female != null
          const entries: Array<{ sex: string; count: number }> = []
          if (hasSplit) {
            if (row.male != null) entries.push({ sex: 'male', count: row.male })
            if (row.female != null) entries.push({ sex: 'female', count: row.female })
          } else if (row.total != null) {
            entries.push({ sex: 'unspecified', count: row.total })
          }
          for (const entry of entries) {
            const key = `${row.category}|${entry.sex}`
            submittedKeys.add(key)
            const existingId = oldByKey.get(key)
            if (existingId) {
              await weeklyFetch(event, token, `/items/attendance_counts/${existingId}`, {
                method: 'PATCH',
                body: { count: entry.count, category_other_label: row.label ?? null },
              })
            } else {
              await weeklyFetch(event, token, '/items/attendance_counts', {
                method: 'POST',
                body: {
                  session: sessionId,
                  category: row.category,
                  category_other_label: row.label,
                  sex: entry.sex,
                  count: entry.count,
                  branch: form.branch,
                  zone: sheetZone,
                },
              })
            }
          }
        }
      }
      for (const [key, id] of oldByKey) {
        if (!submittedKeys.has(key)) {
          await weeklyFetch(event, token, `/items/attendance_counts/${id}`, {
            method: 'PATCH',
            body: { count: 0 },
          })
        }
      }
    }

    // Newcomer bio entries: verifiable visitors-register records instead of
    // a manual count. Existing rows update in place; new rows are created;
    // removing a row from the sheet never deletes the follow-up record.
    if (form.newcomers !== undefined) {
      const writeToken = await directusAdminToken(event).catch(() => token)
      for (const entry of form.newcomers) {
        if (entry.id) {
          const existing = await directusFetch<{
            data: { id: string; branch?: string | null } | null
          }>(event, `/items/visitors/${entry.id}`, {
            accessToken: writeToken,
            query: { fields: 'id,branch' },
          }).catch(() => ({ data: null }))
          if (!existing.data || String(existing.data.branch ?? '') !== form.branch) {
            continue
          }
          await directusFetch(event, `/items/visitors/${entry.id}`, {
            method: 'PATCH',
            accessToken: writeToken,
            body: {
              visitor_first_name: entry.visitor_first_name,
              visitor_last_name: entry.visitor_last_name,
              phone: entry.phone || null,
              email: entry.email || null,
              age_group: entry.age_group,
              address: entry.address || null,
              notes: entry.notes || null,
              visit_date: form.service_date,
              updated_at: new Date().toISOString(),
            },
          })
          continue
        }
        const crossBranch = (
          await checkCrossBranchVisit(
            event,
            form.branch,
            entry.phone ?? null,
            entry.email ?? null,
          ).catch(() => ({ isCrossBranch: false }))
        ).isCrossBranch
        const nowIso = new Date().toISOString()
        await directusFetch(event, '/items/visitors', {
          method: 'POST',
          accessToken: writeToken,
          body: {
            branch: form.branch,
            visitor_first_name: entry.visitor_first_name,
            visitor_last_name: entry.visitor_last_name,
            phone: entry.phone || null,
            email: entry.email || null,
            visit_date: form.service_date,
            event: null,
            age_group: entry.age_group,
            status: 'new',
            source: 'walk_in',
            address: entry.address || null,
            notes: entry.notes || null,
            is_cross_branch_visit: crossBranch,
            created_at: nowIso,
            updated_at: nowIso,
          },
        })
      }
    }

    // Conference centre person-level roster marks: absence reasons, guests
    // from another centre and discipline lock (disciplined people cannot be
    // marked present). Replace the sheet's marks only when the client sent
    // the conference_marks array (an older client leaves them untouched).
    if (form.kind === 'conference_centre' && form.conference_marks !== undefined) {
      const marks = [
        ...new Map(
          form.conference_marks.map((mark) => [String(mark.person), mark] as const),
        ).values(),
      ]
      const personMap = new Map<
        string,
        { id: string; status: string | null; branch: string | null }
      >()
      for (let i = 0; i < marks.length; i += 100) {
        const chunk = marks.slice(i, i + 100).map((mark) => String(mark.person))
        const peopleRows = await weeklyFetch<{
          data: Array<{ id: string; status: string | null; branch: string | null }>
        }>(event, token, '/items/people', {
          query: {
            filter: { id: { _in: chunk } },
            fields: 'id,status,branch',
            limit: -1,
          },
        })
        for (const row of peopleRows.data) {
          personMap.set(String(row.id), {
            id: String(row.id),
            status: row.status ?? null,
            branch: row.branch ? String(row.branch) : null,
          })
        }
      }
      const transferredOut = await fetchTransferredOutIds(event, [...personMap.values()])
      for (const mark of marks) {
        const person = personMap.get(String(mark.person))
        const unavailableReason =
          person?.status === 'disciplined'
            ? 'disciplined'
            : person && transferredOut.has(String(person.id))
              ? 'transferred'
              : null
        if (unavailableReason && mark.status !== 'absent') {
          throw createError({
            statusCode: 422,
            statusMessage:
              unavailableReason === 'disciplined'
                ? 'A disciplined member cannot be marked for conference attendance until the discipline is lifted by the authority'
                : 'A transferred member cannot be marked for conference attendance in this branch',
            data: {
              code:
                unavailableReason === 'disciplined'
                  ? 'disciplined_cannot_attend'
                  : 'transferred_cannot_attend',
            },
          })
        }
      }
      const markableMarks = marks.filter((mark) => {
        const person = personMap.get(String(mark.person))
        if (!person) return false
        return person.status !== 'disciplined' && !transferredOut.has(String(person.id))
      })
      const existingMarks = await weeklyFetch<{ data: Array<{ id: string }> }>(
        event,
        token,
        '/items/conference_roster_marks',
        {
          query: {
            filter: { sheet: { _eq: sheetId } },
            fields: 'id',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] as Array<{ id: string }> }))
      for (const row of existingMarks.data ?? []) {
        await weeklyFetch(
          event,
          token,
          `/items/conference_roster_marks/${String(row.id)}`,
          { method: 'DELETE' },
        )
      }
      for (const mark of markableMarks) {
        const person = personMap.get(String(mark.person))
        if (!person) continue
        await weeklyFetch(event, token, '/items/conference_roster_marks', {
          method: 'POST',
          body: {
            sheet: sheetId,
            person: String(mark.person),
            branch: person.branch,
            status: mark.status,
            note: mark.note?.trim() || null,
            guest_centre: mark.guest_centre?.trim() || null,
            recorded_by: access.via === 'staff' ? access.userId : null,
            recorded_at: new Date().toISOString(),
          },
        })
      }
    }

    const fresh = await weeklyFetch<{ data: Record<string, unknown> }>(
      event,
      token,
      `/items/attendance_sheets/${sheetId}`,
    )
    const rowTotal = (row: {
      male?: number | null
      female?: number | null
      total?: number | null
    }) => {
      if (row.male != null || row.female != null)
        return (row.male ?? 0) + (row.female ?? 0)
      return row.total ?? 0
    }
    const totalAttendance = form.services.reduce(
      (sum, service) =>
        service.held === false
          ? sum
          : sum +
            service.rows.reduce(
              (rowSum, row) =>
                row.category === 'newcomers' ? rowSum : rowSum + rowTotal(row),
              0,
            ),
      0,
    )
    let newcomersTotal = 0
    try {
      const visitorRows = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/items/visitors',
        {
          accessToken: await directusAdminToken(event).catch(() => token),
          query: {
            filter: {
              _and: [
                { branch: { _eq: form.branch } },
                { visit_date: { _eq: form.service_date } },
                { event: { _null: true } },
              ],
            },
            fields: 'id',
            limit: -1,
          },
        },
      )
      newcomersTotal = visitorRows.data?.length ?? 0
    } catch {
      newcomersTotal = form.newcomers?.length ?? 0
    }
    const blessingsTotal =
      Number(form.blessings?.salvation ?? 0) +
      Number(form.blessings?.sanctification ?? 0) +
      Number(form.blessings?.baptism_holy_ghost ?? 0) +
      Number(form.blessings?.healing ?? 0) +
      Number(form.blessings?.reanointing ?? 0) +
      Number(form.blessings?.other_count ?? 0)
    const kindLabel =
      form.kind === 'bible_study'
        ? 'Bible Study'
        : form.kind === 'special'
          ? 'Special program'
          : form.kind === 'conference_centre'
            ? 'Conference centre'
            : 'Sunday'
    const sermonLines = form.services
      .filter(
        (service) =>
          service.held !== false &&
          ['devotional_children', 'devotional_adults', 'revival'].includes(
            service.service_key,
          ) &&
          (service.preacher_name || service.sermon_topic),
      )
      .map((service) => {
        const label =
          service.service_key === 'revival'
            ? 'Revival'
            : service.service_key === 'devotional_children'
              ? 'Elementary Service'
              : 'Devotional'
        return `${label}: Preacher: ${service.preacher_name || '—'} · Topic: ${service.sermon_topic || '—'}`
      })
    const lessonLines = form.services
      .filter(
        (service) =>
          service.held !== false &&
          ['sunday_school', 'elementary', 'afternoon_sunday_school'].includes(
            service.service_key,
          ) &&
          (service.lesson_number || service.lesson_title),
      )
      .map((service) => {
        const label =
          service.service_key === 'sunday_school'
            ? 'Adult Sunday School'
            : service.service_key === 'elementary'
              ? 'Elementary Sunday School'
              : 'Afternoon Sunday School'
        const number = service.lesson_number
          ? `Lesson ${service.lesson_number}`
          : 'Lesson'
        return `${label}: ${number}${service.lesson_title ? ` — ${service.lesson_title}` : ''}`
      })
    await notifyBranchSubmission(event, {
      branchId: form.branch,
      title: `${kindLabel} attendance submitted`,
      lines: [
        `Date: ${formatFriendlyDate(form.service_date)}`,
        `Total attendance: ${totalAttendance}`,
        `Blessings: ${blessingsTotal}`,
        `Newcomers: ${newcomersTotal}`,
        ...sermonLines,
        ...lessonLines,
      ],
      path: `/attendance/weekly?branch=${form.branch}&date=${form.service_date}&kind=${form.kind}`,
    }).catch(() => 0)
    return { data: await assembleWeeklySheet(event, access, fresh.data) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})
