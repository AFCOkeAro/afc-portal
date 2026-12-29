import { getPortalScope, requireCan } from '../../utils/portal'
import { buildAvsQuarterlyReport } from '../../utils/avs-reports'
import { buildDocx, buildPdf, type ReportDocument } from '../../utils/simple-documents'

/** GET /api/reports/avs-quarterly-export?format=docx|pdf&quarter=&branch=&zone=&area= */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'outreach_locations', 'read')
  const query = getQuery(event)
  const format = String(query.format ?? 'docx').toLowerCase() === 'pdf' ? 'pdf' : 'docx'
  const report = await buildAvsQuarterlyReport(event, query, scope)
  const scopeLabel = report.filters.branch
    ? `Branch: ${report.filters.branch}`
    : report.filters.zone
      ? `Zone report`
      : report.filters.area
        ? 'Area report'
        : 'Area-wide report'
  const sections: ReportDocument['sections'] = [
    {
      heading: 'Quarterly metrics',
      bullets: [
        `New schools / centres: ${report.metrics.new_schools_centres}`,
        `Ministers: ${report.metrics.minister_count}`,
        `New secretaries: ${report.metrics.new_secretaries}`,
        `Sunday School teachers: ${report.metrics.sunday_school_teachers}`,
        `Secretaries who are AVS members: ${report.metrics.secretaries_avs_members}`,
        `Active secretaries: ${report.metrics.active_secretaries}`,
        `Schools/vocationals with secretaries: ${report.metrics.schools_with_secretaries}`,
      ],
    },
    {
      heading: 'New schools & centres',
      bullets: report.new_schools.length
        ? report.new_schools.map(
            (school) =>
              `${school.name} — ${school.category_label}${school.branch_name ? ` (${school.branch_name})` : ''}`,
          )
        : ['None this quarter'],
    },
    {
      heading: 'Schools & vocationals with secretaries',
      bullets: report.schools_with_secretaries.length
        ? report.schools_with_secretaries.map(
            (school) =>
              `${school.name} (${school.category_label})${school.branch_name ? ` · ${school.branch_name}` : ''} — Secretaries: ${school.secretary_names.join(', ') || '—'}`,
          )
        : ['No schools or vocationals have assigned secretaries yet'],
    },
    {
      heading: 'Challenges',
      paragraphs: [report.challenges || '—'],
    },
    {
      heading: 'Victory experience / testimony',
      paragraphs: [report.victory_testimony || '—'],
    },
  ]
  if ((report.branch_narratives ?? []).length > 0) {
    sections.push({
      heading: 'Branch reports — challenges & victory',
      paragraphs: (report.branch_narratives ?? []).flatMap((row) => [
        `${row.branch_name ?? 'Branch'}`,
        `Challenges: ${row.challenges || '—'}`,
        `Victory / testimony: ${row.victory_testimony || '—'}`,
        '',
      ]),
    })
  }
  const document: ReportDocument = {
    title: `AVS Quarterly Report — ${report.period}`,
    subtitle: `${scopeLabel} · Generated ${new Date().toISOString().slice(0, 10)}`,
    sections,
  }
  const buffer = format === 'pdf' ? buildPdf(document) : buildDocx(document)
  const ext = format === 'pdf' ? 'pdf' : 'docx'
  setHeader(
    event,
    'Content-Type',
    format === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  setHeader(
    event,
    'Content-Disposition',
    `attachment; filename="avs-quarterly-${report.period}.${ext}"`,
  )
  return buffer
})
