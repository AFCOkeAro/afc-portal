<script setup lang="ts">
import { expandBadgeTokens, formatBadgeRoom, type BadgeExtraLine } from '@afc/shared'
import TicketQr from './TicketQr.vue'

/**
 * Positioned badge label used for browser print, badge designer and
 * print-queue preview. All measurements are millimetres so the preview
 * matches the selected label stock and the print stylesheet.
 */
const props = withDefaults(
  defineProps<{
    eventName: string
    registrantName: string
    category?: string
    ticketCode: string
    branch?: string | null
    team?: string | null
    roomCode?: string | null
    roomName?: string | null
    showEvent?: boolean
    showName?: boolean
    showQr?: boolean
    showCode?: boolean
    showBranch?: boolean
    showTeam?: boolean
    showCategory?: boolean
    showRoom?: boolean
    labelWidthMm?: number
    labelHeightMm?: number
    qrX?: number
    qrY?: number
    qrCell?: number
    nameX?: number
    nameY?: number
    nameFont?: string
    nameFontFamily?: string
    nameBold?: boolean
    extraLines?: BadgeExtraLine[]
  }>(),
  {
    showEvent: true,
    showName: true,
    showQr: true,
    showCode: true,
    showBranch: true,
    showTeam: true,
    showCategory: true,
    showRoom: true,
    labelWidthMm: 60,
    labelHeightMm: 40,
    qrX: 3,
    qrY: 9,
    qrCell: 6,
    nameX: 27,
    nameY: 18,
    nameFont: '3',
    nameFontFamily: 'sans',
    nameBold: true,
    extraLines: () => [],
  },
)

const widthMm = computed(() => Math.max(20, Number(props.labelWidthMm) || 60))
const heightMm = computed(() => Math.max(15, Number(props.labelHeightMm) || 40))
const qrSizeMm = computed(() => Math.max(8, (Number(props.qrCell) || 6) * 3.2))
const fontMm = computed(() => {
  const map: Record<string, number> = { '1': 3, '2': 3.6, '3': 4.4, '4': 5.4, '5': 6.6 }
  return map[String(props.nameFont)] ?? 4.4
})
const fontFamilyCss = computed(() => {
  if (props.nameFontFamily === 'serif') return 'Georgia, "Times New Roman", serif'
  if (props.nameFontFamily === 'mono')
    return 'ui-monospace, SFMono-Regular, Menlo, monospace'
  return 'Arial, Helvetica, sans-serif'
})
function familyFor(value?: string): string {
  if (value === 'serif') return 'Georgia, "Times New Roman", serif'
  if (value === 'mono') return 'ui-monospace, SFMono-Regular, Menlo, monospace'
  return 'Arial, Helvetica, sans-serif'
}

