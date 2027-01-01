export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  color?: 'error' | 'primary' | 'warning' | 'neutral'
}

export interface ConfirmRequest extends ConfirmOptions {
  id: number
}

let resolver: ((value: boolean) => void) | null = null
let previousFocus: HTMLElement | null = null
let nextId = 0

/**
 * Global in-app confirmation dialog. Call `confirm(options)` and await the
 * boolean result; `<ConfirmDialog />` mounted once in app.vue renders it.
 */
export function useConfirmDialog() {
  const state = useState<ConfirmRequest | null>('afc:confirm-dialog', () => null)

  function settle(value: boolean): void {
    const resolve = resolver
    resolver = null
    state.value = null
    resolve?.(value)
    if (import.meta.client && value) {
      const target = previousFocus
      previousFocus = null
      if (target?.isConnected) {
        nextTick(() => target.focus())
      }
    } else {
      previousFocus = null
    }
  }

  function confirm(options: ConfirmOptions): Promise<boolean> {
    resolver?.(false)
    if (import.meta.client && document.activeElement instanceof HTMLElement) {
      previousFocus = document.activeElement
    }
    return new Promise((resolve) => {
      resolver = resolve
      state.value = { ...options, id: ++nextId }
    })
  }

  return { state, confirm, settle }
}
