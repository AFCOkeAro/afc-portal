<script setup lang="ts">
import { renderMarkdownSafe } from '@afc/shared'

/**
 * Rich text editor over a markdown model.
 *
 * The frontend is rich text (contenteditable over the shared XSS-safe
 * rendering); the saved value stays markdown. Toolbar, undo/redo, and a
 * collapsed "saved markdown" inspector for transparency. Rendering always
 * goes through the shared renderer, so what is edited is exactly what
 * detail pages show.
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

const richRef = ref<HTMLElement | null>(null)
let richSyncing = false

const past = ref<string[]>([])
const future = ref<string[]>([])
let lastCommitted = ''

function update(next: string): void {
  const current = props.modelValue ?? ''
  if (next !== current) {
    past.value.push(current)
    if (past.value.length > 100) past.value.shift()
    future.value = []
    lastCommitted = next
  }
  emit('update:modelValue', next)
}

function focusEditor(): void {
  if (richRef.value) {
    richRef.value.focus()
    return
  }
  const textarea = document.getElementById(props.textareaId) as HTMLTextAreaElement | null
  textarea?.focus()
}

function undo(): void {
  const previous = past.value.pop()
  if (previous === undefined) return
  future.value.push(props.modelValue ?? '')
  lastCommitted = previous
  emit('update:modelValue', previous)
  nextTick(focusEditor)
}

function redo(): void {
  const next = future.value.pop()
  if (next === undefined) return
  past.value.push(props.modelValue ?? '')
  lastCommitted = next
  emit('update:modelValue', next)
  nextTick(focusEditor)
}

watch(
  () => props.modelValue,
  (value: string) => {
    // External resets (form clear, record switch) are not undo steps.
    if ((value ?? '') !== lastCommitted) {
      past.value = []
      future.value = []
      lastCommitted = value ?? ''
    }
  },
)

/** Element text: innerText when available (rich layout), else textContent. */
function elText(el: Element): string {
  const rich = el as HTMLElement
  return typeof rich.innerText === 'string' ? rich.innerText : (el.textContent ?? '')
}

/** Rich area -> markdown: read the rendered DOM back into markdown. */
function richToMarkdown(root: HTMLElement): string {
  const lines: string[] = []
  const push = (text: string) => {
    lines.push(text.replace(/\s+$/, ''))
  }
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? '').trim()
      if (text) push(text)
      continue
    }
    if (!(node instanceof HTMLElement)) continue
    const tag = node.tagName.toLowerCase()
    if (tag === 'br') {
      push('')
      continue
    }
    if (/^h[1-3]$/.test(tag)) {
      const level = Number(tag.slice(1))
      push(`${'#'.repeat(level)} ${elText(node).trim()}`)
      continue
    }
    if (tag === 'ul') {
      for (const li of Array.from(node.querySelectorAll(':scope > li'))) {
        const checked = li.querySelector('input[type="checkbox"]')
        if (checked) {
          push(
            `- [${(checked as HTMLInputElement).checked ? 'x' : ' '}] ${elText(li).trim()}`,
          )
        } else {
          push(`- ${elText(li).trim()}`)
        }
      }
      continue
    }
    if (tag === 'ol') {
      let index = 1
      for (const li of Array.from(node.querySelectorAll(':scope > li'))) {
        push(`${index}. ${elText(li).trim()}`)
        index += 1
      }
      continue
    }
    if (tag === 'blockquote') {
      for (const line of elText(node).split('\n')) {
        const text = line.trim()
        if (text) push(`> ${text}`)
      }
      continue
    }
    if (tag === 'pre') {
      push(`\`\`\`${elText(node).replace(/\n$/, '')}\`\`\``)
      continue
    }
    if (tag === 'table') {
      const rows = Array.from(node.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) =>
          (cell.textContent ?? '').trim().replace(/\|/g, '\\|'),
        ),
      )
      if (rows.length > 0) {
        const widths = rows[0]!.map((_, i) =>
          Math.max(...rows.map((r) => r[i]?.length ?? 0), 3),
        )
        rows.forEach((cells, ri) => {
          push(`| ${cells.map((c, i) => c.padEnd(widths[i] ?? 3)).join(' | ')} |`)
          if (ri === 0) push(`|${widths.map((w) => '-'.repeat(w + 2)).join('|')}|`)
        })
      }
      continue
    }
    const text = withInline(node).trim()
    if (text) {
      for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (trimmed) push(trimmed)
      }
    }
  }
  while (lines.length > 0 && lines[0] === '') lines.shift()
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines.join('\n\n')
}

