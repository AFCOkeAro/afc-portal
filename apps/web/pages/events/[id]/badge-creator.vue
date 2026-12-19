<script setup lang="ts">
/**
 * Badge creator + layout designer + test print (Dec 2026).
 * Edits the event badge template (label size, QR/name positions, fonts,
 * visibility toggles and tokenised extra lines), previews at the actual
 * label dimensions, saves to the event template used by the print agent
 * and browser badge page.
 */
import {
  DEFAULT_BADGE_TEMPLATE,
  normalizeBadgeExtraLines,
  type BadgeExtraLine,
} from '@afc/shared'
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
const roomCode = ref('A1')
const roomName = ref('Flat A1')

interface BadgeTemplate {
  label_width_mm: number
  label_height_mm: number
  qr_x_mm: number
  qr_y_mm: number
  qr_cell: number
  name_x_mm: number
  name_y_mm: number
  name_font: string
  name_font_family: string
  name_bold: boolean
  show_event: boolean
  show_name: boolean
  show_qr: boolean
  show_code: boolean
  show_branch: boolean
  show_team: boolean
  show_category: boolean
  extra_lines: BadgeExtraLine[]
}

const template = reactive<BadgeTemplate>({
  ...DEFAULT_BADGE_TEMPLATE,
  extra_lines: [],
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
    const data = res.data ?? {}
    Object.assign(template, data)
    template.extra_lines = normalizeBadgeExtraLines(data.extra_lines)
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
const familyOptions = [
  { label: 'Sans serif', value: 'sans' },
  { label: 'Serif', value: 'serif' },
  { label: 'Monospace', value: 'mono' },
]
const alignOptions = [
  { label: 'Left', value: 'left' },
  { label: 'Centre', value: 'center' },
  { label: 'Right', value: 'right' },
]
const tokenList = [
  '{event_name}',
  '{name}',
  '{ticket_code}',
  '{branch}',
  '{team}',
  '{category}',
  '{room_code}',
  '{room_name}',
]

function addLine(): void {
  template.extra_lines.push({
    text: '{branch} • {team}',
    x_mm: template.name_x_mm,
    y_mm: Math.min(Math.max(0, template.label_height_mm - 4), template.name_y_mm + 18),
    width_mm: Math.max(8, template.label_width_mm - template.name_x_mm - 1.5),
    font_size_mm: 2.8,
    align: 'center',
    font_family: 'sans',
    bold: true,
  })
}

function removeLine(index: number): void {
  template.extra_lines.splice(index, 1)
}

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
    nff: template.name_font_family,
    nb: template.name_bold ? '1' : '0',
    sq: template.show_qr ? '1' : '0',
    sc: template.show_code ? '1' : '0',
    sb: template.show_branch ? '1' : '0',
    st: template.show_team ? '1' : '0',
    se: template.show_event ? '1' : '0',
    sn: template.show_name ? '1' : '0',
    sk: template.show_category ? '1' : '0',
    ln: JSON.stringify(template.extra_lines),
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
    room_code: roomCode.value,
    room_name: roomName.value,
    ...layoutQuery(),
  })
  return `/events/${id}/badge?${params.toString()}`
})

