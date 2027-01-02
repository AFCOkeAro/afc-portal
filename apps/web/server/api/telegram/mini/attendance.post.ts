import { z } from 'zod'
import {
  ATTENDANCE_SPECIAL_PROGRAMS,
  attendanceChildDedicationSchema,
  attendanceSpecialProgramLabel,
  formatFriendlyDate,
  isSundayDateKey,
  prayerRoomRowDefs,
  resolvePrayerRoomTimes,
  specialProgrammeDateError,
} from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'
import { legacyHeadcounts } from '../../../utils/attendance-weekly'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const countField = z.coerce.number().int().min(0).max(100000).optional()

const schema = z.object({
  branch: z.string().uuid('Choose a branch'),
  service_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the service date'),
  service_key: z.enum([
    'prayer_room',
    'sunday_school',
    'elementary',
    'devotional_children',
    'devotional_adults',
    'youth',
    'revival',
    'bible_study',
    'special',
  ]),
  men: countField,
  women: countField,
  children: countField,
  newcomers: countField,
  total: countField,
  salvation: countField,
  sanctification: countField,
  baptism_holy_ghost: countField,
  healing: countField,
  reanointing: countField,
  other_count: countField,
  special_note: z.string().trim().max(500).optional(),
  special_title: z.string().trim().max(160).optional(),
  special_program: z.enum(ATTENDANCE_SPECIAL_PROGRAMS).optional(),
  preacher_name: z.string().trim().max(160).optional(),
  sermon_topic: z.string().trim().max(240).optional(),
  youth_theme: z.string().trim().max(240).optional(),
  youth_anchor: z.string().trim().max(240).optional(),
  lesson_number: z.string().trim().max(60).optional(),
  lesson_title: z.string().trim().max(200).optional(),
  notify: z.boolean().optional(),
  full_sunday: z.boolean().optional(),
  summary_lines: z.array(z.string().trim().max(500)).max(80).optional(),
  child_dedications: z.array(attendanceChildDedicationSchema).max(100).optional(),
  centre_id: z.string().uuid().nullable().optional(),
  centre_label: z.string().trim().max(160).nullable().optional(),
  central_class: z.boolean().optional(),
  combined_class: z.boolean().optional(),
  extended_sunday_school: z.boolean().optional(),
  rows: z
    .array(
      z.object({
        category: z.string().trim().min(1).max(80),
        label: z.string().trim().max(160).nullable().optional(),
        male: countField,
        female: countField,
      }),
    )
    .max(100)
    .optional(),
  newcomer_entries: z
    .array(
      z.object({
        visitor_first_name: z.string().trim().min(1).max(120),
        visitor_last_name: z.string().trim().min(1).max(120),
        phone: z.string().trim().max(40).optional(),
        email: z.string().trim().max(200).optional(),
        age_group: z
          .enum(['adult', 'youth', 'teen', 'child', 'unknown'])
          .default('unknown'),
        address: z.string().trim().max(500).optional(),
        notes: z.string().trim().max(1000).optional(),
      }),
    )
    .max(200)
    .optional(),
})

const SERVICE_CONFIG: Record<
  string,
  { kind: string; sessionType: string; sessionName: string; label: string }
> = {
  prayer_room: {
    kind: 'sunday',
    sessionType: 'prayer_room',
    sessionName: 'Prayer Room',
    label: 'Sunday',
  },
  sunday_school: {
    kind: 'sunday',
    sessionType: 'sunday_school',
    sessionName: 'Adult Sunday School',
    label: 'Sunday',
  },
  elementary: {
    kind: 'sunday',
    sessionType: 'elementary',
    sessionName: 'Elementary Sunday School',
    label: 'Sunday',
  },
  devotional_children: {
    kind: 'sunday',
    sessionType: 'devotional',
    sessionName: 'Elementary Service',
    label: 'Sunday',
  },
  devotional_adults: {
    kind: 'sunday',
    sessionType: 'devotional',
    sessionName: 'Adults Devotional Service',
    label: 'Sunday',
  },
  youth: {
    kind: 'sunday',
    sessionType: 'youth_service',
    sessionName: 'Young People Service',
    label: 'Sunday',
  },
  revival: {
    kind: 'sunday',
    sessionType: 'revival_service',
    sessionName: 'Evening Revival and Evangelistic Service',
    label: 'Sunday',
  },
  bible_study: {
    kind: 'bible_study',
    sessionType: 'bible_study',
    sessionName: 'Bible Study',
    label: 'Bible Study',
  },
  special: {
    kind: 'special',
    sessionType: 'special',
    sessionName: 'Special Program',
    label: 'Special program',
  },
}

