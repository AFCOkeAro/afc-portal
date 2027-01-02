<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
/**
 * Message template management (AFC-1327).
 *
 * Area-admin surface for the local message_templates registry. It edits the
 * body, subject, variables, approval state and provider id, and renders a live
 * preview before saving. WhatsApp provider approval stays a Meta-side action;
 * this page records the local gate state and refuses "approved" without a
 * provider template id.
 */
const api = useApi()
const permissions = usePermissions()
const canManageTemplates = computed(() =>
  permissions.can(COLLECTIONS.communications, 'create'),
)

const DEFAULT_MJML = `<mjml>
  <mj-head><mj-title>Apostolic Faith Church email</mj-title></mj-head>
  <mj-body background-color="#F3F6FC" width="600px">
    <mj-section background-color="#1A63B4" padding="28px" border-radius="16px 16px 0 0">
      <mj-column>
        <mj-text color="#ffffff" font-size="12px" letter-spacing="2px" text-transform="uppercase">Apostolic Faith Church, Oke Aro</mj-text>
        <mj-text color="#ffffff" font-size="26px" font-weight="700">Email heading</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#ffffff" padding="28px" border="1px solid #E8F0FA" border-top="0">
      <mj-column>
        <mj-text font-size="16px">Hello {{name}},</mj-text>
        <mj-text font-size="16px" line-height="1.6">Your message goes here.</mj-text>
        <mj-button href="https://afcokearo.org" background-color="#1A63B4" border-radius="10px">Open the portal</mj-button>
      </mj-column>
    </mj-section>
    <mj-section background-color="#29186B" padding="18px 28px" border-radius="0 0 16px 16px">
      <mj-column><mj-text color="#ffffff" font-size="12px">YDD Lagos North · events@afcokearo.org</mj-text></mj-column>
    </mj-section>
  </mj-body>
</mjml>`

interface TemplateRow {
  id: string
  key: string
  channel: 'email' | 'whatsapp' | 'sms'
  category: string
  subject: string | null
  approval_status: string
  provider_template_id: string | null
  body: string
  mjml: string | null
  variables: string[] | null
  active: boolean
  updated_at: string | null
}

const rows = ref<TemplateRow[]>([])
const loading = ref(true)
const loadError = ref('')
const channelFilter = ref('all')

const channels = [
  { label: 'All channels', value: 'all' },
  { label: 'Email', value: 'email' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'SMS', value: 'sms' },
]
const categories = [
  'marketing',
  'operational',
  'event_invitation',
  'greeting',
  'memory_verse',
  'service_reminder',
  'fallback',
].map((value) => ({ label: value.replaceAll('_', ' '), value }))
const statuses = ['draft', 'submitted', 'pending_provider', 'approved', 'rejected'].map(
  (value) => ({ label: value.replaceAll('_', ' '), value }),
)

const filtered = computed(() =>
  channelFilter.value === 'all'
    ? rows.value
    : rows.value.filter((row: TemplateRow) => row.channel === channelFilter.value),
)

function statusColor(status: string): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'approved') return 'success'
  if (status === 'rejected') return 'error'
  if (status === 'pending_provider' || status === 'submitted') return 'warning'
  return 'neutral'
}

async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const response = await api.get<{ data: TemplateRow[] }>(
      '/api/admin/message-templates',
    )
    rows.value = response.data
  } catch (cause) {
    loadError.value =
      (cause as { message?: string }).message ?? 'Could not load templates'
  } finally {
    loading.value = false
  }
}

await useAsyncData('message-template-management', load)

const editorOpen = ref(false)
const editing = ref<TemplateRow | null>(null)
const saving = ref(false)
const saveError = ref('')
const form = reactive({
  key: '',
  channel: 'email' as 'email' | 'whatsapp' | 'sms',
  category: 'operational',
  subject: '',
  body: '',
  mjml: '',
  variablesText: '',
  approval_status: 'draft',
  provider_template_id: '',
  active: true,
})
const sample = reactive<Record<string, string>>({})

function resetForm(): void {
  form.key = ''
  form.channel = 'email'
  form.category = 'operational'
  form.subject = ''
  form.body = ''
  form.mjml = DEFAULT_MJML
  form.variablesText = ''
  form.approval_status = 'draft'
  form.provider_template_id = ''
  form.active = true
  for (const key of Object.keys(sample)) sample[key] = ''
}

function openNew(): void {
  editing.value = null
  saveError.value = ''
  resetForm()
  editorOpen.value = true
}

function openEdit(row: TemplateRow): void {
  editing.value = row
  saveError.value = ''
  form.key = row.key
  form.channel = row.channel
  form.category = row.category
  form.subject = row.subject ?? ''
  form.body = row.body
  // Rows created before the MJML column existed have `mjml = null`. Opening
  // one gave an empty editor, so "Compile preview" posted `mjml: ''` and the
  // route answered 400. Start email templates from the same default the "New"
  // flow uses; never invent MJML for WhatsApp/SMS.
  form.mjml = row.mjml ?? (row.channel === 'email' ? DEFAULT_MJML : '')
  form.variablesText = (row.variables ?? []).join(', ')
  form.approval_status = row.approval_status
  form.provider_template_id = row.provider_template_id ?? ''
  form.active = row.active
  editorOpen.value = true
}

