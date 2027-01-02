<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import RoleProfilesAdmin from '~/components/RoleProfilesAdmin.vue'
/**
 * Roles & permissions admin (AFC-669): modules, bundles, custom roles and
 * assignment — replacing the old redirect-to-Directus stub.
 *
 * - Modules: every portal section with its route, collections and the roles
 *   that can see it (computed server-side; the UI never imports the matrix).
 * - Bundles: assignable presets (a staff role + scope contract). "Assign
 *   people" jumps to the People tab with the bundle preselected.
 * - Roles: Directus roles; custom roles can be created and given
 *   collection+action permissions here. Built-ins are read-only — their
 *   grants live in role-matrix.ts in code.
 * - People: every holder of a system role out of the box, search to narrow,
 *   set staff role plus branch/zone/area scope links, and add a new person
 *   with a permission level and coverage (area/zone/branch/AVS/BSC; modules
 *   are derived from the role and previewed read-only).
 *
 * Data paths are server-guarded: super/area admins may reshape roles and
 * custom grants, while zone admins read roles and assign users only inside
 * their covered zone branches. The page stays behind staff middleware.
 */

const api = useApi()
const { user: sessionUser } = useAuth()
const sessionRole = computed(() => String(sessionUser.value?.staffRole ?? ''))
/** Super admins may reshape built-in roles; area admins edit custom roles. */
const isSuperAdmin = computed(() => sessionRole.value === 'super_admin')
const canManageRoles = computed(
  () => sessionRole.value === 'super_admin' || sessionRole.value === 'area_admin',
)

type TabId = 'reference' | 'roles' | 'people' | 'effective' | 'profiles'
const tab = ref<TabId>('people')
const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: 'people', label: 'Assign access', icon: 'i-lucide-user-cog' },
  { id: 'roles', label: 'Roles & permissions', icon: 'i-lucide-shield-check' },
  { id: 'profiles', label: 'Role profiles', icon: 'i-lucide-id-card' },
  { id: 'effective', label: 'Effective access', icon: 'i-lucide-eye' },
  { id: 'reference', label: 'Bundles & modules', icon: 'i-lucide-layout-grid' },
]
interface ManagerModule {
  key: string
  label: string
  to: string
  icon: string
  collections: string[]
}
interface ManagerLevel {
  key: string
  label: string
  description: string
}

interface ModuleRow {
  key: string
  label: string
  to: string
  icon: string
  collections: string[]
  roles: string[]
}
interface MatrixRole {
  staffRole: string
  grants: { collection: string; action: string; scope: string }[]
}
interface BundleRow {
  id: string
  label: string
  description: string
  staffRole: string
  scope: string
  modules: ModuleRow[]
}
interface AdminRole {
  id: string
  name: string
  description: string | null
  staffRole?: string
  builtIn: boolean
  assignable?: boolean
}
interface RolePermission {
  collection: string
  action: string
  /** Effective grant state after matrix + stored + overrides. */
  granted: boolean
  /** Where the grant comes from: matrix, stored, override, revoked. */
  sources: string[]
  /** Directus row id when a stored row confers it (custom delete path). */
  ref: string | null
  filter: Record<string, unknown> | null
}
interface SectionAccess {
  key: string
  label: string
  icon: string
  description: string
  collections: string[]
  allowed: boolean
  default_allowed: boolean
  override: 'grant' | 'revoke' | null
}
interface AdminUser {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  staff_role: string | null
  staff_roles?: string[] | null
  status: string
  branch: string | null
  zone: string | null
  area: string | null
}
interface ZoneRow {
  id: string
  name: string
}
interface AreaRow {
  id: string
  name: string
  code: string
}
interface AvsRow {
  id: string
  name: string
  branch: string | null
}
interface BscRow {
  id: string
  name: string
  parent_branch: string | null
  zone: string | null
}
interface BranchRow {
  id: string
  name: string
  zone?: string | null
  area?: string | null
}
interface ProfileOption {
  id: string
  first_name: string | null
  last_name: string | null
  preferred_name?: string | null
  email: string | null
  phone: string | null
  branch?: string | null
  branch_name?: string | null
}

const ACTIONS = ['create', 'read', 'update', 'delete'] as const

type PermissionActionOption = (typeof ACTIONS)[number]

const actionOptions = computed(() =>
  ACTIONS.map((action: PermissionActionOption) => ({ label: action, value: action })),
)

const loading = ref(true)
const loadError = ref('')
const modules = ref<ModuleRow[]>([])
const managerModules = ref<ManagerModule[]>([])
const managerLevels = ref<ManagerLevel[]>([])
const ensuringManagerKey = ref('')
const matrixRoles = ref<MatrixRole[]>([])
const matrixCollections = ref<string[]>([])
const bundles = ref<BundleRow[]>([])
const roles = ref<AdminRole[]>([])
const actionError = ref('')

const collections = computed(() => {
  const set = new Set<string>()
  for (const name of matrixCollections.value) set.add(name)
  for (const module of modules.value) for (const name of module.collections) set.add(name)
  return [...set].sort()
})

function userRoleList(user: AdminUser): string[] {
  if (Array.isArray(user.staff_roles) && user.staff_roles.length > 0) {
    return user.staff_roles
  }
  return user.staff_role ? [user.staff_role] : []
}

const collectionOptions = computed(() => [
  { label: 'users (own profile)', value: 'users' },
  ...collections.value.map((name: string) => ({ label: name, value: name })),
])

/* AFC-1077: the super_admin assignment (staff `super_admin`, Directus
 * `Administrator`) is a one-way door — the server refuses it for non-super
 * admins, and the selects hide it from them so it cannot be picked by
 * accident. The server remains the control; this is convenience only. */
const roleOptions = computed(() =>
  roles.value
    .filter((role: AdminRole) => {
      if (role.assignable === false) return false
      const key = role.staffRole ?? role.name
      if (isSuperAdmin.value) return true
      if (key === 'super_admin' || key === 'Administrator') return false
      if (sessionRole.value === 'area_admin') return key !== 'area_admin'
      if (sessionRole.value === 'zone_admin') {
        return !['area_admin', 'zone_admin'].includes(key)
      }
      return true
    })
    .map((role: AdminRole) => ({
      label: `${role.name}${role.builtIn ? ' (built-in)' : ''}`,
      value: role.staffRole ?? role.name,
    })),
)

async function reloadAll(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const [matrix, bundleRes, roleRes, managerRes] = await Promise.all([
      api.get<{
        roles: MatrixRole[]
        modules: ModuleRow[]
        collections?: string[]
      }>('/api/admin/roles-matrix'),
      api.get<{ data: BundleRow[] }>('/api/admin/bundles'),
      api.get<{ data: AdminRole[] }>('/api/admin/roles'),
      api.get<{ data: { modules: ManagerModule[]; levels: ManagerLevel[] } }>(
        '/api/admin/module-managers',
      ),
    ])
    matrixRoles.value = matrix.roles
    matrixCollections.value = matrix.collections ?? []
    modules.value = matrix.modules
    bundles.value = bundleRes.data
    roles.value = roleRes.data
    managerModules.value = managerRes.data?.modules ?? []
    managerLevels.value = managerRes.data?.levels ?? []
  } catch (cause) {
    loadError.value =
      (cause as { message?: string }).message ?? 'Could not load the admin data'
  } finally {
    loading.value = false
  }
}

await useAsyncData('admin-access-overview', () => reloadAll())

/* ---------------- Roles tab ---------------- */
const selectedRoleId = ref('')
const selectedRole = computed(
  () => roles.value.find((role: AdminRole) => role.id === selectedRoleId.value) ?? null,
)

function selectRole(id: string): void {
  selectedRoleId.value = id
  renameRoleName.value = selectedRole.value?.name ?? ''
  renameError.value = ''
  snapshotNotice.value = ''
  snapshotError.value = ''
  permSearch.value = ''
  void loadRolePermissions()
  void loadRoleSnapshots()
}
const rolePermissions = ref<RolePermission[]>([])
const roleSections = ref<SectionAccess[]>([])
const filteredRolePermissions = computed(() =>
  rolePermissions.value.filter((entry: RolePermission) => entry.filter !== null),
)
const rolePermsPending = ref(false)
const newRole = ref({ name: '', description: '' })
const newRoleError = ref('')
const permForm = ref({ collection: '', action: 'read', filter: '' })
const permFormError = ref('')
const renameRoleName = ref('')
const renamingRole = ref(false)
const renameError = ref('')
const permTableRef = ref<HTMLElement | null>(null)
const showTechnicalReference = ref(false)
const permSearch = ref('')
const filteredCollections = computed(() => {
  const term = permSearch.value.trim().toLowerCase()
  return term === ''
    ? collections.value
    : collections.value.filter((name: string) => name.toLowerCase().includes(term))
})

interface RoleSnapshotSummary {
  id: string
  created_at: string
  summary: string
  actor_id: string | null
  grants_count: number
  sections_overridden: number
}
const roleSnapshots = ref<RoleSnapshotSummary[]>([])
const snapshotsLoading = ref(false)
const capturingSnapshot = ref(false)
const restoringSnapshotId = ref('')
const snapshotNotice = ref('')
const snapshotError = ref('')

const grantOf = (collection: string, action: string): RolePermission | undefined =>
  rolePermissions.value.find(
    (perm: RolePermission) => perm.collection === collection && perm.action === action,
  )
const isGranted = (collection: string, action: string): boolean =>
  grantOf(collection, action)?.granted ?? false
const grantTitle = (collection: string, action: string): string => {
  const entry = grantOf(collection, action)
  if (!entry?.granted) return `${action} ${collection} — not granted`
  const via = entry.sources.length > 0 ? ` (via ${entry.sources.join('+')})` : ''
  return `${action} ${collection} — granted${via}`
}
const canEditRole = computed(
  () =>
    canManageRoles.value &&
    !!selectedRole.value &&
    (!selectedRole.value.builtIn || isSuperAdmin.value),
)

async function refreshPermissions(): Promise<void> {
  await reloadAll()
  await loadRolePermissions()
  await loadRoleSnapshots(true)
}

async function loadRolePermissions(silent = false): Promise<void> {
  if (selectedRoleId.value === '') {
    rolePermissions.value = []
    roleSections.value = []
    return
  }
  if (!silent) rolePermsPending.value = true
  try {
    const res = await api.get<{ data: RolePermission[]; sections?: SectionAccess[] }>(
      `/api/admin/roles/${selectedRoleId.value}/permissions`,
    )
    rolePermissions.value = res.data
    roleSections.value = res.sections ?? []
    if (!collections.value.includes(permForm.value.collection)) {
      permForm.value.collection = collections.value[0] ?? ''
    }
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not load permissions'
  } finally {
    if (!silent) rolePermsPending.value = false
  }
}

