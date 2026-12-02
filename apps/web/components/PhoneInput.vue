<script setup lang="ts">
/**
 * Country-code phone input (AFC-1300 follow-up).
 *
 * The model value is the full number. New input is emitted as
 * `+<country><local>` with the trunk zero removed, so 0803… under +234
 * becomes +234803… and 07700… under +44 becomes +447700…. Existing stored
 * local numbers still display correctly; the next edit normalises them.
 * Default country is NG +234, the deployment's home country.
 */
const props = withDefaults(
  defineProps<{
    modelValue?: string
    name?: string
    placeholder?: string
    disabled?: boolean
  }>(),
  {
    modelValue: '',
    name: 'phone',
    placeholder: '803 123 4567',
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const countries = [
  { label: 'NG +234', value: '+234' },
  { label: 'GH +233', value: '+233' },
  { label: 'KE +254', value: '+254' },
  { label: 'ZA +27', value: '+27' },
  { label: 'CI +225', value: '+225' },
  { label: 'CM +237', value: '+237' },
  { label: 'SN +221', value: '+221' },
  { label: 'UG +256', value: '+256' },
  { label: 'TZ +255', value: '+255' },
  { label: 'ZM +260', value: '+260' },
  { label: 'ZW +263', value: '+263' },
  { label: 'BW +267', value: '+267' },
  { label: 'NA +264', value: '+264' },
  { label: 'GB +44', value: '+44' },
  { label: 'IE +353', value: '+353' },
  { label: 'US/CA +1', value: '+1' },
  { label: 'AU +61', value: '+61' },
  { label: 'NZ +64', value: '+64' },
  { label: 'AE +971', value: '+971' },
  { label: 'SA +966', value: '+966' },
  { label: 'QA +974', value: '+974' },
  { label: 'IN +91', value: '+91' },
  { label: 'PH +63', value: '+63' },
  { label: 'CN +86', value: '+86' },
  { label: 'DE +49', value: '+49' },
  { label: 'FR +33', value: '+33' },
  { label: 'NL +31', value: '+31' },
  { label: 'IT +39', value: '+39' },
  { label: 'ES +34', value: '+34' },
  { label: 'PT +351', value: '+351' },
  { label: 'SE +46', value: '+46' },
  { label: 'NO +47', value: '+47' },
  { label: 'DK +45', value: '+45' },
  { label: 'CH +41', value: '+41' },
  { label: 'BR +55', value: '+55' },
]

const country = ref('+234')
const national = ref('')

function digitsOf(value: string): string {
  return value.replace(/\D/g, '')
}

function parse(value: string): { country: string; national: string } {
  const raw = String(value ?? '').trim()
  if (!raw) return { country: '+234', national: '' }
  let normalized = raw
  if (normalized.startsWith('00')) normalized = `+${normalized.slice(2)}`
  if (normalized.startsWith('+')) {
    const digits = digitsOf(normalized)
    const match = [...countries]
      .sort((a, b) => b.value.length - a.value.length)
      .find((item) => digits.startsWith(item.value.slice(1)))
    return match
      ? {
          country: match.value,
          national: digits.slice(match.value.length - 1),
        }
      : { country: '+234', national: digits }
  }
  const digits = digitsOf(raw)
  if (digits.length === 11 && digits.startsWith('0')) {
    return { country: '+234', national: digits }
  }
  if (digits.startsWith('234') && digits.length > 10) {
    return { country: '+234', national: `0${digits.slice(3)}` }
  }
  return { country: '+234', national: digits }
}

function combined(): string {
  let local = digitsOf(national.value)
  if (local.startsWith('0')) local = local.slice(1)
  return local ? `${country.value}${local}` : ''
}

watch(
  () => props.modelValue,
  (value: string | undefined) => {
    if ((value ?? '') === combined()) return
    const parsed = parse(value ?? '')
    country.value = parsed.country
    national.value = parsed.national
  },
  { immediate: true },
)

function onCountry(value: unknown) {
  country.value = String(value ?? '')
  emit('update:modelValue', combined())
}

function onNational(value: unknown) {
  national.value = String(value ?? '')
  emit('update:modelValue', combined())
}
</script>

<template>
  <div class="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
    <USelect
      :model-value="country"
      :items="countries"
      aria-label="Country code"
      class="w-full"
      :disabled="disabled"
      @update:model-value="onCountry"
    />
    <UInput
      :model-value="national"
      :name="name"
      type="tel"
      inputmode="tel"
      autocomplete="tel"
      :placeholder="placeholder"
      :disabled="disabled"
      class="w-full"
      @update:model-value="onNational"
    />
  </div>
</template>
