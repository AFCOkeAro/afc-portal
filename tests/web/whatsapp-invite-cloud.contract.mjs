/**
 * AFC-1331 WhatsApp invite Cloud/personal switch contract.
 *
 * Pins the two paths on the public confirmation page:
 *  - personal: the inviter's own wa.me deep link (works without a template);
 *  - cloud: an approved `afc_event_invite` template sent by the church,
 *    gated by message_templates (approved + provider id + active), with the
 *    inviter name read from the ticket registration and a friend-permission
 *    checkbox in the UI.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const theme = 'services/wp/theme/afc-pathway-child'

describe('event invite template row', () => {
  it('seeds event_invite_wa as pending until Meta approves it', () => {
    const sql = read(
      'services/directus/schema/migrations/20261202_0081_whatsapp_event_invite_template.sql',
    )
    assert.match(sql, /event_invite_wa/)
    assert.match(sql, /event_invitation/)
    assert.match(sql, /pending_provider/)
    assert.match(sql, /invitee_name.*inviter_name.*event_name.*event_date.*event_location/s)
  })

  it('has a rollback that leaves an approved row alone', () => {
    const sql = read(
      'services/directus/schema/migrations/rollback/20261202_0081_whatsapp_event_invite_template.down.sql',
    )
    assert.match(sql, /approval_status = 'approved'/)
    assert.match(sql, /DELETE FROM message_templates WHERE key = 'event_invite_wa'/)
  })
})

describe('public cloud invite route', () => {
  it('uses the approved provider template and the registration inviter name', () => {
    const route = read('apps/web/server/api/tickets/whatsapp-invite.post.ts')
    assert.match(route, /event_invite_wa/)
    assert.match(route, /sendTicketWhatsappTemplate/)
    assert.match(route, /template_not_approved/)
    assert.match(route, /normalizePhoneE164/)
    assert.match(route, /applyPublicCors/)
    assert.match(route, /registrant_first_name/)
    assert.match(route, /registrant_last_name/)
    assert.match(route, /eventRow\.title/)
    assert.match(route, /components: \[/)
    assert.match(route, /type: 'body'/)
  })

  it('has a CORS preflight route for the JSON POST', () => {
    const route = read('apps/web/server/api/tickets/whatsapp-invite.options.ts')
    assert.match(route, /applyPublicCors/)
    assert.match(route, /setResponseStatus\(event, 204\)/)
  })

  it('reports Cloud availability from the template row', () => {
    const route = read('apps/web/server/api/tickets/context.get.ts')
    assert.match(route, /whatsapp_invite_available/)
    assert.match(route, /event_invite_wa/)
    assert.match(route, /approval_status/)
    assert.match(route, /provider_template_id/)
  })
})

describe('confirmation page switch', () => {
  it('offers personal and church WhatsApp plus a permission checkbox', () => {
    const pattern = read(`${theme}/patterns/modern-confirmation.php`)
    assert.match(pattern, /name="afc-invite-api"/)
    assert.match(pattern, /value="personal"/)
    assert.match(pattern, /value="cloud"/)
    assert.match(pattern, /id="afc-invite-consent"/)
    assert.match(pattern, /afc-invite-cloud-hint/)
    assert.match(pattern, /I have my friend’s permission|I have my friend's permission/)
  })

  it('sends Cloud invites only through the new route and handles pending approval', () => {
    const js = read(`${theme}/assets/confirmation.js`)
    assert.match(js, /inviteApiMode/)
    assert.match(js, /inviteWhatsappCloud/)
    assert.match(js, /api\/tickets\/whatsapp-invite/)
    assert.match(js, /template_not_approved/)
    assert.match(js, /whatsapp_invite_available/)
  })
})

describe('files are present', () => {
  it('ships every new/updated file', () => {
    for (const rel of [
      'apps/web/server/api/tickets/whatsapp-invite.post.ts',
      'apps/web/server/api/tickets/whatsapp-invite.options.ts',
      'services/directus/schema/migrations/20261202_0081_whatsapp_event_invite_template.sql',
      'services/directus/schema/migrations/rollback/20261202_0081_whatsapp_event_invite_template.down.sql',
    ]) {
      assert.ok(existsSync(path.join(root, rel)), `missing ${rel}`)
    }
  })
})
