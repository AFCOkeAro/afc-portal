<script setup lang="ts">
/**
 * Copy-as-image button (Dec 2026): renders the section identified by
 * `targetId` to a PNG and copies it to the clipboard (paste straight into
 * WhatsApp/email), falling back to a download where the ClipboardItem
 * API is unavailable (older Safari, non-secure contexts).
 */
const props = withDefaults(
  defineProps<{
    targetId: string
    fileName?: string
    label?: string
  }>(),
  { fileName: 'chart.png', label: 'Copy as image' },
)

const busy = ref(false)
const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | undefined

async function copyAsImage(): Promise<void> {
  const node = document.getElementById(props.targetId)
  if (!node || busy.value) return
  busy.value = true
  try {
    const { toPng } = await import('html-to-image')
    const dataUrl = await toPng(node, { cacheBust: true, pixelRatio: 2 })
    const blob = await (await fetch(dataUrl)).blob()
    let done = false
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        done = true
      }
    } catch {
      done = false
    }
    if (!done) {
      const link = document.createElement('a')
      link.href = dataUrl
      link.download = props.fileName
      link.click()
    }
    copied.value = true
    clearTimeout(resetTimer)
    resetTimer = setTimeout(() => {
      copied.value = false
    }, 2500)
  } catch {
    // Rendering failed (tainted canvas etc.): leave the button unchanged;
    // the section itself remains fully readable on screen.
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UButton
    size="xs"
    color="neutral"
    variant="outline"
    :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
    :label="copied ? 'Copied!' : label"
    :loading="busy"
    :aria-label="`Copy ${label} to clipboard as image`"
    @click="copyAsImage"
  />
</template>
