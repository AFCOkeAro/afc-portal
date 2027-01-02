<script setup lang="ts">
import { COLLECTIONS, type CollectionName } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Prior-year CSV import (AFC-485).
 *
 * One page for every register the server validates: attendance, blessings,
 * people, finance plus the newer households, visitors and group/department
 * membership registers. Each card downloads the exact template the import
 * endpoint checks against (same source constant on both sides), then uploads
 * a filled copy. Importing is create-gated per register; downloading a
 * template only needs read.
 */
definePageMeta({ middleware: ['staff'] })

interface DomainCard {
  key:
    | 'attendance'
    | 'blessings'
    | 'people'
    | 'finance'
    | 'households'
    | 'visitors'
    | 'department_members'
  label: string
  description: string
  collection: CollectionName
  columns: string
}

interface ImportResult {
  domain: string
  data_year: number | null
  received: number
  imported: number
  updated: number
  skipped: number
  errors: Array<{ row: number; errors: string[] }>
  ledger?: string
}

const DOMAINS: readonly DomainCard[] = [
  {
    key: 'attendance',
    label: 'Attendance',
    description:
      'Service counts by branch, date, service type and category. Re-importing the same file updates counts instead of duplicating them.',
    collection: COLLECTIONS.attendanceSessions,
    columns:
      'branch_code, service_date, service_type, category, male, female, session_name',
  },
  {
    key: 'blessings',
    label: 'Blessings',
    description:
      'Blessings recorded by branch, date and type. The natural key is branch + date + type, so a repeat file is a skip or an update.',
    collection: COLLECTIONS.blessings,
    columns:
      'branch_code, service_date, blessing_type, other_label, male_count, female_count, notes',
  },
  {
    key: 'people',
    label: 'People',
    description:
      'New member records. People are deduplicated on email/phone or name + branch; an existing person is skipped, never overwritten.',
    collection: COLLECTIONS.people,
    columns:
      'branch_code, first_name, last_name, preferred_name, other_names, gender, date_of_birth, phone, email, address fields, membership_status, marital_status, education_level, employment_status and the other staff People fields — all 52 columns are in the Excel template with dropdowns',
  },
  {
    key: 'finance',
    label: 'Finance',
    description:
      'Monthly branch income, intervention and Faith City figures. The branch + month key means a re-import updates the same record.',
    collection: COLLECTIONS.branchFinancialRecords,
    columns: 'branch_code, month, income, intervention, faith_city, currency',
  },
  {
    key: 'households',
    label: 'Households',
    description:
      'Family households by branch. Re-importing the same household name in the same branch updates its details instead of creating a duplicate.',
    collection: COLLECTIONS.households,
    columns:
      'branch_code, household_name, address, phone, wedding_date, single_parent, notes',
  },
  {
    key: 'visitors',
    label: 'Visitors',
    description:
      'Visitor intake records with first-timer journey fields. Matched on branch + visit date + name + phone/email, so a re-import is a skip or an update.',
    collection: COLLECTIONS.visitors,
    columns:
      'branch_code, visit_date, first_name, last_name, email, phone, age_group, source, status, address, notes',
  },
  {
    key: 'department_members',
    label: 'Group & department members',
    description:
      'Puts existing people into groups or departments by department code and phone/email. The pair (person, group) is unique, so re-importing updates the role instead of duplicating membership.',
    collection: COLLECTIONS.peopleDepartments,
    columns:
      'branch_code, department_code, member_phone, member_email, role, joined_at, status',
  },
]

const api = useApi()
const rawRequest = useRequestFetch() as unknown as (
  url: string,
  options: {
    method: string
    body: ArrayBuffer
    headers: Record<string, string>
  },
) => Promise<ImportResult>
const permissions = usePermissions()

const visibleDomains = computed(() =>
  DOMAINS.filter((domain) => permissions.can(domain.collection, 'read')),
)

const selected = ref<DomainCard | null>(null)
const file = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const uploadError = ref('')
const result = ref<ImportResult | null>(null)

function openImport(domain: DomainCard): void {
  selected.value = domain
  file.value = null
  uploadError.value = ''
  result.value = null
}

function closeImport(): void {
  if (uploading.value) return
  selected.value = null
  file.value = null
}

function pickFile(input: EventTarget | null): void {
  const picked = (input as HTMLInputElement | null)?.files?.[0] ?? null
  uploadError.value = ''
  if (!picked) {
    file.value = null
    return
  }
  if (picked.size > 2 * 1024 * 1024) {
    uploadError.value = 'Choose a file under 2 MB.'
    return
  }
  const name = picked.name.toLowerCase()
  if (!name.endsWith('.csv') && !name.endsWith('.xlsx')) {
    uploadError.value = 'Choose a .csv or .xlsx file.'
    return
  }
  if (name.endsWith('.xlsx') && selected.value?.key !== 'people') {
    uploadError.value = 'The Excel template is only available for People.'
    return
  }
  file.value = picked
}

