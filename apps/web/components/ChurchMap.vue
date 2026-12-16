<script setup lang="ts">
import 'leaflet/dist/leaflet.css'

/**
 * Real street map for the Churches surface (owner request 2026-12-03).
 *
 * Leaflet is loaded only on the client so SSR never touches `window`.
 * Markers are divIcons with an HQ/branch colour and a designed popup; the
 * surrounding page keeps its list and data-quality strip.
 */
interface ChurchMapPin {
  id: string
  kind:
    | 'branches'
    | 'zones'
    | 'bscs'
    | 'conference_centres'
    | 'areas'
    | 'households'
    | 'persons'
  kindLabel: string
  name: string
  code: string
  address: string | null
  contact: string | null
  leader: string | null
  lat: number | null
  lng: number | null
  href: string
  isAreaHq: boolean
  isZonalHq: boolean
}

const props = defineProps<{
  pins: ChurchMapPin[]
  selectedId?: string | null
  /** Parent-child connections drawn as dashed lines when showLinks is on. */
  links?: Array<{
    from: { lat: number; lng: number }
    to: { lat: number; lng: number }
  }>
  showLinks?: boolean
}>()

const emit = defineEmits<{ select: [id: string] }>()

const mapEl = ref<HTMLElement | null>(null)
let map: import('leaflet').Map | null = null
let leaflet: typeof import('leaflet') | null = null
const markers = new Map<string, import('leaflet').Marker>()
let linkLayer: import('leaflet').LayerGroup | null = null

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function pinColor(pin: ChurchMapPin): string {
  if (pin.isAreaHq) return '#b45309'
  if (pin.isZonalHq) return '#2563eb'
  if (pin.kind === 'zones') return '#1d4ed8'
  if (pin.kind === 'branches') return '#15803d'
  if (pin.kind === 'conference_centres') return '#0d9488'
  if (pin.kind === 'bscs') return '#7e22ce'
  if (pin.kind === 'households') return '#0f766e'
  if (pin.kind === 'persons') return '#b91c1c'
  if (pin.kind === 'areas') return '#b45309'
  return '#7e22ce'
}

function pinGlyph(pin: ChurchMapPin): string {
  if (pin.isAreaHq) return '★'
  if (pin.isZonalHq) return 'Z'
  if (pin.kind === 'zones') return 'Z'
  if (pin.kind === 'branches') return '•'
  if (pin.kind === 'conference_centres') return 'C'
  if (pin.kind === 'bscs') return 'B'
  if (pin.kind === 'households') return 'H'
  if (pin.kind === 'persons') return 'P'
  if (pin.kind === 'areas') return 'A'
  return '?'
}

function popupHtml(pin: ChurchMapPin): string {
  const color = pinColor(pin)
  const rows: string[] = []
  if (pin.address)
    rows.push(
      `<div style="font-size:12px;color:#525968;margin-top:6px;">${esc(pin.address)}</div>`,
    )
  if (pin.leader)
    rows.push(
      `<div style="font-size:12px;color:#525968;margin-top:4px;"><strong>Leader:</strong> ${esc(pin.leader)}</div>`,
    )
  if (pin.contact)
    rows.push(
      `<div style="font-size:12px;color:#525968;margin-top:4px;">${esc(pin.contact)}</div>`,
    )
  return `<div style="min-width:220px;max-width:300px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#090b19;line-height:1.45;">
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
      <div style="font-size:15px;font-weight:700;">${esc(pin.name)}</div>
      <span style="flex:0 0 auto;border-radius:999px;background:${color};color:#fff;font-size:10px;font-weight:700;letter-spacing:.04em;padding:3px 7px;text-transform:uppercase;">${esc(pin.kindLabel)}</span>
    </div>
    <div style="font-size:11px;color:#7a8194;margin-top:2px;letter-spacing:.05em;">${esc(pin.code)}</div>
    ${rows.join('')}
    <a href="${esc(pin.href)}" style="display:inline-block;margin-top:10px;font-size:12px;font-weight:700;color:#1a63b4;text-decoration:none;">Open record →</a>
  </div>`
}

async function renderMarkers(): Promise<void> {
  if (!map || !leaflet) return
  for (const marker of markers.values()) marker.remove()
  markers.clear()
  const pts: Array<[number, number]> = []
  for (const pin of props.pins) {
    if (pin.lat === null || pin.lng === null || (pin.lat === 0 && pin.lng === 0)) continue
    const color = pinColor(pin)
    const icon = leaflet.divIcon({
      className: 'afc-church-pin',
      html: `<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.28);"><span style="transform:rotate(45deg);color:#fff;font-size:14px;font-weight:700;line-height:1;">${pinGlyph(pin)}</span></span>`,
      iconSize: [30, 30],
      iconAnchor: [15, 30],
      popupAnchor: [0, -28],
    })
    const marker = leaflet
      .marker([pin.lat, pin.lng], { icon, title: `${pin.name} — ${pin.kindLabel}` })
      .addTo(map)
      .bindPopup(popupHtml(pin), {
        maxWidth: 320,
        className: 'afc-map-popup',
        closeButton: true,
      })
      .on('click', () => emit('select', pin.id))
    markers.set(pin.id, marker)
    pts.push([pin.lat, pin.lng])
  }
  if (linkLayer) linkLayer.remove()
  linkLayer = null
  if (props.showLinks && props.links && props.links.length > 0) {
    linkLayer = leaflet.layerGroup().addTo(map)
    for (const link of props.links) {
      leaflet
        .polyline(
          [
            [link.from.lat, link.from.lng],
            [link.to.lat, link.to.lng],
          ],
          { color: '#64748b', weight: 1.5, opacity: 0.55, dashArray: '4 5' },
        )
        .addTo(linkLayer)
    }
  }
  if (pts.length > 0 && map) {
    map.fitBounds(leaflet.latLngBounds(pts), { padding: [30, 30], maxZoom: 14 })
  }
}

onMounted(async () => {
  if (!import.meta.client || !mapEl.value) return
  leaflet = await import('leaflet')
  map = leaflet.map(mapEl.value, { scrollWheelZoom: true }).setView([6.72, 3.28], 11)
  leaflet
    .tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    })
    .addTo(map)
  await renderMarkers()
})

watch(
  () => [props.pins, props.links, props.showLinks],
  () => {
    void renderMarkers()
  },
  { deep: true },
)

watch(
  () => props.selectedId,
  (id: string | null | undefined) => {
    if (!id) return
    const marker = markers.get(id)
    marker?.openPopup()
    if (marker && leaflet && map) map.panTo(marker.getLatLng())
  },
)
</script>

<template>
  <div
    ref="mapEl"
    class="h-[calc(100dvh-240px)] max-h-[940px] min-h-[520px] w-full rounded-lg border border-gray-200 dark:border-gray-800"
    role="application"
    aria-label="Map of churches. Select a pin to see its details."
  />
</template>

<style>
.afc-map-popup .leaflet-popup-content-wrapper {
  border-radius: 12px;
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18);
}
.afc-map-popup .leaflet-popup-content {
  margin: 12px 14px;
}
.leaflet-control-attribution {
  font-size: 10px;
  line-height: 1.2;
  padding: 0 4px;
  max-width: 65vw;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.afc-church-pin {
  background: transparent;
  border: 0;
}
</style>
