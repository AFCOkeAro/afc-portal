/**
 * AFC-1476 batch 117: assign/change a session on existing event resources.
 *
 * The Share resource form already had a session picker, but existing rows
 * only showed a read-only badge (and the PATCH routes only accepted session
 * while pending). Resource managers can now change the session on any
 * existing resource from the library rows/queue, with same-event validation.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const LIBRARY = 'apps/web/components/ResourceLibrary.vue'
const PATCH = 'apps/web/server/api/events/resources/[id].patch.ts'
const ORG_PATCH =
  'apps/web/server/api/organiser/events/[id]/resources/[resourceId].patch.ts'

describe('batch 117 — change session on existing resources', () => {
  it('allows session-only PATCH on existing resources with same-event validation', () => {
    const src = read(PATCH)
    const sessionIdx = src.indexOf('if (body.session !== undefined)')
    const pendingIdx = src.indexOf("if (current !== 'pending')")
    assert.ok(
      sessionIdx > -1 && pendingIdx > sessionIdx,
      'session edit runs before pending-only guard',
    )
    assert.match(src, /resourcePatchSchema\.safeParse\(\{ session: body\.session \}\)/)
    assert.match(src, /'attendance_sessions'/)
    assert.match(src, /String\(sessionRow\.event\) !== String\(existing\.event\)/)
    assert.match(src, /session_id: nextSession/)
  })

  it('organiser resource PATCH also accepts a validated session change', () => {
    const src = read(ORG_PATCH)
    assert.match(src, /if \(body\.session !== undefined\)/)
    assert.match(src, /resourcePatchSchema\.safeParse\(\{ session: body\.session \}\)/)
    assert.match(src, /\/items\/attendance_sessions\//)
    assert.match(src, /patch\.session_id = nextSession/)
  })

  it('renders an editable session dropdown on existing resource rows and the queue', () => {
    const src = read(LIBRARY)
    assert.match(src, /const sessionSelectItems = computed/)
    assert.match(
      src,
      /async function updateSession\(item: LibraryItem, sessionId: string\)/,
    )
    assert.match(src, /session: sessionId === '' \? null : sessionId/)
    assert.match(src, /:model-value="item\.session_id \?\? ''"/)
    assert.match(
      src,
      /@update:model-value="[\s\S]{0,120}updateSession\(item, String\(value\)\)/,
    )
    const selects = src.match(/:model-value="item\.session_id \?\? ''"/g) ?? []
    assert.ok(selects.length >= 2, 'session selector appears in approved list and queue')
    assert.match(src, /:items="sessionSelectItems"/)
  })
})