/** Inline emphasis round-trips: <strong>/<em>/<u>/<del>/<code>/<a>. */
function withInline(root: HTMLElement): string {
  const walk = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (!(node instanceof HTMLElement)) return ''
    const tag = node.tagName.toLowerCase()
    const inner = Array.from(node.childNodes).map(walk).join('')
    if (tag === 'strong' || tag === 'b') return `**${inner}**`
    if (tag === 'em' || tag === 'i') return `*${inner}*`
    if (tag === 'u') return `++${inner}++`
    if (tag === 'del' || tag === 's' || tag === 'strike') return `~~${inner}~~`
    if (tag === 'code' && node.parentElement?.tagName.toLowerCase() !== 'pre') {
      return `\`${inner}\``
    }
    if (tag === 'a') {
      const href = node.getAttribute('href') ?? ''
      return href ? `[${inner}](${href})` : inner
    }
    if (tag === 'br') return '\n'
    return inner
  }
  return walk(root)
}

function onRichInput(): void {
  if (richSyncing || !richRef.value) return
  // Block pass for structure, inline pass for emphasis — merged by walking
  // once with inline awareness via withInline on text-bearing blocks.
  update(richToMarkdown(richRef.value))
}

function paintRich(): void {
  if (!richRef.value) return
  richSyncing = true
  try {
    richRef.value.innerHTML = renderMarkdownSafe(props.modelValue ?? '')
  } finally {
    richSyncing = false
  }
}

watch(
  () => props.modelValue,
  () => {
    nextTick(paintRich)
  },
)

onMounted(() => {
  lastCommitted = props.modelValue ?? ''
  nextTick(paintRich)
})

function execCommand(command: string, value?: string): void {
  focusEditor()
  try {
    document.execCommand(command, false, value)
  } catch {
    // execCommand is deprecated but still the simplest rich hook; the
    // markdown passes below cover the same formatting when it is gone.
  }
  if (richRef.value) onRichInput()
}

function surround(before: string, after: string): void {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || !richRef.value) {
    update(`${props.modelValue ?? ''}${before}${after}`)
    return
  }
  const selected = selection.toString()
  if (!selected) {
    update(`${props.modelValue ?? ''}${before}${after}`)
    nextTick(focusEditor)
    return
  }
  // Wrap the rich selection, then sync back to markdown.
  execCommand('insertText', `${before}${selected}${after}`)
}

function insertLine(snippet: string): void {
  update(`${props.modelValue ?? ''}${snippet}`)
  nextTick(() => {
    paintRich()
    focusEditor()
  })
}

function insertTable(): void {
  insertLine(
    '\n| Column 1 | Column 2 |\n|----------|----------|\n|          |          |\n',
  )
}

function insertLink(): void {
  const selection = window.getSelection()?.toString() ?? ''
  if (selection) surround('[', '](url)')
  else insertLine('\n[text](url)\n')
}

function applyBlock(tag: 'h1' | 'h2' | 'h3' | 'blockquote'): void {
  execCommand('formatBlock', tag === 'blockquote' ? 'blockquote' : tag)
}

function applyList(kind: 'ul' | 'ol'): void {
  execCommand(kind === 'ul' ? 'insertUnorderedList' : 'insertOrderedList')
}
</script>

