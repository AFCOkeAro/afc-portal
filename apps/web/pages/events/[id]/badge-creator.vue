<script setup lang="ts">
/**
 * Badge creator + designer + test print (Dec 2026).
 *
 * Staff-only rehearsal surface: type any name/ticket/branch/team, toggle
 * what prints, preview the exact badge, then run a test print through the
 * real badge page (`/events/:id/badge`) before the event — no check-in,
 * no registration, nothing recorded. The preview uses the same
 * KioskBadge component and print sizes as the live badge page.
 */
import KioskBadge from '~/components/KioskBadge.vue'

definePageMeta({ middleware: 'staff' })

const route = useRoute()
const id = String(route.params.id ?? '')

const name = ref('Test Participant')
const ticket = ref('TEST-0000')
const branch = ref('')
const team = ref('')
const category = ref('')
const size = ref<'thermal' | 'large' | 'a4'>('thermal')
const showQr = ref(true)
const showCode = ref(true)
const showBranch = ref(true)
const showTeam = ref(true)
const showCategory = ref(true)

const badgeUrl = computed(() => {
  const params = new URLSearchParams({
    ticket: ticket.value || 'TEST-0000',
    name: name.value || 'Guest',
    event: 'Test print — badge designer',
    category: category.value,
    branch: branch.value,
    team: team.value,
    size: size.value,
    qr: showQr.value ? '1' : '0',
    code: showCode.value ? '1' : '0',
    category_print: showCategory.value ? '1' : '0',
  })
  return `/events/${id}/badge?${params.toString()}`
})

function testPrint(): void {
  window.open(badgeUrl.value, '_blank', 'noopener')
}
</script>

<template>
  <div class="mx-auto max-w-6xl p-4">
    <PageHeader
      title="Badge designer — test print"
      description="Rehearse the venue badge before the event: no check-in needed, nothing is recorded."
    />
    <div class="mt-4 grid gap-6 lg:grid-cols-2">
      <UCard>
        <template #header>
          <h2 class="font-semibold">Designer</h2>
        </template>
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
          <UFormField label="Badge size">
            <USelect
              v-model="size"
              :items="[
                { label: 'Thermal 76×102mm', value: 'thermal' },
                { label: 'Large 102×152mm', value: 'large' },
                { label: 'A4 cardstock', value: 'a4' },
              ]"
              class="w-full"
            />
          </UFormField>
        </div>
        <fieldset class="mt-4 flex flex-wrap gap-4 text-sm">
          <legend class="font-semibold">Include on badge</legend>
          <label class="flex items-center gap-1.5"
            ><input v-model="showQr" type="checkbox" /> QR code</label
          >
          <label class="flex items-center gap-1.5"
            ><input v-model="showCode" type="checkbox" /> Ticket code text</label
          >
          <label class="flex items-center gap-1.5"
            ><input v-model="showBranch" type="checkbox" /> Branch</label
          >
          <label class="flex items-center gap-1.5"
            ><input v-model="showTeam" type="checkbox" /> Team</label
          >
          <label class="flex items-center gap-1.5"
            ><input v-model="showCategory" type="checkbox" /> Category</label
          >
        </fieldset>
        <div class="mt-4 flex gap-2">
          <UButton icon="i-lucide-printer" label="Test print" @click="testPrint" />
          <UButton
            color="neutral"
            variant="outline"
            label="Badge print queue"
            :to="`/events/${id}/print-queue`"
          />
          <UButton
            color="neutral"
            variant="outline"
            label="Back to programme"
            :to="`/events/${id}`"
          />
        </div>
        <p class="mt-3 text-xs text-gray-500">
          Venue printer setup: connect the badge printer, set it as default in the print
          dialog, and match the paper size above (76×102mm thermal is the usual badge
          stock). The test print opens the real badge page — choose the printer there.
        </p>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Preview</h2>
        </template>
        <div class="flex justify-center">
          <KioskBadge
            event-name="Test print — badge designer"
            :registrant-name="name"
            :category="category"
            :ticket-code="ticket"
            :branch="showBranch ? branch : null"
            :team="showTeam ? team : null"
            :show-qr="showQr"
            :show-code="showCode"
            :show-category="showCategory"
          />
        </div>
      </UCard>
    </div>
  </div>
</template>
