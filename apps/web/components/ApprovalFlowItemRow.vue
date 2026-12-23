<script setup lang="ts">
import { approvalChainFor, approvalStatusLabel, type ApprovalFlowItem } from '@afc/shared'
import { formatMoney } from '~/utils/format'

const props = withDefaults(
  defineProps<{
    item: ApprovalFlowItem
    actingKey?: string
    showModule?: boolean
  }>(),
  { actingKey: '', showModule: true },
)

const emit = defineEmits<{
  action: [item: ApprovalFlowItem, action: 'approve' | 'reject' | 'disburse']
  reject: [item: ApprovalFlowItem]
}>()

const chain = computed(() => approvalChainFor(props.item.module))

function badgeColor(
  status: string,
): 'warning' | 'success' | 'error' | 'info' | 'neutral' {
  if (status === 'pending' || status === 'requested' || status === 'reported')
    return 'warning'
  if (
    status === 'pending_approval' ||
    status === 'blocked_rate_limit' ||
    status === 'zonal_review' ||
    status === 'overseer_review' ||
    status === 'zonal_approved' ||
    status === 'area_approved' ||
    status === 'hq_escalated' ||
    status === 'queued'
  )
    return 'info'
  if (status === 'approved' || status === 'completed' || status === 'disbursed')
    return 'success'
  if (status === 'rejected' || status === 'blocked_optout' || status === 'cancelled')
    return 'error'
  return 'neutral'
}

function isActing(action: string): boolean {
  return props.actingKey === `${props.item.key}:${action}`
}

function reject(): void {
  if (props.item.rejectNeedsReason) emit('reject', props.item)
  else emit('action', props.item, 'reject')
}

function shortDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value.slice(0, 10)
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}
</script>

<template>
  <UCard>
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex min-w-0 items-start gap-3">
        <span
          class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <UIcon :name="chain.icon" class="size-5" />
        </span>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-gray-900 dark:text-white">
            {{ item.title }}
          </p>
          <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            <template v-if="showModule">{{ chain.label }}</template>
            <template v-if="showModule && item.subtitle"> · </template>
            <template v-if="item.subtitle">{{ item.subtitle }}</template>
          </p>
          <p class="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <span v-if="item.date">{{ shortDate(item.date) }}</span>
            <span v-if="item.requester">· {{ item.requester }}</span>
            <span
              v-if="item.amount !== null"
              class="font-medium text-gray-700 dark:text-gray-200"
            >
              ₦{{ formatMoney(item.amount) }}
            </span>
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-end gap-1.5">
        <UBadge :color="badgeColor(item.status)" variant="subtle" size="xs">
          {{ approvalStatusLabel(item.status) }}
        </UBadge>
        <template v-if="item.inlineActions !== false">
          <UButton
            v-if="item.pending && item.canApprove"
            size="xs"
            color="success"
            :loading="isActing('approve')"
            icon="i-lucide-check"
            label="Approve"
            @click="emit('action', item, 'approve')"
          />
          <UButton
            v-if="item.canDisburse"
            size="xs"
            color="primary"
            :loading="isActing('disburse')"
            icon="i-lucide-wallet"
            label="Disburse"
            @click="emit('action', item, 'disburse')"
          />
          <UButton
            v-if="item.pending && item.canReject"
            size="xs"
            color="error"
            variant="outline"
            :loading="isActing('reject')"
            icon="i-lucide-x"
            label="Reject"
            @click="reject"
          />
        </template>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-external-link"
          label="Open"
          :to="item.link"
        />
      </div>
    </div>
  </UCard>
</template>
