<script setup lang="ts">
import { formatFriendlyDate } from '@afc/shared'
import { formatInt } from '~/utils/format'

definePageMeta({ layout: 'public' })

const api = useApi()
const route = useRoute()

/**
 * Printable weekly attendance sheets (board Dec 2026): the branch Sunday
 * record in the paper register's shape — Prayer Room, Sunday School
 * classes, every service Adults/Children/Newcomers, previous Wednesday
 * Bible Study, blessings. Landscape A4, three Sundays per page.
 */

interface PrintRow {
  category: string
  label: string
  male: number | null
  female: number | null
  total: number | null
}
interface PrintService {
  centre_label?: string | null
  service_key: string
  session_name: string | null
  held: boolean
  is_special: boolean
  special_note: string | null
  preacher_name?: string | null
  sermon_topic?: string | null
  lesson_number?: string | null
  lesson_title?: string | null
  rows: PrintRow[]
}
interface PrintSheet {
  id: string
  service_date: string
  kind: string
  special_program: string | null
  child_dedication_count?: number | null
  child_dedications?: Array<{ children?: Array<{ name: string }> }>
  bible_study_submitted?: boolean
  teachers_conference_submitted?: boolean
  teachers_conference_manual_submitted?: boolean
  salvation: number | null
  sanctification: number | null
  baptism_holy_ghost: number | null
  healing: number | null
  reanointing: number | null
  other_count: number | null
  services: PrintService[]
  newcomers?: Array<{ id: string }>
  previousBibleStudy?: PrintSheet | null
}

