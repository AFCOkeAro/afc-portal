<script setup lang="ts">
/**
 * EntitySelect — shared searchable entity picker (AFC-631).
 *
 * Wraps the Nuxt UI searchable select (USelectMenu): label/value items,
 * type-to-filter, keyboard navigation, loading and empty states.
 *
 * Permission rule: this component never fetches. The caller passes only the
 * caller-scoped rows it already holds (e.g. `branches` from /api/branches),
 * so the option list cannot widen data exposure.
 *
 * Filtering policy:
 * - Default: client-side filter over the preloaded `items` (fine for short
 *   lists — branches, zones, departments, programmes).
 * - For long lists (people, students), pass `server-search` and handle
 *   `@update:search-term` with a debounced query against an existing
 *   list endpoint that supports text search (e.g. /api/people?search=).
 *   No new endpoints were added in this slice.
 * - Pass `multiple` for multi-pick filter dropdowns (empty = all). The
 *   model becomes a string array; single mode is unchanged.
 */

export interface EntityOption {
  label: string
  value: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string | string[] | undefined
    items: EntityOption[]
    placeholder?: string
    searchPlaceholder?: string
    emptyText?: string
    loading?: boolean
    disabled?: boolean
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
    /** Pass-through aria label for filter selects without a visible label. */
    ariaLabel?: string
    /**
     * When true, the picker allows several values (empty array = all).
     * Single mode (default) is unchanged.
     */
    multiple?: boolean
    /**
     * When true, the built-in client filter is disabled (`ignore-filter`)
     * and the typed term is emitted via `update:search-term` for a
     * caller-driven server query. Documented for long lists; default
     * client filtering covers every list preloaded in this slice.
     */
    serverSearch?: boolean
  }>(),
  {
    placeholder: 'Select…',
    searchPlaceholder: 'Type to filter…',
    emptyText: 'No matches found.',
    loading: false,
    disabled: false,
    size: 'md',
    ariaLabel: undefined,
    multiple: false,
    serverSearch: false,
  },
)

defineOptions({ inheritAttrs: false })

const emit = defineEmits<{
  'update:modelValue': [value: string | string[] | undefined]
  'update:searchTerm': [term: string]
}>()

/**
 * Bind the select menu's search box locally and forward every change. Using
 * v-model:search-term guarantees server-search callers receive the typed term
 * (the inner plain listener could be missed by some menu builds).
 */
const searchTerm = ref('')
watch(searchTerm, (value: string) => emit('update:searchTerm', value))

/**
 * Reka UI rejects a SelectItem whose value is '' (the empty string is the
 * "clear selection" value), so "All …" entries carrying '' are rewritten to
 * a non-empty sentinel for rendering and translated back at the model
 * boundary — callers keep their '' semantics untouched.
 */
const ALL = '__all__'

/**
 * Seen-item label cache (Dec 2026): with server-search the item list is
 * replaced by every lookup, so after a pick the selected value's row can
 * vanish from `items` (the search resets and refetches page 1) and the
 * trigger falls back to showing the raw value (a UUID). Remember every
 * option we have rendered and re-append the selected one when it is
 * missing, so the trigger always shows its label.
 */
const seenItems = ref(new Map<string, EntityOption>())
watch(
  () => props.items,
  (items: EntityOption[]) => {
    if (items.length === 0) return
    const next = new Map(seenItems.value)
    for (const item of items) {
      if (item.value !== '') next.set(item.value, item)
    }
    seenItems.value = next
  },
  { immediate: true },
)

const safeItems = computed<EntityOption[]>(() => {
  const base = props.items.map((item) =>
    item.value === '' ? { ...item, value: ALL } : item,
  )
  const have = new Set(base.map((item) => item.value))
  const wanted: string[] = Array.isArray(props.modelValue)
    ? props.modelValue
    : props.modelValue
      ? [props.modelValue]
      : []
  const missing: EntityOption[] = []
  for (const raw of wanted) {
    const display = raw === '' ? ALL : raw
    if (have.has(display)) continue
    const cached = seenItems.value.get(raw)
    if (cached) missing.push({ ...cached })
  }
  return missing.length > 0 ? [...base, ...missing] : base
})
const selected = computed({
  get: () => {
    // Sentinel leak guard (Dec 2026): a caller may hand us the raw
    // '__all__' sentinel (PageFilterBar ALL) on a select that has no
    // ''-valued item — render the placeholder instead of the raw token.
    const hasSentinelItem = props.items.some((item) => item.value === '')
    if (Array.isArray(props.modelValue)) {
      return props.modelValue
        .map((value) => (value === '' ? ALL : value))
        .filter((value) => value !== ALL || hasSentinelItem)
    }
    // Empty model only maps to the sentinel when an ''-valued item
    // actually exists; otherwise '' is Reka's clear value and the
    // placeholder must render (never the raw '__all__' token).
    if (props.modelValue === '' || props.modelValue === undefined) {
      return hasSentinelItem ? ALL : ''
    }
    if (props.modelValue === ALL) return hasSentinelItem ? ALL : ''
    return props.modelValue
  },
  set: (value: string | string[] | undefined) => {
    if (Array.isArray(value)) {
      emit(
        'update:modelValue',
        value.filter((entry) => entry !== ALL),
      )
      return
    }
    emit('update:modelValue', value === ALL ? '' : value)
  },
})
</script>

<template>
  <div class="w-full">
    <USelectMenu
      v-model="selected"
      v-model:search-term="searchTerm"
      :items="safeItems"
      value-key="value"
      label-key="label"
      :multiple="multiple"
      :placeholder="placeholder"
      :search-input="{ placeholder: searchPlaceholder }"
      :filter-fields="['label']"
      :ignore-filter="serverSearch"
      :loading="loading"
      :disabled="disabled"
      :size="size"
      :aria-label="ariaLabel"
      v-bind="$attrs"
      class="w-full"
    >
      <template #empty="{ searchTerm: emptySearchTerm }">
        <slot name="empty">
          <span class="text-sm text-gray-500 dark:text-gray-400">
            {{ emptySearchTerm ? `${emptyText} (“${emptySearchTerm}”)` : emptyText }}
          </span>
        </slot>
      </template>
    </USelectMenu>
    <slot name="error" />
  </div>
</template>
