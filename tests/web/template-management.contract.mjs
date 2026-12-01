/**
 * AFC-1327 contract — template management UI.
 *
 * The page lists every registry row, creates/edits body, subject, variables,
 * approval state and provider id, and renders a live channel-specific preview.
 * The admin API is area-gated and refuses "approved" WhatsApp rows without a
 * provider id.
 *
 * Run: node --test tests/web/template-management.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

const PAGE = 'apps/web/pages/communications/templates.vue'
const GET = 'apps/web/server/api/admin/message-templates/index.get.ts'
const POST = 'apps/web/server/api/admin/message-templates/index.post.ts'
const PATCH = 'apps/web/server/api/admin/message-templates/[id].patch.ts'
const HELPER = 'apps/web/server/utils/message-template-admin.ts'
const NAV = 'apps/web/utils/navigation.ts'

describe('template management page', () => {
  const page = read(PAGE)

  it('lists and filters email, WhatsApp and SMS templates', () => {
    assert.match(page, /\/api\/admin\/message-templates/)
    assert.match(page, /channelFilter/)
    assert.match(page, /value: 'email'/)
    assert.match(page, /value: 'whatsapp'/)
    assert.match(page, /value: 'sms'/)
  })

  it('creates and edits templates through the admin API', () => {
    assert.match(page, /api\.post\('\/api\/admin\/message-templates'/)
    assert.match(page, /api\.patch\(`\/api\/admin\/message-templates\//)
    assert.match(page, /form\.subject/)
    assert.match(page, /form\.body/)
    assert.match(page, /form\.variablesText/)
    assert.match(page, /form\.provider_template_id/)
    assert.match(page, /form\.mjml/)
    assert.match(page, /message-templates\/preview/)
    assert.match(page, /iframe/)
  })

  it('renders a live preview with sample variable substitution', () => {
    assert.match(page, /previewText/)
    assert.match(page, /previewSubject/)
    assert.match(page, /sample\[token\]/)
    assert.match(page, /WhatsApp/)
    assert.match(page, /Subject/)
  })
})

describe('template admin API', () => {
  it('is area-gated and reads every row including inactive ones', () => {
    for (const file of [GET, POST, PATCH]) {
      assert.match(read(file), /requireArea\(event\)/)
      assert.match(read(file), /directusAdminToken\(event\)/)
    }
    assert.match(read(GET), /fields:[\s\S]*subject/)
    assert.match(read(GET), /limit: -1/)
  })

  it('keeps key and channel immutable on edit', () => {
    const patch = read(PATCH)
    assert.match(patch, /cannot be changed/)
    assert.match(patch, /input\.key !== existing\.key/)
    assert.match(patch, /input\.channel !== existing\.channel/)
  })

  it('refuses an approved WhatsApp row without a provider id', () => {
    const helper = read(HELPER)
    assert.match(helper, /assertApprovedProvider/)
    assert.match(helper, /channel === 'whatsapp'/)
    assert.match(helper, /provider_template_id/)
  })

  it('is linked in the communications sidebar', () => {
    const nav = read(NAV)
    assert.match(nav, /to: '\/communications\/templates'/)
    assert.match(nav, /i-lucide-layout-template/)
  })
})
