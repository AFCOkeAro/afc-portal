/**
 * Speaker registration notification contract.
 *
 * A private speaker sign-up must notify the programme team / branch
 * leadership after the registration rows are written, best-effort so a
 * notification failure never rolls back a registration. Branch programmes
 * reuse notifyBranchSubmission (Telegram + email fallback); area-wide
 * programmes notify event collaborators with the speakers area, falling
 * back to area-wide Telegram profiles.
 *
 * Run: node --test tests/web/speaker-registration-notify.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

const ROUTE = 'apps/web/server/api/public/speaker-registration.post.ts'
const NOTIFY = 'apps/web/server/utils/telegram-notify.ts'

describe('speaker registration notification', () => {
  it('the public route notifies after the speaker booking is written', () => {
    const src = read(ROUTE)
    assert.match(
      src,
      /import \{ notifySpeakerRegistration \} from \x27\.\.\/\.\.\/utils\/telegram-notify\x27/,
    )
    const createIdx = src.indexOf(
      'await directusFetch(event, \x27/items/event_speakers\x27',
    )
    const notifyIdx = src.indexOf('await notifySpeakerRegistration(event')
    assert.ok(createIdx > -1, 'speaker booking write exists')
    assert.ok(notifyIdx > createIdx, 'notification runs after the booking write')
    assert.match(src, /\.catch\(\(\) => 0\)/, 'notification is best-effort')
  })

  it('repeat submissions do not notify again', () => {
    const src = read(ROUTE)
    const repeatIdx = src.indexOf('already_registered: true')
    const notifyIdx = src.indexOf('await notifySpeakerRegistration(event')
    assert.ok(
      repeatIdx > -1 && repeatIdx < notifyIdx,
      'repeat path returns before notify',
    )
  })

  it('branch programmes use the branch submission audience and email fallback', () => {
    const src = read(NOTIFY)
    assert.match(src, /export async function notifySpeakerRegistration/)
    assert.match(src, /if \(input\.branchId\) \{[\s\S]*?notifyBranchSubmission/)
    assert.match(src, /title: \x27New speaker registration\x27/)
    assert.match(src, /path = `\/events\/\$\{input\.eventId\}\?tab=speakers`/)
  })

  it('area-wide programmes notify speakers collaborators or area-wide profiles', () => {
    const src = read(NOTIFY)
    assert.match(src, /\/items\/event_collaborators/)
    assert.match(src, /includes\(\x27speakers\x27\)/)
    assert.match(
      src,
      /recipient\.source === \x27profile\x27 && recipient\.branchIds === null/,
    )
    assert.match(src, /notifyTelegramPeople/)
  })
})