const rootStyle = computed(() => ({
  width: `${widthMm.value}mm`,
  height: `${heightMm.value}mm`,
}))
const eventStyle = computed(() => ({
  fontSize: `${Math.max(1.8, Math.min(2.8, widthMm.value / 24))}mm`,
}))
const qrStyle = computed(() => ({
  left: `${Math.max(0, Number(props.qrX) || 0)}mm`,
  top: `${Math.max(0, Number(props.qrY) || 0)}mm`,
  width: `${qrSizeMm.value}mm`,
  height: `${qrSizeMm.value}mm`,
}))
const codeStyle = computed(() => ({
  left: `${Math.max(0, Number(props.qrX) || 0)}mm`,
  top: `${Math.max(0, Number(props.qrY) || 0) + qrSizeMm.value + 0.6}mm`,
  width: `${qrSizeMm.value}mm`,
  fontSize: `${Math.max(1.4, Math.min(2, qrSizeMm.value / 10))}mm`,
}))
const nameBox = computed(() => {
  const width = widthMm.value
  const configuredX = Math.max(0, Number(props.nameX) || 0)
  const nameY = Math.max(0, Number(props.nameY) || 0)
  const qrX = Math.max(0, Number(props.qrX) || 0)
  const qrY = Math.max(0, Number(props.qrY) || 0)
  const qrRight = qrX + qrSizeMm.value
  const qrBottom = qrY + qrSizeMm.value
  // A name block starting inside the QR band must sit to the right of the
  // QR artwork; wrapping then keeps every line inside the label and clear of
  // the QR code instead of overprinting into it.
  const x =
    props.showQr && props.ticketCode && nameY < qrBottom && configuredX < qrRight + 1
      ? qrRight + 1
      : configuredX
  return {
    x,
    y: nameY,
    width: Math.max(8, width - x - 1.5),
  }
})
const nameStyle = computed(() => ({
  left: `${nameBox.value.x}mm`,
  top: `${nameBox.value.y}mm`,
  width: `${nameBox.value.width}mm`,
  fontSize: `${fontMm.value}mm`,
  fontFamily: fontFamilyCss.value,
  fontWeight: props.nameBold ? 700 : 400,
}))
const displayName = computed(() => props.registrantName.trim() || 'Guest')
const branchText = computed(() =>
  props.showBranch && props.branch ? String(props.branch) : '',
)
const teamText = computed(() =>
  props.showTeam && props.team ? `Team: ${String(props.team)}` : '',
)
const categoryText = computed(() =>
  props.showCategory && props.category ? String(props.category) : '',
)
const roomText = computed(() => {
  if (!props.showRoom) return ''
  const room = formatBadgeRoom(props.roomCode, props.roomName)
  return room ? `Room: ${room}` : ''
})
const tokenValues = computed<Record<string, string>>(() => ({
  event_name: props.eventName ?? '',
  name: displayName.value,
  ticket_code: props.ticketCode ?? '',
  branch: props.branch ? String(props.branch) : '',
  team: props.team ? String(props.team) : '',
  category: props.category ? String(props.category) : '',
  room_code: props.roomCode ? String(props.roomCode) : '',
  room_name: props.roomName ? String(props.roomName) : '',
}))
const renderedExtraLines = computed(() =>
  (props.extraLines ?? [])
    .map((line, index) => ({
      index,
      text: expandBadgeTokens(line.text, tokenValues.value),
      style: {
        left: `${Math.max(0, Number(line.x_mm) || 0)}mm`,
        top: `${Math.max(0, Number(line.y_mm) || 0)}mm`,
        width: `${Math.max(1, Number(line.width_mm) || 32)}mm`,
        fontSize: `${Math.max(1, Number(line.font_size_mm) || 2.8)}mm`,
        textAlign: line.align || 'left',
        fontFamily: familyFor(line.font_family),
        fontWeight: line.bold ? 700 : 400,
      },
    }))
    .filter((line) => line.text !== ''),
)
</script>

<template>
  <div class="badge-layout" :style="rootStyle" aria-label="Badge label">
    <p v-if="showEvent && eventName" class="badge-layout__event" :style="eventStyle">
      {{ eventName }}
    </p>
    <div v-if="showQr && ticketCode" class="badge-layout__qr" :style="qrStyle">
      <TicketQr :value="ticketCode" />
    </div>
    <p v-if="showCode && ticketCode" class="badge-layout__code" :style="codeStyle">
      {{ ticketCode }}
    </p>
    <div v-if="showName" class="badge-layout__name" :style="nameStyle">
      <p class="badge-layout__participant">{{ displayName }}</p>
      <p v-if="branchText" class="badge-layout__detail">{{ branchText }}</p>
      <p v-if="teamText" class="badge-layout__detail">{{ teamText }}</p>
      <p v-if="categoryText" class="badge-layout__detail">{{ categoryText }}</p>
      <p v-if="roomText" class="badge-layout__detail">{{ roomText }}</p>
    </div>
    <p
      v-for="line in renderedExtraLines"
      :key="line.index"
      class="badge-layout__extra"
      :style="line.style"
    >
      {{ line.text }}
    </p>
  </div>
</template>

<style scoped>
.badge-layout {
  position: relative;
  overflow: hidden;
  background: #fff;
  color: #000;
  border: 1px solid #d1d5db;
  box-sizing: border-box;
  font-family: Arial, Helvetica, sans-serif;
  line-height: 1.1;
}
.badge-layout__event {
  position: absolute;
  top: 1.2mm;
  left: 1.5mm;
  right: 1.5mm;
  margin: 0;
  text-align: center;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.badge-layout__qr {
  position: absolute;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
}
.badge-layout__qr :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}
.badge-layout__code {
  position: absolute;
  margin: 0;
  text-align: center;
  font-family: ui-monospace, monospace;
  font-weight: 700;
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.badge-layout__name {
  position: absolute;
  text-align: center;
}
.badge-layout__participant {
  margin: 0;
  line-height: 1.08;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.badge-layout__detail {
  margin: 0.8mm 0 0;
  font-size: 0.72em;
  font-weight: 600;
  line-height: 1.15;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.badge-layout__extra {
  position: absolute;
  margin: 0;
  line-height: 1.12;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
