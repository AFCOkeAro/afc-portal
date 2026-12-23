/**
 * Import date-sequence contract.
 *
 * Every CSV/XLSX import date cell must follow the same required sequence:
 * exact YYYY-MM-DD and a real calendar date. This covers both the People
 * workbook (date validation + column date format + prompt) and every CSV
 * register validation, rejecting locale-style or impossible dates.
 *
 * Run: node --experimental-strip-types --test tests/web/import-date-validation.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { PEOPLE_IMPORT_COLUMNS, PEOPLE_IMPORT_HEADER, strictDateError } =
  await import('../../apps/web/server/utils/people-import.ts')
const { buildPeopleTemplateWorkbook } =
  await import('../../apps/web/server/utils/people-template.ts')
const { unzip } = await import('../../apps/web/server/utils/xlsx.ts')
const { IMPORT_TEMPLATES, parseCsv, validateImportRows } =
  await import('../../apps/web/server/utils/prior-year-import.ts')

function columnLetter(index) {
  let value = index
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

function headerCells(sheetXml) {
  const row = /<row r="1">([\s\S]*?)<\/row>/.exec(sheetXml)?.[1] ?? ''
  return [
    ...row.matchAll(
      /<c[^>]*r="([A-Z]+)1"[^>]*>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/c>/g,
    ),
  ].map((match) => ({ letter: match[1], value: match[2] ?? '' }))
}

function parseValidations(sheetXml) {
  return [
    ...sheetXml.matchAll(/<dataValidation\b([^>]*)>([\s\S]*?)<\/dataValidation>/g),
  ].map((match) => {
    const attrs = Object.fromEntries(
      [...match[1].matchAll(/([A-Za-z]+)="([^"]*)"/g)].map((attr) => [
        attr[1],
        attr[2] ?? '',
      ]),
    )
    const body = match[2] ?? ''
    return {
      attrs,
      formula1: /<formula1>([\s\S]*?)<\/formula1>/.exec(body)?.[1] ?? '',
      formula2: /<formula2>([\s\S]*?)<\/formula2>/.exec(body)?.[1] ?? '',
      sqref: attrs.sqref ?? '',
    }
  })
}

function rowFor(domain, overrides = {}) {
  const template = IMPORT_TEMPLATES[domain]
  const values = Object.fromEntries(
    template.header.map((header, index) => [header, template.example[index] ?? '']),
  )
  return { ...values, ...overrides }
}

function errorsFor(domain, overrides) {
  const template = IMPORT_TEMPLATES[domain]
  const row = rowFor(domain, overrides)
  const csv = [
    template.header.join(','),
    template.header.map((h) => row[h]).join(','),
  ].join('\n')
  return validateImportRows(domain, parseCsv(csv)).errors.flatMap((entry) => entry.errors)
}

describe('People workbook date cells', () => {
  const workbook = buildPeopleTemplateWorkbook([{ code: 'OKE-ARO', name: 'Oke Aro' }])
  const files = unzip(workbook)
  const xml = files.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? ''
  const headers = headerCells(xml)
  const validations = parseValidations(xml)

  it('marks every People date column with strict date validation', () => {
    const dateColumns = PEOPLE_IMPORT_COLUMNS.map((column, index) =>
      column.date ? { key: column.key, index: index + 1 } : null,
    ).filter(Boolean)

    for (const column of dateColumns) {
      const header = headers.find((cell) => cell.value === column.key)
      assert.ok(header, `missing header ${column.key}`)
      assert.equal(header.letter, columnLetter(column.index))
      const rule = validations.find(
        (entry) => entry.sqref === `${header.letter}2:${header.letter}5001`,
      )
      assert.ok(rule, `missing date validation for ${column.key}`)
      assert.equal(rule.attrs.type, 'date')
      assert.equal(rule.attrs.operator, 'between')
      assert.equal(rule.attrs.errorStyle, 'stop')
      assert.match(rule.attrs.prompt ?? '', /YYYY-MM-DD/)
      assert.match(rule.attrs.error ?? '', /YYYY-MM-DD/)
      assert.equal(rule.formula1, 'DATE(1900,1,1)')
      assert.equal(rule.formula2, 'TODAY()')
    }
  })

  it('formats the entire date columns as yyyy-mm-dd so typed dates show the sequence', () => {
    for (const column of PEOPLE_IMPORT_COLUMNS.map((entry, index) =>
      entry.date ? index + 1 : 0,
    ).filter(Boolean)) {
      assert.match(xml, new RegExp(`<col min="${column}" max="${column}"[^>]*style="2"`))
    }
  })

  it('keeps People date examples in YYYY-MM-DD sequence', () => {
    const example = IMPORT_TEMPLATES.people.example
    for (const column of PEOPLE_IMPORT_COLUMNS) {
      if (!column.date) continue
      const value = example[PEOPLE_IMPORT_HEADER.indexOf(column.key)] ?? ''
      if (value === '') continue
      assert.match(value, /^\d{4}-\d{2}-\d{2}$/, `${column.key} example`)
      assert.equal(strictDateError(value), null, `${column.key} example`)
    }
  })
})

describe('strict YYYY-MM-DD sequence across CSV imports', () => {
  it('accepts leap-day and normal dates only in exact sequence', () => {
    assert.equal(strictDateError('2026-12-23'), null)
    assert.equal(strictDateError('2024-02-29'), null)
    assert.equal(strictDateError('2025-02-29'), 'not a calendar date')
    assert.equal(strictDateError('2025-02-31'), 'not a calendar date')
    assert.equal(strictDateError('2025-13-01'), 'not a calendar date')
    assert.equal(strictDateError('12/06/2025'), 'expected YYYY-MM-DD')
    assert.equal(strictDateError('2025-6-12'), 'expected YYYY-MM-DD')
    assert.equal(strictDateError('2025/06/12'), 'expected YYYY-MM-DD')
    assert.equal(strictDateError('2025-06-12T00:00:00Z'), 'expected YYYY-MM-DD')
  })

  it('rejects locale formats and impossible calendar dates in attendance/blessings', () => {
    for (const domain of ['attendance', 'blessings']) {
      assert.ok(
        errorsFor(domain, { service_date: '12/06/2025' }).some((message) =>
          message.includes('expected YYYY-MM-DD'),
        ),
      )
      assert.ok(
        errorsFor(domain, { service_date: '2025-02-31' }).some((message) =>
          message.includes('not a calendar date'),
        ),
      )
    }
  })

  it('rejects invalid dates in households/visitors/department members', () => {
    assert.ok(
      errorsFor('households', { wedding_date: '2025-04-31' }).some((message) =>
        message.includes('not a calendar date'),
      ),
    )
    assert.ok(
      errorsFor('visitors', { visit_date: '2025/10/05' }).some((message) =>
        message.includes('expected YYYY-MM-DD'),
      ),
    )
    assert.ok(
      errorsFor('department_members', { joined_at: '2025-13-01' }).some((message) =>
        message.includes('not a calendar date'),
      ),
    )
  })

  it('rejects invalid People dates in CSV while accepting exact dates', () => {
    assert.ok(
      errorsFor('people', { date_of_birth: '1994-02-31' }).some((message) =>
        message.includes('not a calendar date'),
      ),
    )
    assert.ok(
      errorsFor('people', { member_since: '1994/06/12' }).some((message) =>
        message.includes('expected YYYY-MM-DD'),
      ),
    )
    assert.ok(
      errorsFor('people', { marriage_date: '1994-6-12' }).some((message) =>
        message.includes('expected YYYY-MM-DD'),
      ),
    )
    assert.deepEqual(
      errorsFor('people', {
        date_of_birth: '2024-02-29',
        member_since: '2024-03-01',
        marriage_date: '2024-04-01',
      }),
      [],
    )
  })

  it('keeps all template example dates in the required sequence', () => {
    const dateFields = {
      attendance: ['service_date'],
      blessings: ['service_date'],
      households: ['wedding_date'],
      visitors: ['visit_date'],
      department_members: ['joined_at'],
      finance: ['month'],
      people: PEOPLE_IMPORT_COLUMNS.filter((column) => column.date).map(
        (column) => column.key,
      ),
    }
    for (const [domain, fields] of Object.entries(dateFields)) {
      const template = IMPORT_TEMPLATES[domain]
      for (const field of fields) {
        const index = template.header.indexOf(field)
        assert.ok(index >= 0, `${domain} header ${field}`)
        const value = template.example[index] ?? ''
        if (domain === 'people' && value === '') continue
        assert.match(
          value,
          domain === 'finance' ? /^\d{4}-\d{2}-01$/ : /^\d{4}-\d{2}-\d{2}$/,
          `${domain}.${field} example`,
        )
        if (domain !== 'finance') {
          assert.equal(strictDateError(value), null, `${domain}.${field} example`)
        }
      }
    }
  })
})
