/**
 * AFC-1476 batch 116: resource upload progress, errors, and presentation files.
 *
 * Event resource uploads previously showed an indeterminate button spinner and
 * swallowed the server reason (for example an unsupported PowerPoint file or
 * the 50 MB cap). The library now uses XHR upload progress with a visible
 * percentage/bytes bar, surfaces safe server errors, and the upload allowlist
 * accepts PowerPoint and other common office documents.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const LIBRARY = 'apps/web/components/ResourceLibrary.vue'
const UPLOAD = 'apps/web/server/api/events/[id]/resources/upload.post.ts'

describe('batch 116 — resource upload progress and presentation support', () => {
  it('uploads via XHR with real progress events and a visible progress bar', () => {
    const src = read(LIBRARY)
    assert.match(src, /new XMLHttpRequest\(\)/)
    assert.match(src, /xhr\.upload\.onprogress/)
    assert.match(src, /uploadProgress\.value = Math\.min\(99, Math\.round\(/)
    assert.match(src, /uploadStatusLabel/)
    assert.match(src, /Uploading \$\{uploadProgress\.value\}%/)
    assert.match(src, /role="progressbar"/)
    assert.match(src, /:aria-valuenow="uploadProgress"/)
    assert.match(src, /formatBytes\(uploadLoadedBytes\)/)
  })

  it('shows the real safe upload rejection instead of a generic failure', () => {
    const src = read(LIBRARY)
    assert.match(src, /function uploadResourceFile\(file: File\): Promise<string>/)
    assert.match(src, /xhr\.status === 413/)
    assert.match(src, /If xhr\.status >= 500|if \(xhr\.status >= 500\)/)
    assert.match(src, /payload\?\.data\?\.fields/)
    assert.match(src, /payload\?\.statusMessage/)
    assert.match(src, /That file is larger than 50 MB\./)
    assert.match(src, /That file is larger than 50 MB/)
    assert.match(src, /Upload interrupted/)
  })

  it('accepts PowerPoint and common office formats on the server', () => {
    const src = read(UPLOAD)
    assert.match(src, /application\/vnd\.ms-powerpoint/)
    assert.match(
      src,
      /application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation/,
    )
    assert.match(src, /application\/vnd\.oasis\.opendocument\.presentation/)
    assert.match(src, /text\/plain/)
    assert.match(src, /presentations, PDFs, images, video or zip only/)
    const lib = read(LIBRARY)
    assert.match(lib, /\.ppt,\.pptx/)
    assert.match(lib, /PowerPoint/)
  })

  it('lets resource managers attach the resource to an event session', () => {
    const src = read(LIBRARY)
    assert.match(src, /label="Session \(optional\)"/)
    assert.match(src, /Event-wide \(all sessions\)/)
    assert.match(src, /loadSessions\(\)/)
  })
})
