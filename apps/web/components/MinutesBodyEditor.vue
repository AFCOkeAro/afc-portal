<script setup lang="ts">
import { renderMarkdownSafe } from '@afc/shared'

/**
 * Markdown editor with rendered preview first.
 *
 * One model, three views: Preview (default, rendered and readable with a
 * one-tap path into editing), Split (toolbar + source beside live
 * preview), and Markdown (toolbar + full-width source). Rendering always
 * goes through the shared XSS-safe renderer, so what is previewed is
 * exactly what detail pages show.
 */
const props = withDefaults(
  defineProps<{
    modelValue: string
    textareaId?: string
    fieldError?: string
    label?: string
    hint?: string
    rows?: number
  }>(),
  { textareaId: 'minutes-body', label: 'Body', hint: '', rows: 12 },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

type Mode = 'preview' | 'split' | 'markdown'
const mode = ref<Mode>('preview')

const previewHtml = computed(() => renderMarkdownSafe(props.modelValue ?? ''))

const MODES: Array<{ id: Mode; label: string }> = [
  { id: 'preview', label: 'Preview' },
  { id: 'split', label: 'Split' },
  { id: 'markdown', label: 'Markdown' },
]

function update(next: string): void {
  emit('update:modelValue', next)
}

function surround(before: string, after: string): void {
  const textarea = document.getElementById(props.textareaId) as HTMLTextAreaElement | null
  const value = props.modelValue ?? ''
  if (!textarea) {
    update(value + before + after)
    return
  }
  const start = textarea.selectionStart
  const end = textarea.selectionEnd
  const selected = value.slice(start, end)
  const next = value.slice(0, start) + before + selected + after + value.slice(end)
  update(next)
  nextTick(() => {
    textarea.focus()
    textarea.setSelectionRange(start + before.length, end + before.length)
  })
}

function insertLine(snippet: string): void {
  const textarea = document.getElementById(props.textareaId) as HTMLTextAreaElement | null
  const value = props.modelValue ?? ''
  if (!textarea) {
    update(`${value}${snippet}`)
    return
  }
  const start = textarea.selectionStart
  const next = `${value.slice(0, start)}${snippet}${value.slice(start)}`
  update(next)
  nextTick(() => {
    textarea.focus()
    const at = start + snippet.length
    textarea.setSelectionRange(at, at)
  })
}

function insertTable(): void {
  insertLine('\n| Column 1 | Column 2 |\n|----------|----------|\n|          |          |\n')
}

function insertLink(): void {
  surround('[text](url)', '')
}
</script>

<template>
  <div>
    <div class="mb-2 flex items-center justify-between gap-2">
      <label
        :for="textareaId"
        class="text-sm font-medium text-gray-700 dark:text-gray-200"
        >{{ label }}</label
      >
      <div
        role="group"
        aria-label="Editor view"
        class="flex rounded-md border border-gray-200 dark:border-gray-800"
      >
        <UButton
          v-for="item in MODES"
          :key="item.id"
          size="xs"
          :color="mode === item.id ? 'primary' : 'neutral'"
          :variant="mode === item.id ? 'solid' : 'ghost'"
          :label="item.label"
          :aria-pressed="mode === item.id ? 'true' : 'false'"
          @click="mode = item.id"
        />
      </div>
    </div>

    <!-- Preview-first: the readable rendering with a path into editing. -->
    <div v-if="mode === 'preview'">
      <div
        class="min-h-[200px] rounded-md border border-gray-200 p-3 dark:border-gray-800"
      >
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div v-if="modelValue" class="markdown-body" v-html="previewHtml" />
        <p v-else class="text-sm text-gray-500">
          Nothing to preview yet — switch to Split or Markdown to write.
        </p>
      </div>
      <div class="mt-2 flex gap-2">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-pen-line"
          label="Edit"
          @click="mode = 'split'"
        />
      </div>
    </div>

    <div v-else class="space-y-2">
      <div role="toolbar" aria-label="Formatting" class="flex flex-wrap gap-1">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="B"
          title="Bold"
          @click="surround('**', '**')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="I"
          title="Italic"
          @click="surround('*', '*')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="U"
          title="Underline"
          @click="surround('++', '++')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="S"
          title="Strikethrough"
          @click="surround('~~', '~~')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="H1"
          title="Heading 1"
          @click="surround('# ', '')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="H2"
          title="Heading 2"
          @click="surround('## ', '')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="H3"
          title="Heading 3"
          @click="surround('### ', '')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="•"
          title="Bullet list"
          @click="surround('- ', '')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="1."
          title="Numbered list"
          @click="surround('1. ', '')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label=">"
          title="Quote"
          @click="surround('> ', '')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="`</>"
          title="Code"
          @click="surround('`', '`')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="Table"
          title="Insert table"
          @click="insertTable"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="Link"
          title="Insert link"
          @click="insertLink"
        />
      </div>

      <div :class="mode === 'split' ? 'grid gap-3 lg:grid-cols-2' : ''">
        <UTextarea
          :id="textareaId"
          :model-value="modelValue"
          class="w-full font-mono text-sm"
          :rows="rows"
          :aria-label="`${label} markdown source`"
          @update:model-value="update(String($event))"
        />
        <div
          v-if="mode === 'split'"
          class="min-h-[200px] rounded-md border border-gray-200 p-3 dark:border-gray-800"
          aria-label="Live preview"
        >
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div v-if="modelValue" class="markdown-body" v-html="previewHtml" />
          <p v-else class="text-sm text-gray-500">Live preview appears here.</p>
        </div>
      </div>
    </div>

      <p v-if="hint" class="mt-1 text-xs text-gray-500 dark:text-gray-400">
        {{ hint }}
      </p>
      <p v-if="fieldError" class="mt-1 text-sm text-red-600 dark:text-red-400">
        {{ fieldError }}
      </p>
  </div>
</template>
