import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('non-registrant campaign: gap audience', () => {
  const src = codeOf('apps/web/server/api/events/[id]/non-registrants/index.get.ts')

  it('is gated on events read + people read and scoped to the event', () => {
    assert.match(src, /requireCan\(scope, 'events', 'read'\)/)
    assert.match(src, /requireCan\(scope, 'people', 'read'\)/)
    assert.match(src, /scope: eventScopeFilter\(scope\)/)
  })

  it('excludes anyone already registered for the event', () => {
    assert.match(src, /event_registrations/)
    assert.match(src, /_nin/)
    assert.match(src, /alreadyRegistered|registered\.has/)
  })

  it('reports per-channel reach with a capped preview', () => {
    assert.match(src, /with_email/)
    assert.match(src, /with_phone/)
    assert.match(src, /PREVIEW_LIMIT/)
  })
})

describe('non-registrant campaign: invite send', () => {
  const src = codeOf('apps/web/server/api/events/[id]/non-registrants/message.post.ts')

  it('takes person ids (not registration ids) and re-scopes every one', () => {
    assert.match(src, /person_ids/)
    assert.doesNotMatch(src, /registration_ids/)
    assert.match(src, /scopeFilter\(scope\)/)
  })

  it('skips anyone who registered since the audience was loaded', () => {
    assert.match(src, /alreadyRegistered/)
    assert.match(src, /Registered for this event since the audience was loaded/)
  })

  it('keeps the same batch caps and the approved-template gate', () => {
    assert.match(src, /EMAIL_CAP/)
    assert.match(src, /WHATSAPP_CAP/)
    assert.match(src, /template_not_approved/)
  })

  it('sends without a ticket (no QR, no pass) and logs the invite against the event', () => {
    assert.match(src, /ticket_code: null/)
    assert.match(src, /whatsappComponentsForTemplate\(template, values, null\)/)
    assert.match(src, /messageRef: `invite:\$\{templateKey\}`/)
    assert.match(src, /event: eventRow\.id/)
  })

  it('names the send key as an invite so history distinguishes campaigns', () => {
    assert.match(src, /sendKey: `invite:/)
  })
})

describe('non-registrant campaign: invite-the-gap modal', () => {
  const src = codeOf('apps/web/components/EventInviteGapsModal.vue')
  const page = codeOf('apps/web/pages/events/[id].vue')

  it('loads the gap audience and the template registry per channel', () => {
    assert.match(src, /\/api\/events\/\$\{props\.eventId\}\/non-registrants/)
    assert.match(src, /communication-templates/)
  })

  it('only sends reachable contacts behind an explicit confirmation', () => {
    assert.match(src, /reachable/)
    assert.match(src, /have no registration for this event/)
    assert.match(src, /person_ids: reachable\.value\.map/)
  })

  it('the registrations header offers the gap invite next to Message', () => {
    assert.match(page, /Invite not registered/)
    assert.match(page, /showInviteGaps = true/)
    assert.match(page, /EventInviteGapsModal/)
  })
})
