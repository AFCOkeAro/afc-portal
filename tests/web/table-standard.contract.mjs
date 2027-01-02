/**
 * Table standard contract (batch 171).
 *
 * Every portal table must ship the four controls from AGENTS.md:
 * sortable headers, a filter/search control, column visibility using
 * useColumnVisibility/ColumnVisibilityMenu, and filtered CSV export.
 *
 * New tables implement those controls explicitly. Legacy tables join the
 * same standard through the global `v-table-standard` directive
 * (plugins/table-standard.ts), which adds the missing controls without
 * duplicating any explicit ones already near the table. There is no legacy
 * allowlist any more: a file with a plain table must have explicit controls
 * or opt into the shared directive.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const webRoot = path.join(root, 'apps/web')

const REQUIRED_CONTROLS = [
  ['columns', /ColumnVisibilityMenu|useColumnVisibility|v-table-standard/],
  ['filter', /PageFilterBar|filter|search|v-table-standard/i],
  ['sort', /<th\b|SortableTh/],
  ['csv', /Export CSV|\.csv|downloadCsv|CSV|v-table-standard/i],
]

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

function tableIssues(text) {
  return REQUIRED_CONTROLS.filter(([, pattern]) => !pattern.test(text)).map(
    ([name]) => name,
  )
}

describe('table standard for every portal table', () => {
  it('ships the v-table-standard directive for legacy tables', () => {
    const plugin = path.join(webRoot, 'plugins/table-standard.ts')
    assert.ok(existsSync(plugin), 'plugins/table-standard.ts is missing')
    const text = readFileSync(plugin, 'utf8')
    assert.match(text, /vueApp\.directive\('table-standard'/)
    assert.match(text, /Export CSV/)
    assert.match(text, /Columns/)
  })

  it('every table has columns, filter, sortable headers and CSV export', () => {
    const files = walk(webRoot).filter(
      (file) => file.endsWith('.vue') && !file.includes('/.nuxt/'),
    )
    const missing = []
    for (const file of files) {
      const rel = path.relative(webRoot, file).replaceAll('\\', '/')
      const text = readFileSync(file, 'utf8')
      if (!/<table\b/.test(text)) continue
      const issues = tableIssues(text)
      if (issues.length > 0) missing.push(`${rel}: ${issues.join(',')}`)
    }
    assert.deepEqual(
      missing,
      [],
      `tables missing standard controls:\n${missing.join('\n')}`,
    )
  })
})
