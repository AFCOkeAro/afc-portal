import { directusFetch } from './directus'

/**
 * Member-supplied profile review tag (flag + work queue).
 *
 * A completed membership form is a claimed profile: the submitted values
 * overwrite the stored row. Every overwrite is tagged so the office verifies
 * it against a physical record. Two halves, both best-effort — neither ever
 * blocks the member's own save:
 *
 * - the `profile_review_pending` flag on the person (filterable on the
 *   people list, banner on the person page, cleared by staff after review);
 * - one open verification task per person (`related_type: 'person'`),
 *   assigned to the branch leader when known else to the member, so the
 *   branch queue shows the work even if nobody opens the person record.
 *
 * A repeat submit while a task is still open re-flags the row but files no
 * second task. A member without a branch gets the flag only (tasks require
 * a branch).
 */

export type ProfileReviewSource = 'membership_intake' | 'member_self_service'

interface FlagOptions {
  personId: string
  displayName: string
  branchId: string | null
  changedFields: string[]
  source: ProfileReviewSource
  /** Before/after values for the changed fields, captured pre-write. */
  snapshot?: Record<string, { from: unknown; to: unknown }>
}

const OPEN_TASK_STATUSES = ['todo', 'in_progress', 'blocked'] as const

export async function flagProfileForReview(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  options: FlagOptions,
): Promise<{ flagged: boolean; taskId: string | null }> {
  const now = new Date().toISOString()
  try {
    await directusFetch(event, `/items/people/${options.personId}`, {
      method: 'PATCH',
      accessToken: serverToken,
      body: { profile_review_pending: true, profile_review_at: now },
    })
  } catch {
    return { flagged: false, taskId: null }
  }

  try {
    const open = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/tasks',
      {
        accessToken: serverToken,
        query: {
          filter: {
            related_type: { _eq: 'person' },
            related_id: { _eq: options.personId },
            status: { _in: [...OPEN_TASK_STATUSES] },
          },
          fields: 'id',
          limit: 1,
        },
      },
    ).catch(() => null)
    if (open?.data?.[0]) {
      // A repeat submit refreshes the compare view on the still-open task
      // rather than filing a second one; a missing snapshot stays missing.
      const taskId = String(open.data[0].id)
      if (options.snapshot && Object.keys(options.snapshot).length > 0) {
        await directusFetch(event, `/items/tasks/${taskId}`, {
          method: 'PATCH',
          accessToken: serverToken,
          body: { review_snapshot: options.snapshot },
        }).catch(() => null)
      }
      return { flagged: true, taskId }
    }

    if (!options.branchId) return { flagged: true, taskId: null }

    let assignee: string | null = null
    try {
      const branch = await directusFetch<{ data: { leader: string | null } | null }>(
        event,
        `/items/branches/${options.branchId}`,
        { accessToken: serverToken, query: { fields: 'id,leader' } },
      )
      const leader = branch?.data?.leader
      assignee = typeof leader === 'string' && leader !== '' ? leader : null
    } catch {
      assignee = null
    }

    const origin =
      options.source === 'membership_intake'
        ? 'public membership form'
        : 'member self-service'
    const changes =
      options.changedFields.length > 0 ? options.changedFields.join(', ') : 'new record'
    const created = await directusFetch<{ data: { id: string } }>(event, '/items/tasks', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        title: `Verify member profile: ${options.displayName}`,
        description:
          `Member-supplied details from the ${origin} overwrote this record. ` +
          `Changed: ${changes}. Confirm against a physical record, ` +
          `then clear the review flag on the person.`,
        assignee_user: null,
        assignee_person: assignee ?? options.personId,
        branch: options.branchId,
        zone: null,
        due_date: null,
        status: 'todo',
        priority: 'normal',
        related_type: 'person',
        related_id: options.personId,
        // The compare view reads this; decline restores the `from` side.
        // Absent on new records (nothing to compare) — never a failure.
        ...(options.snapshot && Object.keys(options.snapshot).length > 0
          ? { review_snapshot: options.snapshot }
          : {}),
        // No created_at/updated_at: the table defaults them, and the app
        // grant intentionally excludes those columns (least privilege).
        created_by: null,
      },
    }).catch(() => null)
    return {
      flagged: true,
      taskId: created?.data?.id ? String(created.data.id) : null,
    }
  } catch {
    return { flagged: true, taskId: null }
  }
}