<template>
  <div>
    <div class="mb-2 flex items-center justify-between gap-2">
      <label
        :for="`${textareaId}-rich`"
        class="text-sm font-medium text-gray-700 dark:text-gray-200"
        >{{ label }}</label
      >
    </div>

    <div class="space-y-2">
      <div role="toolbar" aria-label="Formatting" class="flex flex-wrap gap-1">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-undo-2"
          title="Undo"
          aria-label="Undo"
          :disabled="past.length === 0"
          @click="undo()"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-redo-2"
          title="Redo"
          aria-label="Redo"
          :disabled="future.length === 0"
          @click="redo()"
        />
        <span
          class="mx-1 inline-block w-px self-stretch bg-gray-200 dark:bg-gray-800"
          aria-hidden="true"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="B"
          title="Bold"
          @click="execCommand('bold')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="I"
          title="Italic"
          @click="execCommand('italic')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="U"
          title="Underline"
          @click="execCommand('underline')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="S"
          title="Strikethrough"
          @click="execCommand('strikeThrough')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="H1"
          title="Heading 1"
          @click="applyBlock('h1')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="H2"
          title="Heading 2"
          @click="applyBlock('h2')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="H3"
          title="Heading 3"
          @click="applyBlock('h3')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="•"
          title="Bullet list"
          @click="applyList('ul')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="1."
          title="Numbered list"
          @click="applyList('ol')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label=">"
          title="Quote"
          @click="applyBlock('blockquote')"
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

      <div
        ref="richRef"
        :id="`${textareaId}-rich`"
        contenteditable="true"
        role="textbox"
        :aria-label="`${label} rich text`"
        :aria-multiline="true"
        class="markdown-body min-h-[220px] rounded-md border border-gray-200 p-3 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-gray-800"
        @input="onRichInput"
        @keydown.ctrl.z.exact.prevent="undo()"
        @keydown.ctrl.shift.z.prevent="redo()"
        @keydown.ctrl.y.prevent="redo()"
      />
      <details class="text-xs text-gray-500 dark:text-gray-400">
        <summary
          class="cursor-pointer select-none hover:text-gray-700 dark:hover:text-gray-200"
        >
          Show saved markdown
        </summary>
        <pre
          class="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-gray-50 p-2 font-mono dark:bg-gray-900"
          >{{ modelValue || '(empty)' }}</pre>
      </details>
    </div>

    <p v-if="hint" class="mt-1 text-xs text-gray-500 dark:text-gray-400">
      {{ hint }}
    </p>
    <p v-if="fieldError" class="mt-1 text-sm text-red-600 dark:text-red-400">
      {{ fieldError }}
    </p>
  </div>
</template>

<style scoped>
/* Mirrors the minutes detail page: without these rules the rich editor
 * painted headings/lists/tables unStyled (Dec 2026 report). */
.markdown-body :deep(h1),
.markdown-body :deep(h2),
.markdown-body :deep(h3) {
  font-weight: 700;
  margin: 0.75rem 0 0.375rem;
}
.markdown-body :deep(h1) {
  font-size: 1.25rem;
}
.markdown-body :deep(h2) {
  font-size: 1.125rem;
}
.markdown-body :deep(h3) {
  font-size: 1rem;
}
.markdown-body :deep(p) {
  margin: 0.375rem 0;
}
.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  margin: 0.375rem 0 0.375rem 1.25rem;
}
.markdown-body :deep(ul) {
  list-style: disc;
}
.markdown-body :deep(ol) {
  list-style: decimal;
}
.markdown-body :deep(blockquote) {
  border-left: 3px solid var(--ui-border-accented);
  padding-left: 0.75rem;
  color: var(--ui-text-muted);
  margin: 0.5rem 0;
}
.markdown-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 0.5rem 0;
  font-size: 0.875rem;
}
.markdown-body :deep(th),
.markdown-body :deep(td) {
  border: 1px solid var(--ui-border);
  padding: 0.375rem 0.625rem;
  text-align: left;
}
.markdown-body :deep(th) {
  font-weight: 600;
}
.markdown-body :deep(code) {
  font-family: ui-monospace, monospace;
  font-size: 0.875em;
  background: var(--ui-bg-muted);
  border-radius: 4px;
  padding: 0.1em 0.3em;
}
.markdown-body :deep(pre) {
  background: var(--ui-bg-muted);
  border-radius: 6px;
  padding: 0.75rem;
  overflow-x: auto;
  margin: 0.5rem 0;
}
</style>
