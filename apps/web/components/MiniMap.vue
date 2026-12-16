<script setup lang="ts">
import 'leaflet/dist/leaflet.css'

/**
 * Small location map (person profile address). Uses Leaflet directly rather
 * than the OpenStreetMap iframe embed so the map stays a fixed-size card and
 * the attribution is a tiny corner credit instead of covering the view.
 */
const props = withDefaults(
  defineProps<{
    lat: number
    lng: number
    label?: string | null
    zoom?: number
  }>(),
  { label: 'Location', zoom: 15 },
)

const mapEl = ref<HTMLElement | null>(null)
let map: import('leaflet').Map | null = null
let leaflet: typeof import('leaflet') | null = null
let marker: import('leaflet').Marker | null = null

function renderMarker(): void {
  if (!map || !leaflet) return
  const point: [number, number] = [props.lat, props.lng]
  const icon = leaflet.divIcon({
    className: 'afc-mini-map-pin',
    html: '<span style="display:block;width:18px;height:18px;border-radius:50%;background:#1d4ed8;border:3px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.35);"></span>',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  })
  if (!marker) {
    marker = leaflet.marker(point, { icon, title: props.label ?? 'Location' }).addTo(map)
  } else {
    marker.setLatLng(point)
    marker.setIcon(icon)
    marker.setTooltipContent(props.label ?? 'Location')
  }
  map.setView(point, props.zoom)
}

onMounted(async () => {
  if (!import.meta.client || !mapEl.value) return
  leaflet = await import('leaflet')
  map = leaflet
    .map(mapEl.value, {
      scrollWheelZoom: false,
      attributionControl: false,
      zoomControl: true,
    })
    .setView([props.lat, props.lng], props.zoom)
  leaflet
    .tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    })
    .addTo(map)
  renderMarker()
})

watch(
  () => [props.lat, props.lng, props.zoom],
  () => {
    if (map && leaflet) renderMarker()
  },
)

onBeforeUnmount(() => {
  if (map) {
    map.remove()
    map = null
    marker = null
  }
})
</script>

<template>
  <div
    class="relative h-48 w-full overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700"
  >
    <div
      ref="mapEl"
      class="h-full w-full"
      role="application"
      :aria-label="`Map of ${label || 'this location'}`"
    />
    <a
      href="https://www.openstreetmap.org/copyright"
      target="_blank"
      rel="noopener"
      class="absolute right-0 bottom-0 z-[500] rounded-tl bg-white/80 px-1.5 py-0.5 text-[9px] leading-none text-gray-600 underline hover:text-gray-900"
    >
      © OpenStreetMap
    </a>
  </div>
</template>

<style>
.afc-mini-map-pin {
  background: transparent;
  border: 0;
}
.leaflet-control-attribution {
  font-size: 10px !important;
  line-height: 1.2 !important;
  padding: 0 4px !important;
  max-width: 65vw;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
