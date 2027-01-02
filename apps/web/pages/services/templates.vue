<script setup lang="ts">
import {
  COLLECTIONS,
  WORSHIP_TEMPLATES,
  worshipTemplateDuration,
  worshipTemplateNotes,
  type WorshipTemplate,
} from '@afc/shared'
import type { BranchSummary } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

/**
 * Worship planner templates (AFC-870, editable in 0305).
 *
 * Ten base orders of service live in code; edits are saved as per-template
 * overrides and loaded from /api/services/templates. Planning a service
 * still reuses the ordinary POST /api/services row with items carried as
 * notes (staging DDL is frozen for the base catalogue; only the override
 * table is new).
 */

const api = useApi()
const permissions = usePermissions()

const templates = ref<WorshipTemplate[]>(
  WORSHIP_TEMPLATES.map((template) => ({
    ...template,
    items: template.items.map((item) => ({ ...item })),
  })),
)
const expandedId = ref<string | null>(null)
const planId = ref<string | null>(null)
const planBranch = ref('')
const planDate = ref(new Date().toISOString().slice(0, 10))
const planError = ref('')
const planning = ref(false)

const editId = ref<string | null>(null)
const editForm = ref({
  name: '',
  description: '',
  serviceType: 'sunday' as WorshipTemplate['serviceType'],
  items: [] as Array<{ title: string; durationMin: number }>,
})
const editError = ref('')
const savingTemplate = ref(false)
const notice = ref('')

const serviceTypeOptions = [
  { label: 'Sunday', value: 'sunday' },
  { label: 'Midweek', value: 'midweek' },
  { label: 'Special', value: 'special' },
  { label: 'Camp', value: 'camp' },
]

const canEdit = computed(() => permissions.can(COLLECTIONS.sundayServices, 'update'))

async function loadTemplates(): Promise<void> {
  try {
    const res = await api.get<{
      data: Array<WorshipTemplate & { durationMin?: number }>
    }>('/api/services/templates')
    if (Array.isArray(res.data) && res.data.length > 0) {
      templates.value = res.data.map(({ durationMin: _durationMin, ...template }) => ({
        ...template,
        items: template.items.map((item) => ({ ...item })),
      }))
    }
  } catch {
    // Built-in templates remain available if the override read fails.
  }
}

/** Template under planning. */
const planTemplate = computed(() =>
  planId.value
    ? templates.value.find((template: WorshipTemplate) => template.id === planId.value)
    : undefined,
)
const planMinutes = computed(() =>
  planTemplate.value ? worshipTemplateDuration(planTemplate.value) : 0,
)
const plannedLink = ref<string | null>(null)

/** Table columns (board Dec 2026): toggleable + exported (catalogue set). */
const worshipTemplateColumns: TableColumnDef<WorshipTemplate>[] = [
  { key: 'name', label: 'Name', value: (r) => r.name ?? '' },
  { key: 'items', label: 'Items', value: (r) => r.items.length },
  { key: 'duration', label: 'Duration (min)', value: (r) => worshipTemplateDuration(r) },
  {
    key: 'description',
    label: 'Description',
    defaultVisible: false,
    value: (r) => r.description ?? '',
  },
]
const {
  visibleKeys: worshipTemplateVisibleKeys,
  orderedVisibleColumns: worshipTemplateVisibleColumns,
  isVisible: worshipTemplateColumnVisible,
} = useColumnVisibility('service-templates', worshipTemplateColumns)