async function loadRoleSnapshots(silent = false): Promise<void> {
  if (selectedRoleId.value === '') {
    roleSnapshots.value = []
    return
  }
  if (!silent) snapshotsLoading.value = true
  try {
    const res = await api.get<{ data: RoleSnapshotSummary[] }>(
      `/api/admin/roles/${selectedRoleId.value}/snapshots`,
    )
    roleSnapshots.value = res.data ?? []
  } catch (cause) {
    snapshotError.value =
      (cause as { message?: string }).message ?? 'Could not load role snapshots'
  } finally {
    snapshotsLoading.value = false
  }
}

async function captureSnapshot(): Promise<void> {
  if (!selectedRoleId.value) return
  snapshotNotice.value = ''
  snapshotError.value = ''
  capturingSnapshot.value = true
  try {
    await api.post(`/api/admin/roles/${selectedRoleId.value}/snapshots`, {})
    snapshotNotice.value = 'Snapshot captured. You can restore it later from this list.'
    await loadRoleSnapshots(true)
  } catch (cause) {
    snapshotError.value =
      (cause as { message?: string }).message ?? 'Could not capture the snapshot'
  } finally {
    capturingSnapshot.value = false
  }
}

async function restoreSnapshot(row: RoleSnapshotSummary): Promise<void> {
  if (!selectedRoleId.value) return
  snapshotNotice.value = ''
  snapshotError.value = ''
  restoringSnapshotId.value = row.id
  try {
    const res = await api.post<{ data: { restored: boolean; changes: string[] } }>(
      `/api/admin/roles/${selectedRoleId.value}/snapshots/${row.id}/restore`,
      {},
    )
    const count = res.data?.changes?.length ?? 0
    snapshotNotice.value =
      count === 0
        ? 'Already matches this snapshot — no changes needed.'
        : `Role restored: ${count} change${count === 1 ? '' : 's'} applied.`
    await loadRolePermissions(true)
    await loadRoleSnapshots(true)
  } catch (cause) {
    snapshotError.value =
      (cause as { message?: string }).message ?? 'Could not restore the snapshot'
  } finally {
    restoringSnapshotId.value = ''
  }
}

async function renameRole(): Promise<void> {
  const role = selectedRole.value
  if (!role || role.builtIn) return
  renameError.value = ''
  renamingRole.value = true
  try {
    await api.patch(`/api/admin/roles/${role.id}`, { name: renameRoleName.value.trim() })
    await reloadAll()
    renameRoleName.value =
      roles.value.find((entry: AdminRole) => entry.id === role.id)?.name ?? ''
  } catch (cause) {
    renameError.value =
      (cause as { message?: string }).message ?? 'Could not rename the role'
  } finally {
    renamingRole.value = false
  }
}

async function createRole(): Promise<void> {
  newRoleError.value = ''
  try {
    await api.post('/api/admin/roles', {
      name: newRole.value.name.trim(),
      description: newRole.value.description.trim(),
    })
    newRole.value = { name: '', description: '' }
    const res = await api.get<{ data: AdminRole[] }>('/api/admin/roles')
    roles.value = res.data
  } catch (cause) {
    newRoleError.value =
      (cause as { message?: string }).message ?? 'Could not create the role'
  }
}

async function togglePermission(collection: string, action: string): Promise<void> {
  const role = selectedRole.value
  if (!role || (role.builtIn && !isSuperAdmin.value)) return
  actionError.value = ''
  const scrollY = import.meta.client ? window.scrollY : 0
  const scrollLeft = permTableRef.value?.scrollLeft ?? 0
  try {
    const entry = grantOf(collection, action)
    if (entry?.granted) {
      if (role.builtIn) {
        // Built-ins: revoke (snapshot + delete Directus rows + override row).
        await api.post(`/api/admin/roles/${role.id}/revocations`, { collection, action })
      } else if (entry.ref) {
        await api.remove(`/api/admin/permissions/${entry.ref}`)
      } else {
        return
      }
    } else {
      // Grant (built-ins included for super admins; revokes are honoured first server-side).
      await api.post(`/api/admin/roles/${role.id}/permissions`, { collection, action })
    }
    await loadRolePermissions(true)
    await nextTick()
    if (import.meta.client) {
      window.scrollTo({ top: scrollY })
      if (permTableRef.value) permTableRef.value.scrollLeft = scrollLeft
    }
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not update the permission'
  }
}

async function toggleSectionAccess(section: SectionAccess): Promise<void> {
  const role = selectedRole.value
  if (!role || (role.builtIn && !isSuperAdmin.value)) return
  actionError.value = ''
  try {
    await api.post(`/api/admin/roles/${role.id}/sections`, {
      section: section.key,
      effect: section.allowed ? 'revoke' : 'grant',
    })
    await loadRolePermissions(true)
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not update section access'
  }
}

async function resetSectionAccess(section: SectionAccess): Promise<void> {
  const role = selectedRole.value
  if (!role || (role.builtIn && !isSuperAdmin.value)) return
  actionError.value = ''
  try {
    await api.post(`/api/admin/roles/${role.id}/sections`, {
      section: section.key,
      effect: 'default',
    })
    await loadRolePermissions(true)
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not reset section access'
  }
}

async function addPermission(): Promise<void> {
  if (!selectedRole.value || (selectedRole.value.builtIn && !isSuperAdmin.value)) return
  permFormError.value = ''
  actionError.value = ''
  let filter: Record<string, unknown> | undefined
  if (permForm.value.filter.trim() !== '') {
    try {
      const parsed: unknown = JSON.parse(permForm.value.filter)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('not an object')
      }
      filter = parsed as Record<string, unknown>
    } catch {
      permFormError.value = 'Row filter must be a JSON object'
      return
    }
  }
  const scrollY = import.meta.client ? window.scrollY : 0
  const scrollLeft = permTableRef.value?.scrollLeft ?? 0
  try {
    await api.post(`/api/admin/roles/${selectedRoleId.value}/permissions`, {
      collection: permForm.value.collection,
      action: permForm.value.action,
      ...(filter === undefined ? {} : { filter }),
    })
    permForm.value.filter = ''
    await loadRolePermissions(true)
    await nextTick()
    if (import.meta.client) {
      window.scrollTo({ top: scrollY })
      if (permTableRef.value) permTableRef.value.scrollLeft = scrollLeft
    }
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not add the permission'
  }
}

/* ---------------- Effective access tab (batch 59) ---------------- */
interface EffectiveGrant {
  collection: string
  action: string
  sources: string[]
}
interface EffectiveException {
  id: string
  collection: string
  action: string
  effect: 'grant' | 'revoke'
  reason: string
  expires_at: string
  created_at: string
  revoked_at: string | null
  revoked_by: string | null
  created_by: string | null
  active: boolean
}
interface EffectivePreview {
  user: { id: string; email: string | null; name: string; status: string | null }
  roles: string[]
  primary_role: string
  scope: {
    is_area: boolean
    branch_ids: string[]
    zone_ids: string[]
    area_id: string | null
    branch_names: string[]
    zone_names: string[]
    area_name: string | null
  }
  scoped: boolean
  positional_only: boolean
  hidden_fields: Record<string, string[]>
  sections: Array<{
    key: string
    label: string
    allowed: boolean
    collections: string[]
  }>
  menu: Array<{
    key: string
    label: string
    to: string
    icon: string
    items: Array<{ label: string; to: string }>
  }>
  grants: EffectiveGrant[]
  exceptions: EffectiveException[]
}
interface PermissionAuditEntry {
  id: string
  actor_id: string | null
  target_user_id: string | null
  event_type: string
  summary: string
  detail: Record<string, unknown> | null
  created_at: string
}
const effectiveUserId = ref('')
const effectiveData = ref<EffectivePreview | null>(null)
const effectivePending = ref(false)
const effectiveError = ref('')
const effectiveNotice = ref('')
const effectiveAudit = ref<PermissionAuditEntry[]>([])
const effectiveAuditPending = ref(false)
const exceptionForm = ref({
  collection: '',
  action: 'read',
  effect: 'grant',
  reason: '',
  expiresIn: '24h',
})
const savingException = ref(false)
const revokingExceptionId = ref('')
const exceptionExpiryOptions = [
  { label: '1 hour', value: '1h' },
  { label: '8 hours', value: '8h' },
  { label: '24 hours', value: '24h' },
  { label: '7d', value: '7d' },
  { label: '30d', value: '30d' },
]
const exceptionEffectOptions = [
  { label: 'Grant capability', value: 'grant' },
  { label: 'Revoke capability', value: 'revoke' },
]
const portalCollectionOptions = computed(() => {
  const names = new Set<string>()
  for (const name of collections.value) {
    if (!name.startsWith('directus_')) names.add(name)
  }
  return [...names].sort().map((name) => ({ label: name, value: name }))
})
const effectiveUserOptions = computed(() =>
  users.value.map((user: AdminUser) => ({
    label: `${displayName(user)} — ${user.email}`,
    value: user.id,
  })),
)
const effectiveGrantGroups = computed<
  Array<{ collection: string; actions: Array<{ action: string; sources: string[] }> }>
>(() => {
  const groups = new Map<
    string,
    { collection: string; actions: Array<{ action: string; sources: string[] }> }
  >()
  for (const grant of effectiveData.value?.grants ?? []) {
    const group: {
      collection: string
      actions: Array<{ action: string; sources: string[] }>
    } = groups.get(grant.collection) ?? {
      collection: grant.collection,
      actions: [],
    }
    group.actions.push({ action: grant.action, sources: grant.sources })
    groups.set(grant.collection, group)
  }
  return [...groups.values()]
})
const activeExceptions = computed<EffectiveException[]>(
  () =>
    effectiveData.value?.exceptions.filter((row: EffectiveException) => row.active) ?? [],
)
const inactiveExceptions = computed<EffectiveException[]>(
  () =>
    effectiveData.value?.exceptions.filter((row: EffectiveException) => !row.active) ??
    [],
)
const hiddenFieldRows = computed<Array<[string, string[]]>>(() =>
  Object.entries(
    effectiveData.value?.hidden_fields ?? ({} as Record<string, string[]>),
  ).filter(([, fields]) => Array.isArray(fields) && fields.length > 0),
)

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString()
}

function expiryIso(value: string): string {
  const hours: Record<string, number> = {
    '1h': 1,
    '8h': 8,
    '24h': 24,
    '7d': 24 * 7,
    '30d': 24 * 30,
  }
  return new Date(Date.now() + (hours[value] ?? 24) * 60 * 60 * 1000).toISOString()
}