function lastSundayIso(): string {
  const d = new Date()
  d.setDate(d.getDate() - d.getDay())
  return d.toISOString().slice(0, 10)
}
function isoDaysAgo(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

const branchId = ref(typeof route.query.branch === 'string' ? route.query.branch : '')
const scopeType = ref<'branch' | 'zone' | 'area'>(
  route.query.scope === 'zone' || route.query.scope === 'area'
    ? (route.query.scope as 'zone' | 'area')
    : 'branch',
)
const zoneId = ref(typeof route.query.zone === 'string' ? route.query.zone : '')
const areaId = ref(typeof route.query.area === 'string' ? route.query.area : '')
const toDate = ref(
  typeof route.query.date === 'string'
    ? route.query.date
    : typeof route.query.to === 'string'
      ? route.query.to
      : typeof route.query.from === 'string'
        ? route.query.from
        : lastSundayIso(),
)
const fromDate = ref(
  typeof route.query.from === 'string' ? route.query.from : isoDaysAgo(toDate.value, 14),
)

const { data: accessData } = await useAsyncData('weekly-print-access', () =>
  api.get<{ data: { branches: Array<{ id: string; name: string }> } }>(
    '/api/attendance/sheets/access',
  ),
)
const branches = computed(() => accessData.value?.data.branches ?? [])
interface PrintBranch {
  id: string
  name: string
}

const branchName = computed(
  () =>
    branches.value.find((b: PrintBranch) => b.id === branchId.value)?.name ?? 'Branch',
)

if (!branchId.value && branches.value[0]) branchId.value = branches.value[0].id

interface SummaryBranch {
  branchId: string
  branchName: string
  zoneName: string
  hasSheet: boolean
  serviceTotals: Record<string, number>
  totalAttendance: number
  bibleStudyTotal: number
  blessings: number
  newcomers: number
  childDedications: number
}
interface SummaryTotals {
  branches: number
  recorded: number
  prayer_room: number
  sunday_school: number
  elementary: number
  devotional_children: number
  devotional_adults: number
  youth: number
  revival: number
  totalAttendance: number
  bibleStudyTotal: number
  blessings: number
  newcomers: number
  childDedications: number
}
interface SummaryPayload {
  date: string
  scopeType: string
  scopeName: string
  branches: SummaryBranch[]
  zones: Array<{
    zoneId: string
    zoneName: string
    branchCount: number
    recordedCount: number
    totals: SummaryTotals
  }>
  totals: SummaryTotals
}
const summaryScopeId = computed(() =>
  scopeType.value === 'zone'
    ? zoneId.value
    : scopeType.value === 'area'
      ? areaId.value
      : branchId.value,
)
const {
  data: summaryData,
  pending: summaryPending,
  error: summaryError,
} = await useAsyncData(
  'weekly-print-summary',
  () =>
    scopeType.value !== 'branch' && summaryScopeId.value
      ? api.get<{ data: SummaryPayload }>('/api/attendance/sheets/summary', {
          query: {
            scope_type: scopeType.value,
            scope_id: summaryScopeId.value,
            date: toDate.value,
          },
        })
      : Promise.resolve({ data: null as SummaryPayload | null }),
  { watch: [scopeType, summaryScopeId, toDate] },
)
const summary = computed<SummaryPayload | null>(() => summaryData.value?.data ?? null)
function summaryNumber(row: SummaryBranch, key: string): string {
  if (!row.hasSheet) return '—'
  const value = row.serviceTotals[key] ?? 0
  return formatInt(value)
}
function summaryZoneClass(row: SummaryBranch): string {
  return row.hasSheet ? '' : 'text-gray-400'
}

const {
  data: sheetsData,
  pending,
  error,
  refresh,
} = await useAsyncData(
  'weekly-print-sheets',
  () =>
    branchId.value
      ? api.get<{ data: PrintSheet[] }>('/api/attendance/sheets', {
          query: {
            branch: branchId.value,
            kind: 'sunday',
            from: fromDate.value,
            to: toDate.value,
          },
        })
      : Promise.resolve({ data: [] as PrintSheet[] }),
  { watch: [branchId, fromDate, toDate] },
)
const sheets = computed(() => sheetsData.value?.data ?? [])

function rowTotal(row: PrintRow): number {
  if (row.male != null || row.female != null) return (row.male ?? 0) + (row.female ?? 0)
  return row.total ?? 0
}

function rowsOf(service: PrintService | undefined, prefix: string): PrintRow[] {
  return (service?.rows ?? []).filter((r: PrintRow) => r.category.startsWith(prefix))
}

function serviceByKey(sheet: PrintSheet, key: string): PrintService | undefined {
  return sheet.services.find((s) => s.service_key === key)
}

function sumRows(rows: PrintRow[]): {
  male: number | null
  female: number | null
  total: number
} {
  const male = rows.some((r) => r.male != null)
    ? rows.reduce((sum, r) => sum + (r.male ?? 0), 0)
    : null
  const female = rows.some((r) => r.female != null)
    ? rows.reduce((sum, r) => sum + (r.female ?? 0), 0)
    : null
  return { male, female, total: rows.reduce((sum, r) => sum + rowTotal(r), 0) }
}

function formatDate(value: string): string {
  return formatFriendlyDate(value) || value
}

function blessingsTotal(sheet: PrintSheet): number {
  return (
    (sheet.salvation ?? 0) +
    (sheet.sanctification ?? 0) +
    (sheet.baptism_holy_ghost ?? 0) +
    (sheet.healing ?? 0) +
    (sheet.reanointing ?? 0) +
    (sheet.other_count ?? 0)
  )
}

function newcomersTotal(sheet: PrintSheet): number {
  if (Array.isArray(sheet.newcomers) && sheet.newcomers.length > 0) {
    return sheet.newcomers.length
  }
  const counted = sheet.services.reduce(
    (sum, s) =>
      sum +
      rowsOf(s, 'newcomers').reduce((acc: number, r: PrintRow) => acc + rowTotal(r), 0),
    0,
  )
  return counted
}

function childDedicationsCount(sheet: PrintSheet): number {
  if (Array.isArray(sheet.child_dedications) && sheet.child_dedications.length > 0) {
    return sheet.child_dedications.reduce(
      (sum, row) => sum + (row.children?.length ?? 0),
      0,
    )
  }
  return Number(sheet.child_dedication_count ?? 0)
}
</script>

<template>
  <div class="mx-auto max-w-6xl p-4">
    <div class="mb-4 flex flex-wrap items-end gap-3 print:hidden">
      <UFormField label="Branch" class="min-w-52 flex-1">
        <EntitySelect
          v-model="branchId"
          :items="branches.map((b: PrintBranch) => ({ label: b.name, value: b.id }))"
          placeholder="Select branch…"
          class="w-full"
          aria-label="Branch"
        />
      </UFormField>
      <UFormField label="From Sunday">
        <UInput v-model="fromDate" type="date" aria-label="From Sunday" />
      </UFormField>
      <UFormField label="To Sunday">
        <UInput v-model="toDate" type="date" aria-label="To Sunday" />
      </UFormField>
      <UButton
        icon="i-lucide-refresh-cw"
        label="Load"
        :loading="pending"
        @click="refresh()"
      />
      <UButton
        icon="i-lucide-printer"
        label="Print sheets"
        color="neutral"
        variant="outline"
        @click="() => window.print()"
      />
      <UButton
        to="/attendance/weekly"
        color="neutral"
        variant="ghost"
        label="Back to weekly entry"
      />
    </div>

    <UAlert
      v-if="error || summaryError"
      class="mb-4 print:hidden"
      color="error"
      variant="subtle"
      title="Could not load attendance report"
      :description="(error || summaryError)?.message"
    />
    <p
      v-if="scopeType === 'branch' && !pending && sheets.length === 0"
      class="print:hidden"
    >
      No Sunday sheets found for {{ branchName }} between {{ formatDate(fromDate) }} and
      {{ formatDate(toDate) }}. Record them on the weekly page first.
    </p>
    <p v-if="scopeType !== 'branch' && !summaryPending && !summary" class="print:hidden">
      No summary data found for this selection. Check the branch/zone/area and date.
    </p>

    <template v-if="scopeType !== 'branch' && summary">
      <section class="ws-sheet ws-summary-sheet ws-print">
        <h2 v-if="scopeType === 'zone'">
          APOSTOLIC FAITH CHURCH, {{ summary.scopeName.toUpperCase() }} — ZONE SUNDAY
          ATTENDANCE SUMMARY
        </h2>
        <h2 v-else>
          APOSTOLIC FAITH CHURCH, {{ summary.scopeName.toUpperCase() }} — AREA SUNDAY
          ATTENDANCE SUMMARY
        </h2>
        <p class="text-center">Sunday {{ formatDate(summary.date) }}</p>
        <table v-table-standard v-if="scopeType === 'zone'">
          <thead>
            <tr>
              <th>Branch</th>
              <th>Prayer Rm</th>
              <th>Adult SS</th>
              <th>Elem SS</th>
              <th>Elem Svc</th>
              <th>Devotional</th>
              <th>Afternoon SS</th>
              <th>Youth</th>
              <th>Revival</th>
              <th>Bible Study</th>
              <th>Total</th>
              <th>Blessings</th>
              <th>Newcomers</th>
              <th>Child Ded.</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in summary.branches"
              :key="row.branchId"
              :class="summaryZoneClass(row)"
            >
              <td>{{ row.branchName }}</td>
              <td>{{ summaryNumber(row, 'prayer_room') }}</td>
              <td>{{ summaryNumber(row, 'sunday_school') }}</td>
              <td>{{ summaryNumber(row, 'elementary') }}</td>
              <td>{{ summaryNumber(row, 'devotional_children') }}</td>
              <td>{{ summaryNumber(row, 'devotional_adults') }}</td>
              <td>{{ summaryNumber(row, 'afternoon_sunday_school') }}</td>
              <td>{{ summaryNumber(row, 'youth') }}</td>
              <td>{{ summaryNumber(row, 'revival') }}</td>
              <td>{{ row.hasSheet ? formatInt(row.bibleStudyTotal) : '—' }}</td>
              <td>{{ row.hasSheet ? formatInt(row.totalAttendance) : '—' }}</td>
              <td>{{ row.hasSheet ? formatInt(row.blessings) : '—' }}</td>
              <td>{{ row.hasSheet ? formatInt(row.newcomers) : '—' }}</td>
              <td>{{ row.hasSheet ? formatInt(row.childDedications) : '—' }}</td>
            </tr>
            <tr class="font-bold">
              <td>ZONE TOTAL</td>
              <td>{{ formatInt(summary.totals.prayer_room) }}</td>
              <td>{{ formatInt(summary.totals.sunday_school) }}</td>
              <td>{{ formatInt(summary.totals.elementary) }}</td>
              <td>{{ formatInt(summary.totals.devotional_children) }}</td>
              <td>{{ formatInt(summary.totals.devotional_adults) }}</td>
              <td>{{ formatInt(summary.totals.afternoon_sunday_school) }}</td>
              <td>{{ formatInt(summary.totals.youth) }}</td>
              <td>{{ formatInt(summary.totals.revival) }}</td>
              <td>{{ formatInt(summary.totals.bibleStudyTotal) }}</td>
              <td>{{ formatInt(summary.totals.totalAttendance) }}</td>
              <td>{{ formatInt(summary.totals.blessings) }}</td>
              <td>{{ formatInt(summary.totals.newcomers) }}</td>
              <td>{{ formatInt(summary.totals.childDedications) }}</td>
            </tr>
          </tbody>
        </table>
        <table v-table-standard v-else>
          <thead>
            <tr>
              <th>Zone</th>
              <th>Branches</th>
              <th>Prayer Rm</th>
              <th>Adult SS</th>
              <th>Elem SS</th>
              <th>Elem Svc</th>
              <th>Devotional</th>
              <th>Afternoon SS</th>
              <th>Youth</th>
              <th>Revival</th>
              <th>Bible Study</th>
              <th>Total</th>
              <th>Blessings</th>
              <th>Newcomers</th>
              <th>Child Ded.</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="zone in summary.zones" :key="zone.zoneId">
              <td>{{ zone.zoneName }}</td>
              <td>{{ zone.recordedCount }}/{{ zone.branchCount }}</td>
              <td>{{ formatInt(zone.totals.prayer_room) }}</td>
              <td>{{ formatInt(zone.totals.sunday_school) }}</td>
              <td>{{ formatInt(zone.totals.elementary) }}</td>
              <td>{{ formatInt(zone.totals.devotional_children) }}</td>
              <td>{{ formatInt(zone.totals.devotional_adults) }}</td>
              <td>{{ formatInt(zone.totals.afternoon_sunday_school) }}</td>
              <td>{{ formatInt(zone.totals.youth) }}</td>
              <td>{{ formatInt(zone.totals.revival) }}</td>
              <td>{{ formatInt(zone.totals.bibleStudyTotal) }}</td>
              <td>{{ formatInt(zone.totals.totalAttendance) }}</td>
              <td>{{ formatInt(zone.totals.blessings) }}</td>
              <td>{{ formatInt(zone.totals.newcomers) }}</td>
              <td>{{ formatInt(zone.totals.childDedications) }}</td>
            </tr>
            <tr class="font-bold">
              <td>AREA TOTAL</td>
              <td>{{ summary.totals.recorded }}/{{ summary.totals.branches }}</td>
              <td>{{ formatInt(summary.totals.prayer_room) }}</td>
              <td>{{ formatInt(summary.totals.sunday_school) }}</td>
              <td>{{ formatInt(summary.totals.elementary) }}</td>
              <td>{{ formatInt(summary.totals.devotional_children) }}</td>
              <td>{{ formatInt(summary.totals.devotional_adults) }}</td>
              <td>{{ formatInt(summary.totals.afternoon_sunday_school) }}</td>
              <td>{{ formatInt(summary.totals.youth) }}</td>
              <td>{{ formatInt(summary.totals.revival) }}</td>
              <td>{{ formatInt(summary.totals.bibleStudyTotal) }}</td>
              <td>{{ formatInt(summary.totals.totalAttendance) }}</td>
              <td>{{ formatInt(summary.totals.blessings) }}</td>
              <td>{{ formatInt(summary.totals.newcomers) }}</td>
              <td>{{ formatInt(summary.totals.childDedications) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>

    <div v-if="scopeType === 'branch'" class="ws-print space-y-6">
      <section v-for="sheet in sheets" :key="sheet.id" class="ws-sheet">
        <h2>
          APOSTOLIC FAITH CHURCH, {{ branchName.toUpperCase() }} — SUNDAY ATTENDANCE AND
          OTHER RECORDS
        </h2>
        <p class="text-center">
          Sunday {{ formatDate(sheet.service_date) }}
          <span v-if="sheet.bible_study_submitted === false">
            · Bible Study not yet submitted</span
          >
          <span v-if="sheet.teachers_conference_submitted === false">
            · Teachers Conf. register not yet submitted</span
          >
          <span v-if="sheet.teachers_conference_manual_submitted === false">
            · Teachers Conf. manual attendance not marked</span
          >
        </p>

        <!-- Prayer Room (own section, board Dec 2026) -->
        <template v-if="serviceByKey(sheet, 'prayer_room')">
          <h3>PRAYER ROOM</h3>
          <table v-table-standard>
            <thead>
              <tr>
                <th>Time</th>
                <th>Male</th>
                <th>Female</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in serviceByKey(sheet, 'prayer_room')!.rows"
                :key="row.category"
              >
                <td>{{ row.label }}</td>
                <td>{{ row.male ?? '—' }}</td>
                <td>{{ row.female ?? '—' }}</td>
                <td>{{ formatInt(rowTotal(row)) }}</td>
              </tr>
            </tbody>
          </table>
        </template>

        <!-- Sunday School Service -->
        <template v-if="serviceByKey(sheet, 'sunday_school')">
          <h3>SUNDAY SCHOOL SERVICE</h3>
          <p v-if="serviceByKey(sheet, 'sunday_school')!.lesson_number">
            Lesson: {{ serviceByKey(sheet, 'sunday_school')!.lesson_number
            }}<template v-if="serviceByKey(sheet, 'sunday_school')!.lesson_title">
              — {{ serviceByKey(sheet, 'sunday_school')!.lesson_title }}</template
            >
          </p>
          <table v-table-standard>
            <thead>
              <tr>
                <th>Class</th>
                <th>Male</th>
                <th>Female</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in serviceByKey(sheet, 'sunday_school')!.rows"
                :key="row.category"
              >
                <td>{{ row.label }}</td>
                <td>{{ row.male ?? '—' }}</td>
                <td>{{ row.female ?? '—' }}</td>
                <td>{{ rowTotal(row) }}</td>
              </tr>
              <tr>
                <td><strong>Total</strong></td>
                <td>
                  <strong>
                    {{
                      sumRows(
                        serviceByKey(sheet, 'sunday_school')!.rows.filter(
                          (r: PrintRow) => r.category !== 'newcomers',
                        ),
                      ).male ?? '—'
                    }}
                  </strong>
                </td>
                <td>
                  <strong>
                    {{
                      sumRows(
                        serviceByKey(sheet, 'sunday_school')!.rows.filter(
                          (r: PrintRow) => r.category !== 'newcomers',
                        ),
                      ).female ?? '—'
                    }}
                  </strong>
                </td>
                <td>
                  <strong>{{
                    sumRows(
                      serviceByKey(sheet, 'sunday_school')!.rows.filter(
                        (r: PrintRow) => r.category !== 'newcomers',
                      ),
                    ).total
                  }}</strong>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="serviceByKey(sheet, 'sunday_school')!.is_special">
            Special: {{ serviceByKey(sheet, 'sunday_school')!.special_note || '—' }}
          </p>
          <p v-if="serviceByKey(sheet, 'sunday_school')!.held === false">
            Not held this Sunday.
          </p>
        </template>

        <!-- Capability services -->
        <template
          v-for="key in [
            'elementary',
            'devotional_children',
            'devotional_adults',
            'afternoon_sunday_school',
            'youth',
            'revival',
          ]"
          :key="key"
        >
          <template v-if="serviceByKey(sheet, key)">
            <h3>{{ serviceByKey(sheet, key)!.session_name?.toUpperCase() }}</h3>
            <p
              v-if="
                ['elementary', 'afternoon_sunday_school'].includes(key) &&
                serviceByKey(sheet, key)!.lesson_number
              "
            >
              Lesson: {{ serviceByKey(sheet, key)!.lesson_number
              }}<template v-if="serviceByKey(sheet, key)!.lesson_title">
                — {{ serviceByKey(sheet, key)!.lesson_title }}</template
              >
            </p>
            <p
              v-if="
                ['devotional_children', 'devotional_adults', 'revival'].includes(key) &&
                serviceByKey(sheet, key)!.preacher_name
              "
            >
              Preacher: {{ serviceByKey(sheet, key)!.preacher_name }}
            </p>
            <p
              v-if="
                ['devotional_children', 'devotional_adults', 'revival'].includes(key) &&
                serviceByKey(sheet, key)!.sermon_topic
              "
            >
              Topic: {{ serviceByKey(sheet, key)!.sermon_topic }}
            </p>
            <p v-if="serviceByKey(sheet, key)!.special_note === 'Extended Sunday School'">
              Extended Sunday School — shares the Sunday School attendance above.
            </p>
            <p v-else-if="serviceByKey(sheet, key)!.held === false">
              Not held this Sunday.
            </p>
            <table v-table-standard v-else>
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Male</th>
                  <th>Female</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in serviceByKey(sheet, key)!.rows" :key="row.category">
                  <td>{{ row.label }}</td>
                  <td>{{ row.male ?? '—' }}</td>
                  <td>{{ row.female ?? '—' }}</td>
                  <td>{{ rowTotal(row) }}</td>
                </tr>
                <tr>
                  <td><strong>Total</strong></td>
                  <td>
                    <strong>
                      {{
                        sumRows(
                          serviceByKey(sheet, key)!.rows.filter(
                            (r: PrintRow) => r.category !== 'newcomers',
                          ),
                        ).male ?? '—'
                      }}
                    </strong>
                  </td>
                  <td>
                    <strong>
                      {{
                        sumRows(
                          serviceByKey(sheet, key)!.rows.filter(
                            (r: PrintRow) => r.category !== 'newcomers',
                          ),
                        ).female ?? '—'
                      }}
                    </strong>
                  </td>
                  <td>
                    <strong>{{
                      sumRows(
                        serviceByKey(sheet, key)!.rows.filter(
                          (r: PrintRow) => r.category !== 'newcomers',
                        ),
                      ).total
                    }}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-if="serviceByKey(sheet, key)!.is_special">
              Special: {{ serviceByKey(sheet, key)!.special_note || '—' }}
            </p>
          </template>
        </template>

        <!-- Previous Wednesday Bible Study (per centre) -->
        <template
          v-for="(bibleSvc, bIdx) in sheet.previousBibleStudy?.services ?? []"
          :key="bIdx"
        >
          <h3>
            BIBLE STUDY — {{ bibleSvc.centre_label || 'Church' }} ·
            {{ formatDate(sheet.previousBibleStudy!.service_date) }}
          </h3>
          <p v-if="bibleSvc.held === false">Not held.</p>
          <table v-table-standard v-else>
            <thead>
              <tr>
                <th>Group</th>
                <th>Male</th>
                <th>Female</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in bibleSvc.rows" :key="row.category">
                <td>{{ row.label }}</td>
                <td>{{ row.male ?? '—' }}</td>
                <td>{{ row.female ?? '—' }}</td>
                <td>{{ formatInt(rowTotal(row)) }}</td>
              </tr>
            </tbody>
          </table>
        </template>

        <h3>RECORD OF BLESSINGS</h3>
        <table v-table-standard>
          <thead>
            <tr>
              <th>Salvation</th>
              <th>Sanctification</th>
              <th>B.O.H</th>
              <th>Healing</th>
              <th>Re-anointing</th>
              <th>Others</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{{ sheet.salvation ?? '—' }}</td>
              <td>{{ sheet.sanctification ?? '—' }}</td>
              <td>{{ sheet.baptism_holy_ghost ?? '—' }}</td>
              <td>{{ sheet.healing ?? '—' }}</td>
              <td>{{ sheet.reanointing ?? '—' }}</td>
              <td>{{ sheet.other_count ?? '—' }}</td>
              <td>
                <strong>{{ blessingsTotal(sheet) }}</strong>
              </td>
            </tr>
          </tbody>
        </table>
        <table v-table-standard class="ws-counts-row">
          <thead>
            <tr>
              <th>Newcomers</th>
              <th>Child dedications</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{{ newcomersTotal(sheet) }}</td>
              <td>{{ childDedicationsCount(sheet) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  </div>
</template>
