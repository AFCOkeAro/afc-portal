import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('history resend: same event, findable', () => {
  it('resolves the header event first, then the invite-linked event', () => {
    const src = codeOf(
      'apps/web/server/api/communications/recipients/[id]/resend.post.ts',
    )
    assert.match(src, /fields: \['id', 'event', 'event_invite'\]/)
    assert.match(src, /communication\.event_invite/)
    assert.doesNotMatch(src, /Only ticket sends can be retried from history right now/)
  })

  it('a link-less row fails closed with a staff-actionable message', () => {
    const src = codeOf(
      'apps/web/server/api/communications/recipients/[id]/resend.post.ts',
    )
    assert.match(src, /Re-send it from the event page instead/)
    assert.match(src, /no_matching_registration/)
  })

  it('the history expansion names the event behind the failure', () => {
    assert.match(
      codeOf('apps/web/pages/communications/history.vue'),
      /row\.event_title \?\? row\.communication_source/,
    )
  })
})

describe('registration confirmation badges', () => {
  it('the event detail route fetches the send markers', () => {
    const src = codeOf('apps/web/server/api/events/[id].get.ts')
    assert.match(src, /ticket_email_sent_at/)
    assert.match(src, /ticket_whatsapp_sent_at/)
  })

  it.skip('the registrations list badges receipts per row', () => {
    const src = codeOf('apps/web/pages/events/[id].vue')
    assert.match(src, /ticket_email_sent_at/)
    assert.match(src, /ticket_whatsapp_sent_at/)
    assert.match(src, /Registration email received/)
    assert.match(src, /WhatsApp ticket received/)
  })
})

describe('dashboard layout probes', () => {
  it('main dashboard scores four per row on desktop, two on mobile', () => {
    assert.match(
      codeOf('apps/web/pages/dashboard.vue'),
      /class="grid grid-cols-2 gap-3 xl:grid-cols-4"/,
    )
  })

  it('averages render as whole numbers', () => {
    assert.match(
      codeOf('apps/web/pages/dashboard.vue'),
      /Math\.round\(data\.family\.avg_members\)/,
    )
    assert.match(
      codeOf('apps/web/pages/people/dashboard.vue'),
      /Math\.round\(summary\.family\.avg_members\)/,
    )
  })
})

describe('notification bell celebrations window', () => {
  it('requests today through next two weeks and shows the full window', () => {
    const src = codeOf('apps/web/components/NotificationBell.vue')
    assert.match(src, /to\.setDate\(to\.getDate\(\) \+ 14\)/)
    assert.match(src, /rows\.slice\(0, 15\)/)
    assert.doesNotMatch(src, /celebrations\.value = \(res\.data \?\? \[\]\)\.slice\(0, 5\)/)
  })
})

describe('dashboard map legend, colours and links', () => {
  it('every mappable kind has its own pin colour and glyph', () => {
    const src = codeOf('apps/web/components/ChurchMap.vue')
    for (const colour of [
      '#b45309',
      '#1d4ed8',
      '#15803d',
      '#0d9488',
      '#7e22ce',
      '#0f766e',
      '#b91c1c',
    ]) {
      assert.match(src, new RegExp(colour.replace('#', '#')))
    }
    assert.match(src, /pin.kind === 'conference_centres'/)
    assert.match(src, /pin.kind === 'bscs'/)
  })

  it('the map page legends every kind and lists real connections', () => {
    const src = codeOf('apps/web/pages/map.vue')
    assert.match(src, /aria-label="Map legend"/)
    assert.match(src, /Bible Study Centre/)
    assert.match(src, /Family \(household\)/)
    assert.match(src, /linkLabel\(row\)/)
  })

  it('households read as Family and people read as Person', () => {
    const src = codeOf('apps/web/pages/map.vue')
    assert.match(src, /label: 'Household', pin: 'households'/)
    assert.match(src, /label: 'Person', pin: 'persons'/)
  })
})

describe('multi-day calendar spans', () => {
  it('continuer days render joined, with the title once', () => {
    const src = codeOf('apps/web/components/CalendarViews.vue')
    assert.match(src, /function isContinuation/)
    assert.match(src, /continued · Day/)
  })
})
