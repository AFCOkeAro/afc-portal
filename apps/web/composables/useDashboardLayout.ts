/**
 * useDashboardLayout — per-user, per-dashboard customization (board
 * Dec 2026): reorder blocks, hide/show, and personal link cards.
 *
 * Every dashboard passes its own key ('main', 'people', 'office', …);
 * layouts persist in localStorage per dashboard and sync to the single
 * server document (dashboard_layouts, 0147) as a map
 * `{ dashboards: { [key]: LayoutState } }`. The legacy flat document
 * (pre-keying) is read as the 'main' dashboard for compatibility.
 * State is shared through useState so the page and its
 * DashboardCustomizePanel always agree.
 */
export interface DashboardCustomCard {
  id: string
  label: string
  to: string
  accent: 'blue' | 'green' | 'amber' | 'violet' | 'rose' | 'teal' | 'indigo'
}

export interface DashboardBlock {
  key: string
  label: string
}

interface LayoutState {
  order: Record<string, number>
  hidden: string[]
  customs: DashboardCustomCard[]
}

const LEGACY_KEY = 'afc-dashboard-layout-v1'
const emptyLayout = (): LayoutState => ({ order: {}, hidden: [], customs: [] })

function storageKey(dashboardKey: string): string {
  return `afc-dashboard-layout:${dashboardKey}`
}

function loadLocal(dashboardKey: string): LayoutState {
  if (import.meta.server) return emptyLayout()
  try {
    const raw =
      localStorage.getItem(storageKey(dashboardKey)) ??
      (dashboardKey === 'main' ? localStorage.getItem(LEGACY_KEY) : null)
    if (!raw) return emptyLayout()
    const parsed = JSON.parse(raw) as Partial<LayoutState>
    return {
      order: parsed.order ?? {},
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden : [],
      customs: Array.isArray(parsed.customs) ? parsed.customs : [],
    }
  } catch {
    return emptyLayout()
  }
}

function normalizeServerDoc(doc: unknown): Record<string, LayoutState> {
  if (!doc || typeof doc !== 'object') return {}
  const record = doc as Record<string, unknown>
  const dashboards = record.dashboards
  if (dashboards && typeof dashboards === 'object' && !Array.isArray(dashboards)) {
    const out: Record<string, LayoutState> = {}
    for (const [key, value] of Object.entries(dashboards as Record<string, unknown>)) {
      if (value && typeof value === 'object') {
        const layout = value as Partial<LayoutState>
        out[key] = {
          order: layout.order ?? {},
          hidden: Array.isArray(layout.hidden) ? layout.hidden : [],
          customs: Array.isArray(layout.customs) ? layout.customs : [],
        }
      }
    }
    return out
  }
  // Legacy flat document = the main dashboard.
  if ('order' in record || 'hidden' in record || 'customs' in record) {
    return {
      main: {
        order: (record.order as Record<string, number> | undefined) ?? {},
        hidden: Array.isArray(record.hidden) ? (record.hidden as string[]) : [],
        customs: Array.isArray(record.customs)
          ? (record.customs as DashboardCustomCard[])
          : [],
      },
    }
  }
  return {}
}

export function useDashboardLayout(keys: string[], dashboardKey = 'main') {
  const all = useState<Record<string, LayoutState>>('afc-dashboard-layouts', () => ({}))
  if (!all.value[dashboardKey]) {
    all.value = { ...all.value, [dashboardKey]: loadLocal(dashboardKey) }
  }
  const state = computed<LayoutState>({
    get: () => all.value[dashboardKey] ?? emptyLayout(),
    set: (value: LayoutState) => {
      all.value = { ...all.value, [dashboardKey]: value }
    },
  })

  const synced = useState<boolean>('afc-dashboard-layout-synced', () => false)
  if (!synced.value && !import.meta.server) {
    synced.value = true
    void (async () => {
      try {
        const api = useApi()
        const res = await api.get<{ data: unknown }>('/api/me/dashboard-layout')
        const server = normalizeServerDoc(res.data)
        for (const [key, layout] of Object.entries(server)) {
          const local = all.value[key]
          const localIsDefault =
            !local ||
            (Object.keys(local.order).length === 0 &&
              local.hidden.length === 0 &&
              local.customs.length === 0)
          if (localIsDefault) {
            all.value = { ...all.value, [key]: layout }
          }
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
        localStorage.setItem(storageKey(dashboardKey), JSON.stringify(value))
      } catch {
        /* private mode: customization stays session-only */
      }
      void (async () => {
        try {
          const api = useApi()
          await api.put('/api/me/dashboard-layout', {
            layout: { dashboards: all.value },
          })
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
    state.value = emptyLayout()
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