/** POST /api/telegram/mini/attendance — quick attendance from the mini app. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitAttendance) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit attendance',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the attendance figures',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  if (!miniBranchInScope(access, form.branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const token = access.scope.token
  const cfg = SERVICE_CONFIG[form.service_key]!
  if (cfg.kind === 'sunday' && !isSundayDateKey(form.service_date)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Sunday services must be recorded on a Sunday',
      data: { code: 'not_a_sunday' },
    })
  }
  const specialProgram =
    form.service_key === 'special' ? (form.special_program ?? 'other') : null
  if (form.service_key === 'special') {
    const dateError = specialProgrammeDateError(specialProgram, form.service_date)
    if (dateError) {
      throw createError({
        statusCode: 422,
        statusMessage: dateError,
        data: { code: 'special_program_date' },
      })
    }
  }
  const specialTitle =
    form.service_key === 'special'
      ? String(
          form.special_title ??
            form.special_note ??
            (specialProgram ? attendanceSpecialProgramLabel(specialProgram) : ''),
        ).trim()
      : ''
  if (form.service_key === 'special' && !specialTitle) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Give the special programme a name/title',
      data: { code: 'special_title_required' },
    })
  }
  const branchRow = await directusFetch<{
    data: {
      id: string
      name: string
      zone?: string | null
      prayer_room_time_1?: string | null
      prayer_room_time_2?: string | null
    } | null
  }>(event, `/items/branches/${form.branch}`, {
    accessToken: token,
    query: { fields: 'id,name,zone,prayer_room_time_1,prayer_room_time_2' },
  })
  const branch = branchRow.data
  if (!branch) {
    throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
  }
  const zone = branch.zone ? String(branch.zone) : null
  const prayerTimes = resolvePrayerRoomTimes(
    branch.prayer_room_time_1,
    branch.prayer_room_time_2,
  )
  let bibleCentreId: string | null = null
  let bibleCentreLabel: string | null = null
  if (form.service_key === 'bible_study') {
    bibleCentreId = form.centre_id ? String(form.centre_id) : null
    if (bibleCentreId) {
      const bscRow = await directusFetch<{
        data: {
          id: string
          name?: string | null
          parent_branch?: string | null
          status?: string | null
        } | null
      }>(event, `/items/bible_study_centres/${bibleCentreId}`, {
        accessToken: token,
        query: { fields: 'id,name,parent_branch,status' },
      }).catch(() => ({ data: null }))
      if (!bscRow.data || String(bscRow.data.parent_branch ?? '') !== form.branch) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose a Bible Study centre belonging to this branch',
          data: { code: 'bsc_not_in_branch' },
        })
      }
      bibleCentreLabel = String(
        bscRow.data.name ?? form.centre_label ?? 'Bible Study Centre',
      )
    } else {
      bibleCentreLabel = 'Church'
    }
  }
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
  }
  const now = new Date().toISOString()
  const men = Number(form.men ?? 0)
  const women = Number(form.women ?? 0)
  const children = Number(form.children ?? 0)
  const devotional = form.service_key === 'devotional_adults'
  const supportsSermon = ['devotional_children', 'devotional_adults', 'revival'].includes(
    form.service_key,
  )
  const supportsLesson = ['sunday_school', 'elementary'].includes(form.service_key)
  const preacherName = supportsSermon ? form.preacher_name?.trim() || null : null
  const sermonTopic = supportsSermon ? form.sermon_topic?.trim() || null : null
  const lessonNumber = supportsLesson ? form.lesson_number?.trim() || null : null
  const lessonTitle = supportsLesson ? form.lesson_title?.trim() || null : null
  const youthTheme =
    form.service_key === 'youth' ? form.youth_theme?.trim() || null : null
  const youthAnchor =
    form.service_key === 'youth' ? form.youth_anchor?.trim() || null : null
  const supportsNewcomers =
    devotional ||
    form.service_key === 'special' ||
    form.service_key === 'elementary' ||
    form.service_key === 'devotional_children'
  const blessingService = devotional || form.service_key === 'special'
  const inputRows =
    form.rows && form.rows.length > 0
      ? form.rows.map((row) => ({
          category: row.category,
          label: row.label ?? null,
          male: row.male ?? null,
          female: row.female ?? null,
          total: null as number | null,
        }))
      : [
          {
            category: 'adults',
            label: 'Adults',
            male: form.men ?? null,
            female: form.women ?? null,
            total: null as number | null,
          },
          {
            category: 'children',
            label: 'Children',
            male: null,
            female: null,
            total: form.children ?? null,
          },
        ]
  if (form.service_key === 'prayer_room') {
    const defs = prayerRoomRowDefs(prayerTimes[0], prayerTimes[1])
    for (const row of inputRows) {
      const match = defs.find((def) => def.category === row.category)
      if (match) row.label = match.label
    }
  }
  const sessionName =
    form.service_key === 'special' && specialTitle
      ? `Special Program — ${specialTitle}`
      : form.service_key === 'bible_study'
        ? `Bible Study — ${bibleCentreLabel ?? 'Church'}`
        : cfg.sessionName
  const headcounts = legacyHeadcounts(form.service_key, inputRows)
  const total =
    form.rows && form.rows.length > 0
      ? headcounts.headcount_total
      : Number(form.total ?? men + women + children)
  const rowSummaryLines = inputRows
    .filter((row) => row.male != null || row.female != null || row.total != null)
    .map((row) => {
      const label = row.label ?? row.category
      if (row.male != null || row.female != null) {
        const male = Number(row.male ?? 0)
        const female = Number(row.female ?? 0)
        return `• ${label}: Male ${male} · Female ${female} · Total ${male + female}`
      }
      return `• ${label}: Total ${Number(row.total ?? 0)}`
    })
  const totalMale = inputRows.reduce((sum, row) => sum + Number(row.male ?? 0), 0)
  const totalFemale = inputRows.reduce((sum, row) => sum + Number(row.female ?? 0), 0)
  try {
    if (supportsNewcomers && form.newcomer_entries && form.newcomer_entries.length > 0) {
      const existingVisitors = await directusFetch<{
        data: Array<{
          visitor_first_name?: string | null
          visitor_last_name?: string | null
          phone?: string | null
          email?: string | null
        }>
      }>(event, '/items/visitors', {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { branch: { _eq: form.branch } },
              { visit_date: { _eq: form.service_date } },
              { event: { _null: true } },
            ],
          },
          fields: 'visitor_first_name,visitor_last_name,phone,email',
          limit: -1,
        },
      }).catch(() => ({ data: [] }))
      const seenVisitorKeys = new Set(
        (existingVisitors.data ?? []).map((row) =>
          [
            String(row.visitor_first_name ?? '')
              .trim()
              .toLowerCase(),
            String(row.visitor_last_name ?? '')
              .trim()
              .toLowerCase(),
            String(row.phone ?? '').trim(),
            String(row.email ?? '')
              .trim()
              .toLowerCase(),
          ].join('|'),
        ),
      )
      for (const entry of form.newcomer_entries) {
        const visitorKey = [
          entry.visitor_first_name.trim().toLowerCase(),
          entry.visitor_last_name.trim().toLowerCase(),
          String(entry.phone ?? '').trim(),
          String(entry.email ?? '')
            .trim()
            .toLowerCase(),
        ].join('|')
        if (seenVisitorKeys.has(visitorKey)) continue
        seenVisitorKeys.add(visitorKey)
        await directusFetch(event, '/items/visitors', {
          method: 'POST',
          accessToken: token,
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
          },
        })
      }
    }
    let newcomers = 0
    if (supportsNewcomers) {
      const visitorRows = await directusFetch<{
        data: Array<{ id: string }>
      }>(event, '/items/visitors', {
        accessToken: token,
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
      }).catch(() => ({ data: [] as Array<{ id: string }> }))
      newcomers = visitorRows.data?.length ?? 0
    }
    const existingSheets = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/attendance_sheets',
      {
        accessToken: token,
        query: {
          filter: {
            branch: { _eq: form.branch },
            service_date: { _eq: form.service_date },
            kind: { _eq: cfg.kind },
            ...(cfg.kind === 'special'
              ? { special_program: { _eq: specialProgram } }
              : {}),
          },
          fields: 'id',
          sort: '-updated_at',
          limit: 1,
        },
      },
    )
    const blessingKeys = [
      'salvation',
      'sanctification',
      'baptism_holy_ghost',
      'healing',
      'reanointing',
      'other_count',
    ] as const
    const sheetBody: Record<string, unknown> = {
      branch: form.branch,
      zone,
      kind: cfg.kind,
      service_date: form.service_date,
      special_program: cfg.kind === 'special' ? specialProgram : null,
      special_note:
        form.service_key === 'special'
          ? specialTitle || form.special_note || null
          : (form.special_note ?? null),
      source: 'telegram',
      submitted_by: access.userId,
      updated_at: now,
    }
    if (blessingService) {
      for (const key of blessingKeys) {
        sheetBody[key] = form[key] ?? null
      }
    }
    if (form.child_dedications !== undefined) {
      sheetBody.child_dedications = form.child_dedications
      sheetBody.child_dedication_count = form.child_dedications.reduce(
        (sum, row) => sum + row.children.length,
        0,
      )
    }
    let sheetId = existingSheets.data?.[0]?.id ? String(existingSheets.data[0].id) : ''
    if (sheetId) {
      await directusFetch(event, `/items/attendance_sheets/${sheetId}`, {
        method: 'PATCH',
        accessToken: token,
        body: sheetBody,
      })
    } else {
      const created = await directusFetch<{ data: { id: string } }>(
        event,
        '/items/attendance_sheets',
        {
          method: 'POST',
          accessToken: token,
          body: {
            ...sheetBody,
            ...(blessingService
              ? Object.fromEntries(blessingKeys.map((key) => [key, form[key] ?? null]))
              : {}),
          },
        },
      )
      sheetId = String(created.data.id)
    }
    const sessionFilter: Record<string, unknown> = {
      sheet_id: { _eq: sheetId },
      sheet_service_key: { _eq: form.service_key },
    }
    if (form.service_key === 'bible_study') {
      sessionFilter.bsc = bibleCentreId ? { _eq: bibleCentreId } : { _null: true }
    }
    const existingSessions = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/attendance_sessions',
      {
        accessToken: token,
        query: {
          filter: sessionFilter,
          fields: 'id',
          limit: 1,
        },
      },
    )
    const sessionBody: Record<string, unknown> = {
      branch: form.branch,
      zone,
      session_date: form.service_date,
      session_type: cfg.sessionType,
      session_name: sessionName,
      bsc: form.service_key === 'bible_study' ? bibleCentreId : null,
      sheet_id: sheetId,
      sheet_service_key: form.service_key,
      preacher_name: preacherName,
      sermon_topic: sermonTopic,
      lesson_number: lessonNumber,
      lesson_title: lessonTitle,
      youth_theme: youthTheme,
      youth_anchor: youthAnchor,
      held: true,
      is_special:
        cfg.kind === 'special' || (devotional && form.extended_sunday_school === true),
      special_note:
        devotional && form.extended_sunday_school === true
          ? 'Extended Sunday School'
          : form.service_key === 'special'
            ? specialTitle || form.special_note || null
            : (form.special_note ?? null),
      public_visible: false,
      requires_checkout: false,
      recorded_at: now,
      recorded_by: access.userId,
      headcount_men:
        form.rows && form.rows.length > 0 ? headcounts.headcount_men : (form.men ?? null),
      headcount_women:
        form.rows && form.rows.length > 0
          ? headcounts.headcount_women
          : (form.women ?? null),
      headcount_children:
        form.rows && form.rows.length > 0
          ? headcounts.headcount_children
          : (form.children ?? null),
      headcount_total: total,
    }
    let sessionId = existingSessions.data?.[0]?.id
      ? String(existingSessions.data[0].id)
      : ''
    if (sessionId) {
      await directusFetch(event, `/items/attendance_sessions/${sessionId}`, {
        method: 'PATCH',
        accessToken: token,
        body: sessionBody,
      })
    } else {
      const created = await directusFetch<{ data: { id: string } }>(
        event,
        '/items/attendance_sessions',
        { method: 'POST', accessToken: token, body: sessionBody },
      )
      sessionId = String(created.data.id)
    }
    const oldCounts = await directusFetch<{
      data: Array<{
        id: string
        category: string
        category_other_label: string | null
        sex: string | null
      }>
    }>(event, '/items/attendance_counts', {
      accessToken: token,
      query: {
        filter: { session: { _eq: sessionId } },
        fields: 'id,category,category_other_label,sex',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        category: string
        category_other_label: string | null
        sex: string | null
      }>,
    }))
    // Match on the table's unique key (session, category, sex); the label
    // can be refreshed on the existing row without violating uniqueness.
    const oldByKey = new Map(
      oldCounts.data.map((row) => [`${row.category}|${row.sex ?? ''}`, String(row.id)]),
    )
    const submittedKeys = new Set<string>()
    const upsertCount = async (
      category: string,
      sex: 'male' | 'female' | 'unspecified',
      count: number,
      label: string | null = null,
    ) => {
      const key = `${category}|${sex}`
      submittedKeys.add(key)
      const existingId = oldByKey.get(key)
      if (existingId) {
        await directusFetch(event, `/items/attendance_counts/${existingId}`, {
          method: 'PATCH',
          accessToken: token,
          body: { count, category_other_label: label },
        })
      } else {
        await directusFetch(event, '/items/attendance_counts', {
          method: 'POST',
          accessToken: token,
          body: {
            session: sessionId,
            category,
            category_other_label: label,
            sex,
            count,
            branch: form.branch,
            zone,
          },
        })
      }
    }
    if (form.rows && form.rows.length > 0) {
      for (const row of form.rows) {
        if (row.male != null) {
          await upsertCount(row.category, 'male', Number(row.male), row.label ?? null)
        }
        if (row.female != null) {
          await upsertCount(row.category, 'female', Number(row.female), row.label ?? null)
        }
      }
    } else {
      await upsertCount('adults', 'male', men)
      await upsertCount('adults', 'female', women)
      await upsertCount('children', 'unspecified', children)
    }
    if (supportsNewcomers) {
      await upsertCount('newcomers', 'unspecified', newcomers)
    }
    for (const [key, id] of oldByKey) {
      if (submittedKeys.has(key)) continue
      await directusFetch(event, `/items/attendance_counts/${id}`, {
        method: 'PATCH',
        accessToken: token,
        body: { count: 0 },
      }).catch(() => undefined)
    }
    const blessingsTotal = blessingService
      ? Number(form.salvation ?? 0) +
        Number(form.sanctification ?? 0) +
        Number(form.baptism_holy_ghost ?? 0) +
        Number(form.healing ?? 0) +
        Number(form.reanointing ?? 0) +
        Number(form.other_count ?? 0)
      : 0
    if (form.notify !== false) {
      await notifyBranchSubmission(event, {
        branchId: form.branch,
        title: form.full_sunday
          ? 'Sunday attendance submitted from Telegram'
          : `${cfg.label} attendance submitted from Telegram`,
        lines: form.summary_lines?.length
          ? form.summary_lines
          : [
              `Date: ${formatFriendlyDate(form.service_date)}`,
              `Service: ${sessionName}`,
              ...(form.service_key === 'special' && specialTitle
                ? [`Programme: ${specialTitle}`]
                : []),
              ...(form.service_key === 'bible_study'
                ? [`Bible Study location: ${bibleCentreLabel ?? 'Church'}`]
                : []),
              ...(supportsSermon && (preacherName || sermonTopic)
                ? [`Preacher: ${preacherName || '—'} · Topic: ${sermonTopic || '—'}`]
                : []),
              ...(supportsLesson && (lessonNumber || lessonTitle)
                ? [
                    `Lesson: ${lessonNumber ? `Lesson ${lessonNumber}` : 'Lesson'}${lessonTitle ? ` — ${lessonTitle}` : ''}`,
                  ]
                : []),
              ...rowSummaryLines,
              `Total attendance: ${total} (Male ${totalMale} · Female ${totalFemale})`,
              ...(supportsNewcomers ? [`Newcomers: ${newcomers}`] : []),
              ...(blessingService ? [`Blessings: ${blessingsTotal}`] : []),
              ...(form.child_dedications?.length
                ? [
                    `Child dedications: ${form.child_dedications.reduce((sum, row) => sum + row.children.length, 0)}`,
                  ]
                : []),
            ],
        path: `/attendance/weekly?branch=${form.branch}&date=${form.service_date}&kind=${form.full_sunday ? 'sunday' : cfg.kind}`,
      }).catch(() => 0)
    }
    return { data: { sheet_id: sheetId, session_id: sessionId, total } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Attendance storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