/** Export the template catalogue with the visible columns. */
function exportWorshipTemplatesCsv(): void {
  const cols: TableColumnDef<WorshipTemplate>[] = worshipTemplateVisibleColumns.value
  downloadCsv(
    `service-templates-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    [...templates.value].map((r) => cols.map((c) => c.value?.(r) ?? '')),
  )
}

const branches = await useAsyncData('worship-template-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

const branchOptions = computed(() => [
  { label: 'Choose a branch', value: '' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const canPlan = computed(() => permissions.can(COLLECTIONS.sundayServices, 'create'))

function toggle(template: WorshipTemplate): void {
  expandedId.value = expandedId.value === template.id ? null : template.id
}

function closePlanner(open: boolean): void {
  if (!open) planId.value = null
}

function startPlan(template: WorshipTemplate): void {
  planId.value = template.id
  planBranch.value = ''
  planError.value = ''
  plannedLink.value = null
  planDate.value = new Date().toISOString().slice(0, 10)
}

async function submitPlan(): Promise<void> {
  const template = planTemplate.value
  if (!template) return
  planError.value = ''
  plannedLink.value = null
  if (!planBranch.value) {
    planError.value = 'Choose a branch for the planned service.'
    return
  }
  planning.value = true
  try {
    const created = await api.post<{ data: { id: string } }>('/api/services', {
      branch: planBranch.value,
      service_date: planDate.value,
      service_type: template.serviceType,
      theme: template.name,
      notes: worshipTemplateNotes(template),
      status: 'planned',
    })
    const createdId = String(
      (created as unknown as { data: { id: string } }).data?.id ??
        (created as unknown as { id: string }).id ??
        '',
    )
    plannedLink.value = createdId ? `/services/${createdId}` : '/services'
    planId.value = null
  } catch (error) {
    planError.value =
      error instanceof Error ? error.message : 'Could not plan the service.'
  } finally {
    planning.value = false
  }
}

function closeEdit(open: boolean): void {
  if (!open) editId.value = null
}

function startEdit(template: WorshipTemplate): void {
  editId.value = template.id
  editError.value = ''
  editForm.value = {
    name: template.name,
    description: template.description,
    serviceType: template.serviceType,
    items: template.items.map((item) => ({ ...item })),
  }
}

function addItem(): void {
  editForm.value.items.push({ title: '', durationMin: 5 })
}

function removeItem(index: number): void {
  editForm.value.items.splice(index, 1)
}

function moveItem(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= editForm.value.items.length) return
  const rows = [...editForm.value.items]
  const [row] = rows.splice(index, 1)
  if (row) rows.splice(target, 0, row)
  editForm.value.items = rows
}

async function saveTemplate(): Promise<void> {
  if (!editId.value) return
  editError.value = ''
  if (editForm.value.name.trim() === '') {
    editError.value = 'Name the template.'
    return
  }
  if (editForm.value.items.some((item: { title: string }) => item.title.trim() === '')) {
    editError.value = 'Every item needs a title.'
    return
  }
  savingTemplate.value = true
  try {
    await api.patch(`/api/services/templates/${editId.value}`, {
      name: editForm.value.name.trim(),
      description: editForm.value.description.trim(),
      serviceType: editForm.value.serviceType,
      items: editForm.value.items.map((item: { title: string; durationMin: number }) => ({
        title: item.title.trim(),
        durationMin: Math.max(1, Math.round(Number(item.durationMin) || 1)),
      })),
    })
    editId.value = null
    notice.value = 'Template saved.'
    await loadTemplates()
  } catch (cause) {
    editError.value =
      (cause as { message?: string }).message ?? 'Could not save the template'
  } finally {
    savingTemplate.value = false
  }
}

onMounted(() => {
  void loadTemplates()
})
</script>

<template>
  <div>
    <PageHeader
      title="Worship planner templates"
      description="Ten orders of service. Open one to see its items, edit it, or plan a service from it — the ordinary service row with the item list carried as notes."
    >
      <template #actions>
        <UButton
          to="/services"
          color="neutral"
          variant="ghost"
          size="sm"
          label="Services"
          icon="i-lucide-arrow-left"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="office" active="/services/templates" />

    <PermissionGate :collection="COLLECTIONS.sundayServices" action="read">
      <UAlert
        v-if="plannedLink"
        class="mb-4"
        color="success"
        variant="subtle"
        title="Service planned"
        description="The service row carries the template items as notes."
      >
        <template #actions>
          <UButton :to="plannedLink" size="xs" label="Open service" />
        </template>
      </UAlert>
      <UAlert
        v-if="notice"
        class="mb-4"
        color="success"
        variant="subtle"
        :title="notice"
      />

      <UCard>
        <div class="mb-4 flex flex-wrap justify-end gap-2">
          <ColumnVisibilityMenu
            v-model="worshipTemplateVisibleKeys"
            :columns="worshipTemplateColumns"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export CSV"
            aria-label="Export service templates as CSV"
            @click="exportWorshipTemplatesCsv"
          />
        </div>

        <div class="overflow-x-auto">
          <table
            v-table-standard
            class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
          >
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th
                  v-if="worshipTemplateColumnVisible('name')"
                  class="px-3 py-2 font-medium"
                >
                  Name
                </th>
                <th
                  v-if="worshipTemplateColumnVisible('items')"
                  class="px-3 py-2 font-medium"
                >
                  Items
                </th>
                <th
                  v-if="worshipTemplateColumnVisible('duration')"
                  class="px-3 py-2 font-medium"
                >
                  Duration
                </th>
                <th
                  v-if="worshipTemplateColumnVisible('description')"
                  class="px-3 py-2 font-medium"
                >
                  Description
                </th>
                <th class="px-3 py-2"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="template in templates" :key="template.id">
                <tr class="hover:bg-gray-50 dark:hover:bg-gray-900/60">
                  <td v-if="worshipTemplateColumnVisible('name')" class="px-3 py-3">
                    <button
                      type="button"
                      class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                      @click="toggle(template)"
                    >
                      {{ template.name }}
                    </button>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      {{ template.description }}
                    </p>
                  </td>
                  <td
                    v-if="worshipTemplateColumnVisible('items')"
                    class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
                  >
                    {{ template.items.length }}
                  </td>
                  <td
                    v-if="worshipTemplateColumnVisible('duration')"
                    class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
                  >
                    {{ worshipTemplateDuration(template) }} min
                  </td>
                  <td
                    v-if="worshipTemplateColumnVisible('description')"
                    class="px-3 py-3 text-gray-600 dark:text-gray-300"
                  >
                    {{ template.description || '—' }}
                  </td>
                  <td class="px-3 py-3 text-right">
                    <div class="flex justify-end gap-2">
                      <UButton
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        :label="expandedId === template.id ? 'Hide' : 'Items'"
                        @click="toggle(template)"
                      />
                      <UButton
                        v-if="canEdit"
                        color="neutral"
                        variant="outline"
                        size="xs"
                        icon="i-lucide-pencil"
                        label="Edit"
                        @click="startEdit(template)"
                      />
                      <PermissionGate
                        :collection="COLLECTIONS.sundayServices"
                        action="create"
                      >
                        <UButton
                          color="primary"
                          variant="outline"
                          size="xs"
                          label="Plan service"
                          :disabled="!canPlan"
                          @click="startPlan(template)"
                        />
                      </PermissionGate>
                    </div>
                  </td>
                </tr>
                <tr v-if="expandedId === template.id">
                  <td colspan="5" class="bg-gray-50 px-6 py-3 dark:bg-gray-900/60">
                    <ol
                      class="list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300"
                    >
                      <li v-for="(item, index) in template.items" :key="index">
                        {{ item.title }}
                        <span class="text-xs tabular-nums text-gray-500"
                          >· {{ item.durationMin }} min</span
                        >
                      </li>
                    </ol>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </UCard>

      <UModal
        :dismissible="false"
        :open="planId !== null"
        title="Plan a service from template"
        description="Pick a branch and a date — the template items are carried as notes."
        @update:open="closePlanner"
      >
        <template #body>
          <div v-if="planId" class="space-y-3">
            <p class="text-sm text-gray-600 dark:text-gray-300">
              {{ planTemplate?.name }} ·
              {{ planMinutes }}
              min · type {{ planTemplate?.serviceType }}
            </p>
            <UFormField label="Branch">
              <EntitySelect
                v-model="planBranch"
                :items="branchOptions"
                placeholder="Choose a branch…"
                aria-label="Branch for the planned service"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Service date">
              <UInput v-model="planDate" type="date" class="w-full" />
            </UFormField>
            <UAlert
              v-if="planError"
              color="error"
              variant="subtle"
              title="Could not plan the service"
              :description="planError"
            />
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="planId = null"
            />
            <UButton
              color="primary"
              label="Plan service"
              :loading="planning"
              :disabled="!canPlan"
              @click="submitPlan()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        :open="editId !== null"
        title="Edit service template"
        description="Update the order of service; future plans use the edited items."
        @update:open="closeEdit"
      >
        <template #body>
          <div v-if="editId" class="space-y-3">
            <UFormField label="Template name">
              <UInput v-model="editForm.name" class="w-full" />
            </UFormField>
            <UFormField label="Description">
              <UTextarea v-model="editForm.description" :rows="2" class="w-full" />
            </UFormField>
            <UFormField label="Service type">
              <USelect
                v-model="editForm.serviceType"
                :items="serviceTypeOptions"
                class="w-full"
              />
            </UFormField>
            <div>
              <div class="mb-2 flex items-center justify-between">
                <span class="text-sm font-medium">Order of service</span>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-plus"
                  label="Add item"
                  @click="addItem"
                />
              </div>
              <div class="space-y-2">
                <div
                  v-for="(item, index) in editForm.items"
                  :key="index"
                  class="grid gap-2 rounded-lg border border-gray-200 p-2 sm:grid-cols-[1fr_100px_auto] dark:border-gray-800"
                >
                  <UInput
                    v-model="item.title"
                    placeholder="Item title"
                    class="w-full"
                    :aria-label="`Item ${index + 1} title`"
                  />
                  <UInput
                    v-model.number="item.durationMin"
                    type="number"
                    min="1"
                    class="w-full"
                    :aria-label="`Item ${index + 1} minutes`"
                  />
                  <div class="flex items-center gap-1">
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-arrow-up"
                      :disabled="index === 0"
                      aria-label="Move item up"
                      @click="moveItem(index, -1)"
                    />
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-arrow-down"
                      :disabled="index === editForm.items.length - 1"
                      aria-label="Move item down"
                      @click="moveItem(index, 1)"
                    />
                    <UButton
                      size="xs"
                      color="error"
                      variant="ghost"
                      icon="i-lucide-x"
                      :disabled="editForm.items.length <= 1"
                      aria-label="Remove item"
                      @click="removeItem(index)"
                    />
                  </div>
                </div>
              </div>
            </div>
            <UAlert
              v-if="editError"
              color="error"
              variant="subtle"
              title="Could not save the template"
              :description="editError"
            />
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="editId = null"
            />
            <UButton
              color="primary"
              label="Save template"
              :loading="savingTemplate"
              @click="saveTemplate"
            />
          </div>
        </template>
      </UModal>
    </PermissionGate>
  </div>
</template>
