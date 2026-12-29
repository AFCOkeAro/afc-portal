import { attendanceSessionFormSchema, headcountTotal } from '@afc/shared'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  assertSpeakersForEvent,
  writeSessionSpeakers,
} from '../../utils/session-speakers'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  requireCan,
  resolveBranch,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'create')

  const parsed = attendanceSessionFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.session_date > new Date().toISOString().slice(0, 10)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Attendance cannot be recorded for a future date',
      data: { code: 'future_date' },
    })
  }
  if (form.start_time && form.end_time && form.end_time < form.start_time) {
    throwValidation({
      issues: [{ path: ['end_time'], message: 'End time must be after the start time' }],
    })
  }
  const branch = resolveBranch(scope, form.branch)

  // A linked session speaker must be booked on the same event.
  if (form.speaker) {
    if (!form.event) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose the programme before linking a speaker',
        data: { code: 'speaker_without_event' },
      })
    }
    const speaker = await findScopedItem<{ id: string; event: string }>(
      event,
      scope,
      'event_speakers',
      form.speaker,
      { fields: ['id', 'event'] },
    )
    if (String(speaker.event) !== String(form.event)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That speaker is booked for a different programme',
        data: { code: 'speaker_event_mismatch' },
      })
    }
  }
  // Multi-speaker (0130): validate the set, then mirror the first into the
  // legacy column so older readers keep working.
  const speakerIds = await assertSpeakersForEvent(
    event,
    scope,
    form.speakers ?? (form.speaker ? [form.speaker] : []),
    form.event ?? null,
  )
  const leadSpeaker = speakerIds[0] ?? form.speaker ?? null

  // AFC-566: the create hits the 0023 sessions register. A missing
  // table surfaces as DirectusAuthError — map it to the named store error,
  // never a bare 500. Deliberate 4xx (validation) passes through untouched.
  try {
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'attendance_sessions',
      {
        branch: branch ?? null,
        session_date: form.session_date,
        session_type: form.session_type,
        session_name: form.session_name,
        service: form.service ?? null,
        event: form.event ?? null,
        start_time: form.start_time ?? null,
        end_time: form.end_time ?? null,
        venue: form.venue ?? null,
        speaker: leadSpeaker,
        join_url: form.join_url ?? null,
        public_visible: form.public_visible,
        requires_checkout: form.requires_checkout,
        summary: form.summary ?? null,
        headcount_men: form.headcount_men,
        headcount_women: form.headcount_women,
        headcount_children: form.headcount_children,
        headcount_total: headcountTotal(form),
        recorded_by: scope.session.user.id,
        recorded_at: new Date().toISOString(),
      },
    )
    if (speakerIds.length > 0) {
      await writeSessionSpeakers(
        event,
        await directusAdminToken(event),
        String(created.id),
        speakerIds,
      )
    }
    return { data: { ...created, id: String(created.id), speakers: speakerIds } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_store', '0023')
  }
})
