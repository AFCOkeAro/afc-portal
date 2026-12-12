/**
 * useDashboardLayout — per-user dashboard customization (board request Dec
 * 2026): reorder blocks, hide/show, and personal link cards. Persisted in
 * localStorage (per browser profile); cross-device sync arrives with the
 * per-user layout collection.
 */
export interface DashboardCustomCard {
  id: string
  label: string
  to: string
  accent: 'blue' | 'green' | 'amber' | 'violet' | 'rose' | 'teal' | 'indigo'
}

const KEY = 'afc-dashboard-layout-v1'

interface LayoutState {
  order: Record<string, number>
  hidden: string[]
  customs: DashboardCustomCard[]
}

function load(): LayoutState {
  if (import.meta.server) return { order: {}, hidden: [], customs: [] }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { order: {}, hidden: [], customs: [] }
    const parsed = JSON.parse(raw) as Partial<LayoutState>
    return {
      order: parsed.order ?? {},
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden : [],
      customs: Array.isArray(parsed.customs) ? parsed.customs : [],
    }
  } catch {
    return { order: {}, hidden: [], customs: [] }
  }
}

export function useDashboardLayout(keys: string[]) {
  const state = ref<LayoutState>(load())

  // Cross-device sync (0147): the server document wins when the local copy
  // is the default; afterwards every write goes to both (localStorage for
  // instant boot, the API for other devices).
  if (!import.meta.server) {
    void (async () => {
      try {
        const api = useApi()
        const res = await api.get<{ data: LayoutState | null }>(
          '/api/me/dashboard-layout',
        )
        const server = res.data
        if (server && (server.order || server.hidden || server.customs)) {
          state.value = server
        }
      } catch {
        /* offline: localStorage remains the source */
      }
    })()
  }

  watch(
    state,
    (value: LayoutState) => {
      if (import.meta.server) return
      try {
        localStorage.setItem(KEY, JSON.stringify(value))
      } catch {
        /* private mode: customization stays session-only */
      }
      void (async () => {
        try {
          const api = useApi()
          await api.put('/api/me/dashboard-layout', { layout: value })
        } catch {
          /* offline: the next change retries */
        }
      })()
    },
    { deep: true },
  )

  /** CSS order for a block: explicit rank wins, then declaration order. */
  function rankOf(key: string, fallback: number): number {
    const explicit = state.value.order[key]
    return explicit === undefined ? 100 + fallback : explicit
  }
  function isHidden(key: string): boolean {
    return state.value.hidden.includes(key)
  }
  function move(key: string, dir: -1 | 1): void {
    const ranks = new Map(keys.map((k, i) => [k, rankOf(k, i)]))
    const current = ranks.get(key) ?? 0
    // Swap with the nearest neighbour in the requested direction.
    let target: string | null = null
    let best: number | null = null
    for (const [k, r] of ranks as Map<string, number>) {
      if (k === key) continue
      if (dir === -1 && r < current && (best === null || r > best)) {
        best = r
        target = k
      }
      if (dir === 1 && r > current && (best === null || r < best)) {
        best = r
        target = k
      }
    }
    if (!target) return
    const swapped = new Map(ranks)
    swapped.set(key, best as number)
    swapped.set(target, current)
    const next: Record<string, number> = { ...state.value.order }
    for (const [k, r] of swapped as Map<string, number>) next[k] = r
    state.value = { ...state.value, order: next }
  }
  function setHidden(key: string, hidden: boolean): void {
    const list = state.value.hidden.filter((k: string) => k !== key)
    if (hidden) list.push(key)
    state.value = { ...state.value, hidden: list }
  }
  function addCustom(card: Omit<DashboardCustomCard, 'id'>): void {
    const id = `custom-${Date.now().toString(36)}`
    state.value = {
      ...state.value,
      customs: [...state.value.customs, { ...card, id }],
    }
  }
  function removeCustom(id: string): void {
    state.value = {
      ...state.value,
      customs: state.value.customs.filter((card: DashboardCustomCard) => card.id !== id),
    }
  }
  function reset(): void {
    state.value = { order: {}, hidden: [], customs: [] }
  }

  return {
    state,
    rankOf,
    isHidden,
    move,
    setHidden,
    addCustom,
    removeCustom,
    reset,
  }
}
