<script setup lang="ts">
import type { FeedbackQuestion } from '@afc/shared'

interface AnalysisRow {
  rating?: number | null
  answers?: Record<string, unknown> | null
}

const props = defineProps<{
  rows: AnalysisRow[]
  questions?: FeedbackQuestion[]
}>()

const total = computed(() => props.rows.length)
const ratedRows = computed(() =>
  props.rows.filter((row: AnalysisRow) => Number(row.rating ?? 0) > 0),
)
const averageRating = computed(() => {
  if (ratedRows.value.length === 0) return null
  const sum = ratedRows.value.reduce(
    (acc: number, row: AnalysisRow) => acc + Number(row.rating ?? 0),
    0,
  )
  return (sum / ratedRows.value.length).toFixed(1)
})
const ratingDistribution = computed(() =>
  [5, 4, 3, 2, 1].map((star: number) => {
    const count = ratedRows.value.filter(
      (row: AnalysisRow) => Number(row.rating ?? 0) === star,
    ).length
    return {
      star,
      count,
      percent:
        ratedRows.value.length > 0
          ? Math.round((count / ratedRows.value.length) * 100)
          : 0,
    }
  }),
)

function answerFilled(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((entry) => String(entry).trim() !== '')
  if (typeof value === 'boolean') return true
  return value !== null && value !== undefined && String(value).trim() !== ''
}

const questionSummaries = computed(() =>
  (props.questions ?? []).map((question: FeedbackQuestion) => {
    const values = props.rows
      .map((row: AnalysisRow) => row.answers?.[question.key])
      .filter(answerFilled)
    if (question.type === 'stars') {
      const rated = values
        .map((value: unknown) => Number(value))
        .filter((value: number) => Number.isFinite(value) && value > 0)
      const average =
        rated.length > 0
          ? (
              rated.reduce((sum: number, value: number) => sum + value, 0) / rated.length
            ).toFixed(1)
          : '—'
      const distribution = [5, 4, 3, 2, 1].map((star: number) => {
        const count = rated.filter(
          (value: number) => value === star || value >= star,
        ).length
        return {
          label: `${star} star${star === 1 ? '' : 's'}`,
          count: rated.filter((value: number) => value === star).length,
          percent: rated.length > 0 ? Math.round((count / rated.length) * 100) : 0,
        }
      })
      return {
        key: question.key,
        label: question.label,
        type: question.type,
        kind: 'stars' as const,
        answered: rated.length,
        average,
        options: distribution,
      }
    }
    if (
      question.type === 'radio' ||
      question.type === 'checkbox' ||
      question.type === 'select'
    ) {
      const optionCounts = new Map<string, number>()
      for (const option of question.options ?? []) optionCounts.set(option, 0)
      for (const value of values) {
        const picked = Array.isArray(value) ? value.map(String) : [String(value)]
        for (const option of picked) {
          if (!option.trim()) continue
          optionCounts.set(option, (optionCounts.get(option) ?? 0) + 1)
        }
      }
      const answered = question.type === 'checkbox' ? values.length : values.length
      return {
        key: question.key,
        label: question.label,
        type: question.type,
        kind: 'options' as const,
        answered,
        average: null,
        options: [...optionCounts.entries()].map(([label, count]) => ({
          label,
          count,
          percent: answered > 0 ? Math.round((count / answered) * 100) : 0,
        })),
      }
    }
    return {
      key: question.key,
      label: question.label,
      type: question.type,
      kind: 'text' as const,
      answered: values.length,
      average: null,
      options: [],
    }
  }),
)
</script>

<template>
  <div v-if="total > 0" class="space-y-3">
    <div class="grid gap-3 sm:grid-cols-3">
      <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
        <p class="text-xs uppercase tracking-wide text-gray-500">Responses</p>
        <p class="mt-1 text-2xl font-bold tabular-nums">{{ total }}</p>
      </div>
      <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
        <p class="text-xs uppercase tracking-wide text-gray-500">Average rating</p>
        <p class="mt-1 text-2xl font-bold tabular-nums">
          {{ averageRating ? `${averageRating}/5` : '—' }}
        </p>
      </div>
      <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
        <p class="text-xs uppercase tracking-wide text-gray-500">Rated responses</p>
        <p class="mt-1 text-2xl font-bold tabular-nums">{{ ratedRows.length }}</p>
      </div>
    </div>

    <div
      v-if="ratedRows.length > 0"
      class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
    >
      <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        Rating distribution
      </p>
      <ul class="space-y-1.5">
        <li
          v-for="row in ratingDistribution"
          :key="row.star"
          class="flex items-center gap-2 text-sm"
        >
          <span class="w-14 shrink-0 text-gray-600 dark:text-gray-300"
            >{{ row.star }} ★</span
          >
          <div class="h-2 flex-1 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
            <div class="h-2 rounded bg-amber-400" :style="{ width: `${row.percent}%` }" />
          </div>
          <span class="w-10 shrink-0 text-right text-xs tabular-nums text-gray-500">
            {{ row.count }}
          </span>
        </li>
      </ul>
    </div>

    <div
      v-for="summary in questionSummaries"
      :key="summary.key"
      class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm font-semibold">{{ summary.label }}</p>
        <span class="text-xs text-gray-500">
          {{ summary.answered }} response{{ summary.answered === 1 ? '' : 's' }}
          <template v-if="summary.kind === 'stars'"> · {{ summary.average }}/5</template>
        </span>
      </div>
      <ul v-if="summary.kind !== 'text'" class="mt-2 space-y-1.5">
        <li
          v-for="option in summary.options"
          :key="option.label"
          class="flex items-center gap-2 text-sm"
        >
          <span class="w-44 shrink-0 truncate text-xs text-gray-600 dark:text-gray-300">
            {{ option.label }}
          </span>
          <div class="h-2 flex-1 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
            <div
              class="h-2 rounded bg-primary-500"
              :style="{ width: `${option.percent}%` }"
            />
          </div>
          <span class="w-12 shrink-0 text-right text-xs tabular-nums text-gray-500">
            {{ option.count }} · {{ option.percent }}%
          </span>
        </li>
      </ul>
      <p v-else class="mt-1 text-xs text-gray-500">
        Written responses are shown in the feedback list below.
      </p>
    </div>
  </div>
</template>
