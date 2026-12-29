<script setup lang="ts">
import {
  REGISTRATION_SEGMENTS,
  REGISTRATION_SEGMENT_LABELS,
  registrationMatchesSegment,
  type RegistrationSegment,
} from '@afc/shared'
import type { RegistrationRow } from '~/types/portal'

/**
 * Event registration communications (AFC-1352).
 *
 * Two channels, one template registry:
 *   - email renders the registry MJML/HTML/body with per-recipient tokens;
 *   - WhatsApp uses an approved provider template (positional variables).
 *
 * Audiences are the same segments the list filter uses: selected, all,
 * checked in, no-shows, speakers, senior friends and volunteers. The server
 * re-scopes every id, so the preview can never widen the caller's branch.
 *
 * Sends are explicit and reported per recipient. A missing email/phone or an
 * unresolved template token is a visible skip, not a silent drop.
 */
const props = defineProps<{
  open: boolean
  eventId: string
  eventTitle: string
  registrations: RegistrationRow[]
  selectedIds: string[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  sent: []
}>()

interface TemplateOption {
  id: string
  key: string
  channel: 'email' | 'whatsapp'
  category: string | null
  subject: string | null
  body: string | null
  variables: string[]
  approval_status: string | null
  available: boolean
  missing_variables: string[]
}

interface RowResult {
  id: string
  name: string
  contact: string
  status: 'sent' | 'failed' | 'skipped'
  detail: string
}

const api = useApi()
const channel = ref<'email' | 'whatsapp'>('email')
const audience = ref<RegistrationSegment>('selected')
const templateKey = ref('')
const templates = ref<TemplateOption[]>([])
const loadingTemplates = ref(false)
const templateError = ref('')
const confirmed = ref(false)
const sending = ref(false)
const formError = ref('')
const report = ref<{
  sent: number
  failed: number
  skipped: number
  results: RowResult[]
} | null>(null)

const channelOptions = [
  { label: 'Email', value: 'email' },
  { label: 'WhatsApp', value: 'whatsapp' },
]

const selectedSet = computed(() => new Set(props.selectedIds))

const audienceOptions = computed(() =>
  REGISTRATION_SEGMENTS.map((segment) => {
    const count =
      segment === 'selected'
        ? props.selectedIds.length
        : props.registrations.filter((row) => registrationMatchesSegment(row, segment))
            .length
    return {
      label: `${REGISTRATION_SEGMENT_LABELS[segment]} (${count})`,
      value: segment,
    }
  }),
)

const recipients = computed(() =>
  props.registrations.filter((row) =>
    audience.value === 'selected'
      ? selectedSet.value.has(row.id)
      : registrationMatchesSegment(row, audience.value),
  ),
)

const availableTemplates = computed(() =>
  templates.value.filter((template: TemplateOption) => template.available),
)

const selectedTemplate = computed(
  () =>
    templates.value.find(
      (template: TemplateOption) => template.key === templateKey.value,
    ) ?? null,
)

const templateOptions = computed(() =>
  availableTemplates.value.map((template: TemplateOption) => ({
    label: template.subject || template.key,
    value: template.key,
  })),
)

watch(
  () => props.open,
  (open: boolean) => {
    if (!open) return
    channel.value = 'email'
    audience.value = props.selectedIds.length > 0 ? 'selected' : 'all'
    confirmed.value = false
    formError.value = ''
    report.value = null
    void loadTemplates()
  },
  { immediate: true },
)

watch(channel, () => {
  if (props.open) void loadTemplates()
})

async function loadTemplates(): Promise<void> {
  loadingTemplates.value = true
  templateError.value = ''
  templateKey.value = ''
  try {
    const response = await api.get<{ data: TemplateOption[] }>(
      `/api/events/${props.eventId}/communication-templates`,
      { query: { channel: channel.value } },
    )
    templates.value = response.data ?? []
    templateKey.value = availableTemplates.value[0]?.key ?? ''
  } catch (cause) {
    templates.value = []
    templateError.value =
      (cause as { message?: string }).message ?? 'Could not load templates'
  } finally {
    loadingTemplates.value = false
  }
}

function close(): void {
  emit('update:open', false)
}

async function send(): Promise<void> {
  formError.value = ''
  report.value = null
  if (!selectedTemplate.value) {
    formError.value = 'Choose a template.'
    return
  }
  if (recipients.value.length === 0) {
    formError.value = 'This segment has no recipients.'
    return
  }
  if (!confirmed.value) {
    formError.value =
      'Confirm these recipients registered for this event and should receive the message.'
    return
  }
  sending.value = true
  try {
    const response = await api.post<{
      data: {
        sent: number
        failed: number
        skipped: number
        results: RowResult[]
      }
    }>(`/api/events/${props.eventId}/registrations/message`, {
      channel: channel.value,
      template_key: selectedTemplate.value.key,
      registration_ids: recipients.value.map((row: RegistrationRow) => row.id),
    })
    report.value = response.data
    emit('sent')
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'The messages could not be sent'
  } finally {
    sending.value = false
  }
}

function resultColor(status: RowResult['status']): 'success' | 'warning' | 'error' {
  if (status === 'sent') return 'success'
  if (status === 'skipped') return 'warning'
  return 'error'
}
</script>

<template>
  <UModal
    :dismissible="false"
    :open="open"
    class="sm:!max-w-3xl"
    title="Message registrations"
    :description="`Email or WhatsApp a template to a segment of ${eventTitle}.`"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <div class="space-y-4">
        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <UAlert
          v-if="templateError"
          color="warning"
          variant="subtle"
          title="Templates unavailable"
          :description="templateError"
        />

        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Channel">
            <USelect v-model="channel" :items="channelOptions" class="w-full" />
          </UFormField>
          <UFormField label="Audience">
            <USelect v-model="audience" :items="audienceOptions" class="w-full" />
          </UFormField>
        </div>

        <UFormField label="Template">
          <USelect
            v-model="templateKey"
            :items="templateOptions"
            :disabled="availableTemplates.length === 0 || loadingTemplates"
            placeholder="No sendable templates"
            class="w-full"
          />
        </UFormField>
        <p
          v-if="!loadingTemplates && availableTemplates.length === 0"
          class="text-xs text-gray-500"
        >
          No active template for this channel has all of its tokens available. Add or
          approve one on the Communications → Templates page.
        </p>

        <div
          v-if="selectedTemplate"
          class="rounded-xl border border-gray-200 p-3 dark:border-gray-800"
        >
          <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-medium">
              {{ selectedTemplate.subject || selectedTemplate.key }}
            </p>
            <UBadge color="neutral" variant="subtle">
              {{ selectedTemplate.key }}
            </UBadge>
          </div>
          <pre
            class="mt-2 max-h-48 overflow-auto text-xs whitespace-pre-wrap text-gray-600 dark:text-gray-300"
            >{{ selectedTemplate.body || 'No preview body.' }}</pre>
          <p class="mt-2 text-xs text-gray-500">
            Tokens are filled for each recipient. Variables:
            {{ selectedTemplate.variables.join(', ') || 'none' }}.
          </p>
        </div>

        <div class="rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
          <p class="font-medium">
            {{ recipients.length }} recipient{{ recipients.length === 1 ? '' : 's' }}
          </p>
          <p class="mt-1 text-xs text-gray-500">
            {{
              recipients
                .slice(0, 8)
                .map(
                  (row: RegistrationRow) => row.person_name || row.ticket_code || row.id,
                )
                .join(', ') || 'Nobody matches this segment.'
            }}{{ recipients.length > 8 ? ` +${recipients.length - 8} more` : '' }}
          </p>
        </div>

        <UCheckbox
          v-model="confirmed"
          label="These recipients registered for this event and should receive operational event messages."
        />

        <div v-if="report">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-semibold">Result report</h3>
            <UBadge color="success" variant="subtle">{{ report.sent }} sent</UBadge>
            <UBadge v-if="report.failed" color="error" variant="subtle">
              {{ report.failed }} failed
            </UBadge>
            <UBadge v-if="report.skipped" color="warning" variant="subtle">
              {{ report.skipped }} skipped
            </UBadge>
          </div>
          <ul class="mt-2 max-h-56 space-y-2 overflow-auto">
            <li
              v-for="entry in report.results"
              :key="entry.id"
              class="rounded-lg border border-gray-200 p-2 text-sm dark:border-gray-800"
            >
              <div class="flex items-center justify-between gap-2">
                <p class="font-medium">{{ entry.name }} · {{ entry.contact }}</p>
                <UBadge :color="resultColor(entry.status)" variant="subtle">
                  {{ entry.status }}
                </UBadge>
              </div>
              <p class="text-xs text-gray-500">{{ entry.detail }}</p>
            </li>
          </ul>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Close" @click="close" />
        <UButton
          label="Send messages"
          icon="i-lucide-send"
          :loading="sending"
          :disabled="
            !selectedTemplate || recipients.length === 0 || loadingTemplates || !confirmed
          "
          @click="send()"
        />
      </div>
    </template>
  </UModal>
</template>
