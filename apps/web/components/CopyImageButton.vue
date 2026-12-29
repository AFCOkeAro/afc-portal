<script setup lang="ts">
/**
 * Copy-as-image button (Dec 2026): renders the section identified by
 * `targetId` to a PNG and copies it to the clipboard (paste straight into
 * WhatsApp/email), falling back to a download where the ClipboardItem
 * API is unavailable.
 *
 * Robustness (the "copies nothing" report): Tailwind v4 emits oklch()
 * colours, which html-to-image cannot serialize in every browser — the
 * capture throws and the old button swallowed it silently. Capture now
 * tries (1) plain with skipFonts, then (2) a cloned subtree whose
 * computed oklch/lab colours are rewritten to canvas-normalized rgb(),
 * and surfaces failures on the button instead of failing quietly.
 */
const props = withDefaults(
  defineProps<{
    targetId: string
    fileName?: string
    label?: string
  }>(),
  { fileName: 'chart.png', label: 'Copy as image' },
)

const state = ref<'idle' | 'busy' | 'copied' | 'failed' | 'downloaded'>('idle')
let resetTimer: ReturnType<typeof setTimeout> | undefined

function flash(next: typeof state.value): void {
  state.value = next
  clearTimeout(resetTimer)
  resetTimer = setTimeout(() => {
    state.value = 'idle'
  }, 3000)
}

function normalizeClone(node: HTMLElement): { clone: HTMLElement; cleanup: () => void } {
  const clone = node.cloneNode(true) as HTMLElement
  const originals: HTMLElement[] = [
    node,
    ...(Array.from(node.querySelectorAll('*')) as HTMLElement[]),
  ]
  const clones: HTMLElement[] = [
    clone,
    ...(Array.from(clone.querySelectorAll('*')) as HTMLElement[]),
  ]
  const probe = document.createElement('canvas').getContext('2d')
  originals.forEach((orig, i) => {
    const el = clones[i]
    if (!el || !orig) return
    const computed = getComputedStyle(orig)
    let cssText = ''
    for (const prop of Array.from(computed)) {
      let value = computed.getPropertyValue(prop)
      if (/oklch|oklab|lab\(|lch\(/.test(value) && probe) {
        probe.fillStyle = value
        value = probe.fillStyle
      }
      cssText += `${prop}:${value};`
    }
    el.setAttribute('style', cssText)
    // Copy-as-image must show the whole section, never a scroll viewport.
    // Expand scroll containers and remove clipping/scrollbars in the clone so
    // the captured image has every row and column visible.
    const overflowX = computed.overflowX
    const overflowY = computed.overflowY
    if (
      orig === node ||
      /(auto|scroll)/.test(overflowX) ||
      /(auto|scroll)/.test(overflowY) ||
      orig.scrollWidth > orig.clientWidth + 1 ||
      orig.scrollHeight > orig.clientHeight + 1
    ) {
      el.style.setProperty('overflow', 'visible', 'important')
      el.style.setProperty('overflow-x', 'visible', 'important')
      el.style.setProperty('overflow-y', 'visible', 'important')
      el.style.setProperty('max-height', 'none', 'important')
      if (orig !== node) el.style.setProperty('height', 'auto', 'important')
      el.scrollTop = 0
      el.scrollLeft = 0
    }
  })
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-9999px;top:0;z-index:-1;'
  host.appendChild(clone)
  document.body.appendChild(host)
  // Let the clone grow to the full table/content width so wide register tables
  // are captured completely instead of clipped at the card width.
  const rect = clone.getBoundingClientRect()
  const contentWidth = Math.max(clone.scrollWidth, rect.width)
  if (Number.isFinite(contentWidth) && contentWidth > 0) {
    clone.style.setProperty('width', `${Math.ceil(contentWidth)}px`, 'important')
    clone.style.setProperty('max-width', 'none', 'important')
  }
  const contentHeight = Math.max(clone.scrollHeight, rect.height)
  if (Number.isFinite(contentHeight) && contentHeight > 0) {
    clone.style.setProperty('height', `${Math.ceil(contentHeight)}px`, 'important')
  }
  return {
    clone,
    cleanup: () => host.remove(),
  }
}
function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  const head = dataUrl.slice(0, comma)
  const binary = atob(dataUrl.slice(comma + 1))
  const mime = /:(.*?);/.exec(head)?.[1] ?? 'image/png'
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

async function renderPng(node: HTMLElement): Promise<string> {
  const { toPng } = await import('html-to-image')
  const { clone, cleanup } = normalizeClone(node)
  try {
    return await toPng(clone, { cacheBust: false, pixelRatio: 2, skipFonts: true })
  } catch {
    return await toPng(node, { cacheBust: false, pixelRatio: 2, skipFonts: true })
  } finally {
    cleanup()
  }
}

async function copyAsImage(): Promise<void> {
  const node = document.getElementById(props.targetId)
  if (!node || state.value === 'busy') return
  flash('busy')
  try {
    const dataUrl = await renderPng(node)
    // NOTE: fetch(dataUrl) rejects multi-MB data URLs in Chromium — the
    // "copies nothing" failure (Dec 2026 repro). Decode base64 directly.
    const blob = dataUrlToBlob(dataUrl)
    let done = false
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        done = true
      }
    } catch {
      done = false
    }
    if (done) {
      flash('copied')
      return
    }
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = props.fileName
    link.click()
    flash('downloaded')
  } catch {
    flash('failed')
  }
}

const buttonLabel = computed(() => {
  if (state.value === 'busy') return 'Copying…'
  if (state.value === 'copied') return 'Copied!'
  if (state.value === 'downloaded') return 'Downloaded'
  if (state.value === 'failed') return 'Copy failed — retry'
  return props.label
})
</script>

<template>
  <UButton
    size="xs"
    :color="state === 'failed' ? 'error' : 'neutral'"
    variant="outline"
    :icon="
      state === 'copied' || state === 'downloaded'
        ? 'i-lucide-check'
        : state === 'failed'
          ? 'i-lucide-triangle-alert'
          : 'i-lucide-copy'
    "
    :label="buttonLabel"
    :loading="state === 'busy'"
    :aria-label="`Copy ${label} to clipboard as image`"
    :title="
      state === 'failed'
        ? 'The image capture failed in this browser — tap again, or screenshot the section'
        : undefined
    "
    @click="copyAsImage"
  />
</template>