async function submitImport(): Promise<void> {
  if (!selected.value || !file.value || uploading.value) return
  uploading.value = true
  uploadError.value = ''
  result.value = null
  try {
    if (file.value.name.toLowerCase().endsWith('.xlsx')) {
      const buffer = await file.value.arrayBuffer()
      const response = await rawRequest(`/api/imports/${selected.value.key}`, {
        method: 'POST',
        body: buffer,
        headers: {
          'content-type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      })
      result.value = response
    } else {
      const csv = await file.value.text()
      const response = await api.post<ImportResult>(
        `/api/imports/${selected.value.key}`,
        { csv },
      )
      result.value = response
    }
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    uploadError.value =
      error.fields?.csv ?? error.message ?? 'Could not import that file.'
  } finally {
    uploading.value = false
  }
}

function resetResult(): void {
  result.value = null
  file.value = null
  if (fileInput.value) fileInput.value.value = ''
}
</script>

<template>
  <div>
    <SectionHubTabs group="admin" active="/imports" />
    <header class="mb-6">
      <h1 class="text-xl font-semibold">Data import</h1>
      <p class="mt-1 text-sm text-gray-500">
        Download the template for a register, fill it, then upload it. People uses an
        Excel workbook with required headers, branch and enum dropdowns and date checks;
        the other registers — including newer Households, Visitors and Group &amp;
        department members — use a CSV with a header and one example row. Every date cell
        in every template must use the exact sequence <strong>YYYY-MM-DD</strong>
        (for example 2025-10-05); other formats and impossible dates are rejected.
      </p>
    </header>

    <p v-if="visibleDomains.length === 0" class="text-sm text-gray-500">
      Your role does not hold a read grant on any importable register.
    </p>

    <div v-else class="grid gap-4 lg:grid-cols-2">
      <UCard v-for="domain in visibleDomains" :key="domain.key">
        <template #header>
          <div class="flex items-start justify-between gap-3">
            <div>
              <h2 class="text-base font-semibold">{{ domain.label }}</h2>
              <p class="mt-1 text-sm text-gray-500">{{ domain.description }}</p>
            </div>
            <UBadge color="neutral" variant="subtle"> {{ domain.key }}.csv </UBadge>
          </div>
        </template>

        <p class="font-mono text-xs break-words text-gray-500">{{ domain.columns }}</p>

        <div class="mt-4 flex flex-wrap gap-2">
          <UButton
            :to="
              domain.key === 'people'
                ? `/api/imports/${domain.key}/template?format=xlsx`
                : `/api/imports/${domain.key}/template`
            "
            external
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            :label="
              domain.key === 'people' ? 'Download Excel template' : 'Download template'
            "
          />
          <UButton
            v-if="permissions.can(domain.collection, 'create')"
            size="sm"
            icon="i-lucide-upload"
            label="Import file"
            @click="openImport(domain)"
          />
          <UBadge v-else color="neutral" variant="subtle" size="sm">
            Import needs create permission
          </UBadge>
        </div>
      </UCard>
    </div>

    <UModal
      :dismissible="false"
      :open="selected !== null"
      :title="
        selected
          ? `Import ${selected.label.toLowerCase()} ${selected.key === 'people' ? 'workbook' : 'CSV'}`
          : 'Import file'
      "
      :description="
        selected
          ? `Upload a filled copy of the ${selected.key} template (2 MB / 5,000 rows).`
          : ''
      "
      @update:open="!$event && closeImport()"
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            v-if="uploadError"
            color="error"
            variant="subtle"
            :description="uploadError"
          />

          <template v-if="!result">
            <UButton
              :to="
                selected
                  ? selected.key === 'people'
                    ? `/api/imports/${selected.key}/template?format=xlsx`
                    : `/api/imports/${selected.key}/template`
                  : undefined
              "
              external
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-download"
              label="Download the template first"
            />
            <input
              ref="fileInput"
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              class="block w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
              @change="pickFile($event.target)"
            />
            <p v-if="file" class="text-xs text-gray-500">
              {{ file.name }} · {{ Math.ceil(file.size / 1024) }} KB
            </p>
          </template>

          <template v-else>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xs text-gray-500">Received</p>
                <p class="text-xl font-semibold tabular-nums">{{ result.received }}</p>
              </div>
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xs text-gray-500">Imported</p>
                <p class="text-xl font-semibold tabular-nums text-green-600">
                  {{ result.imported }}
                </p>
              </div>
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xs text-gray-500">Updated</p>
                <p class="text-xl font-semibold tabular-nums">{{ result.updated }}</p>
              </div>
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xs text-gray-500">Skipped</p>
                <p class="text-xl font-semibold tabular-nums">{{ result.skipped }}</p>
              </div>
            </div>

            <p
              v-if="result.ledger === 'pending_migration_0014'"
              class="text-xs text-amber-600"
            >
              Rows were imported, but the provenance ledger is not available on this
              database. The counts above are still the truth for this batch.
            </p>

            <div v-if="result.errors.length > 0">
              <h3 class="text-sm font-semibold">
                {{ result.errors.length }} row{{ result.errors.length === 1 ? '' : 's' }}
                rejected
              </h3>
              <div
                class="mt-2 max-h-64 overflow-auto rounded-lg border border-gray-200 dark:border-gray-800"
              >
                <table v-table-standard class="min-w-full text-sm">
                  <thead
                    class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900"
                  >
                    <tr>
                      <th class="px-3 py-2">Row</th>
                      <th class="px-3 py-2">Problems</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                    <tr v-for="row in result.errors" :key="row.row">
                      <td class="px-3 py-2 font-mono text-xs">{{ row.row }}</td>
                      <td class="px-3 py-2">{{ row.errors.join('; ') }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <p v-else class="text-sm text-green-600">Every row passed validation.</p>
          </template>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <template v-if="!result">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              :disabled="uploading"
              @click="closeImport()"
            />
            <UButton
              label="Import"
              icon="i-lucide-upload"
              :loading="uploading"
              :disabled="!file"
              @click="submitImport()"
            />
          </template>
          <template v-else>
            <UButton
              color="neutral"
              variant="ghost"
              label="Import another"
              @click="resetResult()"
            />
            <UButton label="Done" @click="closeImport()" />
          </template>
        </div>
      </template>
    </UModal>
  </div>
</template>
