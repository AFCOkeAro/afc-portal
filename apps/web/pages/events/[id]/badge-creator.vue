<script setup lang="ts">
/**
 * Badge creator + layout designer + test print (Dec 2026).
 * Edits the event badge template (label size, QR/name positions, font,
 * branch/team visibility), previews at the actual label dimensions, saves
 * to the event template used by the print agent and browser badge page.
 */
import BadgeLayout from '~/components/BadgeLayout.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const id = String(route.params.id ?? '')

const name = ref('Test Participant')
const ticket = ref('TEST-0000')
const branch = ref('Oke Aro')
const team = ref('Gold')
const category = ref('Youth')
const showQr = ref(true)
const showCode = ref(true)
const showCategory = ref(true)

interface BadgeTemplate {
  label_width_mm: number
  label_height_mm: number
  qr_x_mm: number
  qr_y_mm: number
  qr_cell: number
  name_x_mm: number
  name_y_mm: number
  name_font: string
  show_branch: boolean
  show_team: boolean
}

const template = reactive<BadgeTemplate>({
  label_width_mm: 60,
  label_height_mm: 40,
  qr_x_mm: 3,
  qr_y_mm: 9,
  qr_cell: 6,
  name_x_mm: 27,
  name_y_mm: 18,
  name_font: '3',
  show_branch: true,
  show_team: true,
})
const loading = ref(true)
const saving = ref(false)
const notice = ref('')
const error = ref('')

onMounted(async () => {
  try {
    const res = await api.get<{ data: Partial<BadgeTemplate> }>(
      `/api/events/${id}/print-template`,
    )
    Object.assign(template, res.data ?? {})
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Could not load the badge template'
  } finally {
    loading.value = false
  }
})

const fontOptions = [
  { label: 'Small (1)', value: '1' },
  { label: 'Compact (2)', value: '2' },
  { label: 'Normal (3)', value: '3' },
  { label: 'Large (4)', value: '4' },
  { label: 'Extra large (5)', value: '5' },
]

function layoutQuery(): Record<string, string> {
  return {
    lw: String(template.label_width_mm),
    lh: String(template.label_height_mm),
    qx: String(template.qr_x_mm),
    qy: String(template.qr_y_mm),
    qc: String(template.qr_cell),
    nx: String(template.name_x_mm),
    ny: String(template.name_y_mm),
    nf: template.name_font,
    sb: template.show_branch ? '1' : '0',
    st: template.show_team ? '1' : '0',
  }
}

const badgeUrl = computed(() => {
  const params = new URLSearchParams({
    ticket: ticket.value || 'TEST-0000',
    name: name.value || 'Guest',
    event: 'Test print — badge designer',
    category: category.value,
    branch: branch.value,
    team: team.value,
    qr: showQr.value ? '1' : '0',
    code: showCode.value ? '1' : '0',
    category_print: showCategory.value ? '1' : '0',
    ...layoutQuery(),
  })
  return `/events/${id}/badge?${params.toString()}`
})

async function saveTemplate(): Promise<void> {
  saving.value = true
  notice.value = ''
  error.value = ''
  try {
    await api.put(`/api/events/${id}/print-template`, { ...template })
    notice.value = 'Badge layout saved — the print agent and badge page will use it.'
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : 'Could not save the badge layout'
  } finally {
    saving.value = false
  }
}

function testPrint(): void {
  window.open(badgeUrl.value, '_blank', 'noopener')
}
</script>

