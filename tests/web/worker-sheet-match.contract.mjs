/**
 * Worker register sheet — parse, normalise and match contract.
 *
 * The master roster is a link-shared Google Sheet, read through its CSV
 * export (the gviz JSON endpoint answers datacenter egress with a consent
 * page). Columns resolve by header label, so sheet column moves do not
 * break the import. Matching stays surname + DOB: a sheet row never
 * auto-links, it only becomes a claim candidate the reviewer confirms.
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
  credentialStanding,
  normalizeSheetEmail,
  normalizeSheetPhone,
  parseWorkerSheetCsv,
  sheetDateToIso,
  sheetMaritalToStatus,
  sheetSexToGender,
  workerSheetDisplayName,
  workerSheetRoles,
} = await import('../../apps/web/server/utils/worker-sheet.ts')

const { claimStatusCell, claimStatusRange, findWidRow, parseStatusColumns } =
  await import('../../apps/web/server/utils/worker-sheet-write.ts')

const HEADER =
  'WID,SURNAME,FIRST NAME,OTHER NAME,SEX,BRANCH,STATUS,BIRTHDATE,BIRTHDAY,AGE,Pastor,Minister,Teacher,Chorister,Usher,AVS,Altar Worker,Ordained,Credentials,Retired,MARITAL,PHONE,EMAIL,OCCUPATION,NEXT OF KIN,NOK PHONE,HOME ADDRESS'

function csvRow(cells) {
  return cells
    .map((cell) => {
      const text = String(cell ?? '')
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
    })
    .join(',')
}

describe('sheetDateToIso', () => {
  it('reads display dates like 24-Jun-83 and rejects bad dates', () => {
    assert.equal(sheetDateToIso('24-Jun-83'), '1983-06-24')
    assert.equal(sheetDateToIso('1999-08-11'), '1999-08-11')
    assert.equal(sheetDateToIso('31-Apr-58'), '')
    assert.equal(sheetDateToIso('not a date'), '')
    assert.equal(sheetDateToIso(''), '')
  })
})

describe('parseWorkerSheetCsv', () => {
  it('maps by header label and keeps service years', () => {
    const text = [
      HEADER,
      csvRow([
        '117590',
        'Adekule',
        'Adeboye',
        'Gbenga',
        'Male',
        'Abule Iroko',
        '',
        '24-Jun-83',
        'Jun-24',
        '43',
        '',
        '',
        '2026',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        'Married',
        '8025393569',
        'gbengulaoy2008@yahoo.com',
        'Trader',
        'Oluwaseun Adekule',
        '8083383927',
        '4,omolaolu street abule iroko ogun state',
      ]),
    ].join('\n')
    const rows = parseWorkerSheetCsv(text)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].surname, 'Adekule')
    assert.equal(rows[0].birthdate, '1983-06-24')
    assert.equal(rows[0].address, '4,omolaolu street abule iroko ogun state')
    assert.equal(rows[0].roles.teacher, '2026')
    assert.deepEqual(workerSheetRoles(rows[0]), ['Teacher (2026)'])
  })

  it('skips rows without a surname and tolerates column moves', () => {
    const moved = [
      'BIRTHDATE,SURNAME,FIRST NAME',
      '24-Jun-83,Adekule,Adeboye',
      '12-Oct-76,,Nobody',
    ].join('\n')
    const rows = parseWorkerSheetCsv(moved)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].surname, 'Adekule')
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

describe('write-back helpers', () => {
  it('builds stable status cells and A1 ranges', () => {
    assert.equal(
      claimStatusCell('approved', '2026-12-06T10:00:00Z'),
      'APPROVED 2026-12-06',
    )
    assert.equal(claimStatusCell('pending', '2026-12-06'), 'PENDING 2026-12-06')
    assert.equal(claimStatusRange('Register', 5, 'AB:AC'), 'Register!AB5:AC5')
    assert.equal(claimStatusRange('My Sheet', 12, 'AB:AC'), "'My Sheet'!AB12:AC12")
  })

  it('parses the target columns, else read-only', () => {
    assert.equal(parseStatusColumns('AB:AC'), 'AB:AC')
    assert.equal(parseStatusColumns(' ab : ac '), 'AB:AC')
    assert.equal(parseStatusColumns(''), null)
    assert.equal(parseStatusColumns('AB'), null)
    assert.equal(parseStatusColumns(undefined), null)
  })

  it('finds WID rows by column A (header is row 1)', () => {
    assert.equal(findWidRow([['WID'], ['117590'], ['57561']], '57561'), 3)
    assert.equal(findWidRow([['WID'], ['117590']], 'nope'), null)
    assert.equal(findWidRow(null, '117590'), null)
  })
})

describe('credentialStanding', () => {
  it('lapsing 5 years after issue, expiring in the fifth year', () => {
    assert.deepEqual(credentialStanding('2021', 2026), {
      issued: 2021,
      expires: 2026,
      standing: 'expiring',
    })
    assert.deepEqual(credentialStanding('2020', 2026), {
      issued: 2020,
      expires: 2025,
      standing: 'expired',
    })
    assert.deepEqual(credentialStanding('2024', 2026), {
      issued: 2024,
      expires: 2029,
      standing: 'valid',
    })
    assert.equal(credentialStanding('', 2026), null)
    assert.equal(credentialStanding('n/a', 2026), null)
  })

  it('a worker can hold several categories at once', () => {
    const row = {
      roles: {
        pastor: '',
        minister: '2018',
        teacher: '2020',
        chorister: '',
        usher: '2021',
        avs: '',
        altarWorker: '',
      },
    }
    assert.deepEqual(workerSheetRoles(row), [
      'Minister (2018)',
      'Teacher (2020)',
      'Usher (2021)',
    ])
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