const tokens = computed(() => [
  ...new Set(
    [...`${form.body}\n${form.mjml}`.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map(
      (m) => m[1]!,
    ),
  ),
])

const previewText = computed(() =>
  form.body.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match: string, token: string) => {
    const value = sample[token]
    return value && value.trim() !== '' ? value : `[${token}]`
  }),
)

const previewSubject = computed(() =>
  (form.subject || '(no subject)').replace(
    /\{\{\s*([^}]+?)\s*\}\}/g,
    (_match: string, token: string) => sample[token] || `[${token}]`,
  ),
)

const emailPreviewHtml = ref('')
const compilingPreview = ref(false)

async function compilePreview(): Promise<void> {
  saveError.value = ''
  if (form.mjml.trim() === '') {
    saveError.value = 'Add MJML source before compiling a preview.'
    return
  }
  compilingPreview.value = true
  try {
    const response = await api.post<{ html: string }>(
      '/api/admin/message-templates/preview',
      { mjml: form.mjml, sample },
    )
    emailPreviewHtml.value = response.html
  } catch (cause) {
    saveError.value =
      (cause as { message?: string }).message ?? 'Could not compile the MJML preview'
  } finally {
    compilingPreview.value = false
  }
}

async function save(): Promise<void> {
  saveError.value = ''
  saving.value = true
  try {
    const payload = {
      key: form.key,
      channel: form.channel,
      category: form.category,
      subject: form.subject || null,
      body: form.body,
      mjml: form.channel === 'email' ? form.mjml : null,
      variables: form.variablesText
        .split(',')
        .map((value: string) => value.trim())
        .filter(Boolean),
      approval_status: form.approval_status,
      provider_template_id: form.provider_template_id || null,
      active: form.active,
    }
    if (editing.value) {
      await api.patch(`/api/admin/message-templates/${editing.value.id}`, payload)
    } else {
      await api.post('/api/admin/message-templates', payload)
    }
    editorOpen.value = false
    await load()
  } catch (cause) {
    saveError.value =
      (cause as { message?: string }).message ?? 'Could not save the template'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <SectionHubTabs group="admin" active="/communications/templates" />
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold">Message templates</h1>
        <p class="mt-1 text-sm text-gray-500">
          Email, WhatsApp and SMS templates. WhatsApp approval and the provider template
          id are recorded here; approval itself happens in Meta.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <USelect v-model="channelFilter" :items="channels" class="w-44" />
        <UButton
          v-if="canManageTemplates"
          label="New template"
          icon="i-lucide-plus"
          @click="openNew()"
        />
        <UAlert
          v-else
          color="neutral"
          variant="subtle"
          description="Template editing is limited to the area team."
        />
      </div>
    </div>

    <UAlert
      v-if="loadError"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :description="loadError"
    />

    <div
      v-if="loading"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-12"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin" />
    </div>

    <div
      v-else-if="filtered.length === 0"
      class="rounded-lg border border-dashed p-10 text-center text-sm text-gray-500"
    >
      No templates for this channel.
    </div>

    <div v-else class="grid gap-3 lg:grid-cols-2">
      <UCard v-for="row in filtered" :key="row.id">
        <template #header>
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-mono text-xs text-gray-500">{{ row.key }}</span>
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ row.channel }}
                </UBadge>
                <UBadge
                  :color="statusColor(row.approval_status)"
                  variant="subtle"
                  size="xs"
                >
                  {{ row.approval_status.replaceAll('_', ' ') }}
                </UBadge>
                <UBadge v-if="!row.active" color="warning" variant="subtle" size="xs">
                  inactive
                </UBadge>
              </div>
              <p v-if="row.subject" class="mt-1 truncate text-sm font-medium">
                {{ row.subject }}
              </p>
            </div>
            <UButton
              v-if="canManageTemplates"
              label="Edit"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-pencil"
              @click="openEdit(row)"
            />
          </div>
        </template>
        <p
          class="line-clamp-3 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300"
        >
          {{ row.body }}
        </p>
        <template #footer>
          <div class="flex flex-wrap gap-3 text-xs text-gray-500">
            <span>{{ row.category }}</span>
            <span v-if="row.provider_template_id">
              provider: <span class="font-mono">{{ row.provider_template_id }}</span>
            </span>
            <span v-if="row.variables?.length">{{ row.variables.length }} variables</span>
          </div>
        </template>
      </UCard>
    </div>

    <UModal
      :dismissible="false"
      :open="editorOpen"
      class="sm:!max-w-6xl"
      :ui="{ content: 'sm:max-w-6xl', body: 'max-h-[78vh] overflow-y-auto' }"
      :title="editing ? `Edit ${editing.key}` : 'New message template'"
      :description="
        editing
          ? 'Key and channel are immutable; body and approval state are editable.'
          : 'Create a local template row. WhatsApp approval is a separate Meta step.'
      "
      @update:open="editorOpen = $event"
    >
      <template #body>
        <div class="grid gap-5 lg:grid-cols-2">
          <div class="grid gap-3">
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Key" required>
                <UInput
                  v-model="form.key"
                  :disabled="editing !== null"
                  placeholder="ticket_confirmation_wa"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Channel" required>
                <USelect
                  v-model="form.channel"
                  :disabled="editing !== null"
                  :items="[
                    { label: 'Email', value: 'email' },
                    { label: 'WhatsApp', value: 'whatsapp' },
                    { label: 'SMS', value: 'sms' },
                  ]"
                  class="w-full"
                />
              </UFormField>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Category">
                <USelect v-model="form.category" :items="categories" class="w-full" />
              </UFormField>
              <UFormField label="Approval status">
                <USelect
                  v-model="form.approval_status"
                  :items="statuses"
                  class="w-full"
                />
              </UFormField>
            </div>

            <UFormField v-if="form.channel === 'email'" label="Email subject">
              <UInput
                v-model="form.subject"
                placeholder="Your Apostolic Faith Church ticket is ready"
                class="w-full"
              />
            </UFormField>

            <UFormField label="Body / plain-text fallback" required>
              <UTextarea v-model="form.body" :rows="6" class="w-full" />
            </UFormField>

            <UFormField
              v-if="form.channel === 'email'"
              label="Email design (MJML)"
              hint="MJML is compiled to responsive email HTML on save and preview."
            >
              <UTextarea
                v-model="form.mjml"
                :rows="14"
                class="w-full font-mono text-xs"
              />
            </UFormField>

            <UFormField
              label="Variables"
              hint="Comma-separated token names used in the body, e.g. name, event, 1"
            >
              <UInput v-model="form.variablesText" class="w-full" />
            </UFormField>

            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Provider template id">
                <UInput
                  v-model="form.provider_template_id"
                  placeholder="afc_event_ticket_qr_v3"
                  class="w-full"
                />
              </UFormField>
              <div class="flex items-end pb-2">
                <UCheckbox v-model="form.active" label="Active in the picker" />
              </div>
            </div>

            <UAlert
              v-if="saveError"
              color="error"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              :description="saveError"
            />
          </div>

          <div class="space-y-3 rounded-lg border bg-gray-50 p-4 dark:bg-gray-900">
            <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Preview
            </p>
            <div v-if="tokens.length > 0" class="grid gap-2">
              <UFormField v-for="token in tokens" :key="token" :label="`{{${token}}}`">
                <UInput v-model="sample[token]" size="sm" class="w-full" />
              </UFormField>
            </div>

            <div
              v-if="form.channel === 'whatsapp'"
              class="max-w-sm rounded-2xl rounded-tl-sm bg-[#dcf8c6] p-3 text-sm text-gray-900 shadow-sm"
            >
              <p
                class="mb-2 text-[11px] font-semibold uppercase tracking-wide text-green-900/70"
              >
                WhatsApp
              </p>
              <p class="whitespace-pre-wrap">
                {{ previewText || 'Your message preview appears here.' }}
              </p>
            </div>

            <div v-else-if="form.channel === 'email'" class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <p class="text-[11px] uppercase tracking-wide text-gray-500">Email</p>
                <UButton
                  label="Compile preview"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-refresh-cw"
                  :loading="compilingPreview"
                  @click="compilePreview()"
                />
              </div>
              <div
                class="overflow-hidden rounded-lg border bg-white text-sm text-gray-900 shadow-sm"
              >
                <div class="border-b bg-gray-100 px-3 py-2">
                  <p class="text-[11px] uppercase tracking-wide text-gray-500">Subject</p>
                  <p class="font-medium">{{ previewSubject }}</p>
                </div>
                <iframe
                  v-if="emailPreviewHtml"
                  :srcdoc="emailPreviewHtml"
                  title="Email preview"
                  sandbox=""
                  class="h-[34rem] w-full border-0 bg-white"
                />
                <p v-else class="whitespace-pre-wrap p-3">
                  {{ previewText || 'Compile the MJML to see the email preview.' }}
                </p>
              </div>
            </div>

            <div v-else class="rounded-lg border bg-white p-3 text-sm text-gray-900">
              <p class="mb-2 text-[11px] uppercase tracking-wide text-gray-500">SMS</p>
              <p class="whitespace-pre-wrap">
                {{ previewText || 'Your SMS preview appears here.' }}
              </p>
            </div>
          </div>
        </div>
      </template>

      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            label="Cancel"
            color="neutral"
            variant="ghost"
            @click="editorOpen = false"
          />
          <UButton
            label="Save template"
            icon="i-lucide-check"
            :loading="saving"
            @click="save()"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
