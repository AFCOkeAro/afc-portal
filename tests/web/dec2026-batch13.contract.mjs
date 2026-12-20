/**
 * AFC-1476 Dec 2026 batch 13 contract:
 * - daily attendance reminder resolves branch contact email by branch phone
 *   (Nosa Uwoghiren / Oke Aro) and daily reminder audience includes acting
 *   youth officers and the phone-matched branch contact
 * - kiosk repeat scan of an outdoor session records the return/check-back-in
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('daily reminder email contact resolution', () => {
  const script = read('scripts/ops/afc-attendance-reminder.py')
  const notify = read('apps/web/server/utils/telegram-notify.ts')

  it('falls back to the active person matching the branch phone when no branch/pastor email exists', () => {
    assert.match(script, /contact_email/)
    assert.match(script, /left join lateral/)
    assert.match(script, /regexp_replace\(coalesce\(p2\.phone/)
    assert.match(script, /regexp_replace\(coalesce\(b\.phone/)
    assert.match(script, /row\.get\("pastor_email"\) or row\.get\("branch_email"\)/)
    assert.match(script, /or row\.get\("contact_email"\) or ""\)/)
    assert.match(script, /if not to:\s*\n\s*return False, "no email recipient"/)
    assert.match(script, /set sent_at = now\(\), sent_to = %s/)
  })

  it('branch submission audience resolves phone-matched branch contact and gates acting youth officers', () => {
    assert.match(notify, /function branchPhoneMatchKey/)
    assert.match(notify, /fields: 'id,name,zone,pastor,pastor_acting,phone'/)
    assert.match(notify, /filter: \{ status: \{ _in: \['active', 'acting'\] \} \}/)
    assert.match(notify, /!branch\.pastor && branchPhoneMatchKey\(branch\.phone\)/)
    assert.match(notify, /roleByPerson\.set\(id, 'Branch contact'\)/)
    assert.match(notify, /includeYouthOfficers\?: boolean/)
  })
})

describe('kiosk outdoor-session repeat scan checks back in', () => {
  const checkin = read('apps/web/server/api/events/[id]/check-in.post.ts')
  const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')

  it('records the return for kiosk repeat scans as well as staffed desk scans', () => {
    assert.match(checkin, /autoReturn: sessionRequiresCheckout/)
    assert.match(checkin, /const kioskMode = Boolean\(device\)/)
    assert.match(checkin, /source: kioskMode \? 'kiosk' : 'staff'/)
    assert.doesNotMatch(
      checkin,
      /!device &&[\s\S]{0,80}!== 'kiosk'[\s\S]{0,40}sessionRequiresCheckout/,
    )
  })

  it('kiosk carries the return response and shows the checked-back-in message', () => {
    assert.match(kiosk, /sessionReturned\?: boolean/)
    assert.match(kiosk, /returned\?: boolean/)
    assert.match(kiosk, /returnedAt\?: string \| null/)
    assert.match(kiosk, /sessionReturned: session\?\.returned === true/)
    assert.match(
      kiosk,
      /sessionAfterCheckout:\s*\n?\s*session\?\.afterCheckout === true && session\?\.returned !== true/,
    )
    assert.match(kiosk, /Welcome back — return recorded/)
    assert.match(kiosk, /You have checked back in from/)
  })
})
