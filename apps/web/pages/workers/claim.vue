<script setup lang="ts">
/**
 * Public worker profile claim (board directive 2026-12-05).
 *
 * No login. A worker proves who they are with surname + date of birth, and
 * a role-holder approves manually — no OTP channel is universal (no SMS,
 * not every worker has email, not every phone is on WhatsApp). The headshot
 * is part of the claim and may ride along here or be added later; a plain
 * background is advised so it can be stripped to the portrait alone.
 */
definePageMeta({ layout: 'public' })

const api = useApi()

interface PublicBranch {
  id: string
  name: string
  code: string
}

const branches = ref<PublicBranch[]>([])
const branchesPending = ref(true)
const branchesError = ref('')
const error = ref('')
const notice = ref('')
const matchSummary = ref('')
const submitting = ref(false)
const submittedId = ref<string | null>(null)

const form = reactive({
  surname: '',
  date_of_birth: '',
  phone: '',
  email: '',
  branch: '',
  website: '',
})
const headshot = ref<File | null>(null)
const headshotError = ref('')
const idempotencyKey = ref('')

onMounted(async () => {
  idempotencyKey.value =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : String(Date.now())
  try {
    const response = await api.get<{ data: PublicBranch[] }>('/api/public/branches')
    branches.value = response.data ?? []
  } catch {
    branchesError.value = 'Could not load the branch list — reload and try again.'
  } finally {
    branchesPending.value = false
  }
})

function onHeadshot(event: Event): void {
  headshotError.value = ''
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0] ?? null
  if (!file) {
    headshot.value = null
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    headshotError.value = 'That photo is larger than 5 MB.'
    headshot.value = null
    return
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    headshotError.value = 'Photos must be JPEG, PNG or WebP.'
    headshot.value = null
    return
  }
  headshot.value = file
}

async function submit(): Promise<void> {
  error.value = ''
  notice.value = ''
  if (!form.surname.trim() || !form.date_of_birth || !form.branch) {
    error.value = 'Surname, date of birth and branch are required.'
    return
  }
  submitting.value = true
  try {
    const body = new FormData()
    body.append('surname', form.surname.trim())
    body.append('date_of_birth', form.date_of_birth)
    if (form.phone.trim()) body.append('phone', form.phone.trim())
    if (form.email.trim()) body.append('email', form.email.trim())
    body.append('branch', form.branch)
    body.append('idempotency_key', idempotencyKey.value)
    if (form.website.trim()) body.append('website', form.website)
    if (headshot.value) body.append('headshot', headshot.value)
    const response = await api.post<{
      data: {
        id: string | null
        status: string
        matched: boolean
        source?: string
        duplicate?: boolean
        already_linked?: boolean
        sheet_match?: {
          display_name: string
          branch: string
          roles: string[]
          occupation: string
        } | null
      }
    }>('/api/workers/claim', body)
    submittedId.value = response.data.id
    matchSummary.value = ''
    const sheetHit = response.data.sheet_match
    if (response.data.already_linked) {
      notice.value =
        'This record already has a login. Sign in at /member/login — or use Forgot password if you never set one. No new claim was filed.'
      submittedId.value = 'linked'
    } else if (response.data.duplicate && response.data.status === 'approved') {
      notice.value =
        'This record was already confirmed. Sign in at /member/login to see your full data and complete anything missing.'
      submittedId.value = response.data.id
    } else if (response.data.duplicate) {
      notice.value =
        'A claim is already waiting for this record. A church officer will confirm it shortly.'
    } else {
      notice.value = response.data.matched
        ? 'We found your record. A church officer will confirm it shortly.'
        : 'Claim received. A church officer will match it to your record shortly.'
      if (sheetHit) {
        const parts = [sheetHit.display_name, sheetHit.branch].filter(Boolean)
        if (sheetHit.roles.length > 0) parts.push(`Service: ${sheetHit.roles.join(', ')}`)
        if (sheetHit.occupation) parts.push(sheetHit.occupation)
        matchSummary.value = parts.join(' · ')
      }
    }
  } catch (cause) {
    const message =
      (cause as { data?: { message?: string } })?.data?.message ??
      (cause as Error)?.message ??
      'Could not submit the claim.'
    error.value = message
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-xl px-4 py-10">
    <h1 class="text-2xl font-bold">Worker profile claim</h1>
    <p class="mt-2 text-sm text-gray-600">
      Tell us who you are with your <strong>surname</strong> and
      <strong>date of birth</strong>. A church officer will confirm your record in person
      — there is no code to wait for. If you have an email address you will receive a
      sign-in link after approval; without one, your record is still confirmed.
    </p>

    <UAlert v-if="notice" color="success" variant="subtle" :title="notice" class="mt-4" />
    <p v-if="matchSummary" class="mt-2 text-sm text-gray-600">{{ matchSummary }}</p>
    <UAlert v-if="error" color="error" variant="subtle" :title="error" class="mt-4" />

    <form v-if="!submittedId" class="mt-6 space-y-4" @submit.prevent="submit">
      <div>
        <label class="mb-1 block text-sm font-medium" for="wc-surname">Surname</label>
        <UInput id="wc-surname" v-model="form.surname" autocomplete="family-name" />
      </div>
      <div>
        <label class="mb-1 block text-sm font-medium" for="wc-dob">Date of birth</label>
        <UInput id="wc-dob" v-model="form.date_of_birth" type="date" />
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="mb-1 block text-sm font-medium" for="wc-phone"
            >Phone (optional)</label
          >
          <UInput
            id="wc-phone"
            v-model="form.phone"
            autocomplete="tel"
            placeholder="+234…"
          />
        </div>
        <div>
          <label class="mb-1 block text-sm font-medium" for="wc-email"
            >Email (optional)</label
          >
          <UInput id="wc-email" v-model="form.email" type="email" autocomplete="email" />
        </div>
      </div>
      <div>
        <label class="mb-1 block text-sm font-medium" for="wc-branch">Branch</label>
        <USelect
          id="wc-branch"
          v-model="form.branch"
          :items="branches.map((b: PublicBranch) => ({ label: b.name, value: b.id }))"
          :loading="branchesPending"
          placeholder="Choose your branch"
        />
        <p v-if="branchesError" class="mt-1 text-sm text-red-600">{{ branchesError }}</p>
      </div>
      <div>
        <label class="mb-1 block text-sm font-medium" for="wc-headshot">
          Headshot (optional — can be added later)
        </label>
        <input
          id="wc-headshot"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          class="block text-sm"
          @change="onHeadshot"
        />
        <p class="mt-1 text-sm text-gray-500">
          Stand against a <strong>plain background</strong> so it can be stripped out and
          just your portrait kept. JPEG, PNG or WebP, under 5 MB.
        </p>
        <p v-if="headshotError" class="mt-1 text-sm text-red-600">{{ headshotError }}</p>
      </div>
      <input
        v-model="form.website"
        type="text"
        tabindex="-1"
        autocomplete="off"
        class="hidden"
        aria-hidden="true"
      />
      <UButton type="submit" :loading="submitting" label="Submit claim" />
    </form>
  </div>
</template>
