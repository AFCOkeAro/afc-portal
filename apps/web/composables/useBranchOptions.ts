import type { BranchSummary } from '~/types/portal'

interface SelectOption {
  label: string
  value: string
}
interface FinanceScopeOptions {
  branches: SelectOption[]
  zones: SelectOption[]
  areas: SelectOption[]
}

/**
 * useBranchOptions — caller-scoped branch list for EntitySelect (AFC-631).
 *
 * Fetches the existing GET /api/branches (same rows the branch filter
 * selects already use) and maps to label/value items. Finance pages pass
 * { finance: true } so positional Treasurers get their Treasurer-appointment
 * scope (and zones/areas) instead of an unrelated area role's scope.
 */
export function useBranchOptions(options?: { finance?: boolean }) {
  const api = useApi()
  const finance = options?.finance === true
  const key = finance ? 'finance-scope-options' : 'entity-select-branches'

  const { data, pending } = useAsyncData(key, async () => {
    if (!finance) return api.get<BranchSummary[]>('/api/branches')
    const res = await api.get<{ data: FinanceScopeOptions }>('/api/finance/scope-options')
    return res.data
  })

  const branchOptions = computed<SelectOption[]>(() => {
    if (finance) return (data.value as FinanceScopeOptions | null)?.branches ?? []
    return ((data.value as BranchSummary[] | null) ?? []).map((row) => ({
      label: row.name,
      value: row.id,
    }))
  })
  const zoneOptions = computed<SelectOption[]>(() =>
    finance ? ((data.value as FinanceScopeOptions | null)?.zones ?? []) : [],
  )
  const areaOptions = computed<SelectOption[]>(() =>
    finance ? ((data.value as FinanceScopeOptions | null)?.areas ?? []) : [],
  )

  return { branchOptions, zoneOptions, areaOptions, branchesPending: pending }
}
