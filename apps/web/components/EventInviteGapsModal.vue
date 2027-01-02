<script setup lang="ts">
/**
 * Invite-the-gap modal: email or WhatsApp an approved template to scoped
 * members with no registration for this event.
 *
 * Same explicit-send contract as EventCommsModal (template registry, per
 * channel caps enforced server-side, confirm-first, per-recipient report),
 * but the audience comes from GET .../non-registrants instead of the
 * registration list. The server re-scopes every person id and skips anyone
 * who registered since the audience was loaded, so the preview can never
 * widen the caller's branch or double-invite.
 */
const props = defineProps<{
  open: boolean
  eventId: string
  eventTitle: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  sent: []
}>()

interface GapPerson {
  id: string
  name: string
  email: string | null
  phone: string | null
}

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
const templateKey = ref('')
const templates = ref<TemplateOption[]>([])
const loadingTemplates = ref(false)
const templateError = ref('')
const gaps = ref<GapPerson[]>([])
const gapTotal = ref(0)
const loadingGaps = ref(false)
const gapError = ref('')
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

const reachable = computed(() =>
  gaps.value.filter((row: GapPerson) =>
    channel.value === 'email' ? row.email : row.phone,
  ),
)

watch(
  () => props.open,
  (open: boolean) => {
    if (!open) return
    channel.value = 'email'
    confirmed.value = false
    formError.value = ''
    report.value = null
    void loadGaps()
    void loadTemplates()
  },
  { immediate: true },
)

watch(channel, () => {
  if (props.open) void loadTemplates()
})

async function loadGaps(): Promise<void> {
  loadingGaps.value = true
  gapError.value = ''
  try {
    const response = await api.get<{
      data: { total: number; people: GapPerson[] }
    }>(`/api/events/${props.eventId}/non-registrants`)
    gapTotal.value = response.data.total
    gaps.value = response.data.people ?? []
  } catch (cause) {
    gaps.value = []
    gapTotal.value = 0
    gapError.value =
      (cause as { message?: string }).message ?? 'Could not load the audience'
  } finally {
    loadingGaps.value = false
  }
}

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
  if (reachable.value.length === 0) {
    formError.value = 'No member in the gap has a contact for this channel.'
    return
  }
  if (!confirmed.value) {
    formError.value =
      'Confirm these members have no registration for this event and should receive the invitation.'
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
    }>(`/api/events/${props.eventId}/non-registrants/message`, {
      channel: channel.value,
      template_key: selectedTemplate.value.key,
      person_ids: reachable.value.map((row: GapPerson) => row.id),
    })
    report.value = response.data
    emit('sent')
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'The invitations could not be sent'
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
    title="Invite those not yet registered"
    :description="`Email or WhatsApp members missing from ${eventTitle}.`"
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
          v-if="gapError"
          color="warning"
          variant="subtle"
          title="Audience unavailable"
          :description="gapError"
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
          <UFormField label="Template">
            <USelect
              v-model="templateKey"
              :items="templateOptions"
              :disabled="availableTemplates.length === 0 || loadingTemplates"
              placeholder="No sendable templates"
              class="w-full"
            />
          </UFormField>
        </div>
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
            Tokens are filled for each member. Variables:
            {{ selectedTemplate.variables.join(', ') || 'none' }}.
          </p>
        </div>

        <div class="rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
          <p v-if="loadingGaps" role="status" aria-live="polite" class="text-gray-500">
            Loading the audience…
          </p>
          <template v-else>
            <p class="font-medium">
              {{ reachable.length }} reachable of {{ gapTotal }} not registered
            </p>
            <p class="mt-1 text-xs text-gray-500">
              {{
                reachable
                  .slice(0, 8)
                  .map((row: GapPerson) => row.name)
                  .join(', ') || 'Nobody in the gap has a contact for this channel.'
              }}{{ reachable.length > 8 ? ` +${reachable.length - 8} more` : '' }}
            </p>
          </template>
        </div>

        <UCheckbox
          v-model="confirmed"
          label="These members have no registration for this event and should receive the invitation."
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
          label="Send invitations"
          icon="i-lucide-send"
          :loading="sending"
          :disabled="
            !selectedTemplate ||
            reachable.length === 0 ||
            loadingTemplates ||
            loadingGaps ||
            !confirmed
          "
          @click="send()"
        />
      </div>
    </template>
  </UModal>
</template>
