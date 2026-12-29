<script setup lang="ts">
/**
 * Telegram day/month/year date field (board Dec 2026).
 *
 * Native `<input type="date">` renders in the device locale (often
 * month/day/year) and is awkward on Telegram WebView. This component shows
 * explicit Day · Month · Year selects and emits ISO `YYYY-MM-DD` (date mode)
 * or `YYYY-MM` (month mode).
 */
import { ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue?: string | null
    mode?: 'date' | 'month'
    ariaLabel?: string
  }>(),
  { modelValue: '', mode: 'date', ariaLabel: 'Date' },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const now = new Date()
const currentYear = now.getFullYear()

function parseValue(value: string | null | undefined): {
  year: string
  month: string
  day: string
} {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(value ?? '').trim())
  if (!match) return { year: '', month: '', day: '' }
  return {
    year: match[1] ?? '',
    month: String(Number(match[2] ?? '0') || ''),
    day: match[3] ? String(Number(match[3])) : '',
  }
}

const year = ref(parseValue(props.modelValue).year)
const month = ref(parseValue(props.modelValue).month)
const day = ref(parseValue(props.modelValue).day)

watch(
  () => props.modelValue,
  (value) => {
    const next = parseValue(value)
    year.value = next.year
    month.value = next.month
    day.value = next.day
  },
)

const yearOptions = computed(() => {
  const years: number[] = []
  for (let item = currentYear + 2; item >= 1990; item -= 1) years.push(item)
  const selected = Number(year.value)
  if (selected && !years.includes(selected)) years.push(selected)
  return years
})

const daysInMonth = computed(() => {
  const y = Number(year.value)
  const m = Number(month.value)
  if (!y || !m) return 31
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
})

const dayOptions = computed(() =>
  Array.from({ length: daysInMonth.value }, (_, index) => index + 1),
)

const selectClass =
  'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-1.5 py-2 text-xs text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

function clampDay(): void {
  if (day.value && Number(day.value) > daysInMonth.value) {
    day.value = String(daysInMonth.value)
  }
}

function emitCurrent(): void {
  clampDay()
  if (props.mode === 'month') {
    const value =
      month.value && year.value ? `${year.value}-${month.value.padStart(2, '0')}` : ''
    emit('update:modelValue', value)
    emit('change', value)
    return
  }
  const value =
    day.value && month.value && year.value
      ? `${year.value}-${month.value.padStart(2, '0')}-${String(Number(day.value)).padStart(2, '0')}`
      : ''
  emit('update:modelValue', value)
  emit('change', value)
}

function onDay(event: Event): void {
  day.value = (event.target as HTMLSelectElement).value
  emitCurrent()
}

function onMonth(event: Event): void {
  month.value = (event.target as HTMLSelectElement).value
  clampDay()
  emitCurrent()
}

function onYear(event: Event): void {
  year.value = (event.target as HTMLSelectElement).value
  clampDay()
  emitCurrent()
}
</script>

<template>
  <span
    :class="
      mode === 'month'
        ? 'grid grid-cols-2 gap-1'
        : 'grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.35fr)_minmax(0,1fr)] gap-1'
    "
  >
    <select
      v-if="mode === 'date'"
      v-model="day"
      :class="selectClass"
      :aria-label="`${ariaLabel} day`"
      @change="onDay"
    >
      <option value="">Day</option>
      <option v-for="item in dayOptions" :key="item" :value="String(item)">
        {{ item }}
      </option>
    </select>
    <select
      v-model="month"
      :class="selectClass"
      :aria-label="`${ariaLabel} month`"
      @change="onMonth"
    >
      <option value="">Month</option>
      <option v-for="(item, index) in MONTHS" :key="item" :value="String(index + 1)">
        {{ item }}
      </option>
    </select>
    <select
      v-model="year"
      :class="selectClass"
      :aria-label="`${ariaLabel} year`"
      @change="onYear"
    >
      <option value="">Year</option>
      <option v-for="item in yearOptions" :key="item" :value="String(item)">
        {{ item }}
      </option>
    </select>
  </span>
</template>