async function saveTemplate(): Promise<void> {
  saving.value = true
  notice.value = ''
  error.value = ''
  try {
    await api.put(`/api/events/${id}/print-template`, {
      ...template,
      extra_lines: template.extra_lines,
    })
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
      description="Design the badge freely: move the QR and name, choose fonts and alignment, toggle sections and add custom tokenised lines. Test print uses the same layout. Nothing is recorded."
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
            <UFormField label="Room code">
              <UInput v-model="roomCode" placeholder="e.g. A1" class="w-full" />
            </UFormField>
            <UFormField label="Room name">
              <UInput v-model="roomName" placeholder="e.g. Flat A1" class="w-full" />
            </UFormField>
          </div>

          <fieldset class="flex flex-wrap gap-4 text-sm">
            <legend class="font-semibold">Show on badge</legend>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_event" type="checkbox" /> Event title
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_name" type="checkbox" /> Name block
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_qr" type="checkbox" /> QR code
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_code" type="checkbox" /> Ticket code
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_branch" type="checkbox" /> Branch
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_team" type="checkbox" /> Team
            </label>
            <label class="flex items-center gap-1.5">
              <input v-model="template.show_category" type="checkbox" /> Category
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
              <UFormField label="Name size">
                <USelect
                  v-model="template.name_font"
                  :items="fontOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Name font style">
                <USelect
                  v-model="template.name_font_family"
                  :items="familyOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Name weight">
                <UCheckbox v-model="template.name_bold" label="Bold" />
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

          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold">Custom lines — merge fields freely</h3>
                <p class="mt-0.5 text-xs text-gray-500">
                  Combine tokens with any text or separator, e.g.
                  <code>{branch} • {team}</code> or
                  <code>{branch}, {category} • {room_code}</code>.
                </p>
              </div>
              <UButton size="xs" icon="i-lucide-plus" label="Add line" @click="addLine" />
            </div>
            <p class="mt-2 text-xs text-gray-500">
              Tokens:
              <code
                v-for="token in tokenList"
                :key="token"
                class="mr-1.5 inline-block rounded bg-gray-100 px-1.5 py-0.5 dark:bg-gray-800"
                >{{ token }}</code
              >
            </p>
            <div
              v-if="template.extra_lines.length === 0"
              class="mt-3 text-xs text-gray-500"
            >
              No custom lines yet. Add one to place merged fields anywhere on the label.
            </div>
            <div v-else class="mt-3 space-y-3">
              <div
                v-for="(line, index) in template.extra_lines"
                :key="index"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <div class="flex items-start gap-2">
                  <UFormField label="Text / tokens" class="flex-1">
                    <UInput
                      v-model="line.text"
                      class="w-full font-mono"
                      placeholder="{branch} • {team}"
                    />
                  </UFormField>
                  <UButton
                    class="mt-6"
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    label="Remove"
                    @click="removeLine(index)"
                  />
                </div>
                <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <UFormField label="X (mm)">
                    <UInput
                      v-model.number="line.x_mm"
                      type="number"
                      min="0"
                      max="145"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Y (mm)">
                    <UInput
                      v-model.number="line.y_mm"
                      type="number"
                      min="0"
                      max="145"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Width (mm)">
                    <UInput
                      v-model.number="line.width_mm"
                      type="number"
                      min="1"
                      max="150"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Font size (mm)">
                    <UInput
                      v-model.number="line.font_size_mm"
                      type="number"
                      min="1"
                      max="20"
                      step="0.2"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Align">
                    <USelect v-model="line.align" :items="alignOptions" class="w-full" />
                  </UFormField>
                  <UFormField label="Font style">
                    <USelect
                      v-model="line.font_family"
                      :items="familyOptions"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Weight">
                    <UCheckbox v-model="line.bold" label="Bold" />
                  </UFormField>
                </div>
              </div>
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
            badge page with these unsaved positions and custom lines.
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
              :category="category"
              :ticket-code="ticket"
              :branch="branch"
              :team="team"
              :room-code="roomCode"
              :room-name="roomName"
              :show-event="template.show_event"
              :show-name="template.show_name"
              :show-qr="template.show_qr"
              :show-code="template.show_code"
              :show-category="template.show_category"
              :label-width-mm="template.label_width_mm"
              :label-height-mm="template.label_height_mm"
              :qr-x="template.qr_x_mm"
              :qr-y="template.qr_y_mm"
              :qr-cell="template.qr_cell"
              :name-x="template.name_x_mm"
              :name-y="template.name_y_mm"
              :name-font="template.name_font"
              :name-font-family="template.name_font_family"
              :name-bold="template.name_bold"
              :show-branch="template.show_branch"
              :show-team="template.show_team"
              :extra-lines="template.extra_lines"
            />
          </div>
        </div>
      </UCard>
    </div>
  </div>
</template>