<template>
  <div class="mx-auto max-w-6xl p-4">
    <PageHeader
      title="Badge designer — layout & test print"
      description="Move the QR, name, branch and team, set the label size, preview at actual size and test print. Nothing is recorded."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          label="Print queue"
          :to="`/events/${id}/print-queue`"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          label="Event"
          :to="`/events/${id}`"
        />
      </template>
    </PageHeader>

    <UAlert
      v-if="error"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Something went wrong"
      :description="error"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />

    <div class="mt-4 grid gap-6 lg:grid-cols-2">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-semibold">Designer</h2>
            <UBadge color="neutral" variant="subtle">
              {{ template.label_width_mm }}×{{ template.label_height_mm }}mm
            </UBadge>
          </div>
        </template>
        <div v-if="loading" class="flex justify-center py-8">
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>
        <div v-else class="space-y-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Name on badge">
              <UInput v-model="name" class="w-full" />
            </UFormField>
            <UFormField label="Ticket code (QR payload)">
              <UInput v-model="ticket" class="w-full font-mono" />
            </UFormField>
            <UFormField label="Branch">
              <UInput v-model="branch" placeholder="e.g. Oke Aro" class="w-full" />
            </UFormField>
            <UFormField label="Team">
              <UInput v-model="team" placeholder="e.g. Gold" class="w-full" />
            </UFormField>
            <UFormField label="Category (fallback line)">
              <UInput v-model="category" placeholder="e.g. Youth" class="w-full" />
            </UFormField>
          </div>

          <fieldset class="flex flex-wrap gap-4 text-sm">
            <legend class="font-semibold">Include on badge</legend>
            <label class="flex items-center gap-1.5">
              <input v-model="showQr" type="checkbox" /> QR code
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="showCode" type="checkbox" /> Ticket code text
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_branch" type="checkbox" /> Branch
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_team" type="checkbox" /> Team
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="showCategory" type="checkbox" /> Category
            </label>
          </fieldset>

          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <h3 class="mb-2 text-sm font-semibold">Paper & positions (mm)</h3>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <UFormField label="Label width">
                <UInput
                  v-model.number="template.label_width_mm"
                  type="number"
                  min="20"
                  max="150"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Label height">
                <UInput
                  v-model.number="template.label_height_mm"
                  type="number"
                  min="15"
                  max="150"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Name font">
                <USelect
                  v-model="template.name_font"
                  :items="fontOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="QR X">
                <UInput
                  v-model.number="template.qr_x_mm"
                  type="number"
                  min="0"
                  max="145"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="QR Y">
                <UInput
                  v-model.number="template.qr_y_mm"
                  type="number"
                  min="0"
                  max="145"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="QR size (cell)">
                <UInput
                  v-model.number="template.qr_cell"
                  type="number"
                  min="2"
                  max="12"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Name X">
                <UInput
                  v-model.number="template.name_x_mm"
                  type="number"
                  min="0"
                  max="145"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Name Y">
                <UInput
                  v-model.number="template.name_y_mm"
                  type="number"
                  min="0"
                  max="145"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>

          <div class="flex flex-wrap gap-2">
            <UButton
              icon="i-lucide-save"
              label="Save layout"
              :loading="saving"
              @click="saveTemplate"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-printer"
              label="Test print"
              @click="testPrint"
            />
            <UButton
              color="neutral"
              variant="outline"
              label="Print queue"
              :to="`/events/${id}/print-queue`"
            />
          </div>
          <p class="text-xs text-gray-500">
            The preview shows the label at its real millimetre size (60×40mm default).
            Saving updates the print agent and browser badge print. Test print opens the
            badge page with these unsaved positions.
          </p>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">
            Preview — {{ template.label_width_mm }}×{{ template.label_height_mm }}mm
          </h2>
        </template>
        <div class="overflow-auto rounded-lg bg-gray-100 p-4 dark:bg-gray-950">
          <div class="mx-auto w-max">
            <BadgeLayout
              event-name="Test print — badge designer"
              :registrant-name="name"
              :category="showCategory ? category : ''"
              :ticket-code="ticket"
              :branch="template.show_branch ? branch : null"
              :team="template.show_team ? team : null"
              :show-qr="showQr"
              :show-code="showCode"
              :show-category="showCategory"
              :label-width-mm="template.label_width_mm"
              :label-height-mm="template.label_height_mm"
              :qr-x="template.qr_x_mm"
              :qr-y="template.qr_y_mm"
              :qr-cell="template.qr_cell"
              :name-x="template.name_x_mm"
              :name-y="template.name_y_mm"
              :name-font="template.name_font"
              :show-branch="template.show_branch"
              :show-team="template.show_team"
            />
          </div>
        </div>
      </UCard>
    </div>
  </div>
</template>
