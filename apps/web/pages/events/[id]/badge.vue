<script setup lang="ts">
/**
 * Badge print view — one badge per page, sized from the event's saved
 * badge template (0193/0231) with query-param overrides for test prints.
 * Positions and label size are in millimetres so the browser preview
 * matches the thermal printer output.
 */
import {
  DEFAULT_BADGE_TEMPLATE,
  normalizeBadgeExtraLines,
  type BadgeExtraLine,
} from '@afc/shared'
import BadgeLayout from '~/components/BadgeLayout.vue'

definePageMeta({ layout: false })

const route = useRoute()
const api = useApi()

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
  show_room: boolean
  extra_lines: BadgeExtraLine[]
}

const defaults: BadgeTemplate = {
  ...DEFAULT_BADGE_TEMPLATE,
  extra_lines: [],
}

const savedTemplate = ref<BadgeTemplate>({ ...defaults, extra_lines: [] })
const templateLoaded = ref(false)

function numQuery(name: string, fallback: number): number {
  const raw = route.query[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : fallback
}
function boolQuery(name: string, fallback: boolean): boolean {
  const value = route.query[name]
  if (value === '0' || value === 'false') return false
  if (value === '1' || value === 'true') return true
  return fallback
}
function textQuery(name: string, fallback: string): string {
  const value = route.query[name]
  return typeof value === 'string' && value !== '' ? value : fallback
}
function linesQuery(fallback: BadgeExtraLine[]): BadgeExtraLine[] {
  const value = route.query.ln
  if (typeof value !== 'string' || !value.trim()) return fallback
  try {
    return normalizeBadgeExtraLines(JSON.parse(value))
  } catch {
    return fallback
  }
}

const template = computed<BadgeTemplate>(() => {
  const q = route.query
  const hasLayout = [
    'lw',
    'lh',
    'qx',
    'qy',
    'qc',
    'nx',
    'ny',
    'nf',
    'nff',
    'nb',
    'sb',
    'st',
    'se',
    'sn',
    'sq',
    'sc',
    'sk',
    'sr',
    'ln',
  ].some((key) => q[key] !== undefined)
  if (hasLayout) {
    const saved = savedTemplate.value
    return {
      label_width_mm: numQuery('lw', saved.label_width_mm),
      label_height_mm: numQuery('lh', saved.label_height_mm),
      qr_x_mm: numQuery('qx', saved.qr_x_mm),
      qr_y_mm: numQuery('qy', saved.qr_y_mm),
      qr_cell: numQuery('qc', saved.qr_cell),
      name_x_mm: numQuery('nx', saved.name_x_mm),
      name_y_mm: numQuery('ny', saved.name_y_mm),
      name_font: textQuery('nf', saved.name_font),
      name_font_family: textQuery('nff', saved.name_font_family),
      name_bold: boolQuery('nb', saved.name_bold),
      show_event: boolQuery('se', saved.show_event),
      show_name: boolQuery('sn', saved.show_name),
      show_qr: boolQuery('sq', saved.show_qr),
      show_code: boolQuery('sc', saved.show_code),
      show_branch: boolQuery('sb', saved.show_branch),
      show_team: boolQuery('st', saved.show_team),
      show_category: boolQuery('sk', saved.show_category),
      show_room: boolQuery('sr', saved.show_room),
      extra_lines: linesQuery(saved.extra_lines),
    }
  }
  return savedTemplate.value
})

onMounted(async () => {
  const id = String(route.params.id ?? '')
  if (!id) return
  try {
    const res = await api.get<{ data: Partial<BadgeTemplate> }>(
      `/api/events/${id}/print-template`,
    )
    const data = res.data ?? {}
    savedTemplate.value = {
      ...defaults,
      ...data,
      extra_lines: normalizeBadgeExtraLines(data.extra_lines),
    }
  } catch {
    // Kiosk/offline fallback: default 60x40 layout.
  } finally {
    templateLoaded.value = true
  }
})

const ticketCode = computed(() => String(route.query.ticket ?? ''))
const registrantName = computed(() => String(route.query.name ?? 'Guest'))
const eventName = computed(() => String(route.query.event ?? 'Church event'))
const category = computed(() => String(route.query.category ?? ''))
const branch = computed(() => String(route.query.branch ?? ''))
const team = computed(() => String(route.query.team ?? ''))
const roomCode = computed(() => String(route.query.room_code ?? route.query.rc ?? ''))
const roomName = computed(() => String(route.query.room_name ?? route.query.rn ?? ''))

const showQr = ref(true)
const showCode = ref(true)
const showBranch = ref(true)
const showTeam = ref(true)
const showCategory = ref(true)
const showRoom = ref(true)
const checkedInAt = computed(() => {
  const value = route.query.at
  return typeof value === 'string' && value ? value : null
})

watch(
  template,
  (next: BadgeTemplate) => {
    showQr.value = next.show_qr
    showCode.value = next.show_code
    showBranch.value = next.show_branch
    showTeam.value = next.show_team
    showCategory.value = next.show_category
    showRoom.value = next.show_room
  },
  { immediate: true },
)

/* Named page: the global app print reset in main.css declares an unnamed
 * A4 @page with 18mm/15mm margins for marriage/print-sheet pages. Without a
 * named page the thermal test print inherited those margins, which pushed
 * the label off the left edge of 60x40mm stock and split it across pages. */
const BADGE_PAGE_NAME = 'afc-badge-label'
const pageCss = computed(
  () =>
    `@page ${BADGE_PAGE_NAME} { size: ${template.value.label_width_mm}mm ${template.value.label_height_mm}mm; margin: 0; }`,
)

function printBadge(): void {
  window.print()
}
</script>

<template>
  <main class="badge-print">
    <component :is="'style'">{{ pageCss }}</component>
    <div class="badge-print__actions no-print">
      <NuxtLink :to="`/events/${route.params.id}/kiosk`" class="badge-print__back">
        ← Back to kiosk
      </NuxtLink>
      <button type="button" class="badge-print__button" @click="printBadge">
        ⎙ Print badge
      </button>
      <NuxtLink :to="`/events/${route.params.id}/print-queue`" class="badge-print__back">
        Badge designer / layout
      </NuxtLink>
      <fieldset class="badge-print__designer">
        <legend>Badge designer</legend>
        <label><input v-model="showQr" type="checkbox" /> QR code</label>
        <label><input v-model="showCode" type="checkbox" /> Ticket code text</label>
        <label><input v-model="showBranch" type="checkbox" /> Branch</label>
        <label><input v-model="showTeam" type="checkbox" /> Team</label>
        <label><input v-model="showCategory" type="checkbox" /> Category</label>
        <label><input v-model="showRoom" type="checkbox" /> Room</label>
      </fieldset>
      <p class="badge-print__hint">
        Label {{ template.label_width_mm }}×{{ template.label_height_mm }}mm. One badge
        per page. If the printer jams, the check-in is already saved — reprint from the
        kiosk queue, never re-tap check-in.
      </p>
    </div>
    <div class="badge-print__sheet">
      <BadgeLayout
        :event-name="eventName"
        :registrant-name="registrantName"
        :category="category"
        :ticket-code="ticketCode"
        :branch="branch"
        :team="team"
        :room-code="roomCode || null"
        :room-name="roomName || null"
        :show-event="template.show_event"
        :show-name="template.show_name"
        :show-qr="showQr"
        :show-code="showCode"
        :show-branch="showBranch"
        :show-team="showTeam"
        :show-category="showCategory"
        :show-room="showRoom"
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
        :extra-lines="template.extra_lines"
      />
    </div>
    <p v-if="checkedInAt" class="badge-print__hint no-print">
      Checked in {{ checkedInAt }}
    </p>
  </main>
</template>

<style>
.badge-print {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--afc-space-4, 16px);
  padding: var(--afc-space-4, 16px);
  background: var(--afc-bg-canvas);
}
.badge-print__actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--afc-space-2, 8px);
}
.badge-print__back {
  font-size: var(--afc-text-sm, 14px);
  color: var(--afc-action-600, blue);
  min-height: var(--afc-control-min, 44px);
  display: inline-flex;
  align-items: center;
}
.badge-print__button {
  border-radius: var(--afc-radius-pill, 999px);
  background: var(--afc-action-600, blue);
  color: white;
  font-weight: 600;
  padding: 0 var(--afc-space-5, 24px);
  min-height: var(--afc-control-min, 44px);
  min-width: var(--afc-control-min, 44px);
  border: none;
  cursor: pointer;
}
.badge-print__designer {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  font-size: 13px;
}
.badge-print__designer legend {
  font-weight: 600;
  margin-bottom: 4px;
}
.badge-print__hint {
  margin: 0;
  max-width: 460px;
  text-align: center;
  font-size: var(--afc-text-xs, 12px);
  color: var(--afc-ink-400, gray);
}
.badge-print__sheet {
  display: flex;
  justify-content: center;
  max-width: 100%;
  overflow: auto;
}
@media print {
  html,
  body,
  #__nuxt {
    margin: 0 !important;
    padding: 0 !important;
    height: auto !important;
    min-height: 0 !important;
    background: #fff !important;
    page: afc-badge-label !important;
  }
  .badge-print,
  .badge-print * {
    visibility: visible !important;
  }
  .no-print {
    display: none !important;
  }
  .badge-print {
    background: #fff !important;
    color: #000 !important;
    padding: 0 !important;
    margin: 0 !important;
    min-height: 0 !important;
    display: block !important;
    width: auto !important;
    page: afc-badge-label !important;
  }
  .badge-print__sheet {
    display: block !important;
    overflow: visible !important;
    max-width: none !important;
  }
  .badge-print__sheet .badge-layout {
    border: none !important;
    margin: 0 !important;
    break-inside: avoid;
    page-break-inside: avoid;
  }
}
@media (prefers-reduced-motion: reduce) {
  .badge-print *,
  .badge-print *::before,
  .badge-print *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
