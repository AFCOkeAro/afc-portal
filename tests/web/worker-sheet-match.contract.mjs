/**
 * Worker register sheet — parse, normalise and match contract.
 *
 * The master roster is a link-shared Google Sheet (read-only). Claims match
 * surname + DOB against it when the portal people table has no unique row.
 * Pins: gviz Date() month handling (0-based), header-label column mapping,
 * phone/email/marital/sex normalisation, and the exact-match rule.
 *
 * Run: node --test tests/web/worker-sheet-match.contract.mjs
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
  matchWorkerSheet,
  normalizeSheetEmail,
  normalizeSheetPhone,
  parseWorkerSheet,
  sheetDateToIso,
  sheetMaritalToStatus,
  sheetSexToGender,
  workerSheetDisplayName,
  workerSheetRoles,
} = await import('../../apps/web/server/utils/worker-sheet.ts')

// Minimal gviz-shaped payload (labels drive the mapping, not positions).
function payload(rows) {
  return {
    table: {
      cols: [
        { label: 'WID' },
        { label: 'SURNAME' },
        { label: 'FIRST NAME' },
        { label: 'SEX' },
        { label: 'BRANCH' },
        { label: 'BIRTHDATE' },
        { label: 'MARITAL' },
        { label: 'PHONE' },
        { label: 'EMAIL' },
        { label: 'OCCUPATION' },
        { label: 'Usher' },
        { label: 'Teacher' },
      ],
      rows: rows.map((cells) => ({
        c: cells.map((v) =>
          v !== null && typeof v === 'object' ? v : { v, f: String(v ?? '') },
        ),
      })),
    },
  }
}

describe('sheetDateToIso', () => {
  it('reads gviz Date() with 0-based months and rejects bad dates', () => {
    assert.equal(sheetDateToIso({ v: 'Date(1983,5,24)' }), '1983-06-24')
    assert.equal(sheetDateToIso({ v: 'Date(1958,3,31)' }), '')
    assert.equal(sheetDateToIso({ v: 'not a date' }), '')
    assert.equal(sheetDateToIso(null), '')
  })
})

describe('parseWorkerSheet', () => {
  it('maps by header label and keeps service years', () => {
    const rows = parseWorkerSheet(
      payload([
        [
          '117590',
          'Adekule',
          'Adeboye',
          'Male',
          'Abule Iroko',
          { v: 'Date(1983,5,24)', f: '24-Jun-83' },
          'Married',
          8025393569,
          'gbengulaoy2008@yahoo.com',
          'Trader',
          null,
          2026,
        ],
      ]),
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0].surname, 'Adekule')
    assert.equal(rows[0].birthdate, '1983-06-24')
    assert.equal(rows[0].roles.teacher, '2026')
    assert.deepEqual(workerSheetRoles(rows[0]), ['Teacher (2026)'])
  })

  it('skips rows without a surname', () => {
    const rows = parseWorkerSheet(
      payload([['1', '', 'NoName', 'Male', 'X', null, '', null, null, null, null, null]]),
    )
    assert.equal(rows.length, 0)
  })
})

describe('normalisers', () => {
  it('phones become +234…; junk passes through for review', () => {
    assert.equal(normalizeSheetPhone('8025393569'), '+2348025393569')
    assert.equal(normalizeSheetPhone('08025393569'), '+2348025393569')
    assert.equal(normalizeSheetPhone(''), '')
  })

  it('emails must look like addresses', () => {
    assert.equal(normalizeSheetEmail('A@b.co'), 'a@b.co')
    assert.equal(normalizeSheetEmail('adelusiadekanmi@gmail.'), '')
  })

  it('sex and marital map to portal enums', () => {
    assert.equal(sheetSexToGender('Male'), 'male')
    assert.equal(sheetSexToGender('Female'), 'female')
    assert.equal(sheetSexToGender(''), null)
    assert.equal(sheetMaritalToStatus('Married'), 'married')
    assert.equal(sheetMaritalToStatus('Widow'), 'widowed')
    assert.equal(sheetMaritalToStatus('Single'), 'single')
    assert.equal(sheetMaritalToStatus('Complicated'), null)
  })

  it('display names read naturally', () => {
    assert.equal(
      workerSheetDisplayName({
        firstName: 'Adeboye',
        surname: 'Adekule',
        otherName: 'Gbenga',
      }),
      'Adeboye Gbenga Adekule',
    )
  })
})

describe('matchWorkerSheet', () => {
  const rows = [
    { surname: 'Onilude', birthdate: '1999-08-11', wid: '1' },
    { surname: 'Onilude', birthdate: '2000-01-01', wid: '2' },
  ]

  it('matches exact surname + DOB only', () => {
    assert.deepEqual(
      matchWorkerSheet(rows, 'Onilude', '1999-08-11').map((r) => r.wid),
      ['1'],
    )
    assert.deepEqual(
      matchWorkerSheet(rows, '  ONILUDE ', '1999-08-11').map((r) => r.wid),
      ['1'],
    )
    assert.deepEqual(matchWorkerSheet(rows, 'Onilude', '2001-01-01'), [])
    assert.deepEqual(matchWorkerSheet(rows, '', '1999-08-11'), [])
  })
})
