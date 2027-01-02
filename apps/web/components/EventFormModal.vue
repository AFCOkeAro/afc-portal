<script setup lang="ts">
import { COLLECTIONS, EVENT_PRIVATE_ROLE_OPTIONS, eventFormSchema } from '@afc/shared'
import type { BranchSummary, EventRow } from '~/types/portal'

const props = defineProps<{
  open: boolean
  event?: EventRow | null
  branches: BranchSummary[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: []
}>()

const api = useApi()
const permissions = usePermissions()
const saving = ref(false)
const formError = ref('')
const fieldErrors = ref<Record<string, string>>({})

const canCreateAreaWide = computed(
  () => permissions.scopeFor(COLLECTIONS.events, 'create') === 'all',
)

function empty() {
  return {
    title: '',
    summary: '',
    event_type: 'other',
    audience: 'all',
    event_mode: 'physical',
    meeting_link: '',
    guidelines_url: '',
    guidelines_summary: '',
    branch: canCreateAreaWide.value ? 'area' : (props.branches[0]?.id ?? ''),
    start_at: '',
    end_at: '',
    location: '',
    address: '',
    capacity: '' as string | number,
    is_residential: false,
    single_location: false,
    waitlist_enabled: false,
    registration_opens_at: '',
    registration_closes_at: '',
    checkin_opens_minutes_before: '' as string | number,
    session_checkin_cutoff_minutes_after_start: 30 as string | number,
    session_list_hide_minutes_after_end: 30 as string | number,
    fee_amount: '',
    currency: 'NGN',
    payments_enabled: false,
    requires_guardian_consent: false,
    collect_medical: false,
    age_min: '' as string | number,
    age_max: '' as string | number,
    visibility: 'branch',
    invite_a_friend_enabled: true,
    is_private: false,
    private_roles: [] as string[],
    status: 'draft',
    description: '',
    registration_visibility: 'private',
    speakers_visibility: 'private',
    resources_visibility: 'private',
    schedule_visibility: 'private',
    registration_mode: 'list',
    feedback_enabled: false,
    feedback_whatsapp_mode: false,
    recurrence: 'none',
    recurrence_until: '',
  }
}

const form = reactive(empty())

const typeOptions = [
  { label: 'Service', value: 'service' },
  { label: 'Summit', value: 'summit' },
  { label: 'Camp', value: 'camp' },
  { label: 'Training', value: 'training' },
  { label: 'Outreach', value: 'outreach' },
  { label: 'Social', value: 'social' },
  { label: 'Youth', value: 'youth' },
  { label: 'Other', value: 'other' },
]

const currencyOptions = [
  { label: 'NGN', value: 'NGN' },
  { label: 'USD', value: 'USD' },
  { label: 'GBP', value: 'GBP' },
]

const visibilityOptions = [
  { label: 'Branch', value: 'branch' },
  { label: 'Public', value: 'public' },
  { label: 'Internal', value: 'internal' },
]

const statusOptions = [
  { label: 'Draft', value: 'draft' },
  { label: 'Published', value: 'published' },
  { label: 'Closed', value: 'closed' },
  { label: 'Cancelled', value: 'cancelled' },
]

const branchOptions = computed(() => [
  ...(canCreateAreaWide.value
    ? [{ label: 'Area-wide (all branches)', value: 'area' }]
    : []),
  ...props.branches.map((branch) => ({ label: branch.name, value: branch.id })),
])

function toLocal(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

function toIso(value: string | null | undefined): string | undefined {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function numberOrUndefined(value: string | number): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

watch(
  () => props.open,
  (open: boolean) => {
    if (!open) return
    formError.value = ''
    fieldErrors.value = {}
    Object.assign(form, empty())
    const row = props.event
    if (row) {
      Object.assign(form, {
        title: row.title,
        summary: row.summary ?? '',
        event_type: row.event_type,
        audience: row.audience ?? 'all',
        event_mode: row.event_mode ?? 'physical',
        meeting_link: row.meeting_link ?? '',
        guidelines_url: row.guidelines_url ?? '',
        guidelines_summary: row.guidelines_summary ?? '',
        branch:
          row.branch ??
          (canCreateAreaWide.value ? 'area' : (props.branches[0]?.id ?? '')),
        start_at: toLocal(row.start_at),
        end_at: toLocal(row.end_at),
        location: row.location ?? '',
        address: row.address ?? '',
        capacity: row.capacity ?? '',
        is_residential: row.is_residential ?? false,
        single_location: row.single_location === true,
        waitlist_enabled: row.waitlist_enabled,
        registration_opens_at: toLocal(row.registration_opens_at),
        registration_closes_at: toLocal(row.registration_closes_at),
        checkin_opens_minutes_before: row.checkin_opens_minutes_before ?? '',
        session_checkin_cutoff_minutes_after_start:
          row.session_checkin_cutoff_minutes_after_start ?? 30,
        session_list_hide_minutes_after_end:
          row.session_list_hide_minutes_after_end ?? 30,
        fee_amount: row.fee_amount ?? '',
        currency: row.currency ?? 'NGN',
        payments_enabled: row.payments_enabled ?? false,
        requires_guardian_consent: row.requires_guardian_consent,
        collect_medical: row.collect_medical,
        age_min: row.age_min ?? '',
        age_max: row.age_max ?? '',
        visibility: row.visibility,
        invite_a_friend_enabled: row.invite_a_friend_enabled !== false,
        is_private: row.is_private === true,
        private_roles: Array.isArray(row.private_roles) ? row.private_roles : [],
        status: row.status,
        description: row.description ?? '',
        registration_visibility: row.registration_visibility ?? 'private',
        speakers_visibility: row.speakers_visibility ?? 'private',
        resources_visibility: row.resources_visibility ?? 'private',
        schedule_visibility: row.schedule_visibility ?? 'private',
        registration_mode: row.registration_mode ?? 'list',
        feedback_enabled: row.feedback_enabled === true,
        feedback_whatsapp_mode: row.feedback_whatsapp_mode === true,
        recurrence: row.recurrence ?? 'none',
        recurrence_until: row.recurrence_until ?? '',
      })
    }
  },
  { immediate: true },
)

watch(
  () => form.is_private,
  (value: boolean) => {
    if (value && form.private_roles.length === 0) {
      form.private_roles = ['super_admin']
    }
  },
)

function close(): void {
  emit('update:open', false)
}

async function submit(): Promise<void> {
  formError.value = ''
  fieldErrors.value = {}
  const candidate = {
    ...form,
    branch: form.branch === 'area' ? undefined : form.branch || undefined,
    start_at: toIso(form.start_at) ?? form.start_at,
    end_at: toIso(form.end_at) ?? form.end_at,
    registration_opens_at: toIso(form.registration_opens_at),
    registration_closes_at: toIso(form.registration_closes_at),
    checkin_opens_minutes_before: numberOrUndefined(form.checkin_opens_minutes_before),
    session_checkin_cutoff_minutes_after_start:
      numberOrUndefined(form.session_checkin_cutoff_minutes_after_start) ?? 30,
    session_list_hide_minutes_after_end:
      numberOrUndefined(form.session_list_hide_minutes_after_end) ?? 30,
    capacity: numberOrUndefined(form.capacity),
    age_min: numberOrUndefined(form.age_min),
    age_max: numberOrUndefined(form.age_max),
    fee_amount: form.fee_amount || '',
  }

  const parsed = eventFormSchema.safeParse(candidate)
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join('.')
      if (key && !errors[key]) errors[key] = issue.message
    }
    fieldErrors.value = errors
    formError.value = `Check these fields: ${Object.entries(errors)
      .map(([key, message]) => `${key.replace(/\./g, ' ')} — ${message}`)
      .join('; ')}`
    return
  }

  saving.value = true
  try {
    if (props.event) {
      await api.patch(`/api/events/${props.event.id}`, parsed.data)
    } else {
      await api.post('/api/events', parsed.data)
    }
    emit('saved')
    close()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    formError.value = error.message ?? 'Could not save that event'
    fieldErrors.value = error.fields ?? {}
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :dismissible="false"
    :open="open"
    :title="event ? 'Edit event' : 'Create event'"
    description="Area-wide events have no branch and are visible to every branch account."
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form id="event-form" class="space-y-4" novalidate @submit.prevent="submit">
        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          :description="formError"
        />

        <UFormField label="Title" required :error="fieldErrors.title">
          <UInput v-model="form.title" class="w-full" />
        </UFormField>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Type" :error="fieldErrors.event_type">
            <USelect v-model="form.event_type" :items="typeOptions" class="w-full" />
          </UFormField>
          <UFormField label="Audience" :error="fieldErrors.audience">
            <USelect
              v-model="form.audience"
              :items="[
                { label: 'All audiences', value: 'all' },
                { label: 'Youth only', value: 'youth' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Branch" :error="fieldErrors.branch">
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              placeholder="Select branch…"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Event mode" :error="fieldErrors.event_mode">
            <USelect
              v-model="form.event_mode"
              :items="[
                { label: 'Physical (venue)', value: 'physical' },
                { label: 'Virtual (meeting link)', value: 'virtual' },
                { label: 'Hybrid (venue + meeting link)', value: 'hybrid' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="form.event_mode === 'virtual' || form.event_mode === 'hybrid'"
            label="Meeting link"
            :required="form.event_mode === 'virtual'"
            :hint="
              form.event_mode === 'hybrid'
                ? 'Optional when every breakout has its own link.'
                : undefined
            "
            :error="fieldErrors.meeting_link"
          >
            <UInput
              v-model="form.meeting_link"
              type="url"
              placeholder="https://…"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Starts" required :error="fieldErrors.start_at">
            <UInput v-model="form.start_at" type="datetime-local" class="w-full" />
          </UFormField>
          <UFormField label="Ends" required :error="fieldErrors.end_at">
            <UInput v-model="form.end_at" type="datetime-local" class="w-full" />
          </UFormField>
        </div>

        <div class="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <p class="text-sm font-medium">Check-in windows</p>
          <div class="grid gap-4 sm:grid-cols-3">
            <UFormField
              label="Open check-in (minutes before start)"
              hint="Blank = any time; 180 = 3 hours before"
              :error="fieldErrors.checkin_opens_minutes_before"
            >
              <UInput
                v-model="form.checkin_opens_minutes_before"
                type="number"
                min="0"
                max="10080"
                placeholder="180"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Session check-in closes after start (minutes)"
              :error="fieldErrors.session_checkin_cutoff_minutes_after_start"
            >
              <UInput
                v-model="form.session_checkin_cutoff_minutes_after_start"
                type="number"
                min="0"
                max="1440"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Hide sessions after end (minutes)"
              hint="Return-scan sessions stay listed"
              :error="fieldErrors.session_list_hide_minutes_after_end"
            >
              <UInput
                v-model="form.session_list_hide_minutes_after_end"
                type="number"
                min="0"
                max="1440"
                class="w-full"
              />
            </UFormField>
          </div>
        </div>

        <UFormField label="Summary" :error="fieldErrors.summary">
          <UTextarea v-model="form.summary" :rows="3" class="w-full" />
        </UFormField>

        <template v-if="form.event_mode !== 'virtual'">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Location" :error="fieldErrors.location">
              <UInput v-model="form.location" class="w-full" />
            </UFormField>
            <UFormField
              label="Capacity"
              hint="Blank means unlimited"
              :error="fieldErrors.capacity"
            >
              <UInput v-model="form.capacity" type="number" min="0" class="w-full" />
            </UFormField>
          </div>

          <UFormField label="Address" :error="fieldErrors.address">
            <UTextarea v-model="form.address" :rows="2" class="w-full" />
          </UFormField>
        </template>
        <UAlert
          v-else-if="form.event_mode === 'virtual'"
          color="info"
          variant="subtle"
          title="Virtual event"
          description="No venue or capacity. Attendees receive the meeting link from the event team."
        />
        <UAlert
          v-else
          color="info"
          variant="subtle"
          title="Hybrid event"
          description="Keep the venue and add the main meeting link. If the programme has breakout sessions, add a join link to each breakout; otherwise the main link is used for the hall."
        />

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            label="Guidelines link"
            hint="Public page the registration form links to."
          >
            <UInput
              v-model="form.guidelines_url"
              type="url"
              placeholder="https://…"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Guideline bullets"
            hint="One or two short lines per bullet; shown before the registration form is submitted."
          >
            <UTextarea
              v-model="form.guidelines_summary"
              :rows="3"
              class="w-full"
              placeholder="Bring your Bible, pen and notepad&#10;Wear the team colour for bonding"
            />
          </UFormField>
        </div>

        <details class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <summary class="cursor-pointer text-sm font-medium">
            Registration and eligibility
          </summary>
          <div class="mt-4 space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField
                label="Registration opens"
                :error="fieldErrors.registration_opens_at"
              >
                <UInput
                  v-model="form.registration_opens_at"
                  type="datetime-local"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Registration closes"
                :error="fieldErrors.registration_closes_at"
              >
                <UInput
                  v-model="form.registration_closes_at"
                  type="datetime-local"
                  class="w-full"
                />
              </UFormField>
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <UFormField
                v-if="form.payments_enabled"
                label="Fee"
                :error="fieldErrors.fee_amount"
              >
                <UInput
                  v-model="form.fee_amount"
                  type="number"
                  min="0"
                  step="0.01"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                v-if="form.payments_enabled"
                label="Currency"
                :error="fieldErrors.currency"
              >
                <USelect
                  v-model="form.currency"
                  :items="currencyOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Visibility" :error="fieldErrors.visibility">
                <USelect
                  v-model="form.visibility"
                  :items="visibilityOptions"
                  class="w-full"
                  :disabled="form.is_private"
                />
              </UFormField>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Minimum age" :error="fieldErrors.age_min">
                <UInput v-model="form.age_min" type="number" min="0" class="w-full" />
              </UFormField>
              <UFormField label="Maximum age" :error="fieldErrors.age_max">
                <UInput v-model="form.age_max" type="number" min="0" class="w-full" />
              </UFormField>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField
                label="Registration list"
                :error="fieldErrors.registration_mode"
              >
                <USelect
                  v-model="form.registration_mode"
                  :items="[
                    { label: 'Collect registrations', value: 'list' },
                    { label: 'No registration list', value: 'none' },
                  ]"
                  class="w-full"
                />
              </UFormField>
              <div>
                <UCheckbox
                  v-model="form.feedback_enabled"
                  label="Collect public feedback"
                />
                <UCheckbox
                  v-model="form.feedback_whatsapp_mode"
                  label="Collect WhatsApp feedback via replies"
                  class="mt-2"
                />
              </div>
            </div>
            <div
              v-if="!event"
              class="grid gap-4 rounded-xl border border-gray-200 p-3 sm:grid-cols-2 dark:border-gray-800"
            >
              <UFormField label="Recurring event" :error="fieldErrors.recurrence">
                <USelect
                  v-model="form.recurrence"
                  :items="[
                    { label: 'One-off', value: 'none' },
                    { label: 'Weekly', value: 'weekly' },
                    { label: 'Monthly', value: 'monthly' },
                  ]"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                v-if="form.recurrence !== 'none'"
                label="Repeat until"
                :error="fieldErrors.recurrence_until"
              >
                <UInput v-model="form.recurrence_until" type="date" class="w-full" />
              </UFormField>
              <p
                v-if="form.recurrence !== 'none'"
                class="text-xs text-gray-500 sm:col-span-2"
              >
                Creates one event per occurrence. The series container stays staff-only;
                each occurrence can collect feedback, attendance and minutes.
              </p>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UCheckbox
                v-model="form.invite_a_friend_enabled"
                label="Invite a Friend (allow invitations for this event)"
              />
              <UCheckbox
                v-model="form.is_private"
                label="Private event (only selected roles can access)"
              />
            </div>
            <div
              v-if="form.is_private"
              class="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30"
            >
              <p class="text-sm font-medium text-amber-900 dark:text-amber-100">
                Who can access this private event?
              </p>
              <p class="mt-0.5 text-xs text-amber-800 dark:text-amber-200">
                Private events are never public. Super admins always have access.
              </p>
              <div class="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                <label
                  v-for="role in EVENT_PRIVATE_ROLE_OPTIONS"
                  :key="role.value"
                  class="inline-flex cursor-pointer items-center gap-1.5 text-sm"
                >
                  <input
                    v-model="form.private_roles"
                    type="checkbox"
                    :value="role.value"
                    class="size-3.5 accent-primary-600"
                  />
                  {{ role.label }}
                </label>
              </div>
              <p v-if="fieldErrors.private_roles" class="mt-2 text-xs text-red-600">
                {{ fieldErrors.private_roles }}
              </p>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UCheckbox
                v-if="form.event_mode !== 'virtual'"
                v-model="form.is_residential"
                label="Residential event (open Accommodation)"
              />
              <UCheckbox
                v-model="form.single_location"
                label="Single-location event (do not mark other branches incomplete)"
              />
              <UCheckbox
                v-model="form.waitlist_enabled"
                label="Enable a waitlist when full"
              />
              <UCheckbox
                v-model="form.requires_guardian_consent"
                label="Requires guardian consent"
              />
              <UCheckbox v-model="form.collect_medical" label="Collect medical notes" />
              <UCheckbox
                v-model="form.payments_enabled"
                label="Accept payments for this event"
              />
            </div>
          </div>
        </details>

        <UFormField label="Status" :error="fieldErrors.status">
          <USelect v-model="form.status" :items="statusOptions" class="w-full" />
        </UFormField>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="close" />
        <UButton
          type="submit"
          form="event-form"
          :label="event ? 'Save changes' : 'Create event'"
          :loading="saving"
        />
      </div>
    </template>
  </UModal>
</template>
