import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { buildAnnualReport } from '../../utils/annual-report'
import {
  buildDocx,
  type ReportDocument,
  type ReportDocumentHeaderCell,
  type ReportDocumentTable,
} from '../../utils/simple-documents'

/** Formatting helpers for the annual DOCX tables. */
function n(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return Math.round(value).toLocaleString('en-US')
}
function money(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}
function pct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : ''}${value}%`
}
function range(from: string, to: string): string {
  return `${from} to ${to}`
}
function freqCell(metrics: { frequency: number }, notHeld: number): string {
  if (metrics.frequency === 0 && notHeld > 0) return 'Not held'
  return n(metrics.frequency)
}
function growthPct(current: number, prior: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(prior) || prior === 0) return null
  return Math.round(((current - prior) / prior) * 100)
}
function comparisonHeaderRows(
  currentLabel: string,
  priorLabel: string,
  firstLabel: string,
  metricLabels: string[],
  growthLabel = 'Growth',
): ReportDocumentHeaderCell[][] {
  return [
    [
      { label: firstLabel, rowSpan: 2 },
      { label: currentLabel, colSpan: metricLabels.length },
      { label: priorLabel, colSpan: metricLabels.length },
      { label: growthLabel, rowSpan: 2 },
    ],
    [
      ...metricLabels.map((label) => ({ label })),
      ...metricLabels.map((label) => ({ label })),
    ],
  ]
}
function comparisonHeaders(
  currentLabel: string,
  priorLabel: string,
  firstLabel: string,
  metricLabels: string[],
  growthLabel = 'Growth',
): string[] {
  return [
    firstLabel,
    ...metricLabels.map((label) => `${currentLabel} ${label}`),
    ...metricLabels.map((label) => `${priorLabel} ${label}`),
    growthLabel,
  ]
}

function buildAnnualDocument(
  report: Awaited<ReturnType<typeof buildAnnualReport>>,
): ReportDocument {
  const { filters, summary } = report
  const current = summary.current
  const prior = summary.prior
  const currentLabel = String(filters.year)
  const priorLabel = String(filters.priorYear)
  const serviceFilterLabel = filters.service
    ? (report.serviceOptions.find((option) => option.key === filters.service)?.label ??
      filters.service)
    : ''
  const sections: ReportDocument['sections'] = []

  const periodTable: ReportDocumentTable = {
    headers: [
      'Period',
      'Window',
      'Attendance',
      'Freq',
      'Avg',
      'Newcomers',
      'Blessings',
      'YoY growth',
    ],
    rows: report.periods.map((period) => [
      period.label,
      range(period.from, period.to),
      n(period.current.attendance.total),
      n(period.current.attendance.frequency),
      n(period.current.attendance.average),
      n(period.current.newcomers),
      n(period.current.blessings.total),
      pct(period.growthPct),
    ]),
  }
  const executiveTable: ReportDocumentTable = {
    headers: ['Metric', currentLabel, priorLabel, 'Growth'],
    rows: [
      [
        `Total attendance (${report.baseline.label})`,
        n(current.attendance.total),
        n(prior.attendance.total),
        pct(summary.growthPct),
      ],
      [
        'Attendance average per session',
        n(current.attendance.average),
        n(prior.attendance.average),
        '',
      ],
      [
        'Sessions recorded',
        n(current.attendance.frequency),
        n(prior.attendance.frequency),
        '',
      ],
      [
        'Newcomers',
        n(current.newcomers),
        n(prior.newcomers),
        pct(summary.newcomerGrowthPct),
      ],
      [
        'Blessings (all types)',
        n(current.blessings.total),
        n(prior.blessings.total),
        pct(summary.blessingGrowthPct),
      ],
      [
        'Special programmes',
        `${n(current.programs.count)} (${n(current.programs.attendance)} attendance)`,
        `${n(prior.programs.count)} (${n(prior.programs.attendance)} attendance)`,
        '',
      ],
      [
        'Special programme cost',
        `₦${money(current.programs.cost)}`,
        `₦${money(prior.programs.cost)}`,
        '',
      ],
      ['Child dedications', n(current.childDedications), n(prior.childDedications), ''],
      ['Wednesday Bible Study attendance', n(summary.bibleStudyAttendance), '', ''],
      ['Conference Centre attendance', n(summary.conferenceAttendance), '', ''],
    ],
  }
  sections.push({
    heading: 'Executive summary',
    paragraphs: [
      `${filters.scopeLabel} · ${filters.year} annual ministry report${filters.scopeType === 'branch' ? '' : ' (aggregate)'}. Comparison year: ${filters.priorYear}.`,
      `Aggregate attendance uses ${report.baseline.label} as the calculation baseline.`,
    ],
    tables: [periodTable, executiveTable],
  })

  const coreServices = report.services.filter(
    (row) =>
      row.key !== 'bible_study' &&
      row.key !== 'conference_centre' &&
      !row.key.startsWith('special:'),
  )
  const serviceMetrics = ['Freq', 'Total', 'Average', 'Peak']
  const serviceTable: ReportDocumentTable = {
    headers: comparisonHeaders(currentLabel, priorLabel, 'Service', serviceMetrics),
    headerRows: comparisonHeaderRows(currentLabel, priorLabel, 'Service', serviceMetrics),
    rows: coreServices.map((row) => [
      row.label,
      freqCell(row.current, row.notHeld?.current ?? 0),
      n(row.current.total),
      n(row.current.average),
      n(row.current.peak),
      freqCell(row.prior, row.notHeld?.prior ?? 0),
      n(row.prior.total),
      n(row.prior.average),
      n(row.prior.peak),
      pct(row.growthPct),
    ]),
  }
  sections.push({
    heading: 'Attendance by service',
    paragraphs: [
      report.filters.scopeType === 'branch'
        ? 'Frequency is the number of recorded services; average is attendance per service; peak is the highest weekly/branch attendance recorded.'
        : 'For zone/area scopes, average and peak are the sum of each branch’s average and peak, matching the branch annual compilation.',
      'Bible Study, Conference Centre and special programme attendance are presented in separate tables below.',
    ],
    tables: [serviceTable],
  })

  const quarterTable: ReportDocumentTable = {
    headers: [
      'Quarter',
      'Freq',
      'Attendance',
      'Peak',
      'Average',
      'Newcomers',
      'Blessings',
      `${priorLabel} Attendance`,
      'YoY growth',
      'QoQ growth',
    ],
    rows: report.quarters.map((row) => [
      row.label,
      n(row.current.attendance.frequency),
      n(row.current.attendance.total),
      n(row.current.attendance.peak),
      n(row.current.attendance.average),
      n(row.current.newcomers),
      n(row.current.blessings.total),
      n(row.prior.attendance.total),
      pct(row.growthPct),
      pct(row.qoqPct),
    ]),
  }
  const monthTable: ReportDocumentTable = {
    headers: [
      'Month',
      'Freq',
      'Attendance',
      'Peak',
      'Average',
      'Newcomers',
      'Blessings',
      `${priorLabel} Attendance`,
      'YoY growth',
      'MoM growth',
    ],
    rows: report.months.map((row) => [
      row.label,
      n(row.current.attendance.frequency),
      n(row.current.attendance.total),
      n(row.current.attendance.peak),
      n(row.current.attendance.average),
      n(row.current.newcomers),
      n(row.current.blessings.total),
      n(row.prior.attendance.total),
      pct(row.growthPct),
      pct(row.momPct),
    ]),
  }
  sections.push({
    heading: 'Quarterly and monthly growth',
    tables: [quarterTable, monthTable],
  })

  const programTable: ReportDocumentTable = {
    headers: [
      'Programme',
      `${currentLabel} count`,
      'Attendance',
      'Cost',
      `${priorLabel} count`,
      'Attendance',
      'Cost',
      'Attendance growth',
    ],
    rows: report.programmes.map((row) => [
      row.label,
      n(row.current.count),
      n(row.current.attendance),
      `₦${money(row.current.cost)}`,
      n(row.prior.count),
      n(row.prior.attendance),
      `₦${money(row.prior.cost)}`,
      pct(row.growthPct),
    ]),
  }
  sections.push({
    heading: 'Special programmes',
    paragraphs: [
      'Special programme attendance and cost are reported separately from the regular service attendance table.',
    ],
    tables: [programTable],
  })
  const programDetailTable: ReportDocumentTable = {
    headers: ['Date held', 'Branch', 'Programme', 'Attendance', 'Cost', 'Blessings'],
    rows: report.programmeDetails.map((row) => [
      row.date,
      row.branchName,
      row.programme,
      row.notHeld ? 'Not held' : n(row.attendance),
      `₦${money(row.cost)}`,
      n(row.blessings.total),
    ]),
  }
  sections.push({
    heading: `Special programme schedule — ${currentLabel}`,
    paragraphs: report.programmeDetails.length
      ? ['Each recorded special programme with the date it was held.']
      : ['No special programmes recorded for this scope/year.'],
    tables: report.programmeDetails.length > 0 ? [programDetailTable] : [],
  })

  const bibleStudyTable: ReportDocumentTable = {
    headers: comparisonHeaders(
      currentLabel,
      priorLabel,
      'Bible Study centre',
      serviceMetrics,
    ),
    headerRows: comparisonHeaderRows(
      currentLabel,
      priorLabel,
      'Bible Study centre',
      serviceMetrics,
    ),
    rows: report.bibleStudyCentres.map((row) => {
      const label =
        filters.scopeType === 'branch' ? row.name : `${row.branchName} · ${row.name}`
      return [
        row.status === 'inactive' ? `${label} (Inactive)` : label,
        n(row.current.frequency),
        n(row.current.total),
        n(row.current.average),
        n(row.current.peak),
        n(row.prior.frequency),
        n(row.prior.total),
        n(row.prior.average),
        n(row.prior.peak),
        pct(row.growthPct),
      ]
    }),
  }
  sections.push({
    heading: 'Bible Study attendance by centre',
    paragraphs: [
      'Weekly Bible Study attendance recorded for each centre, including active and inactive centres.',
    ],
    tables: [bibleStudyTable],
  })

  const conferenceTable: ReportDocumentTable = {
    headers: comparisonHeaders(
      currentLabel,
      priorLabel,
      'Conference Centre service',
      serviceMetrics,
    ),
    headerRows: comparisonHeaderRows(
      currentLabel,
      priorLabel,
      'Conference Centre service',
      serviceMetrics,
    ),
    rows: report.conferenceCentre.map((row) => [
      filters.scopeType === 'branch' ? row.label : `${row.branchName} · ${row.label}`,
      n(row.current.frequency),
      n(row.current.total),
      n(row.current.average),
      n(row.current.peak),
      n(row.prior.frequency),
      n(row.prior.total),
      n(row.prior.average),
      n(row.prior.peak),
      pct(row.growthPct),
    ]),
  }
  sections.push({
    heading: 'Conference Centre attendance',
    paragraphs: [
      'Conference Centre attendance by branch and service type (Conference, AVS and Prayer).',
    ],
    tables: [conferenceTable],
  })

  const blessingKeys: Array<{
    key: string
    label: string
    pick: (b: {
      salvation: number
      sanctification: number
      baptismHolyGhost: number
      reanointing: number
      healing: number
      other: number
      total: number
    }) => number
  }> = [
    { key: 'salvation', label: 'Salvation', pick: (b) => b.salvation },
    { key: 'sanctification', label: 'Sanctification', pick: (b) => b.sanctification },
    {
      key: 'baptismHolyGhost',
      label: 'Baptism of the Holy Ghost',
      pick: (b) => b.baptismHolyGhost,
    },
    { key: 'reanointing', label: 'Reanointing', pick: (b) => b.reanointing },
    { key: 'healing', label: 'Healing', pick: (b) => b.healing },
    { key: 'other', label: 'Other', pick: (b) => b.other },
    { key: 'total', label: 'Total', pick: (b) => b.total },
  ]
  const bb = report.blessingsBreakdown
  const blessingTable: ReportDocumentTable = {
    headers: [
      'Blessing',
      `${currentLabel} Regular services`,
      `${currentLabel} Special programmes`,
      `${currentLabel} Total`,
      `${priorLabel} Total`,
      'Growth',
    ],
    rows: blessingKeys.map((row) => {
      const cur = row.pick(bb.current.total)
      const pre = row.pick(bb.prior.total)
      return [
        row.label,
        n(row.pick(bb.current.services)),
        n(row.pick(bb.current.specialPrograms)),
        n(cur),
        n(pre),
        pct(growthPct(cur, pre)),
      ]
    }),
  }
  sections.push({
    heading: 'Blessings breakdown — services and special programmes',
    tables: [blessingTable],
  })

  const finance = report.financials
  if (finance) {
    const financeMetrics = ['Income', 'Intervention', 'Faith City', 'Missionary Funds']
    const moneyCell = (amount: number, recorded: boolean) =>
      recorded ? `₦${money(amount)}` : '—'
    const financeRows: Array<Array<string | number | null | undefined>> =
      finance.months.map((row) => [
        row.label,
        moneyCell(row.current.income, row.currentRecorded),
        moneyCell(row.current.intervention, row.currentRecorded),
        moneyCell(row.current.faithCity, row.currentRecorded),
        moneyCell(row.current.missionaryFunds, row.currentRecorded),
        moneyCell(row.prior.income, row.priorRecorded),
        moneyCell(row.prior.intervention, row.priorRecorded),
        moneyCell(row.prior.faithCity, row.priorRecorded),
        moneyCell(row.prior.missionaryFunds, row.priorRecorded),
        pct(row.incomeGrowthPct),
      ])
    financeRows.push([
      'Total',
      `₦${money(finance.current.income)}`,
      `₦${money(finance.current.intervention)}`,
      `₦${money(finance.current.faithCity)}`,
      `₦${money(finance.current.missionaryFunds)}`,
      `₦${money(finance.prior.income)}`,
      `₦${money(finance.prior.intervention)}`,
      `₦${money(finance.prior.faithCity)}`,
      `₦${money(finance.prior.missionaryFunds)}`,
      pct(finance.incomeGrowthPct),
    ])
    const financeTable: ReportDocumentTable = {
      headers: comparisonHeaders(
        currentLabel,
        priorLabel,
        'Month',
        financeMetrics,
        'Income growth',
      ),
      headerRows: comparisonHeaderRows(
        currentLabel,
        priorLabel,
        'Month',
        financeMetrics,
        'Income growth',
      ),
      rows: financeRows,
    }
    sections.push({
      heading: 'Financial report',
      paragraphs: [
        `${currentLabel} records: ${finance.currentMonths} month(s)${finance.latestMonth ? ` (latest ${finance.latestMonth})` : ''}; ${priorLabel} records: ${finance.priorMonths} month(s). Income, intervention, Faith City and Missionary Funds (10%/20% MF per branch each month) are shown as recorded.`,
      ],
      tables: [financeTable],
    })
  } else {
    sections.push({
      heading: 'Financial report',
      paragraphs: ['Financial records are not available for this user role or scope.'],
    })
  }

  if (report.branches.length > 1) {
    const branchTable: ReportDocumentTable = {
      headers: [
        'Branch',
        'Attendance',
        'Freq',
        'Average',
        'YoY growth',
        'Newcomers',
        'Blessings',
        'Programmes',
        'Projects',
        'Celebrations',
        'Weddings',
        'Funerals',
      ],
      rows: report.branches.map((row) => [
        row.branchName,
        n(row.attendance.total),
        n(row.attendance.frequency),
        n(row.attendance.average),
        pct(row.growthPct),
        n(row.newcomers),
        n(row.blessings.total),
        `${n(row.programs.count)} / ${n(row.programs.attendance)}`,
        n(row.projects),
        n(row.celebrations),
        n(row.weddings),
        n(row.funerals),
      ]),
    }
    sections.push({
      heading: 'Branch comparison',
      tables: [branchTable],
    })
  }

  const celebrationLines = (
    list: Array<{
      date: string
      branchName: string
      personName: string | null
      title: string | null
      message: string | null
    }>,
    fallback: string,
  ) =>
    list.length
      ? list.map((row) => {
          const who = row.personName ?? '—'
          const detail = [row.title, row.message].filter(Boolean).join(' — ')
          return `${row.date} · ${row.branchName} · ${who}${detail ? ` — ${detail}` : ''}`
        })
      : [fallback]
  sections.push({
    heading: 'Celebrations and pastoral milestones',
    paragraphs: [`New babies: ${report.celebrations.newBirths.length}`],
    bullets: celebrationLines(
      report.celebrations.newBirths,
      'No new-birth celebrations recorded.',
    ),
  })
  sections.push({
    heading: 'Weddings and other celebrations',
    bullets: [
      ...celebrationLines(report.celebrations.weddings, 'No weddings recorded.'),
      ...celebrationLines(report.celebrations.other, 'No other celebrations recorded.'),
    ],
  })
  sections.push({
    heading: 'Funerals',
    bullets: report.celebrations.funerals.length
      ? report.celebrations.funerals.map(
          (row) =>
            `${row.date} · ${row.branchName} · ${row.personName ?? 'Deceased'}${row.attendance !== null && row.attendance !== undefined ? ` — attendance ${n(row.attendance)}` : ''}`,
        )
      : ['No funerals recorded.'],
  })

  sections.push({
    heading: 'Other reportable indicators',
    bullets: [
      `Child dedications: ${n(current.childDedications)} (prior year ${n(prior.childDedications)})`,
      `Wednesday Bible Study attendance: ${n(summary.bibleStudyAttendance)}`,
      `Conference Centre attendance: ${n(summary.conferenceAttendance)}`,
      `Special programme investment: ₦${money(summary.specialProgramCost)} (prior year ₦${money(summary.priorSpecialProgramCost)})`,
      'Suggested next indicators: worker/leadership development, Sunday School enrolment, outreach visits, welfare cases resolved, first-timer retention and branch income/remittance performance.',
    ],
  })

  // Quarterly branch reports are attached at the end as proper narrative
  // sections: a heading per branch/quarter, one field per paragraph and each
  // line of a multiline narrative kept on its own line.
  const projectFieldEntries = (row: (typeof report.projects)[number]) => [
    { label: 'Infrastructure status', value: row.infrastructureStatus },
    { label: 'Ongoing projects', value: row.ongoingProjects },
    { label: 'Recent projects', value: row.recentProjects },
    { label: 'Worship activities', value: row.worshipActivities },
    { label: 'Special programmes', value: row.specialPrograms },
    { label: 'Outreach and evangelism', value: row.outreachEvangelism },
    { label: 'Welfare follow-up', value: row.welfareFollowup },
    { label: 'Member care', value: row.memberCare },
    { label: 'Challenges', value: row.challenges },
    { label: 'Next quarter plan', value: row.nextQuarterPlan },
    { label: 'Testimony', value: row.testimony },
    { label: 'Other notes', value: row.otherNotes },
  ]
  if (report.projects.length === 0) {
    sections.push({
      heading: 'Quarterly Report',
      paragraphs: ['No quarterly branch reports recorded for this scope/year.'],
    })
  } else {
    sections.push({
      heading: 'Quarterly Report',
      paragraphs: [
        `${report.projects.length} quarterly report(s) recorded for ${filters.scopeLabel} in ${filters.year}.`,
      ],
    })
    for (const row of report.projects) {
      const paragraphs: string[] = []
      if (row.status) paragraphs.push(`Report status: ${row.status}`)
      for (const field of projectFieldEntries(row)) {
        const lines = String(field.value ?? '')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
        if (lines.length === 0) continue
        paragraphs.push(`${field.label}: ${lines[0]}`)
        for (const line of lines.slice(1)) paragraphs.push(line)
      }
      sections.push({
        heading: `Quarterly Report — ${row.branchName} — ${row.quarter}`,
        paragraphs:
          paragraphs.length > 0
            ? paragraphs
            : ['No narrative was recorded for this quarterly report.'],
      })
    }
  }

  return {
    title: `APOSTOLIC FAITH CHURCH — ${filters.scopeLabel.toUpperCase()}`,
    subtitle: `ANNUAL MINISTRY REPORT ${filters.year} · compared with ${filters.priorYear}${serviceFilterLabel ? ` · service filter: ${serviceFilterLabel}` : ''} · generated ${filters.generatedAt}`,
    sections,
  }
}

/** GET /api/reports/annual-export?year=&area=&zone=&branch=&format=docx */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'read')
  const query = getQuery(event) as Record<string, unknown>
  try {
    const report = await buildAnnualReport(event, scope, query)
    const document = buildAnnualDocument(report)
    const buffer = buildDocx(document)
    const safeName = `${report.filters.scopeLabel}-${report.filters.year}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    setHeader(
      event,
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    setHeader(
      event,
      'Content-Disposition',
      `attachment; filename="afc-annual-report-${safeName}.docx"`,
    )
    return buffer
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'annual_report_store', '0303')
  }
})
