<script setup lang="ts">
/**
 * DashboardCustomizePanel — the shared "customize this dashboard" surface
 * (Dec 2026): show/hide and reorder the page's blocks, plus personal
 * link cards. Any dashboard page that keys its blocks through
 * useDashboardLayout can drop this in; layouts persist per dashboard.
 */
import type { DashboardBlock } from '~/composables/useDashboardLayout'

const props = defineProps<{
  dashboardKey: string
  blocks: DashboardBlock[]
}>()

const layout = useDashboardLayout(
  props.blocks.map((b) => b.key),
  props.dashboardKey,
)
const newCardLabel = ref('')
const newCardTo = ref('')

function addCard(): void {
  if (newCardLabel.value.trim() === '' || newCardTo.value.trim() === '') return
  layout.addCustom({
    label: newCardLabel.value.trim(),
    to: newCardTo.value.trim(),
    accent: 'blue',
  })
  newCardLabel.value = ''
  newCardTo.value = ''
}
</script>

<template>
  <div
    class="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm dark:border-gray-800 dark:bg-gray-900/60"
  >
    <div class="mb-2 flex items-center justify-between">
      <h2 class="font-semibold">Customize dashboard</h2>
      <UButton size="xs" variant="ghost" label="Reset layout" @click="layout.reset()" />
    </div>
    <p class="mb-3 text-xs text-gray-500">
      Choose what this dashboard shows and in what order. Saved to your account — it
      follows you across devices and is separate for every dashboard.
    </p>
    <ul class="grid gap-2 sm:grid-cols-2">
      <li
        v-for="block in blocks"
        :key="block.key"
        class="flex items-center justify-between gap-2 rounded border border-gray-200 bg-white px-3 py-2 dark:border-gray-800 dark:bg-gray-900"
      >
        <span :class="layout.isHidden(block.key) ? 'text-gray-400 line-through' : ''">
          {{ block.label }}
        </span>
        <span class="flex items-center gap-1">
          <UButton
            size="xs"
            variant="ghost"
            icon="i-lucide-arrow-up"
            aria-label="Move up"
            @click="layout.move(block.key, -1)"
          />
          <UButton
            size="xs"
            variant="ghost"
            icon="i-lucide-arrow-down"
            aria-label="Move down"
            @click="layout.move(block.key, 1)"
          />
          <UButton
            size="xs"
            variant="ghost"
            :label="layout.isHidden(block.key) ? 'Show' : 'Hide'"
            @click="layout.setHidden(block.key, !layout.isHidden(block.key))"
          />
        </span>
      </li>
    </ul>
    <div class="mt-4 border-t border-gray-200 pt-3 dark:border-gray-800">
      <h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        My link cards
      </h3>
      <ul class="mb-2 flex flex-wrap gap-2">
        <li
          v-for="card in layout.state.value.customs"
          :key="card.id"
          class="flex items-center gap-2 rounded border border-gray-200 bg-white px-2 py-1 dark:border-gray-800 dark:bg-gray-900"
        >
          <NuxtLink :to="card.to" class="hover:text-primary-600">{{
            card.label
          }}</NuxtLink>
          <button
            type="button"
            class="text-xs text-red-600"
            :aria-label="`Remove ${card.label}`"
            @click="layout.removeCustom(card.id)"
          >
            ✕
          </button>
        </li>
      </ul>
      <div class="flex flex-wrap gap-2">
        <UInput v-model="newCardLabel" placeholder="Label" class="min-w-36 flex-1" />
        <UInput
          v-model="newCardTo"
          placeholder="/path or https://…"
          class="min-w-48 flex-1"
        />
        <UButton
          size="sm"
          icon="i-lucide-plus"
          label="Add link card"
          :disabled="newCardLabel.trim() === '' || newCardTo.trim() === ''"
          @click="addCard"
        />
      </div>
    </div>
    <slot />
  </div>
</template>
