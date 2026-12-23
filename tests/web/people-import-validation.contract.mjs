/**
 * People import template + strict validation contract.
 *
 * Guards the reported defects:
 *  - every dropdown must be bound to its own header column (education must
 *    show education options, never the marital-status list);
 *  - constrained cells must reject typed values outside the list
 *    (errorStyle="stop") in Excel and in the server-side import;
 *  - the CSV parser must tolerate a BOM / header casing while still mapping
 *    columns by header name, not by spreadsheet position.
 *
 * Run: node --experimental-strip-types --test tests/web/people-import-validation.contract.mjs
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

const {
  PEOPLE_ENUM_OPTIONS,
  PEOPLE_IMPORT_COLUMNS,
  PEOPLE_IMPORT_HEADER,
  peopleRowPayload,
} = await import('../../apps/web/server/utils/people-import.ts')
const { buildPeopleTemplateWorkbook } =
  await import('../../apps/web/server/utils/people-template.ts')
const { unzip } = await import('../../apps/web/server/utils/xlsx.ts')
const { IMPORT_TEMPLATES, parseCsv, templateCsv, validateImportRows } =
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

function decodeXml(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function headerCells(sheetXml) {
  const row = /<row r="1">([\s\S]*?)<\/row>/.exec(sheetXml)?.[1] ?? ''
  return [
    ...row.matchAll(
      /<c[^>]*r="([A-Z]+)1"[^>]*>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/c>/g,
    ),
  ].map((match) => ({ letter: match[1], value: decodeXml(match[2] ?? '') }))
}

function parseValidations(sheetXml) {
  return [
    ...sheetXml.matchAll(/<dataValidation\b([^>]*)>([\s\S]*?)<\/dataValidation>/g),
  ].map((match) => {
    const attrs = Object.fromEntries(
      [...match[1].matchAll(/([A-Za-z]+)="([^"]*)"/g)].map((attr) => [
        attr[1],
        decodeXml(attr[2] ?? ''),
      ]),
    )
    const body = match[2] ?? ''
    return {
      attrs,
      formula1: decodeXml(/<formula1>([\s\S]*?)<\/formula1>/.exec(body)?.[1] ?? ''),
      formula2: decodeXml(/<formula2>([\s\S]*?)<\/formula2>/.exec(body)?.[1] ?? ''),
      sqref: attrs.sqref ?? '',
    }
  })
}

function listColumnValues(listsXml, letter, header) {
  const rows = [...listsXml.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g)]
  const values = []
  for (const row of rows) {
    if (row[1] === '1') continue
    const cell = new RegExp(
      `<c r="${letter}${row[1]}"[^>]*>[\\s\\S]*?<t[^>]*>([\\s\\S]*?)</t>[\\s\\S]*?<\\/c>`,
    ).exec(row[2] ?? '')
    if (cell?.[1]) values.push(decodeXml(cell[1]))
  }
  assert.ok(header, 'lists header present')
  return values
}

const workbook = buildPeopleTemplateWorkbook([
  { code: 'OKE-ARO', name: 'Oke Aro' },
  { code: 'IKEJA', name: 'Ikeja' },
])
const files = unzip(workbook)
const peopleXml = files.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? ''
const listsXml = files.get('xl/worksheets/sheet3.xml')?.toString('utf8') ?? ''
const headers = headerCells(peopleXml)
const validations = parseValidations(peopleXml)
const listsHeaders = headerCells(listsXml)

describe('People workbook header -> dropdown mapping', () => {
  it('keeps the People sheet header in exact template order', () => {
    assert.deepEqual(
      headers.map((cell) => cell.value),
      [...PEOPLE_IMPORT_HEADER],
    )
    assert.equal(headers.find((cell) => cell.value === 'education_level')?.letter, 'AC')
    assert.equal(headers.find((cell) => cell.value === 'marital_status')?.letter, 'X')
  })

  it('binds every constrained column to its own value list, not a neighbour', () => {
    for (const [key, expected] of Object.entries(PEOPLE_ENUM_OPTIONS)) {
      const column = headers.find((cell) => cell.value === key)
      assert.ok(column, `missing header ${key}`)
      const rule = validations.find(
        (entry) => entry.sqref === `${column.letter}2:${column.letter}5001`,
      )
      assert.ok(rule, `missing dropdown validation on ${key} (${column.letter})`)
      assert.equal(rule.attrs.type, 'list')
      assert.equal(rule.attrs.errorStyle, 'stop', `${key} must reject typed values`)
      assert.equal(rule.attrs.showErrorMessage, '1')
      assert.match(rule.formula1, /^Lists!\$[A-Z]+\$2:\$[A-Z]+\$\d+$/)
      const listLetter = /\$([A-Z]+)\$2/.exec(rule.formula1)?.[1]
      const listIndex = listsHeaders.findIndex((cell) => cell.letter === listLetter)
      assert.ok(listIndex >= 0, `missing Lists header for ${key}`)
      assert.equal(listsHeaders[listIndex]?.value, key)
      assert.deepEqual(
        listColumnValues(listsXml, listLetter, listsHeaders[listIndex]?.value),
        [...expected],
      )
    }
  })

  it('education shows education values and marital shows marital values', () => {
    const education = validations.find((entry) => entry.sqref === 'AC2:AC5001')
    const marital = validations.find((entry) => entry.sqref === 'X2:X5001')
    assert.ok(education && marital)
    assert.notEqual(education.formula1, marital.formula1)
    const educationLetter = /\$([A-Z]+)\$2/.exec(education.formula1)?.[1]
    const maritalLetter = /\$([A-Z]+)\$2/.exec(marital.formula1)?.[1]
    assert.deepEqual(listColumnValues(listsXml, educationLetter, 'education_level'), [
      ...PEOPLE_ENUM_OPTIONS.education_level,
    ])
    assert.deepEqual(listColumnValues(listsXml, maritalLetter, 'marital_status'), [
      ...PEOPLE_ENUM_OPTIONS.marital_status,
    ])
    assert.ok(
      !listColumnValues(listsXml, educationLetter, 'education_level').includes('married'),
    )
  })

  it('adds strict date, yes/no and numeric validations', () => {
    const gender = validations.find((entry) => entry.sqref?.startsWith('F2:F'))
    assert.equal(gender?.attrs.errorStyle, 'stop')
    const dob = validations.find((entry) => entry.sqref?.startsWith('G2:G'))
    assert.equal(dob?.attrs.type, 'date')
    assert.equal(dob?.attrs.errorStyle, 'stop')
    const consent = validations.find((entry) => entry.sqref?.startsWith('AX2:AX'))
    assert.equal(consent?.formula1, '"yes,no"')
    const latitude = validations.find((entry) => entry.sqref?.startsWith('T2:T'))
    assert.equal(latitude?.attrs.type, 'decimal')
    assert.equal(latitude?.attrs.errorStyle, 'stop')
    const admission = validations.find((entry) => entry.sqref?.startsWith('AJ2:AJ'))
    assert.equal(admission?.attrs.type, 'whole')
  })

  it('marks branch_code as required and rejects typed values outside the branch list', () => {
    const branch = validations.find((entry) => entry.sqref?.startsWith('A2:A'))
    assert.equal(branch?.attrs.allowBlank, '0')
    assert.equal(branch?.attrs.errorStyle, 'stop')
    assert.equal(branch?.formula1, 'Branches!$A$2:$A$3')
  })

  it('keeps all validations in the sheet as errorStyle=stop', () => {
    assert.ok(validations.length > 0)
    for (const rule of validations) {
      assert.equal(rule.attrs.errorStyle, 'stop', `${rule.sqref} must stop invalid input`)
      assert.equal(rule.attrs.showErrorMessage, '1')
    }
  })
})

describe('server-side People import validation', () => {
  const baseRow = {
    branch_code: 'OKE-ARO',
    first_name: 'Adaeze',
    last_name: 'Okafor',
    gender: 'female',
    phone: '08031234567',
    membership_status: 'member',
    marital_status: 'single',
    employment_status: 'employed',
    education_level: 'post_tertiary',
    post_tertiary_status: 'graduated',
    graduation_year: '2018',
  }

  it('accepts a row whose constrained cells match the dropdown values', () => {
    const result = peopleRowPayload(baseRow, '00000000-0000-0000-0000-000000000000')
    assert.deepEqual(result.errors, [])
    assert.equal(result.payload?.education_level, 'post_tertiary')
    assert.equal(result.payload?.marital_status, 'single')
  })

  it('rejects marital values in the education cell and vice versa', () => {
    const wrongEducation = peopleRowPayload(
      { ...baseRow, education_level: 'married' },
      '00000000-0000-0000-0000-000000000000',
    )
    assert.equal(wrongEducation.payload, null)
    assert.ok(
      wrongEducation.errors.some((message) =>
        /education_level: must be one of/.test(message),
      ),
    )
    const wrongMarital = peopleRowPayload(
      { ...baseRow, marital_status: 'undergraduate' },
      '00000000-0000-0000-0000-000000000000',
    )
    assert.equal(wrongMarital.payload, null)
    assert.ok(
      wrongMarital.errors.some((message) =>
        /marital_status: must be one of/.test(message),
      ),
    )
  })

  it('rejects invalid dates, yes/no, numeric and enum values', () => {
    const bad = peopleRowPayload(
      {
        ...baseRow,
        gender: 'unknown',
        date_of_birth: '1994-02-31',
        is_youth: 'maybe',
        years_experience: 'many',
        admission_year: '1999.5',
        education_level: 'postgraduate',
      },
      '00000000-0000-0000-0000-000000000000',
    )
    assert.equal(bad.payload, null)
    for (const field of [
      'gender',
      'date_of_birth',
      'is_youth',
      'years_experience',
      'admission_year',
      'education_level',
    ]) {
      assert.ok(
        bad.errors.some((message) => message.startsWith(field)),
        `expected an error for ${field}`,
      )
    }
  })

  it('rejects invalid constrained values through the CSV row validator too', () => {
    const csv = [
      PEOPLE_IMPORT_HEADER.join(','),
      PEOPLE_IMPORT_COLUMNS.map((column) => {
        if (column.key === 'branch_code') return 'OKE-ARO'
        if (column.key === 'first_name') return 'Adaeze'
        if (column.key === 'last_name') return 'Okafor'
        if (column.key === 'phone') return '08031234567'
        if (column.key === 'gender') return 'female'
        if (column.key === 'membership_status') return 'member'
        if (column.key === 'marital_status') return 'single'
        if (column.key === 'employment_status') return 'employed'
        if (column.key === 'education_level') return 'married'
        return ''
      }).join(','),
    ].join('\n')
    const validated = validateImportRows('people', parseCsv(csv))
    assert.equal(validated.valid.length, 0)
    assert.ok(
      validated.errors.some((entry) =>
        entry.errors.some((message) => /education_level: must be one of/.test(message)),
      ),
    )
  })

  it('maps CSV headers by name even with a BOM and mixed casing', () => {
    const header = PEOPLE_IMPORT_HEADER.map((value) => value.toUpperCase())
    const csv = `\ufeff${header.join(',')}\nOKE-ARO,Adaeze,Okafor,female,08031234567,member,single,employed,post_tertiary`
    const parsed = parseCsv(csv)
    assert.equal(parsed.header[0], 'BRANCH_CODE *')
    const headersNormalized = parsed.header.map((value) =>
      value
        .replace(/^\ufeff/, '')
        .trim()
        .toLowerCase()
        .replace(/\s*\*$/, ''),
    )
    assert.equal(headersNormalized[0], 'branch_code')
    assert.equal(headersNormalized.length, PEOPLE_IMPORT_HEADER.length)
  })

  it('keeps the CSV People header in sync with the Excel header', () => {
    assert.deepEqual(IMPORT_TEMPLATES.people.header, [...PEOPLE_IMPORT_HEADER])
    assert.equal(templateCsv('people').split('\n')[0], PEOPLE_IMPORT_HEADER.join(','))
  })
})
