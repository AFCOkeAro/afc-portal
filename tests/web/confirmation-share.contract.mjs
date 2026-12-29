/**
 * AFC-1330 confirmation-page contract.
 *
 * The public confirmation page is the one page that carries the ticket code,
 * friend invitations, calendar links and the client-side flyer. This pins the
 * pieces that are easy to lose in a later theme edit:
 *  - the template points at the modern confirmation pattern;
 *  - the pattern still has the ticket, invite, calendar and flyer sections;
 *  - WhatsApp invites use the inviter's own wa.me deep link and email invites
 *    go through the portal SMTP route, signed from the registration name;
 *  - the context/email routes expose only safe ticket facts;
 *  - the flyer shares to the named networks without uploading the photo.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const theme = 'services/wp/theme/afc-pathway-child'

describe('modern confirmation page', () => {
  it('points the template at the modern confirmation pattern', () => {
    assert.match(
      read(`${theme}/templates/page-register-confirmation.html`),
      /modern-confirmation/,
    )
    assert.ok(existsSync(path.join(root, theme, 'patterns/modern-confirmation.php')))
  })

  it('keeps the ticket, invite, calendar and flyer sections', () => {
    const pattern = read(`${theme}/patterns/modern-confirmation.php`)
    for (const marker of [
      'afc-confirm-qr',
      'afc-calendar-link',
      'afc-google-calendar',
      'afc-invite-row-template',
      'afc-flyer-canvas',
      'afc-flyer-photo',
      'afc-flyer-name',
      'afc-flyer-share',
      'data-share="whatsapp"',
      'data-share="instagram"',
      'data-share="facebook"',
      'data-share="tiktok"',
    ]) {
      assert.match(pattern, new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    }
    assert.equal((pattern.match(/afc_phone_countries\(\)/g) ?? []).length, 1)
  })

  it('uses the inviter name as the signature and the ticket code as the key', () => {
    const js = read(`${theme}/assets/confirmation.js`)
    assert.match(js, /inviterName/)
    assert.match(js, /— ' \+/)
    assert.match(js, /api\/tickets\/email-invite/)
    assert.match(js, /api\/tickets\/context/)
    assert.match(js, /api\/tickets\/ics/)
    assert.match(js, /api\/tickets\/qr/)
    assert.match(js, /wa\.me/)
  })

  it('never prints the role placeholder on the flyer when the field is hidden or empty', () => {
    const js = read(`${theme}/assets/confirmation.js`)
    // showRoleField === false (portal) must contribute no canvas text: the
    // placeholder is a hint, never content.
    assert.match(js, /var roleFieldHidden = flyerText\.showRoleField === false/)
    assert.match(js, /!roleFieldHidden &&/)
    assert.match(js, /if \(role !== ''\) \{/)
  })

  it('shares the flyer to the named networks and keeps the photo local', () => {
    const js = read(`${theme}/assets/confirmation.js`)
    for (const network of [
      'whatsapp',
      'instagram',
      'facebook',
      'tiktok',
      'x',
      'linkedin',
      'telegram',
    ]) {
      assert.match(js, new RegExp(`'${network}'`))
    }
    assert.match(js, /navigator\.share/)
    assert.match(js, /canvas\.toBlob/)
    assert.doesNotMatch(js, /fetch\([^)]*photo/)
    assert.match(
      read(`${theme}/patterns/modern-confirmation.php`),
      /photo stays in your browser|never uploaded|stays in your browser/i,
    )
  })

  it('loads the confirmation assets only on the confirmation page', () => {
    const functions = read(`${theme}/functions.php`)
    assert.match(functions, /is_page\(\s*array\(\s*'ystc26',\s*'confirmation'\s*\)\s*\)/)
    assert.match(functions, /afc-confirmation\.css/)
    assert.match(functions, /confirmation\.js/)
  })
})

describe('public confirmation API', () => {
  it('returns only safe registration and event facts', () => {
    const route = read('apps/web/server/api/tickets/context.get.ts')
    assert.match(route, /ticket_code/)
    assert.match(route, /registrant_first_name/)
    assert.match(route, /start_at/)
    assert.match(route, /location/)
    assert.doesNotMatch(route, /registrant_email|registrant_phone|guardian_phone/)
  })

  it('sends a signed email from the registration name, never the request body', () => {
    const route = read('apps/web/server/api/tickets/email-invite.post.ts')
    assert.match(route, /inviterName/)
    assert.match(route, /registrant_first_name/)
    assert.match(route, /registrant_last_name/)
    assert.match(route, /Signed/)
    assert.match(route, /NUXT_SMTP_HOST/)
    assert.match(route, /ticket-email-invite/)
    assert.doesNotMatch(route, /inviter_name.*body|body.*inviter_name/)
  })

  it('allows the WordPress confirmation origin to call the public routes', () => {
    const cors = read('apps/web/server/utils/public-cors.ts')
    assert.match(cors, /https:\/\/afcokearo\.org/)
    assert.match(cors, /https:\/\/staging\.afcokearo\.org/)
    assert.match(cors, /Access-Control-Allow-Origin/)
    assert.match(
      read('apps/web/server/api/tickets/context.get.ts'),
      /applyPublicCors\(event\)/,
    )
    assert.match(
      read('apps/web/server/api/tickets/email-invite.post.ts'),
      /applyPublicCors\(event\)/,
    )
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/tickets/email-invite.options.ts')),
    )
  })

  it('serves the existing calendar and QR endpoints from the confirmation page', () => {
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/tickets/ics/[code].get.ts')),
    )
    assert.ok(existsSync(path.join(root, 'apps/web/server/api/tickets/qr/[code].get.ts')))
  })
})