async function loadEffectiveAudit(): Promise<void> {
  if (!canManageRoles.value) return
  effectiveAuditPending.value = true
  try {
    const res = await api.get<{ data: PermissionAuditEntry[] }>(
      '/api/admin/permission-audit',
      {
        query: {
          limit: 25,
          ...(effectiveUserId.value ? { target_user_id: effectiveUserId.value } : {}),
        },
      },
    )
    effectiveAudit.value = res.data ?? []
  } catch {
    effectiveAudit.value = []
  } finally {
    effectiveAuditPending.value = false
  }
}

async function loadEffective(id = effectiveUserId.value): Promise<void> {
  if (!id) {
    effectiveData.value = null
    return
  }
  effectivePending.value = true
  effectiveError.value = ''
  try {
    const res = await api.get<{ data: EffectivePreview }>(
      `/api/admin/users/${id}/effective`,
    )
    effectiveData.value = res.data
    if (
      !exceptionForm.value.collection ||
      !portalCollectionOptions.value.some(
        (option: { label: string; value: string }) =>
          option.value === exceptionForm.value.collection,
      )
    ) {
      exceptionForm.value.collection = portalCollectionOptions.value[0]?.value ?? ''
    }
    await loadEffectiveAudit()
  } catch (cause) {
    effectiveData.value = null
    effectiveError.value =
      (cause as { message?: string }).message ??
      'Could not load the effective access preview'
  } finally {
    effectivePending.value = false
  }
}

function previewUser(user: AdminUser): void {
  tab.value = 'effective'
  if (effectiveUserId.value === user.id) void loadEffective(user.id)
  else effectiveUserId.value = user.id
}

async function createException(): Promise<void> {
  if (!effectiveUserId.value) return
  effectiveError.value = ''
  effectiveNotice.value = ''
  if (!exceptionForm.value.collection) {
    effectiveError.value = 'Choose a collection'
    return
  }
  if (exceptionForm.value.reason.trim().length < 5) {
    effectiveError.value = 'Give a reason of at least 5 characters'
    return
  }
  savingException.value = true
  try {
    await api.post(`/api/admin/users/${effectiveUserId.value}/exceptions`, {
      collection: exceptionForm.value.collection,
      action: exceptionForm.value.action,
      effect: exceptionForm.value.effect,
      reason: exceptionForm.value.reason.trim(),
      expires_at: expiryIso(exceptionForm.value.expiresIn),
    })
    effectiveNotice.value = 'Temporary exception saved.'
    exceptionForm.value.reason = ''
    await loadEffective()
  } catch (cause) {
    effectiveError.value =
      (cause as { message?: string }).message ?? 'Could not save the exception'
  } finally {
    savingException.value = false
  }
}

async function revokeException(row: EffectiveException): Promise<void> {
  if (!effectiveUserId.value) return
  effectiveError.value = ''
  effectiveNotice.value = ''
  revokingExceptionId.value = row.id
  try {
    await api.remove(`/api/admin/users/${effectiveUserId.value}/exceptions/${row.id}`)
    effectiveNotice.value = 'Exception revoked.'
    await loadEffective()
  } catch (cause) {
    effectiveError.value =
      (cause as { message?: string }).message ?? 'Could not revoke the exception'
  } finally {
    revokingExceptionId.value = ''
  }
}

watch(effectiveUserId, (id: string) => {
  if (id) void loadEffective(id)
  else {
    effectiveData.value = null
    void loadEffectiveAudit()
  }
})

/* ---------------- People tab ---------------- */
const userSearch = ref('')
const users = ref<AdminUser[]>([])
const usersPending = ref(false)
const pendingBundle = ref<BundleRow | null>(null)
const editing = ref<AdminUser | null>(null)
const editForm = ref({ staff_roles: [] as string[], branch: '', zone: '' })
const editError = ref('')
const savingUser = ref(false)
const selectedUserIds = ref<string[]>([])
const bulkRole = ref('')
const bulkAssigning = ref(false)
const bulkMessage = ref('')
const sendingUserLinkId = ref('')
const userLinkMessage = ref('')
const userLinkError = ref('')
const zones = ref<ZoneRow[]>([])
const branchesFull = ref<BranchRow[]>([])
/* AFC-914: coverage lookups loaded lazily on first People visit. */
const areas = ref<AreaRow[]>([])
const avsLocations = ref<AvsRow[]>([])
const bscs = ref<BscRow[]>([])
const peopleLookupsPending = ref(false)
const holdersLoaded = ref(false)
const adding = ref(false)
const savingNewUser = ref(false)
const addError = ref('')
const addForm = ref({
  person_id: '',
  staff_roles: [] as string[],
  area: '',
  zone: '',
  branch: '',
  avs_location: '',
  bsc: '',
})
const addProfiles = ref<ProfileOption[]>([])
const addProfilesLoading = ref(false)
let addProfileSearchTimer: ReturnType<typeof setTimeout> | undefined

