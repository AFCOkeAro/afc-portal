/**
 * AFC-1476 batch 117: resource uploads use the server Directus token.
 *
 * The upload route previously posted /files with the session user's
 * short-lived Directus token. Once that token expired mid-session, Directus
 * answered 401, the route converted it to 503, and the UI showed "The upload
 * failed on the server" even though portal authorization had already passed.
 * File writes now use directusFetch's server-to-server token, consistent with
 * other server writes, after the same portal permission gate.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const UPLOAD = 'apps/web/server/api/events/[id]/resources/upload.post.ts'

describe('batch 117 — resource upload auth survives user token expiry', () => {
  it('writes the uploaded file through directusFetch server auth', () => {
    const src = read(UPLOAD)
    assert.match(
      src,
      /import \{ directusFetch \} from '\.\.\/\.\.\/\.\.\/\.\.\/utils\/directus'/,
    )
    assert.match(src, /directusFetch<\{ data: \{ id: string \} \}>\(event, '\/files'/)
    assert.match(src, /method: 'POST',\s*body: form/)
    assert.doesNotMatch(src, /Authorization: `Bearer \$\{scope\.token\}`/)
    assert.doesNotMatch(src, /\$fetch as any/)
  })

  it('keeps the portal permission gate before the file write', () => {
    const src = read(UPLOAD)
    const gate = src.indexOf('collaboratorHasArea')
    const write = src.indexOf("directusFetch<{ data: { id: string } }>(event, '/files'")
    assert.ok(gate > -1 && write > gate)
    assert.match(
      src,
      /if \(!can\(scope, 'events', 'update'\) && !can\(scope, 'event_resources', 'create'\)\)/,
    )
    assert.match(src, /resource file store/)
  })
})
