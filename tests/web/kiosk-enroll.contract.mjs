import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('kiosk one-tap enroll: name comes after pairing', () => {
  const src = codeOf('apps/web/server/api/events/[id]/devices.post.ts')

  it('the label is optional server-side', () => {
    assert.match(src, /label: z\.string\(\)\.trim\(\)\.max\(120\)\.default\(''\)/)
    assert.doesNotMatch(src, /Give the device a label/)
  })

  it('a nameless enroll gets a numbered per-event placeholder', () => {
    assert.match(src, /Unnamed kiosk \$\{n \+ 1\}/)
    assert.match(src, /aggregate: \{ count: '\*' \}/)
    assert.match(src, /filter: \{ event: \{ _eq: id \} \}/)
  })

  it('a count-store failure still yields a usable label, never a 500', () => {
    assert.match(src, /Unnamed kiosk \$\{Date\.now\(\)/)
  })
})

describe('kiosk enroll form: one tap, advanced tucked away', () => {
  const src = codeOf('apps/web/pages/events/[id].vue')

  it('the name field is optional and says naming happens after pairing', () => {
    assert.match(src, /Name \(optional\)/)
    assert.match(src, /name it after pairing/)
    assert.doesNotMatch(src, /label="Label"\n\s+required/)
  })

  it('kind and scope hide behind an advanced disclosure with kiosk/event defaults', () => {
    assert.match(src, /showDeviceAdvanced/)
    assert.match(src, /Advanced: device type and reach/)
    assert.match(src, /deviceForm\.kind = 'kiosk'/)
    assert.match(src, /deviceForm\.scope = 'event'/)
  })

  it('the submit button promises the code, not a form completion', () => {
    assert.match(src, /Enroll & show code/)
  })

  it('paired-but-unnamed devices get a banner pointing at Rename', () => {
    assert.match(src, /unnamedActiveDevices/)
    assert.match(src, /still need.*a name/)
  })
})