function profileDisplayName(profile: ProfileOption): string {
  return (
    profile.preferred_name ||
    [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim() ||
    profile.email ||
    profile.phone ||
    'Unnamed person'
  )
}

const addPersonOptions = computed(() =>
  addProfiles.value.map((profile: ProfileOption) => ({
    label: `${profileDisplayName(profile)} — ${
      profile.email || profile.phone || 'no email'
    }${profile.branch_name ? ` · ${profile.branch_name}` : ''}`,
    value: profile.id,
  })),
)
const selectedAddProfile = computed(
  () =>
    addProfiles.value.find(
      (profile: ProfileOption) => profile.id === addForm.value.person_id,
    ) ?? null,
)

async function searchAddProfiles(term = ''): Promise<void> {
  addProfilesLoading.value = true
  try {
    const res = await api.get<{ data: ProfileOption[] }>('/api/people', {
      query: { search: term.trim(), limit: 25 },
    })
    addProfiles.value = res.data ?? []
  } catch {
    addProfiles.value = []
  } finally {
    addProfilesLoading.value = false
  }
}

function onAddProfileSearch(term: string): void {
  clearTimeout(addProfileSearchTimer)
  addProfileSearchTimer = setTimeout(() => {
    void searchAddProfiles(term)
  }, 250)
}

watch(selectedAddProfile, (profile: ProfileOption | null) => {
  if (!profile) return
  if (profile.branch) addForm.value.branch = profile.branch
})
watch(
  () => editForm.value.zone,
  (zone: string) => {
    if (!zone || !editForm.value.branch) return
    const row = branchesFull.value.find(
      (entry: BranchRow) => entry.id === editForm.value.branch,
    )
    if (row && String(row.zone ?? '') !== zone) editForm.value.branch = ''
  },
)
watch(
  () => addForm.value.zone,
  (zone: string) => {
    if (!zone || !addForm.value.branch) return
    const row = branchesFull.value.find(
      (entry: BranchRow) => entry.id === addForm.value.branch,
    )
    if (row && String(row.zone ?? '') !== zone) addForm.value.branch = ''
  },
)

function branchOptionsForZone(zoneId: string) {
  const rows = zoneId
    ? branchesFull.value.filter((row: BranchRow) => String(row.zone ?? '') === zoneId)
    : branchesFull.value
  return [
    { label: 'None', value: '' },
    ...rows.map((row: BranchRow) => ({ label: row.name, value: row.id })),
  ]
}
const editBranchItems = computed(() => branchOptionsForZone(editForm.value.zone))
const addBranchItems = computed(() => branchOptionsForZone(addForm.value.zone))
const zoneItems = computed(() => [
  { label: 'None', value: '' },
  ...zones.value.map((row: ZoneRow) => ({ label: row.name, value: row.id })),
])
const areaItems = computed(() => [
  { label: 'None', value: '' },
  ...areas.value.map((row: AreaRow) => ({ label: row.name, value: row.id })),
])
const avsItems = computed(() => [
  { label: 'None', value: '' },
  ...avsLocations.value.map((row: AvsRow) => {
    const branch = branchesFull.value.find((b: BranchRow) => b.id === row.branch)
    return {
      label: branch ? `${row.name} (${branch.name})` : row.name,
      value: row.id,
    }
  }),
])
const bscItems = computed(() => [
  { label: 'None', value: '' },
  ...bscs.value.map((row: BscRow) => {
    const branch = branchesFull.value.find((b: BranchRow) => b.id === row.parent_branch)
    return {
      label: branch ? `${row.name} (${branch.name})` : row.name,
      value: row.id,
    }
  }),
])
const editAreaPreview = computed(() => {
  const branch = branchesFull.value.find(
    (row: BranchRow) => row.id === editForm.value.branch,
  )
  return branch?.area ?? null
})

async function searchUsers(): Promise<void> {
  usersPending.value = true
  try {
    const res = await api.get<{ data: AdminUser[] }>('/api/admin/users', {
      query: userSearch.value.trim() === '' ? {} : { search: userSearch.value.trim() },
    })
    users.value = res.data
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not search users'
  } finally {
    usersPending.value = false
  }
}

function displayName(user: AdminUser): string {
  const full = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim()
  return full === '' ? user.email : full
}

/** AFC-914: human-readable coverage for the holders table. */
function coverageLabel(user: AdminUser): string {
  const branch = branchesFull.value.find((row: BranchRow) => row.id === user.branch)
  if (branch) return branch.name
  const zone = zones.value.find((row: ZoneRow) => row.id === user.zone)
  if (zone) return zone.name
  const area = areas.value.find((row: AreaRow) => row.id === user.area)
  if (area) return area.name
  return '—'
}

/* AFC-914: AVS/BSC coverage resolves to the parent branch scope — both
 * collections hang off a branch — so the branches derived here must agree
 * with each other and with any explicit branch pick. */
const addDerivedBranches = computed(() => {
  const found: string[] = []
  const avs = avsLocations.value.find(
    (row: AvsRow) => row.id === addForm.value.avs_location,
  )
  if (avs?.branch) found.push(avs.branch)
  const bsc = bscs.value.find((row: BscRow) => row.id === addForm.value.bsc)
  if (bsc?.parent_branch) found.push(bsc.parent_branch)
  return [...new Set(found)]
})
const addCoverageConflict = computed(
  () =>
    (addForm.value.branch !== '' &&
      addDerivedBranches.value.length > 0 &&
      !addDerivedBranches.value.includes(addForm.value.branch)) ||
    addDerivedBranches.value.length > 1,
)
const addBranchPreview = computed(() => {
  const id =
    addForm.value.branch !== ''
      ? addForm.value.branch
      : (addDerivedBranches.value[0] ?? '')
  return branchesFull.value.find((row: BranchRow) => row.id === id)?.name ?? null
})
/* AFC-914: modules are derived from the permission level, never stored —
 * preview which modules the picked role can see. */
const addModules = computed(() => {
  const selectedRoles = addForm.value.staff_roles
  if (selectedRoles.length === 0) return []
  const found = new Map<string, ModuleRow>()
  for (const role of selectedRoles) {
    const bundle = bundles.value.find((row: BundleRow) => row.staffRole === role)
    if (bundle) {
      for (const module of bundle.modules) found.set(module.key, module)
      continue
    }
    if (pendingBundle.value?.staffRole === role) {
      for (const module of pendingBundle.value.modules) found.set(module.key, module)
      continue
    }
    for (const module of modules.value) {
      if (module.roles.includes(role)) found.set(module.key, module)
    }
  }
  return [...found.values()]
})

/* AFC-914: first People visit lists every role holder plus the coverage
 * pickers (areas, AVS locations, BSCs). Zones/branches load at page setup
 * as before; search narrows afterwards without refetching lookups. */
async function ensurePeopleLookups(): Promise<void> {
  if (peopleLookupsPending.value) return
  peopleLookupsPending.value = true
  try {
    const jobs: Array<Promise<void>> = []
    if (!holdersLoaded.value) {
      jobs.push(
        (async () => {
          await searchUsers()
          holdersLoaded.value = true
        })(),
      )
    }
    if (areas.value.length === 0) {
      jobs.push(
        (async () => {
          const res = await api.get<AreaRow[]>('/api/areas').catch(() => [] as AreaRow[])
          areas.value = Array.isArray(res) ? res : []
        })(),
      )
    }
    if (avsLocations.value.length === 0) {
      jobs.push(
        (async () => {
          const res = await api
            .get<{ data: AvsRow[] }>('/api/outreach-locations')
            .catch(() => ({ data: [] as AvsRow[] }))
          avsLocations.value = Array.isArray(res)
            ? res
            : ((res as unknown as { data: AvsRow[] }).data ?? [])
        })(),
      )
    }
    if (bscs.value.length === 0) {
      jobs.push(
        (async () => {
          const res = await api.get<BscRow[]>('/api/bscs').catch(() => [] as BscRow[])
          bscs.value = Array.isArray(res) ? res : []
        })(),
      )
    }
    await Promise.all(jobs)
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not load people lookups'
  } finally {
    peopleLookupsPending.value = false
  }
}

watch(tab, (next: TabId) => {
  if (next === 'people' || next === 'effective') void ensurePeopleLookups()
  if (next === 'effective') void loadEffectiveAudit()
})

function openAdder(): void {
  addError.value = ''
  addForm.value = {
    person_id: '',
    staff_roles: pendingBundle.value?.staffRole ? [pendingBundle.value.staffRole] : [],
    area: '',
    zone: '',
    branch: '',
    avs_location: '',
    bsc: '',
  }
  adding.value = true
  if (addProfiles.value.length === 0) void searchAddProfiles('')
}

async function createUser(): Promise<void> {
  addError.value = ''
  if (!addForm.value.person_id) {
    addError.value = 'Choose an existing person profile'
    return
  }
  if (addForm.value.staff_roles.length === 0) {
    addError.value = 'Choose at least one staff role'
    return
  }
  if (addCoverageConflict.value) {
    addError.value = 'Coverage branches disagree — pick one branch'
    return
  }
  savingNewUser.value = true
  try {
    const res = await api.post<{
      data: { upgraded?: boolean; setup_email_sent?: boolean | null }
    }>('/api/admin/users', {
      person_id: addForm.value.person_id,
      staff_roles: addForm.value.staff_roles,
      branch: addForm.value.branch === '' ? null : addForm.value.branch,
      zone: addForm.value.zone === '' ? null : addForm.value.zone,
      area: addForm.value.area === '' ? null : addForm.value.area,
      avs_location: addForm.value.avs_location === '' ? null : addForm.value.avs_location,
      bsc: addForm.value.bsc === '' ? null : addForm.value.bsc,
    })
    adding.value = false
    if (res.data?.setup_email_sent === false) {
      actionError.value =
        'Access granted, but the set-password email could not be sent. Check mail settings or ask the person to use Forgot password.'
    }
    holdersLoaded.value = true
    userSearch.value = ''
    await searchUsers()
  } catch (cause) {
    addError.value =
      (cause as { message?: string }).message ?? 'Could not grant access to that person'
  } finally {
    savingNewUser.value = false
  }
}

function openEditor(user: AdminUser): void {
  editing.value = user
  editError.value = ''
  userLinkMessage.value = ''
  userLinkError.value = ''
  editForm.value = {
    staff_roles: pendingBundle.value?.staffRole
      ? [pendingBundle.value.staffRole]
      : userRoleList(user),
    branch: user.branch ?? '',
    zone: user.zone ?? '',
  }
}

const ensuringBundle = ref(false)

async function assignBundle(bundle: BundleRow): Promise<void> {
  actionError.value = ''
  if (bundle.staffRole === 'registration_assistant' && !canManageRoles.value) {
    actionError.value = 'Only area admins can prepare the registration assistant role'
    return
  }
  // The registration-assistant preset owns a dedicated Directus role. Create
  // it (and its least-privilege policy) on first use, so an area admin never
  // has to leave this page for the Directus Studio to make someone an
  // assistant.
  if (bundle.staffRole === 'registration_assistant') {
    ensuringBundle.value = true
    try {
      await api.post('/api/admin/registration-assistant/ensure', {})
      await reloadAll()
    } catch (cause) {
      actionError.value =
        (cause as { message?: string }).message ??
        'Could not prepare the registration assistant role'
      ensuringBundle.value = false
      return
    }
    ensuringBundle.value = false
  }
  pendingBundle.value = bundle
  tab.value = 'people'
}

async function ensureModuleRole(
  module: ManagerModule,
  level: ManagerLevel,
): Promise<void> {
  actionError.value = ''
  if (!canManageRoles.value) {
    actionError.value = 'Only area admins can create module manager roles'
    return
  }
  ensuringManagerKey.value = `${module.key}:${level.key}`
  try {
    const res = await api.post<{
      data: { roleName: string; label: string; level: string }
    }>('/api/admin/module-managers', { module: module.key, level: level.key })
    await reloadAll()
    pendingBundle.value = {
      id: `mm_${module.key}_${level.key}`,
      label: `${module.label} · ${level.label}`,
      description: level.description,
      staffRole: res.data.roleName,
      scope:
        'Coverage links decide which rows they see; assigned modules follow the role grants.',
      modules: [
        {
          key: module.key,
          label: module.label,
          to: module.to,
          icon: module.icon,
          collections: module.collections,
          roles: [res.data.roleName],
        },
      ],
    }
    tab.value = 'people'
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ??
      'Could not prepare the module manager role'
  } finally {
    ensuringManagerKey.value = ''
  }
}

async function saveUser(): Promise<void> {
  if (!editing.value) return
  if (editForm.value.staff_roles.length === 0) {
    editError.value = 'Choose at least one staff role'
    return
  }
  editError.value = ''
  savingUser.value = true
  try {
    const branch = branchesFull.value.find(
      (row: BranchRow) => row.id === editForm.value.branch,
    )
    await api.patch(`/api/admin/users/${editing.value.id}`, {
      staff_roles: editForm.value.staff_roles,
      branch: editForm.value.branch === '' ? null : editForm.value.branch,
      zone: editForm.value.zone === '' ? null : editForm.value.zone,
      area: branch?.area ?? null,
    })
    editing.value = null
    await searchUsers()
  } catch (cause) {
    editError.value = (cause as { message?: string }).message ?? 'Could not save the user'
  } finally {
    savingUser.value = false
  }
}

function toggleUserSelection(id: string): void {
  const index = selectedUserIds.value.indexOf(id)
  if (index >= 0) selectedUserIds.value.splice(index, 1)
  else selectedUserIds.value.push(id)
}

const allVisibleSelected = computed(
  () =>
    users.value.length > 0 &&
    users.value.every((user: AdminUser) => selectedUserIds.value.includes(user.id)),
)

function toggleAllVisible(): void {
  if (allVisibleSelected.value) {
    selectedUserIds.value = []
  } else {
    selectedUserIds.value = users.value.map((user: AdminUser) => user.id)
  }
}

async function applyBulkRole(): Promise<void> {
  actionError.value = ''
  bulkMessage.value = ''
  if (!bulkRole.value) {
    actionError.value = 'Choose a role to apply'
    return
  }
  const targets = users.value.filter((user: AdminUser) =>
    selectedUserIds.value.includes(user.id),
  )
  if (targets.length === 0) {
    actionError.value = 'Select at least one person'
    return
  }
  const roleName = bulkRole.value
  bulkAssigning.value = true
  let updated = 0
  const failures: string[] = []
  for (const user of targets) {
    const nextRoles = [...new Set([...userRoleList(user), roleName])]
    const branchRow = branchesFull.value.find((row: BranchRow) => row.id === user.branch)
    try {
      await api.patch(`/api/admin/users/${user.id}`, {
        staff_roles: nextRoles,
        branch: user.branch ?? null,
        zone: user.zone ?? null,
        area: branchRow?.area ?? user.area ?? null,
      })
      updated += 1
    } catch (cause) {
      failures.push(
        `${displayName(user)}: ${
          (cause as { message?: string }).message ?? 'could not update'
        }`,
      )
    }
  }
  bulkAssigning.value = false
  bulkRole.value = ''
  selectedUserIds.value = []
  bulkMessage.value = `Applied ${roleName} to ${updated} of ${targets.length} selected ${targets.length === 1 ? 'person' : 'people'}.`
  if (failures.length > 0) actionError.value = failures.join(' · ')
  await searchUsers()
}

async function sendUserPasswordLink(user: AdminUser): Promise<void> {
  userLinkMessage.value = ''
  userLinkError.value = ''
  sendingUserLinkId.value = user.id
  try {
    const res = await api.post<{ data: { sent: boolean; email: string } }>(
      `/api/admin/users/${user.id}/send-password-link`,
      {},
    )
    userLinkMessage.value = `Set-password link sent to ${res.data?.email ?? user.email}.`
  } catch (cause) {
    userLinkError.value =
      (cause as { message?: string }).message ?? 'Could not send the password link'
  } finally {
    sendingUserLinkId.value = ''
  }
}

await useAsyncData('admin-zones-branches', async () => {
  const [zoneRes, branchRes] = await Promise.all([
    api.get<ZoneRow[]>('/api/zones'),
    api.get<BranchRow[]>('/api/branches', { query: { limit: -1 } }),
  ])
  zones.value = Array.isArray(zoneRes) ? zoneRes : []
  branchesFull.value = Array.isArray(branchRes)
    ? branchRes
    : ((branchRes as unknown as { data: BranchRow[] }).data ?? [])
})
if (tab.value === 'people') void ensurePeopleLookups()
</script>

<template>
  <div>
    <PageHeader
      title="Roles & permissions"
      description="Modules, assignable bundles, custom roles and who holds them."
    />
    <SectionHubTabs group="admin" active="/admin/roles" />

    <div v-if="canManageRoles" class="mb-4 flex flex-wrap justify-end gap-2">
      <UButton
        to="/admin/role-modules"
        color="neutral"
        variant="outline"
        size="xs"
        icon="i-lucide-shield-check"
        label="Role → modules"
      />
      <UButton
        v-if="isSuperAdmin"
        to="/admin/telegram-links"
        color="neutral"
        variant="outline"
        size="xs"
        icon="i-lucide-send"
        label="Telegram-linked accounts"
      />
    </div>

    <div
      v-if="loading"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-16"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <UAlert
      v-else-if="loadError !== ''"
      color="error"
      variant="subtle"
      title="Could not load the admin data"
      :description="loadError"
    />

    <template v-else>
      <nav aria-label="Access admin sections" class="mb-4">
        <div
          class="flex flex-wrap items-center gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
        >
          <UButton
            v-for="entry in TABS"
            :key="entry.id"
            :icon="entry.icon"
            :label="entry.label"
            size="xs"
            :color="tab === entry.id ? 'primary' : 'neutral'"
            :variant="tab === entry.id ? 'solid' : 'ghost'"
            @click="tab = entry.id"
          />
        </div>
      </nav>

      <UCard class="mb-4">
        <template #header>
          <h2 class="text-base font-semibold">How access works (plain English)</h2>
        </template>
        <dl class="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt class="font-semibold">Modules</dt>
            <dd class="text-gray-500">
              The portal's sidebar sections (People, Youth, Finance, Programs…). A role
              sees a module when it has permission on that module's records.
            </dd>
          </div>
          <div>
            <dt class="font-semibold">Bundles</dt>
            <dd class="text-gray-500">
              Ready-made access presets — a role plus its scope (for example Branch Admin
              for one branch). Assign a bundle to start from a sensible setup.
            </dd>
          </div>
          <div>
            <dt class="font-semibold">Module managers</dt>
            <dd class="text-gray-500">
              Creates a custom role for one module only, with read-only, write-only or
              read &amp; write access. Use this for a focused module user.
            </dd>
          </div>
          <div>
            <dt class="font-semibold">Roles</dt>
            <dd class="text-gray-500">
              Permission sets. Built-in roles are defined in code; custom roles can be
              tailored collection by collection.
            </dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="font-semibold">Role profiles</dt>
            <dd class="text-gray-500">
              Church office templates such as Branch Secretary, Treasurer, Usher Leader,
              Sunday School Superintendent, Welfare Officer and Outreach/AVS Secretary.
              View holders, ensure the dedicated scoped role, and assign or remove it from
              an account; structural roles link to their owning registers.
            </dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="font-semibold">Preview scope &amp; effective access</dt>
            <dd class="text-gray-500">
              Preview scope signs in as a branch, zone or person for 30 minutes. The
              Effective access tab shows the same capability view read-only for any
              account, and area/super admins can add a temporary, reasoned grant or revoke
              with an automatic expiry and audit entry.
            </dd>
          </div>
        </dl>
      </UCard>

      <UAlert
        v-if="actionError !== ''"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Action failed"
        :description="actionError"
      />

      <UCard v-if="tab === 'reference'" class="mb-4">
        <template #header>
          <h2 class="font-semibold">Start with a bundle</h2>
        </template>
        <p class="text-sm text-gray-600 dark:text-gray-300">
          A <strong>bundle</strong> is a ready-made access pack. Pick the bundle that
          matches the person's work and click <strong>Assign people</strong> — then choose
          the person and their branch/zone coverage. Modules and module managers are
          technical details and are hidden below until you need them.
        </p>
        <UButton
          class="mt-3"
          size="xs"
          color="neutral"
          variant="outline"
          :icon="showTechnicalReference ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          :label="
            showTechnicalReference
              ? 'Hide modules & module managers'
              : 'Show modules & module managers (advanced)'
          "
          @click="showTechnicalReference = !showTechnicalReference"
        />
      </UCard>

      <!-- MODULES -->
      <UCard v-if="tab === 'reference' && showTechnicalReference">
        <template #header>
          <h2 class="font-semibold">Modules</h2>
          <p class="mt-1 text-sm text-gray-500">
            Every sidebar section is a module. Visibility follows capability grants — a
            role that holds no grant on a module's collections never sees it.
          </p>
        </template>
        <div class="space-y-4">
          <section
            v-for="module in modules"
            :key="module.key"
            class="rounded-xl border border-gray-200 p-4 dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UIcon :name="module.icon" class="size-4 text-primary-500" />
              <h3 class="font-semibold text-gray-900 dark:text-white">
                {{ module.label }}
              </h3>
              <span class="font-mono text-xs text-gray-400">{{ module.to }}</span>
            </div>
            <div class="mt-2 flex flex-wrap gap-1.5">
              <UBadge
                v-for="collection in module.collections"
                :key="collection"
                color="neutral"
                variant="subtle"
                size="xs"
              >
                {{ collection }}
              </UBadge>
            </div>
            <p class="mt-2 text-xs text-gray-500">
              Visible to:
              <span v-if="module.roles.length === 0" class="italic"
                >no built-in role</span
              >
              <UBadge
                v-for="role in module.roles"
                :key="role"
                color="primary"
                variant="subtle"
                size="xs"
                class="mr-1"
              >
                {{ role }}
              </UBadge>
            </p>
          </section>
        </div>
      </UCard>

      <!-- BUNDLES -->
      <div v-if="tab === 'reference'" class="grid gap-3 md:grid-cols-2">
        <UCard v-for="bundle in bundles" :key="bundle.id">
          <template #header>
            <div class="flex items-center gap-2">
              <h2 class="font-semibold">{{ bundle.label }}</h2>
              <UBadge color="primary" variant="subtle" size="xs">{{
                bundle.staffRole
              }}</UBadge>
            </div>
            <p class="mt-1 text-sm text-gray-500">{{ bundle.description }}</p>
          </template>
          <p class="text-xs text-gray-500">
            <span class="font-semibold uppercase tracking-wide">Scope — </span
            >{{ bundle.scope }}
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <UBadge
              v-for="module in bundle.modules"
              :key="module.key"
              color="neutral"
              variant="subtle"
              size="xs"
            >
              {{ module.label }}
            </UBadge>
          </div>
          <template #footer>
            <UButton
              label="Assign people"
              icon="i-lucide-users"
              size="xs"
              color="neutral"
              variant="outline"
              :loading="ensuringBundle && bundle.staffRole === 'registration_assistant'"
              @click="assignBundle(bundle)"
            />
          </template>
        </UCard>
      </div>

      <!-- MODULE MANAGERS -->
      <UCard v-if="tab === 'reference' && showTechnicalReference" class="mt-4">
        <template #header>
          <h2 class="font-semibold">Module managers</h2>
          <p class="mt-1 text-sm text-gray-500">
            Assign a person to a module as read-only, write-only or read &amp; write. Each
            preset creates a scoped custom role (only that module's collections); the
            person only sees the module(s) granted to their role. Focused presets include
            Ushers (weekly attendance &amp; special programs) and Newcomers (welfare
            follow-up). For a view-only Pastor, assign Read only presets for the chosen
            modules and avoid adding a write role.
          </p>
        </template>
        <div class="space-y-4">
          <section
            v-for="module in managerModules"
            :key="module.key"
            class="rounded-xl border border-gray-200 p-4 dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UIcon :name="module.icon" class="size-4 text-primary-500" />
              <h3 class="font-semibold">{{ module.label }}</h3>
              <span class="font-mono text-xs text-gray-400">{{ module.to }}</span>
              <UBadge color="neutral" variant="subtle" size="xs" class="ml-auto">
                {{ module.collections.length }} collections
              </UBadge>
            </div>
            <div class="mt-2 flex flex-wrap gap-1">
              <UBadge
                v-for="collection in module.collections"
                :key="collection"
                color="neutral"
                variant="subtle"
                size="xs"
                class="font-mono"
              >
                {{ collection }}
              </UBadge>
            </div>
            <div class="mt-3 grid gap-2 md:grid-cols-3">
              <div
                v-for="level in managerLevels"
                :key="level.key"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <p class="text-sm font-semibold">{{ level.label }}</p>
                <p class="text-xs text-gray-500">{{ level.description }}</p>
                <p class="mt-1 font-mono text-[11px] text-gray-400">
                  mm_{{ module.key }}_{{ level.key }}
                </p>
                <UButton
                  v-if="canManageRoles"
                  class="mt-2"
                  size="xs"
                  icon="i-lucide-user-cog"
                  label="Prepare & assign"
                  :loading="ensuringManagerKey === `${module.key}:${level.key}`"
                  @click="ensureModuleRole(module, level)"
                />
                <p v-else class="mt-2 text-xs text-gray-500">Area admin only</p>
              </div>
            </div>
          </section>
        </div>
      </UCard>

      <!-- ROLES -->
      <div v-if="tab === 'roles'" class="grid gap-3 lg:grid-cols-[280px_1fr]">
        <UCard>
          <template #header>
            <h2 class="font-semibold">Roles</h2>
          </template>
          <ul class="space-y-1">
            <li v-for="role in roles" :key="role.id">
              <button
                type="button"
                class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
                :class="
                  selectedRoleId === role.id
                    ? 'bg-gray-100 font-medium dark:bg-gray-800'
                    : ''
                "
                @click="selectRole(role.id)"
              >
                <span class="min-w-0 flex-1 truncate">{{ role.name }}</span>
                <UBadge
                  :color="role.builtIn ? 'neutral' : 'success'"
                  variant="subtle"
                  size="xs"
                >
                  {{ role.builtIn ? 'built-in' : 'custom' }}
                </UBadge>
              </button>
            </li>
          </ul>
          <div
            v-if="selectedRole && !selectedRole.builtIn && canManageRoles"
            class="mt-4 border-t border-gray-200 pt-4 dark:border-gray-800"
          >
            <h3 class="text-sm font-semibold">Rename custom role</h3>
            <UInput
              v-model="renameRoleName"
              class="mt-2 w-full"
              aria-label="New role name"
            />
            <p v-if="renameError !== ''" class="mt-1 text-xs text-red-600">
              {{ renameError }}
            </p>
            <UButton
              class="mt-2"
              size="xs"
              icon="i-lucide-pencil"
              label="Rename role"
              :loading="renamingRole"
              @click="renameRole()"
            />
            <p class="mt-1 text-xs text-gray-500">
              Built-in role names are fixed in code; custom roles can be renamed. Users
              holding the role are updated automatically.
            </p>
          </div>
          <div
            v-if="canManageRoles"
            class="mt-4 border-t border-gray-200 pt-4 dark:border-gray-800"
          >
            <h3 class="text-sm font-semibold">New custom role</h3>
            <UFormField label="Name (lowercase, digits, underscores)" class="mt-2">
              <UInput
                v-model="newRole.name"
                placeholder="e.g. zone_viewer"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Description" class="mt-2">
              <UInput
                v-model="newRole.description"
                placeholder="What is it for?"
                class="w-full"
              />
            </UFormField>
            <p v-if="newRoleError !== ''" class="mt-2 text-xs text-red-600">
              {{ newRoleError }}
            </p>
            <UButton
              label="Create role"
              icon="i-lucide-plus"
              size="xs"
              class="mt-2"
              @click="createRole()"
            />
          </div>
        </UCard>

        <UCard>
          <template #header>
            <h2 class="font-semibold">
              {{ selectedRole ? `Permissions — ${selectedRole.name}` : 'Permissions' }}
            </h2>
            <p class="mt-1 text-sm text-gray-500">
              {{
                selectedRole?.builtIn
                  ? isSuperAdmin
                    ? 'Built-in role: the code matrix is the default; your changes are recorded as super-admin overrides (revoke wins) and mirrored to Directus.'
                    : 'This role is read-only for your account. Built-in roles are governed by role-matrix.ts in code; only a super admin can adjust them.'
                  : 'Toggle a collection + action to grant or revoke it. Changes apply to the next request (60s grant cache).'
              }}
            </p>
            <p class="mt-1 text-xs text-gray-500">
              The collection list is generated live from the role matrix and loaded
              modules; new roles, collections and permissions appear automatically when
              released. Use Refresh to reload without leaving the page.
            </p>
          </template>
          <div class="mb-2 flex justify-end">
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-refresh-cw"
              label="Refresh permissions"
              :loading="rolePermsPending"
              @click="refreshPermissions()"
            />
          </div>
          <p v-if="selectedRoleId === ''" class="text-sm text-gray-500">
            Select a role on the left.
          </p>
          <div v-else-if="rolePermsPending" class="flex justify-center py-8">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-gray-400"
            />
          </div>
          <div
            v-else
            class="mb-4 rounded-xl border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm font-semibold">Section access (group visibility)</h3>
              <span class="text-xs text-gray-500">
                Hides or restores a whole portal/Telegram group at once. Youth is blocked
                by default for Branch Admin and Zone Admin until granted here.
              </span>
            </div>
            <ul class="mt-3 grid gap-2 sm:grid-cols-2">
              <li
                v-for="section in roleSections"
                :key="section.key"
                class="flex items-start gap-2 rounded-lg border border-gray-200 p-2.5 dark:border-gray-800"
              >
                <UIcon
                  :name="section.icon"
                  class="mt-0.5 size-4 shrink-0 text-primary-500"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-sm font-medium">{{ section.label }}</span>
                    <UBadge
                      :color="section.allowed ? 'success' : 'neutral'"
                      variant="subtle"
                      size="xs"
                    >
                      {{ section.allowed ? 'Allowed' : 'Blocked' }}
                    </UBadge>
                    <UBadge
                      v-if="section.override"
                      color="warning"
                      variant="subtle"
                      size="xs"
                    >
                      {{ section.override }}
                    </UBadge>
                  </div>
                  <p class="mt-0.5 text-xs text-gray-500">{{ section.description }}</p>
                  <p class="mt-0.5 text-[11px] text-gray-400">
                    Default: {{ section.default_allowed ? 'allowed' : 'blocked' }}
                  </p>
                </div>
                <div class="flex shrink-0 flex-col gap-1">
                  <UButton
                    size="xs"
                    :color="section.allowed ? 'error' : 'success'"
                    variant="soft"
                    :label="section.allowed ? 'Block' : 'Allow'"
                    :disabled="!canEditRole"
                    @click="toggleSectionAccess(section)"
                  />
                  <UButton
                    v-if="section.override"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    label="Default"
                    :disabled="!canEditRole"
                    @click="resetSectionAccess(section)"
                  />
                </div>
              </li>
            </ul>
          </div>
          <div
            v-if="selectedRoleId !== '' && !rolePermsPending"
            class="mb-4 rounded-xl border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold">Snapshots &amp; rollback</h3>
                <p class="mt-0.5 text-xs text-gray-500">
                  Capture the role’s effective permissions and section gates before a
                  change; restore any snapshot later to roll the whole role back.
                </p>
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-camera"
                label="Capture snapshot"
                :loading="capturingSnapshot"
                :disabled="!canEditRole"
                @click="captureSnapshot()"
              />
            </div>
            <UAlert
              v-if="snapshotNotice !== ''"
              class="mt-2"
              color="success"
              variant="subtle"
              :title="snapshotNotice"
            />
            <UAlert
              v-if="snapshotError !== ''"
              class="mt-2"
              color="error"
              variant="subtle"
              :title="snapshotError"
            />
            <p
              v-if="snapshotsLoading"
              role="status"
              aria-live="polite"
              class="mt-2 text-xs text-gray-500"
            >
              Loading snapshots…
            </p>
            <p v-else-if="roleSnapshots.length === 0" class="mt-2 text-xs text-gray-500">
              No snapshots yet for this role.
            </p>
            <ul v-else class="mt-2 divide-y divide-gray-100 dark:divide-gray-800">
              <li
                v-for="snap in roleSnapshots"
                :key="snap.id"
                class="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
              >
                <span>
                  <span class="font-medium">{{ formatDateTime(snap.created_at) }}</span>
                  <span class="ml-2 text-gray-500">
                    {{ snap.grants_count }} grants · {{ snap.sections_overridden }}
                    section overrides
                  </span>
                </span>
                <UButton
                  size="xs"
                  color="warning"
                  variant="soft"
                  icon="i-lucide-history"
                  label="Restore"
                  :loading="restoringSnapshotId === snap.id"
                  :disabled="!canEditRole"
                  :aria-label="`Restore role snapshot from ${formatDateTime(snap.created_at)}`"
                  @click="restoreSnapshot(snap)"
                />
              </li>
            </ul>
          </div>
          <div
            v-if="selectedRoleId !== '' && !rolePermsPending"
            ref="permTableRef"
            class="overflow-x-auto"
          >
            <div class="mb-2 flex items-center gap-2">
              <UInput
                v-model="permSearch"
                icon="i-lucide-search"
                placeholder="Search collections…"
                aria-label="Search role permission collections"
                class="w-64"
              />
              <span class="text-xs text-gray-500">
                {{ filteredCollections.length }} of {{ collections.length }} collections
              </span>
            </div>
            <table v-table-standard class="min-w-full text-sm">
              <thead>
                <tr
                  class="sticky top-0 z-10 bg-white text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900"
                >
                  <th class="px-3 py-2 font-medium">Collection</th>
                  <th
                    v-for="action in ACTIONS"
                    :key="action"
                    class="px-3 py-2 text-center font-medium"
                  >
                    {{ action }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="collection in filteredCollections" :key="collection">
                  <td class="px-3 py-2 font-mono text-xs">{{ collection }}</td>
                  <td
                    v-for="action in ACTIONS"
                    :key="action"
                    class="px-3 py-2 text-center"
                  >
                    <UButton
                      :icon="
                        isGranted(collection, action)
                          ? 'i-lucide-check'
                          : 'i-lucide-minus'
                      "
                      :color="isGranted(collection, action) ? 'success' : 'neutral'"
                      variant="ghost"
                      size="xs"
                      :disabled="!canEditRole"
                      :aria-label="grantTitle(collection, action)"
                      :title="grantTitle(collection, action)"
                      @click="togglePermission(collection, action)"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
            <p
              v-if="filteredCollections.length === 0"
              class="py-3 text-center text-xs text-gray-500"
            >
              No collections match “{{ permSearch }}”.
            </p>
            <div
              v-if="canEditRole"
              class="mt-4 border-t border-gray-200 pt-4 dark:border-gray-800"
            >
              <h3 class="text-sm font-semibold">Row filters</h3>
              <p class="mt-1 text-xs text-gray-500">
                Permissions carrying a Directus row filter narrow to matching rows instead
                of the whole collection.
              </p>
              <ul class="mt-2 space-y-1 text-xs">
                <li
                  v-for="perm in filteredRolePermissions"
                  :key="`${perm.collection}:${perm.action}`"
                  class="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 font-mono dark:bg-gray-900"
                >
                  <span>{{ perm.collection }}:{{ perm.action }}</span>
                  <span class="text-gray-500">{{ JSON.stringify(perm.filter) }}</span>
                  <UButton
                    icon="i-lucide-x"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    class="ml-auto"
                    :aria-label="`Remove ${perm.collection} ${perm.action} filter`"
                    @click="togglePermission(perm.collection, perm.action)"
                  />
                </li>
                <li v-if="filteredRolePermissions.length === 0" class="text-gray-400">
                  No row filters — every grant covers its whole collection.
                </li>
              </ul>
              <h3 class="mt-4 text-sm font-semibold">Add permission</h3>
              <div class="mt-2 grid gap-2 sm:grid-cols-[1fr_140px]">
                <UFormField label="Collection">
                  <USelect
                    v-model="permForm.collection"
                    :items="collectionOptions"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="Action">
                  <USelect
                    v-model="permForm.action"
                    :items="actionOptions"
                    class="w-full"
                  />
                </UFormField>
              </div>
              <UFormField label="Row filter JSON (optional)" class="mt-2">
                <UInput
                  v-model="permForm.filter"
                  placeholder='e.g. {"zone":{"_eq":"…"}}'
                  class="w-full font-mono"
                />
              </UFormField>
              <p v-if="permFormError !== ''" class="mt-2 text-xs text-red-600">
                {{ permFormError }}
              </p>
              <UButton
                label="Add permission"
                icon="i-lucide-plus"
                size="xs"
                class="mt-2"
                @click="addPermission()"
              />
            </div>
          </div>
        </UCard>
      </div>

      <!-- ROLE PROFILES -->
      <RoleProfilesAdmin
        v-if="tab === 'profiles' && canManageRoles"
        :can-manage="canManageRoles"
      />

      <!-- EFFECTIVE ACCESS -->
      <UCard v-if="tab === 'effective'" class="mb-4">
        <template #header>
          <div>
            <h2 class="font-semibold">
              Effective access preview &amp; temporary exceptions
            </h2>
            <p class="mt-1 text-sm text-gray-500">
              See exactly what an account can open — roles, scope, section gates,
              capabilities and sidebar menu — without signing in as them. Area and super
              admins can add time-limited per-user grants or revokes with a reason; every
              change and preview is recorded in the audit trail.
            </p>
          </div>
        </template>

        <div class="flex flex-wrap items-end gap-2">
          <UInput
            v-model="userSearch"
            placeholder="Search any account by name or email…"
            icon="i-lucide-search"
            class="min-w-60 flex-1"
            @keyup.enter="searchUsers()"
          />
          <UButton
            label="Search"
            icon="i-lucide-search"
            color="neutral"
            variant="outline"
            :loading="usersPending"
            @click="searchUsers()"
          />
          <USelect
            v-model="effectiveUserId"
            :items="effectiveUserOptions"
            placeholder="Choose an account to preview"
            class="min-w-72 flex-1"
          />
          <UButton
            v-if="effectiveUserId"
            label="Refresh"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="outline"
            :loading="effectivePending"
            @click="loadEffective(effectiveUserId)"
          />
        </div>
        <p class="mt-1.5 text-xs text-gray-500">
          Leave the search empty to list accounts with staff roles; search to find a
          member or no-access account too.
        </p>
        <p v-if="effectiveError !== ''" class="mt-2 text-xs text-red-600">
          {{ effectiveError }}
        </p>
        <p
          v-if="effectiveNotice !== ''"
          class="mt-2 text-xs text-green-700 dark:text-green-300"
        >
          {{ effectiveNotice }}
        </p>

        <div
          v-if="effectivePending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-8"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>

        <div v-else-if="effectiveData" class="mt-4 space-y-4">
          <div
            class="grid gap-3 rounded-xl border border-gray-200 p-3 text-sm md:grid-cols-4 dark:border-gray-800"
          >
            <div>
              <p class="text-xs uppercase tracking-wide text-gray-500">Account</p>
              <p class="mt-0.5 font-medium">{{ effectiveData.user.name }}</p>
              <p class="font-mono text-xs text-gray-500">
                {{ effectiveData.user.email }}
              </p>
            </div>
            <div>
              <p class="text-xs uppercase tracking-wide text-gray-500">Roles</p>
              <div class="mt-1 flex flex-wrap gap-1">
                <UBadge
                  v-for="role in effectiveData.roles"
                  :key="role"
                  color="primary"
                  variant="subtle"
                  size="xs"
                >
                  {{ role }}
                </UBadge>
                <span
                  v-if="effectiveData.roles.length === 0"
                  class="text-xs text-gray-400"
                >
                  none
                </span>
              </div>
            </div>
            <div>
              <p class="text-xs uppercase tracking-wide text-gray-500">Scope</p>
              <p class="mt-0.5 text-xs">
                <template v-if="effectiveData.scope.is_area">Area-wide</template>
                <template v-else>
                  {{
                    [
                      ...(effectiveData.scope.area_name
                        ? [effectiveData.scope.area_name]
                        : []),
                      ...effectiveData.scope.zone_names,
                      ...effectiveData.scope.branch_names,
                    ].join(' · ') || 'No scope resolved'
                  }}
                </template>
              </p>
              <p class="mt-0.5 text-xs text-gray-500">
                {{
                  effectiveData.scoped ? 'Scoped session' : 'Unscoped — no capabilities'
                }}
                <span v-if="effectiveData.positional_only"> · positional only</span>
              </p>
            </div>
            <div>
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Effective grants / hidden fields
              </p>
              <p class="mt-0.5 text-sm font-semibold">
                {{ effectiveData.grants.length }} grants
                <span class="text-xs font-normal text-gray-500">
                  · {{ hiddenFieldRows.length }} restricted collections
                </span>
              </p>
            </div>
          </div>

          <div>
            <h3 class="text-sm font-semibold">Section gates</h3>
            <div class="mt-1.5 flex flex-wrap gap-1.5">
              <UBadge
                v-for="section in effectiveData.sections"
                :key="section.key"
                :color="section.allowed ? 'success' : 'error'"
                variant="subtle"
                size="xs"
              >
                {{ section.label }}: {{ section.allowed ? 'allowed' : 'blocked' }}
              </UBadge>
            </div>
          </div>

          <div>
            <h3 class="text-sm font-semibold">Visible sidebar menu</h3>
            <div class="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              <div
                v-for="section in effectiveData.menu"
                :key="section.key"
                class="rounded-lg border border-gray-200 p-2.5 dark:border-gray-800"
              >
                <p class="text-xs font-semibold text-gray-900 dark:text-white">
                  {{ section.label }}
                </p>
                <div class="mt-1 flex flex-wrap gap-1">
                  <UBadge
                    v-for="item in section.items"
                    :key="item.to"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                  >
                    {{ item.label }}
                  </UBadge>
                  <span v-if="section.items.length === 0" class="text-xs text-gray-400">
                    No entries
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div class="grid gap-4 lg:grid-cols-2">
            <div class="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
              <h3 class="text-sm font-semibold">Effective capabilities</h3>
              <p class="mt-0.5 text-xs text-gray-500">
                Sources show whether a grant comes from a role profile, custom role,
                positional role, role override or temporary exception.
              </p>
              <div v-if="effectiveGrantGroups.length > 0" class="mt-2 space-y-1.5">
                <div
                  v-for="group in effectiveGrantGroups"
                  :key="group.collection"
                  class="flex flex-wrap items-center gap-1.5 text-xs"
                >
                  <span
                    class="min-w-40 font-mono font-medium text-gray-700 dark:text-gray-200"
                  >
                    {{ group.collection }}
                  </span>
                  <UBadge
                    v-for="entry in group.actions"
                    :key="entry.action"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                    :title="entry.sources.join(', ')"
                  >
                    {{ entry.action }}
                    <span v-if="entry.sources.length > 0" class="ml-1 opacity-70">
                      ({{ entry.sources.join(', ') }})
                    </span>
                  </UBadge>
                </div>
              </div>
              <p v-else class="mt-2 text-xs text-gray-400">No effective capabilities.</p>
              <div v-if="hiddenFieldRows.length > 0" class="mt-3">
                <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Restricted fields
                </p>
                <ul class="mt-1 space-y-0.5 text-xs text-gray-500">
                  <li v-for="[collection, fields] in hiddenFieldRows" :key="collection">
                    <span class="font-mono">{{ collection }}:</span>
                    {{ fields.join(', ') }}
                  </li>
                </ul>
              </div>
            </div>

            <div class="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-sm font-semibold">
                  Temporary exceptions ({{ activeExceptions.length }} active)
                </h3>
              </div>
              <div v-if="activeExceptions.length > 0" class="mt-2 space-y-2">
                <div
                  v-for="row in activeExceptions"
                  :key="row.id"
                  class="rounded-lg border border-gray-200 p-2 text-xs dark:border-gray-800"
                >
                  <div class="flex flex-wrap items-center gap-1.5">
                    <UBadge
                      :color="row.effect === 'grant' ? 'success' : 'error'"
                      variant="subtle"
                      size="xs"
                    >
                      {{ row.effect === 'grant' ? 'Grant' : 'Revoke' }}
                    </UBadge>
                    <span class="font-mono">{{ row.collection }}:{{ row.action }}</span>
                    <span class="text-gray-500"
                      >until {{ formatDateTime(row.expires_at) }}</span
                    >
                    <UButton
                      v-if="canManageRoles"
                      label="Revoke"
                      color="error"
                      variant="ghost"
                      size="xs"
                      class="ml-auto"
                      :loading="revokingExceptionId === row.id"
                      @click="revokeException(row)"
                    />
                  </div>
                  <p class="mt-1 text-gray-600 dark:text-gray-300">{{ row.reason }}</p>
                </div>
              </div>
              <p v-else class="mt-2 text-xs text-gray-400">No active exceptions.</p>

              <div
                v-if="canManageRoles && effectiveUserId"
                class="mt-4 border-t border-gray-200 pt-3 dark:border-gray-800"
              >
                <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Add temporary exception
                </h4>
                <div class="mt-2 grid gap-2 sm:grid-cols-2">
                  <UFormField label="Collection">
                    <USelect
                      v-model="exceptionForm.collection"
                      :items="portalCollectionOptions"
                      placeholder="Choose collection"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Action">
                    <USelect
                      v-model="exceptionForm.action"
                      :items="actionOptions"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Effect">
                    <USelect
                      v-model="exceptionForm.effect"
                      :items="exceptionEffectOptions"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Expires in">
                    <USelect
                      v-model="exceptionForm.expiresIn"
                      :items="exceptionExpiryOptions"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Reason (required, audited)" class="sm:col-span-2">
                    <UInput
                      v-model="exceptionForm.reason"
                      placeholder="e.g. Covering branch check-ins while secretary is away"
                      class="w-full"
                    />
                  </UFormField>
                </div>
                <UButton
                  class="mt-2"
                  label="Save temporary exception"
                  icon="i-lucide-shield-plus"
                  size="xs"
                  :loading="savingException"
                  @click="createException()"
                />
              </div>

              <details v-if="inactiveExceptions.length > 0" class="mt-3 text-xs">
                <summary class="cursor-pointer text-gray-500">
                  History ({{ inactiveExceptions.length }} expired/revoked)
                </summary>
                <ul class="mt-1.5 space-y-1">
                  <li
                    v-for="row in inactiveExceptions"
                    :key="row.id"
                    class="text-gray-500"
                  >
                    <span class="font-mono">{{ row.collection }}:{{ row.action }}</span>
                    {{ row.effect }} · until {{ formatDateTime(row.expires_at) }}
                    <span v-if="row.revoked_at">
                      · revoked {{ formatDateTime(row.revoked_at) }}</span
                    >
                    <span v-else> · expired</span>
                  </li>
                </ul>
              </details>
            </div>
          </div>
        </div>
        <EmptyState
          v-else
          class="mt-4"
          title="Choose an account to preview"
          description="Search for an account or pick one from the list above to see its effective menu, capabilities and temporary exceptions."
        />

        <div
          v-if="canManageRoles"
          class="mt-4 border-t border-gray-200 pt-3 dark:border-gray-800"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              Audit trail
              <span class="text-xs font-normal text-gray-500">
                {{ effectiveUserId ? '· selected account' : '· recent' }}
              </span>
            </h3>
            <UButton
              label="Refresh audit"
              icon="i-lucide-refresh-cw"
              color="neutral"
              variant="ghost"
              size="xs"
              :loading="effectiveAuditPending"
              @click="loadEffectiveAudit()"
            />
          </div>
          <div
            v-if="effectiveAuditPending && effectiveAudit.length === 0"
            role="status"
            aria-live="polite"
            class="mt-2 text-xs text-gray-500"
          >
            Loading audit trail…
          </div>
          <div v-else-if="effectiveAudit.length > 0" class="mt-2 overflow-x-auto">
            <table v-table-standard class="min-w-full text-xs">
              <thead>
                <tr class="text-left uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-1.5 font-medium">When</th>
                  <th class="px-2 py-1.5 font-medium">Event</th>
                  <th class="px-2 py-1.5 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="entry in effectiveAudit" :key="entry.id">
                  <td class="whitespace-nowrap px-2 py-1.5 text-gray-500">
                    {{ formatDateTime(entry.created_at) }}
                  </td>
                  <td class="px-2 py-1.5">
                    <UBadge color="neutral" variant="subtle" size="xs">
                      {{ entry.event_type }}
                    </UBadge>
                  </td>
                  <td class="px-2 py-1.5">{{ entry.summary }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="mt-2 text-xs text-gray-400">No audit entries yet.</p>
        </div>
      </UCard>

      <!-- PEOPLE -->
      <UCard v-if="tab === 'people'">
        <template #header>
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-semibold">People</h2>
            <UButton
              label="Grant access to person"
              icon="i-lucide-user-plus"
              size="xs"
              class="ml-auto"
              @click="openAdder()"
            />
          </div>
          <p class="mt-1 text-sm text-gray-500">
            To grant access: choose an existing person profile → choose the role → choose
            the branch/zone they cover → Save. A person can hold several staff roles at
            once; their permissions are the union of those roles. To give the same role to
            a group, tick several people below, choose a role in the bulk bar, and click
            Apply. Existing profiles are linked to their login; no duplicate person is
            created. Scope links decide which rows they see; area and zone admins can only
            assign branches they cover.
          </p>
        </template>
        <div
          v-if="pendingBundle"
          class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2 text-sm dark:border-primary-900 dark:bg-primary-950/40"
        >
          <UIcon name="i-lucide-package" class="size-4 text-primary-500" />
          <span>
            Assigning bundle <strong>{{ pendingBundle.label }}</strong> (role
            <span class="font-mono text-xs">{{ pendingBundle.staffRole }}</span
            >).
          </span>
          <UButton
            label="Clear"
            color="neutral"
            variant="ghost"
            size="xs"
            class="ml-auto"
            @click="pendingBundle = null"
          />
        </div>
        <div class="flex gap-2">
          <UInput
            v-model="userSearch"
            placeholder="Search by name or email…"
            icon="i-lucide-search"
            class="max-w-sm flex-1"
            @keyup.enter="searchUsers()"
          />
          <UButton label="Search" icon="i-lucide-search" @click="searchUsers()" />
        </div>
        <div
          v-if="selectedUserIds.length > 0"
          class="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2 text-sm dark:border-primary-900 dark:bg-primary-950/40"
        >
          <span>
            Apply a role to <strong>{{ selectedUserIds.length }}</strong> selected
            {{ selectedUserIds.length === 1 ? 'person' : 'people' }}
          </span>
          <USelect
            v-model="bulkRole"
            :items="roleOptions"
            placeholder="Choose role"
            class="w-56"
          />
          <UButton
            size="xs"
            icon="i-lucide-users"
            label="Apply to selected"
            :loading="bulkAssigning"
            :disabled="!bulkRole"
            @click="applyBulkRole()"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            label="Clear"
            class="ml-auto"
            @click="selectedUserIds = []"
          />
        </div>
        <p v-if="bulkMessage" class="mt-2 text-xs text-green-700 dark:text-green-300">
          {{ bulkMessage }}
        </p>
        <div
          v-if="usersPending || peopleLookupsPending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-8"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>
        <p
          v-else-if="users.length > 0 && userSearch.trim() === ''"
          class="mt-3 text-xs text-gray-500"
        >
          Showing all {{ users.length }}
          {{ users.length === 1 ? 'person' : 'people' }} with a system role — search
          narrows by name or email.
        </p>
        <div
          v-if="!usersPending && !peopleLookupsPending && users.length > 0"
          class="mt-4 overflow-x-auto"
        >
          <table v-table-standard class="min-w-full text-sm">
            <thead>
              <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                <th class="px-3 py-2">
                  <input
                    type="checkbox"
                    class="size-4 accent-primary-600"
                    :checked="allVisibleSelected"
                    aria-label="Select all people on this list"
                    @change="toggleAllVisible()"
                  />
                </th>
                <th class="px-3 py-2 font-medium">Person</th>
                <th class="px-3 py-2 font-medium">Role</th>
                <th class="px-3 py-2 font-medium">Coverage</th>
                <th class="px-3 py-2 font-medium">Status</th>
                <th class="px-3 py-2"><span class="sr-only">Edit</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="user in users" :key="user.id">
                <td class="px-3 py-2">
                  <input
                    type="checkbox"
                    class="size-4 accent-primary-600"
                    :checked="selectedUserIds.includes(user.id)"
                    :aria-label="`Select ${displayName(user)}`"
                    @change="toggleUserSelection(user.id)"
                  />
                </td>
                <td class="px-3 py-2">
                  <p class="font-medium text-gray-900 dark:text-white">
                    {{ displayName(user) }}
                  </p>
                  <p class="font-mono text-xs text-gray-400">{{ user.email }}</p>
                </td>
                <td class="px-3 py-2">
                  <div class="flex flex-wrap gap-1">
                    <UBadge
                      v-for="roleName in userRoleList(user)"
                      :key="roleName"
                      color="neutral"
                      variant="subtle"
                    >
                      {{ roleName }}
                    </UBadge>
                    <span v-if="userRoleList(user).length === 0" class="text-gray-400"
                      >—</span
                    >
                  </div>
                </td>
                <td class="px-3 py-2 text-gray-500">{{ coverageLabel(user) }}</td>
                <td class="px-3 py-2 text-gray-500">{{ user.status }}</td>
                <td class="px-3 py-2 text-right">
                  <div class="flex justify-end gap-1">
                    <UButton
                      label="Preview"
                      icon="i-lucide-eye"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      @click="previewUser(user)"
                    />
                    <UButton
                      label="Edit"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      @click="openEditor(user)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UModal
        :dismissible="false"
        :open="editing !== null"
        title="Assign role & scope"
        :description="editing ? `For ${editing.email}` : ''"
        @update:open="editing = $event ? editing : null"
      >
        <template #body>
          <div class="grid gap-3">
            <UFormField label="Staff roles (one or more)">
              <EntitySelect
                v-model="editForm.staff_roles"
                :items="roleOptions"
                :multiple="true"
                placeholder="Choose one or more roles"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Branch">
              <EntitySelect
                v-model="editForm.branch"
                :items="editBranchItems"
                placeholder="No branch"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Zone">
              <EntitySelect
                v-model="editForm.zone"
                :items="zoneItems"
                placeholder="No zone"
                class="w-full"
              />
            </UFormField>
            <p class="text-xs text-gray-500">
              Branch choices follow the selected zone (all covered branches when no zone
              is picked). A zone grant gives access to every branch in that zone; leave
              Zone empty for single-branch scope. Selecting both is allowed only when the
              branch belongs to the zone. Area link follows the branch automatically
              <span v-if="editAreaPreview" class="font-mono">({{ editAreaPreview }})</span
              >. Area and super admins see everything regardless of links.
            </p>
            <p v-if="editError !== ''" class="text-xs text-red-600">{{ editError }}</p>
            <p v-if="userLinkMessage" class="text-xs text-green-700 dark:text-green-300">
              {{ userLinkMessage }}
            </p>
            <p v-if="userLinkError" class="text-xs text-red-600">
              {{ userLinkError }}
            </p>
            <div class="flex flex-wrap justify-end gap-2">
              <UButton
                v-if="editing"
                label="Send password link"
                icon="i-lucide-key-round"
                color="neutral"
                variant="outline"
                :loading="sendingUserLinkId === editing.id"
                @click="sendUserPasswordLink(editing)"
              />
              <UButton
                label="Cancel"
                color="neutral"
                variant="ghost"
                @click="editing = null"
              />
              <UButton
                label="Save assignment"
                icon="i-lucide-check"
                :loading="savingUser"
                @click="saveUser()"
              />
            </div>
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        :open="adding"
        title="Grant access to an existing person"
        description="Pick an existing people profile and assign a permission level and coverage. No new person record is created; they are linked to their portal login."
        @update:open="adding = $event"
      >
        <template #body>
          <div class="grid gap-3">
            <UFormField label="Existing person profile" required>
              <EntitySelect
                v-model="addForm.person_id"
                :items="addPersonOptions"
                :server-search="true"
                :loading="addProfilesLoading"
                placeholder="Search people by name, email or phone…"
                class="w-full"
                @update:search-term="onAddProfileSearch"
              />
            </UFormField>
            <div
              v-if="selectedAddProfile"
              class="rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-300"
            >
              <p class="font-medium text-gray-900 dark:text-white">
                {{ profileDisplayName(selectedAddProfile) }}
              </p>
              <p>
                {{ selectedAddProfile.email || 'No email on profile — add one first' }}
                <span v-if="selectedAddProfile.branch_name">
                  · {{ selectedAddProfile.branch_name }}</span
                >
              </p>
            </div>
            <UFormField label="Staff roles (one or more)">
              <EntitySelect
                v-model="addForm.staff_roles"
                :items="roleOptions"
                :multiple="true"
                placeholder="Choose one or more roles"
                class="w-full"
              />
            </UFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Area coverage">
                <EntitySelect
                  v-model="addForm.area"
                  :items="areaItems"
                  placeholder="No area"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Zone coverage">
                <EntitySelect
                  v-model="addForm.zone"
                  :items="zoneItems"
                  placeholder="No zone"
                  class="w-full"
                />
              </UFormField>
            </div>
            <UFormField label="Branch coverage">
              <EntitySelect
                v-model="addForm.branch"
                :items="addBranchItems"
                placeholder="No branch"
                class="w-full"
              />
            </UFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="AVS coverage">
                <EntitySelect
                  v-model="addForm.avs_location"
                  :items="avsItems"
                  placeholder="No AVS centre"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="BSC coverage">
                <EntitySelect
                  v-model="addForm.bsc"
                  :items="bscItems"
                  placeholder="No BSC"
                  class="w-full"
                />
              </UFormField>
            </div>
            <p class="text-xs text-gray-500">
              AVS and BSC coverage resolve to the parent branch scope
              <span v-if="addBranchPreview" class="font-mono"
                >({{ addBranchPreview }})</span
              >. Area link follows the branch automatically.
            </p>
            <div>
              <h3 class="text-sm font-semibold">Modules included</h3>
              <p class="mt-1 text-xs text-gray-500">
                Derived from the permission level — nothing extra to store.
              </p>
              <div v-if="addModules.length > 0" class="mt-2 flex flex-wrap gap-1.5">
                <UBadge
                  v-for="module in addModules"
                  :key="module.key"
                  color="primary"
                  variant="subtle"
                  size="xs"
                >
                  {{ module.label }}
                </UBadge>
              </div>
              <p v-else class="mt-1 text-xs text-gray-400">
                Pick a permission level to preview its modules.
              </p>
            </div>
            <p v-if="addError !== ''" class="text-xs text-red-600">{{ addError }}</p>
            <div class="flex justify-end gap-2">
              <UButton
                label="Cancel"
                color="neutral"
                variant="ghost"
                @click="adding = false"
              />
              <UButton
                label="Grant access"
                icon="i-lucide-user-check"
                :loading="savingNewUser"
                :disabled="addCoverageConflict || !addForm.person_id"
                @click="createUser()"
              />
            </div>
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
