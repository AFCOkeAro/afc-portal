<script setup lang="ts">
/**
 * Badge print view (AFC-985 Phase 1).
 *
 * Renders exactly one badge per page from query params — no fetch, no list,
 * no roster: the kiosk navigates here with the single matched row it already
 * holds (name, ticket code, category), so this route can never enumerate
 * anyone. Query params carry only what the attendee just proved (their own
 * ticket) plus the display name the check-in response returned.
 *
 * Print sizes: @page 76x102mm (3x4in direct-thermal) with a 102x152mm (4x6in)
 * fallback class and an A4-cardstock fallback class, toggled by `?size=`.
 * One badge per page always (page-break-after). The QR prints at min 25mm:
 * TicketQr's SVG scales losslessly, and the print rules below pin it.
 */
import KioskBadge from '~/components/KioskBadge.vue'

definePageMeta({ layout: false })

const route = useRoute()

const ticketCode = computed(() => String(route.query.ticket ?? ''))
const registrantName = computed(() => String(route.query.name ?? 'Guest'))
const eventName = computed(() => String(route.query.event ?? 'Church event'))
const category = computed(() => String(route.query.category ?? ''))
const branch = computed(() => String(route.query.branch ?? ''))
const team = computed(() => String(route.query.team ?? ''))

/* Badge designer toggles (Dec 2026): printer desk chooses what prints.
 * Defaults keep today's badge; ?qr=0&code=0&branch=0&team=0&category=0
 * preset them, checkboxes below override for this print. */
function flag(name: string, fallback: boolean): boolean {
  const value = route.query[name]
  if (value === '0' || value === 'false') return false
  if (value === '1' || value === 'true') return true
  return fallback
}
const showQr = ref(flag('qr', true))
const showCode = ref(flag('code', true))
const showBranch = ref(flag('branch', true))
const showTeam = ref(flag('team', true))
const showCategory = ref(flag('category_print', true))
const checkedInAt = computed(() => {
  const value = route.query.at
  return typeof value === 'string' && value ? value : null
})
/* size=thermal (default 76x102mm) | large (102x152mm) | a4 (cardstock) */
const size = computed(() => {
  const value = String(route.query.size ?? 'thermal')
  return value === 'large' || value === 'a4' ? value : 'thermal'
})

function printBadge(): void {
  window.print()
}
</script>

<template>
  <main class="badge-print" :data-size="size">
    <div class="badge-print__actions no-print">
      <NuxtLink :to="`/events/${route.params.id}/kiosk`" class="badge-print__back">
        ← Back to kiosk
      </NuxtLink>
      <button type="button" class="badge-print__button" @click="printBadge">
        ⎙ Print badge
      </button>
      <fieldset class="badge-print__designer">
        <legend>Badge designer</legend>
        <label><input v-model="showQr" type="checkbox" /> QR code</label>
        <label><input v-model="showCode" type="checkbox" /> Ticket code text</label>
        <label><input v-model="showBranch" type="checkbox" /> Branch</label>
        <label><input v-model="showTeam" type="checkbox" /> Team</label>
        <label><input v-model="showCategory" type="checkbox" /> Category</label>
      </fieldset>
      <p class="badge-print__hint">
        One badge per page. If the printer jams, the check-in is already saved — reprint
        from the kiosk queue, never re-tap check-in.
      </p>
    </div>
    <div class="badge-print__sheet">
      <KioskBadge
        :event-name="eventName"
        :registrant-name="registrantName"
        :category="category"
        :ticket-code="ticketCode"
        :checked-in-at="checkedInAt"
        :branch="showBranch ? branch : null"
        :team="showTeam ? team : null"
        :show-qr="showQr"
        :show-code="showCode"
        :show-category="showCategory"
      />
    </div>
  </main>
</template>

<style>
/* Named page sizes keep the badge a single label page even when the global
   app print reset (marriage/print-sheet) is present. */
@page badge-thermal {
  size: 76mm 102mm;
  margin: 4mm;
}
@page badge-large {
  size: 102mm 152mm;
  margin: 5mm;
}
@page badge-a4 {
  size: A4;
  margin: 12mm;
}
.badge-print {
  page: badge-thermal;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--afc-space-4, 16px);
  padding: var(--afc-space-4, 16px);
  background: var(--afc-bg-canvas);
}
.badge-print[data-size='large'] {
  page: badge-large;
}
.badge-print[data-size='a4'] {
  page: badge-a4;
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
/* Pills mean interactive (Apostolic Faith Church design system); 44px minimum target. */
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
@media print {
  .badge-print__designer {
    display: none;
  }
}
.badge-print__hint {
  margin: 0;
  max-width: 420px;
  text-align: center;
  font-size: var(--afc-text-xs, 12px);
  color: var(--afc-ink-400, gray);
}
.badge-print__sheet {
  display: flex;
  justify-content: center;
}
/* QR prints at min 25mm with its quiet zone (TicketQr's viewBox padding). */
.badge-print__sheet .kiosk-badge__qr svg {
  width: 28mm;
  height: 28mm;
}
/* Fallback: 102x152mm (4x6in) sleeves. */
.badge-print[data-size='large'] .kiosk-badge__qr svg {
  width: 38mm;
  height: 38mm;
}
/* Fallback: A4 cardstock — badge centred on the sheet. */
.badge-print[data-size='a4'] .badge-print__sheet {
  width: 100%;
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
    page: badge-thermal !important;
  }
  html:has(.badge-print[data-size='large']),
  body:has(.badge-print[data-size='large']),
  #__nuxt:has(.badge-print[data-size='large']),
  .badge-print[data-size='large'] {
    page: badge-large !important;
  }
  html:has(.badge-print[data-size='a4']),
  body:has(.badge-print[data-size='a4']),
  #__nuxt:has(.badge-print[data-size='a4']),
  .badge-print[data-size='a4'] {
    page: badge-a4 !important;
  }
  /* The shared app print reset hides everything without .print-sheet /
     .print-live; opt the badge (and nothing else) back in. */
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
    width: 100% !important;
  }
  .badge-print__sheet {
    display: block !important;
    width: 100% !important;
  }
  .badge-print__sheet .kiosk-badge {
    break-inside: avoid;
    page-break-inside: avoid;
    border: none !important;
    border-radius: 0 !important;
    max-width: none !important;
    width: 100% !important;
    padding: 0 !important;
    gap: 2mm !important;
    background: #fff !important;
    color: #000 !important;
  }
  .badge-print__sheet .kiosk-badge__qr {
    padding: 0 !important;
    gap: 1.5mm !important;
  }
  .badge-print__sheet .kiosk-badge__qr svg {
    width: 28mm !important;
    height: 28mm !important;
  }
  .badge-print[data-size='large'] .kiosk-badge__qr svg {
    width: 38mm !important;
    height: 38mm !important;
  }
  .badge-print[data-size='a4'] .kiosk-badge__qr svg {
    width: 42mm !important;
    height: 42mm !important;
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
