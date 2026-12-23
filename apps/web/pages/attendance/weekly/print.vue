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
  rows: PrintRow[]
}
interface PrintSheet {
  id: string
  service_date: string
  kind: string
  special_program: string | null
  child_dedication_count?: number | null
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
const toDate = ref(
  typeof route.query.to === 'string'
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
  if (Array.isArray(sheet.newcomers)) return sheet.newcomers.length
  return sheet.services.reduce(
    (sum, s) =>
      sum +
      rowsOf(s, 'newcomers').reduce((acc: number, r: PrintRow) => acc + rowTotal(r), 0),
    0,
  )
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
      v-if="error"
      class="mb-4 print:hidden"
      color="error"
      variant="subtle"
      title="Could not load attendance sheets"
      :description="error.message"
    />
    <p v-if="!pending && sheets.length === 0" class="print:hidden">
      No Sunday sheets found for {{ branchName }} between {{ formatDate(fromDate) }} and
      {{ formatDate(toDate) }}. Record them on the weekly page first.
    </p>

    <div class="ws-print space-y-6">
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
          <table>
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
          <table>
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
            'youth',
            'revival',
          ]"
          :key="key"
        >
          <template v-if="serviceByKey(sheet, key)">
            <h3>{{ serviceByKey(sheet, key)!.session_name?.toUpperCase() }}</h3>
            <p v-if="serviceByKey(sheet, key)!.special_note === 'Extended Sunday School'">
              Extended Sunday School — shares the Sunday School attendance above.
            </p>
            <p v-else-if="serviceByKey(sheet, key)!.held === false">
              Not held this Sunday.
            </p>
            <table v-else>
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
          <table v-else>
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
        <table>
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
        <p v-if="(sheet.child_dedication_count ?? 0) > 0">
          <strong>Child dedications:</strong> {{ sheet.child_dedication_count }}
        </p>
        <p><strong>Newcomers:</strong> {{ newcomersTotal(sheet) }}</p>
      </section>
    </div>
  </div>
</template>
