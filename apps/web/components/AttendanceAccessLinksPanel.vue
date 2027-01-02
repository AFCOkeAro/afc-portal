<script setup lang="ts">
const api = useApi()
const permissions = usePermissions()
const config = useRuntimeConfig()

const canBranches = computed(() => permissions.can('branches', 'update'))
const canZones = computed(() => permissions.can('zones', 'update'))
const canAny = computed(() => canBranches.value || canZones.value)

const generatedBase = ref('')
const publicLink = computed(() => {
  if (generatedBase.value) return generatedBase.value
  const configured = String(config.public?.siteUrl ?? '')
    .trim()
    .replace(/\/+$/, '')
  if (configured) return `${configured}/attendance/weekly`
  if (import.meta.client) return `${window.location.origin}/attendance/weekly`
  return '/attendance/weekly'
})

interface CodeRow {
  id: string
  kind: 'branch' | 'zone'
  name: string
  code: string
  pin: string
  link: string
}
const rows = ref<CodeRow[]>([])
const activeTarget = ref<'branches' | 'zones' | null>(null)
const loading = ref<'branches' | 'zones' | ''>('')
const error = ref('')
const notice = ref('')

async function generate(target: 'branches' | 'zones'): Promise<void> {
  loading.value = target
  error.value = ''
  notice.value = ''
  try {
    const res = await api.post<{
      data: { target: string; public_link: string; rows: CodeRow[] }
    }>('/api/attendance/sheets/access-codes', { target })
    generatedBase.value = res.data.public_link || ''
    rows.value = res.data.rows ?? []
    activeTarget.value = target
    notice.value =
      target === 'branches'
        ? `Generated ${rows.value.length} branch code${rows.value.length === 1 ? '' : 's'}. Copy/download them now — PINs are shown once.`
        : `Generated ${rows.value.length} zone code${rows.value.length === 1 ? '' : 's'}. Copy/download them now — PINs are shown once.`
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Could not generate attendance codes'
  } finally {
    loading.value = ''
  }
}

async function copyText(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value)
    notice.value = `${label} copied.`
  } catch {
    notice.value = `Copy failed — select and copy: ${value}`
  }
}

function copyRow(row: CodeRow): void {
  const text = `${row.kind === 'zone' ? 'Zone' : 'Branch'}: ${row.name}\nCode: ${row.code}\nPIN: ${row.pin}\nLink: ${row.link}`
  void copyText(text, `${row.name} details`)
}

function downloadCodes(): void {
  if (rows.value.length === 0) return
  downloadCsv(
    `${activeTarget.value === 'zones' ? 'zone' : 'branch'}-attendance-codes-${new Date().toISOString().slice(0, 10)}.csv`,
    ['kind', 'name', 'code', 'pin', 'public_link'],
    rows.value.map((row: CodeRow) => [row.kind, row.name, row.code, row.pin, row.link]),
  )
}
</script>

<template>
  <UCard v-if="canAny">
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-sm font-semibold">Usher weekly attendance links &amp; codes</h2>
        <UBadge color="info" variant="subtle">Public link</UBadge>
      </div>
    </template>
    <p class="text-sm text-gray-600 dark:text-gray-400">
      Ushers open the public weekly attendance page, enter their branch/zone code and PIN,
      then record this week or view past records. The page also carries the conference
      centre sheet (Prayer / AVS / Conference — male and female only). A zone code can
      view and submit for any branch in that zone. Share the public link with the codes:
      <a
        :href="publicLink"
        target="_blank"
        rel="noopener"
        class="font-medium text-primary-700 underline underline-offset-2 dark:text-afc-300"
      >
        {{ publicLink }}
      </a>
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        icon="i-lucide-copy"
        label="Copy link"
        class="ml-1 align-middle"
        @click="copyText(publicLink, 'Public link')"
      />
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <UButton
        v-if="canBranches"
        icon="i-lucide-key-round"
        label="Generate all branch codes"
        :loading="loading === 'branches'"
        @click="generate('branches')"
      />
      <UButton
        v-if="canZones"
        color="neutral"
        variant="outline"
        icon="i-lucide-map"
        label="Generate all zone codes"
        :loading="loading === 'zones'"
        @click="generate('zones')"
      />
    </div>
    <UAlert
      v-if="error"
      class="mt-3"
      color="error"
      variant="subtle"
      title="Could not generate codes"
      :description="error"
    />
    <UAlert v-if="notice" class="mt-3" color="success" variant="subtle" :title="notice" />
    <div v-if="rows.length > 0" class="mt-4">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
          {{ activeTarget === 'zones' ? 'Zone' : 'Branch' }} codes (shown once)
        </h3>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Download CSV"
          @click="downloadCodes"
        />
      </div>
      <div class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th class="px-2 py-1.5 font-medium">Name</th>
              <th class="px-2 py-1.5 font-medium">Code</th>
              <th class="px-2 py-1.5 font-medium">PIN</th>
              <th class="px-2 py-1.5 font-medium">Public link</th>
              <th class="px-2 py-1.5 font-medium">Copy</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in rows" :key="row.id">
              <td class="px-2 py-2 font-medium">{{ row.name }}</td>
              <td class="px-2 py-2 font-mono text-xs">{{ row.code || '—' }}</td>
              <td class="px-2 py-2 font-mono text-xs font-semibold">{{ row.pin }}</td>
              <td class="px-2 py-2">
                <a
                  :href="row.link"
                  target="_blank"
                  rel="noopener"
                  class="text-xs text-primary-700 underline dark:text-afc-300"
                >
                  {{ row.link }}
                </a>
              </td>
              <td class="px-2 py-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-copy"
                  aria-label="Copy code and PIN"
                  @click="copyRow(row)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </UCard>
</template>
