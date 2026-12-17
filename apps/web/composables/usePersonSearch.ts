import type { Paginated, PersonRow } from '~/types/portal'

/**
 * usePersonSearch — debounced server-side person lookup for EntitySelect
 * (AFC-631).
 *
 * For forms that do not already hold a people list (modals, minutes,
 * transfers, tasks, marriage). Queries the existing GET /api/people
 * `search` filter — no new endpoints. Options are the same caller-scoped
 * rows the People directory shows, so no new data exposure.
 *
 * Usage:
 * ```vue
 * <EntitySelect
 *   v-model="form.person"
 *   :items="personOptions"
 *   placeholder="Type a name to search…"
 *   :loading="personPending"
 *   server-search
 *   @update:search-term="onPersonSearch"
 * />
 * ```
 */
export function usePersonSearch() {
  const api = useApi()
  const term = ref('')

  // One async-data key per caller instance: the composable is used on many
  // pages; a shared cache key made a newly opened modal show stale rows.
  const key = `person-search-${useId()}`
  const { data, pending } = useAsyncData(
    key,
    () =>
      api.get<Paginated<PersonRow>>('/api/people', {
        query: {
          ...(term.value.trim() ? { search: term.value.trim() } : {}),
          limit: 25,
        },
      }),
    { watch: [term] },
  )

  // Labels differentiate same-name people (board Dec 2026): name plus
  // branch and phone when the row carries them.
  const personOptions = computed(() =>
    (data.value?.data ?? []).map((row) => {
      const name = [row.last_name, row.preferred_name || row.first_name]
        .filter(Boolean)
        .join(' ')
      const suffix = [row.branch_name, row.phone].filter(Boolean).join(' · ')
      return { label: suffix ? `${name} — ${suffix}` : name, value: row.id }
    }),
  )

  const personById = computed(() => {
    const map = new Map<string, PersonRow>()
    for (const row of data.value?.data ?? []) map.set(row.id, row)
    return map
  })

  let timer: ReturnType<typeof setTimeout> | null = null
  function onPersonSearch(value: string): void {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      term.value = value
    }, 250)
  }

  return { personOptions, personPending: pending, onPersonSearch, personById }
}
