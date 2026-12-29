/**
 * Shared Cloudflare Turnstile lifecycle for public forms (AFC-1429 F4).
 *
 * The server's `verifyTurnstileIfConfigured` (server/utils/turnstile.ts)
 * requires `turnstile_token` on every public write route whenever the deploy
 * sets the secret — and closes the form with 503 in production when it does
 * not. This composable is the client half: it injects the Turnstile script
 * once, renders the widget into a caller-supplied element with `render:
 * explicit`, mints a fresh token per submit (tokens are one-time), and
 * reports failure through a reactive flag so the form can say what happened.
 *
 * Mirrors the register.vue implementation line for line in behaviour —
 * register.vue keeps its local copy until the AFC-1403 tree lands (it is a
 * claimed file); converging it onto this composable is the recorded
 * follow-up so there is exactly one widget lifecycle.
 */
export function useTurnstile(el: Ref<HTMLElement | null>) {
  const config = useRuntimeConfig()
  const siteKey = String(config.public.turnstileSiteKey ?? '').trim()
  const widgetId = ref<string | null>(null)
  const token = ref('')
  const failed = ref(false)
  let pendingResolve: ((value: string) => void) | null = null

  interface TurnstileApi {
    render: (element: string | HTMLElement, options: Record<string, unknown>) => string
    execute: (widgetId?: string) => void
    reset: (widgetId?: string) => void
  }
  type WindowWithTurnstile = Window & { turnstile?: TurnstileApi }

  function render(): void {
    if (!siteKey || !el.value || widgetId.value) return
    const api = (window as unknown as WindowWithTurnstile).turnstile
    if (!api) return
    try {
      widgetId.value = api.render(el.value, {
        sitekey: siteKey,
        callback: (value: string) => {
          token.value = value
          failed.value = false
          const resolve = pendingResolve
          pendingResolve = null
          if (resolve) resolve(value)
        },
        'error-callback': () => {
          token.value = ''
          failed.value = true
          const resolve = pendingResolve
          pendingResolve = null
          if (resolve) resolve('')
        },
        'expired-callback': () => {
          token.value = ''
        },
      })
    } catch {
      failed.value = true
    }
  }

  function ensureScript(): void {
    if (!siteKey) return
    if ((window as unknown as WindowWithTurnstile).turnstile) {
      render()
      return
    }
    if (document.querySelector('script[data-afc-turnstile]')) return
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.defer = true
    script.dataset.afcTurnstile = '1'
    script.onload = () => render()
    script.onerror = () => {
      failed.value = true
    }
    document.head.appendChild(script)
  }

  function reset(): void {
    token.value = ''
    try {
      const api = (window as unknown as WindowWithTurnstile).turnstile
      if (api && widgetId.value) api.reset(widgetId.value)
    } catch {
      // A failed reset just means the next execute mints a new token anyway.
    }
  }

  /**
   * Solve the challenge now (tokens are minted at submit, not at page load).
   * Resolves with the token — '' when verification did not complete (no
   * site key, widget error, or the 30s timeout), which the caller must treat
   * as "do not submit".
   */
  function execute(): Promise<string> {
    return new Promise((resolve) => {
      const api = (window as unknown as WindowWithTurnstile).turnstile
      if (!siteKey || !api || !widgetId.value) {
        resolve('')
        return
      }
      let settled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const done = (value: string) => {
        if (!settled) {
          settled = true
          if (timer) clearTimeout(timer)
          resolve(value)
        }
      }
      pendingResolve = (value: string) => done(value)
      timer = setTimeout(() => {
        pendingResolve = null
        done('')
      }, 30000)
      try {
        api.execute(widgetId.value)
      } catch {
        pendingResolve = null
        done('')
      }
    })
  }

  // The element is usually inside a v-if branch (loading/error/done states
  // above the form). Render as soon as it appears; the script load renders
  // again on its own when it arrives later.
  watch(el, (node: HTMLElement | null) => {
    if (node && siteKey) ensureScript()
  })

  return { enabled: Boolean(siteKey), failed, execute, reset, ensure: ensureScript }
}
