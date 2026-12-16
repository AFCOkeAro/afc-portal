<script setup lang="ts">
/**
 * QueryFilterValue — filter value control in the builder: a dropdown when
 * the dimension has known options (branch/zone names, enums), a multi
 * picker for "is any of", otherwise a free-text input.
 */
interface DimensionOpt {
  key: string
  label: string
  options?: Array<{ label: string; value: string }> | null
}

const props = defineProps<{
  modelValue: string
  op: string
  dimension?: DimensionOpt | null
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const optionList = computed(() => {
  const options = props.dimension?.options
  return options && options.length > 0 ? options : null
})
const isMulti = computed(() => props.op === 'in')

const multiValue = computed<string[]>({
  get: () =>
    props.modelValue
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  set: (values: string[]) => emit('update:modelValue', values.join(',')),
})

const singleValue = computed<string>({
  get: () => props.modelValue,
  set: (value: string) => emit('update:modelValue', value ?? ''),
})

const placeholder = computed(() => {
  if (props.op === 'gte' || props.op === 'lte') return 'Value (number or date)'
  if (props.op === 'contains') return 'Text to match'
  if (props.op === 'in') return 'Comma-separated values'
  return 'Value'
})
</script>

<template>
  <div class="min-w-0 flex-1">
    <EntitySelect
      v-if="optionList && isMulti"
      v-model="multiValue"
      :items="optionList"
      multiple
      placeholder="Choose one or more…"
      class="w-full"
    />
    <USelect
      v-else-if="optionList"
      v-model="singleValue"
      :items="optionList"
      placeholder="Choose value…"
      class="w-full"
    />
    <UInput
      v-else
      v-model="singleValue"
      :placeholder="placeholder"
      aria-label="Filter value"
      class="w-full"
    />
  </div>
</template>
