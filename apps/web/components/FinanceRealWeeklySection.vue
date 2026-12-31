<script setup lang="ts">
import FinanceRealWeekly from '~/components/FinanceRealWeekly.vue'
import FinanceRealCashCertificate from '~/components/FinanceRealCashCertificate.vue'

const props = defineProps<{ initial?: 'weekly' | 'cash' }>()
const section = ref<'weekly' | 'cash'>(props.initial === 'cash' ? 'cash' : 'weekly')
watch(
  () => props.initial,
  (value: 'weekly' | 'cash' | undefined) => {
    if (value) section.value = value === 'cash' ? 'cash' : 'weekly'
  },
)
</script>

<template>
  <section class="space-y-4">
    <nav
      aria-label="Weekly remittances and cash certificate"
      class="flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        size="sm"
        :variant="section === 'weekly' ? 'soft' : 'ghost'"
        :color="section === 'weekly' ? 'primary' : 'neutral'"
        icon="i-lucide-calendar-days"
        label="Weekly Remittances"
        @click="section = 'weekly'"
      />
      <UButton
        size="sm"
        :variant="section === 'cash' ? 'soft' : 'ghost'"
        :color="section === 'cash' ? 'primary' : 'neutral'"
        icon="i-lucide-banknote"
        label="Cash Certificate"
        @click="section = 'cash'"
      />
    </nav>
    <FinanceRealWeekly v-if="section === 'weekly'" />
    <FinanceRealCashCertificate v-else />
  </section>
</template>
