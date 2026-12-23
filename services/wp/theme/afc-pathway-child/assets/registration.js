/**
 * AFC PATHWAY registration — two-step membership-first form (AFC-1300).
 *
 * Step 1 collects the membership fields; step 2 confirms the event and the
 * optional health/emergency details. The server handler in functions.php does
 * the same validation again before it posts to the portal, so this script is
 * for a fast, accessible browser path rather than the only gate.
 */
;(function () {
  var form = document.getElementById('afc-registration-form')
  if (!form) return

  var step1 = form.querySelector('[data-afc-step="1"]')
  var step2 = form.querySelector('[data-afc-step="2"]')
  var guardianSection = document.getElementById('afc-guardian-section')
  var dob = document.getElementById('afc-dob')
  var ageGroupEl = document.getElementById('afc-age-group')
  var alertEl = document.getElementById('afc-form-alert')
  var alertText = document.getElementById('afc-form-alert-text')
  var statusEl = document.getElementById('afc-form-status')
  var summary = document.getElementById('afc-summary')
  var progressBar = document.getElementById('afc-progress-bar')
  var progressLabel = document.getElementById('afc-progress-label')
  var progressPct = document.getElementById('afc-progress-pct')
  var confirmEmail = document.getElementById('afc-confirm-email')
  var originRadios = form.querySelectorAll('input[name="member_origin"]')
  var memberBranchWrap = document.getElementById('afc-member-branch-wrap')
  var otherAreaWrap = document.getElementById('afc-other-area-wrap')
  var visitorHelp = document.getElementById('afc-visitor-help')
  var branchSelect = document.getElementById('afc-branch')
  var otherAreaInput = document.getElementById('afc-other-area')
  var otherBranchInput = document.getElementById('afc-other-branch')
  var educationSelect = document.getElementById('afc-education')
  var primaryWrap = document.getElementById('afc-primary-wrap')
  var secondaryWrap = document.getElementById('afc-secondary-wrap')
  var postSecondaryWrap = document.getElementById('afc-post-secondary-wrap')
  var undergraduateWrap = document.getElementById('afc-undergraduate-wrap')
  var postTertiaryWrap = document.getElementById('afc-post-tertiary-wrap')
  var addressSearch = document.getElementById('afc-address-search')
  var addressHelp = document.getElementById('afc-address-help')
  var addressResults = document.getElementById('afc-address-results')
  var googleAddressWrap = document.getElementById('afc-google-address')
  var addressTimer = null
  var addressSeq = 0
  var turnstileEl = document.getElementById('afc-turnstile')
  var sitekey = turnstileEl ? turnstileEl.getAttribute('data-sitekey') : ''
  var turnstileToken = ''
  var turnstileMintedAt = 0
  var pendingTurnstilePromise = null
  var turnstileErrored = false
  var turnstileErrorRetries = 0
  var turnstileWidget = null
  var turnstileHelp = document.getElementById('afc-turnstile-help')
  var turnstileRetry = document.getElementById('afc-turnstile-retry')
  var turnstileAttempts = 0
  var pendingTurnstileResolve = null
  var submitting = false
  // Turnstile inside WhatsApp/Facebook/Instagram webviews often cannot load.
  // We do not block: we tell the visitor how to open the page in a normal
  // browser and keep the form usable if the challenge does run.
  var inAppBrowser =
    /FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|Twitter|MicroMessenger|; wv\)/i.test(
      navigator.userAgent || '',
    )

  function showAlert(message) {
    if (!alertEl) return
    if (!message) {
      alertEl.hidden = true
      if (alertText)
        alertText.textContent = 'Some required details are missing or do not match.'
      return
    }
    alertEl.hidden = false
    if (alertText) alertText.textContent = message
  }

  function showStatus(message, kind) {
    if (!statusEl) return
    if (!message) {
      statusEl.hidden = true
      statusEl.textContent = ''
      return
    }
    statusEl.hidden = false
    statusEl.textContent = message
    statusEl.classList.toggle('afc-alert--danger', kind === 'error')
    statusEl.classList.toggle('afc-alert--warn', kind !== 'error')
  }

  function ageFromDob(value) {
    if (!value) return null
    var born = new Date(value + 'T00:00:00Z')
    if (isNaN(born.getTime())) return null
    var now = new Date()
    var age = now.getUTCFullYear() - born.getUTCFullYear()
    var month = now.getUTCMonth() - born.getUTCMonth()
    if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) {
      age -= 1
    }
    if (age < 0 || age > 120) return null
    return age
  }

  function ageGroup(age) {
    if (age === null) return ''
    if (age < 13) return 'Child'
    if (age < 18) return 'Teen'
    return 'Youth'
  }

  function syncGuardian() {
    if (!guardianSection) return
    var age = ageFromDob(dob ? dob.value : '')
    var minor = age !== null && age < 18
    guardianSection.hidden = !minor
    guardianSection.querySelectorAll('input').forEach(function (input) {
      input.disabled = !minor
      if (
        input.name === 'guardian_name' ||
        input.name === 'guardian_phone' ||
        input.name === 'guardian_consent'
      ) {
        input.required = minor
      }
    })
    if (ageGroupEl) {
      ageGroupEl.textContent = minor
        ? ageGroup(age) + ' — guardian consent required.'
        : age !== null
          ? ageGroup(age) + ' — adult; guardian consent not required.'
          : 'Calculated from the date of birth.'
    }
  }

  function selectedOrigin() {
    var value = 'member'
    originRadios.forEach(function (radio) {
      if (radio.checked) value = radio.value
    })
    return value
  }

  function setRequired(container, required) {
    if (!container) return
    container.querySelectorAll('input, select, textarea').forEach(function (field) {
      field.disabled = !required
      if (field.dataset.alwaysRequired === '1') return
      field.required = required
    })
  }

  function syncOrigin() {
    var origin = selectedOrigin()
    var isMember = origin === 'member'
    var isOtherArea = origin === 'other_area'
    if (memberBranchWrap) memberBranchWrap.hidden = !isMember
    if (otherAreaWrap) otherAreaWrap.hidden = !isOtherArea
    if (visitorHelp) visitorHelp.hidden = origin !== 'visitor'
    setRequired(memberBranchWrap, isMember)
    setRequired(otherAreaWrap, isOtherArea)
    if (branchSelect) branchSelect.disabled = !isMember
    if (otherAreaInput) otherAreaInput.required = isOtherArea
    if (otherBranchInput) otherBranchInput.required = isOtherArea
  }

  function syncEducation() {
    var level = educationSelect ? educationSelect.value : ''
    if (primaryWrap) primaryWrap.hidden = level !== 'primary'
    if (secondaryWrap) secondaryWrap.hidden = level !== 'secondary'
    if (postSecondaryWrap) postSecondaryWrap.hidden = level !== 'post_secondary'
    if (undergraduateWrap) undergraduateWrap.hidden = level !== 'undergraduate'
    if (postTertiaryWrap) postTertiaryWrap.hidden = level !== 'post_tertiary'
    setRequired(primaryWrap, level === 'primary')
    setRequired(secondaryWrap, level === 'secondary')
    setRequired(postSecondaryWrap, level === 'post_secondary')
    setRequired(undergraduateWrap, level === 'undergraduate')
    setRequired(postTertiaryWrap, level === 'post_tertiary')
  }

  originRadios.forEach(function (radio) {
    radio.addEventListener('change', syncOrigin)
  })
  if (educationSelect) educationSelect.addEventListener('change', syncEducation)
  syncOrigin()
  syncEducation()

  function validateStep1() {
    var ok = true
    step1.querySelectorAll('input, select, textarea').forEach(function (input) {
      if (input.disabled) return
      if (!input.checkValidity()) {
        input.reportValidity()
        ok = false
      }
    })
    var password = form.querySelector('[name="password"]')
    var confirm = form.querySelector('[name="password_confirm"]')
    if (password && confirm && password.value !== confirm.value) {
      showAlert('The two password fields do not match.')
      confirm.focus()
      return false
    }
    if (!ok) {
      showAlert('Check the highlighted fields and continue again.')
      return false
    }
    showAlert('')
    return true
  }

  function buildSummary() {
    if (!summary) return
    var age = ageFromDob(dob ? dob.value : '')
    var first = form.querySelector('[name="first_name"]')
    var last = form.querySelector('[name="last_name"]')
    var email = form.querySelector('[name="email"]')
    var phone = form.querySelector('[name="phone"]')
    var branch = form.querySelector('[name="branch_code"]')
    var origin = selectedOrigin()
    var branchLabel = ''
    if (origin === 'other_area') {
      branchLabel =
        (otherAreaInput ? otherAreaInput.value : '') +
        (otherBranchInput ? ' · ' + otherBranchInput.value : '')
    } else if (origin === 'visitor') {
      branchLabel = 'Visitor'
    } else {
      branchLabel =
        branch && branch.selectedOptions[0] ? branch.selectedOptions[0].textContent : ''
    }
    var emailValue = email ? email.value.trim() : ''
    var rows = [
      ['Name', ((first ? first.value : '') + ' ' + (last ? last.value : '')).trim()],
      ['Email', emailValue || 'Not provided — ticket shown on confirmation'],
      ['Phone', phone ? phone.value : ''],
      ['Membership', branchLabel],
      ['Age group', ageGroup(age)],
    ]
    summary.innerHTML = ''
    rows.forEach(function (row) {
      var li = document.createElement('li')
      li.textContent = row[0] + ': ' + row[1]
      summary.appendChild(li)
    })
    if (confirmEmail) {
      confirmEmail.textContent = emailValue || 'your confirmation page'
    }
  }

  if (dob) {
    dob.addEventListener('change', syncGuardian)
    dob.addEventListener('input', syncGuardian)
    syncGuardian()
  }

  var next = document.getElementById('afc-step1-next')
  if (next) {
    next.addEventListener('click', function () {
      if (!validateStep1()) return
      buildSummary()
      step1.hidden = true
      step2.hidden = false
      if (progressBar) progressBar.style.width = '100%'
      if (progressLabel) progressLabel.textContent = 'Step 3 of 3 — confirm & register'
      if (progressPct) progressPct.textContent = 'Step 3 of 3'
      renderTurnstile()
      presolveTurnstile()
      step2.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  var back = document.getElementById('afc-step2-back')
  if (back) {
    back.addEventListener('click', function () {
      step2.hidden = true
      step1.hidden = false
      resetTurnstile()
      if (progressBar) progressBar.style.width = '60%'
      if (progressLabel) progressLabel.textContent = 'Step 2 of 3 — membership'
      if (progressPct) progressPct.textContent = 'Step 2 of 3'
      step1.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  /**
   * Friendly field names for the portal's 400 response. The server returns a
   * comma-separated field list in `ref`; the form stays on the page with the
   * user's values and names what needs attention.
   */
  var INVALID_FIELD_LABELS = {
    first_name: 'your name',
    last_name: 'your name',
    other_names: 'your other names',
    gender: 'gender',
    email: 'email address',
    phone: 'phone number',
    date_of_birth: 'date of birth',
    marital_status: 'marital status',
    member_origin: 'how you are joining',
    branch_code: 'branch',
    other_area: 'area',
    other_branch: 'branch',
    education_level: 'education level',
    primary_level: 'primary class',
    secondary_level: 'secondary class',
    secondary_department: 'secondary department',
    post_secondary_status: 'post-secondary status',
    post_secondary_level: 'ND/HND class',
    undergraduate_level: 'level',
    admission_year: 'admission year',
    course_of_study: 'course of study',
    institution: 'institution',
    graduation_year: 'graduation year',
    post_tertiary_status: 'post-tertiary status',
    employment_status: 'employment category',
    occupation: 'profession',
    password: 'password',
    consent_data: 'consent',
    guardian_name: 'guardian name',
    guardian_phone: 'guardian phone',
    guardian_email: 'guardian email address',
    guardian_consent: 'guardian consent',
    registrant_first_name: 'your name',
    registrant_last_name: 'your name',
    age_group: 'age group',
    event: 'event',
    branch: 'branch',
    consent_whatsapp: 'WhatsApp consent',
    medical_notes: 'medical notes',
    allergies: 'allergies',
    emergency_contact_name: 'emergency contact name',
    emergency_contact_phone: 'emergency contact phone',
    alternate_phone: 'alternate phone',
    password_confirm: 'password confirmation',
    address_house_number: 'house number',
    address_street: 'street',
    address_lga: 'LGA',
    address_city: 'city or town',
    address_state: 'state',
    address_country: 'country',
  }

  function invalidFieldLabels(ref) {
    var labels = []
    String(ref || '')
      .split(',')
      .map(function (field) {
        return field.trim()
      })
      .filter(Boolean)
      .forEach(function (field) {
        var label = INVALID_FIELD_LABELS[field]
        if (label && labels.indexOf(label) === -1) labels.push(label)
      })
    return labels
  }

  // Portal field names that arrive under a different input name.
  var PORTAL_FIELD_INPUTS = {
    registrant_first_name: 'first_name',
    registrant_last_name: 'last_name',
    branch: 'branch_code',
    // age_group is derived from the date of birth server-side: point at it.
    age_group: 'date_of_birth',
  }

  function clearInvalidMarks() {
    form.querySelectorAll('.afc-field--error').forEach(function (field) {
      field.classList.remove('afc-field--error')
      field.removeAttribute('aria-invalid')
    })
  }

  function highlightInvalidFields(ref) {
    clearInvalidMarks()
    var first = null
    String(ref || '')
      .split(',')
      .map(function (field) {
        return field.trim()
      })
      .filter(function (field) {
        return /^[a-z_]+$/.test(field)
      })
      .forEach(function (field) {
        var name = PORTAL_FIELD_INPUTS[field] || field
        // The event is locked on this form: name it, never highlight it.
        if (name === 'event') return
        var input = form.querySelector('[name="' + name + '"]')
        if (!input || input.disabled) return
        input.setAttribute('aria-invalid', 'true')
        input.classList.add('afc-field--error')
        if (!first) first = input
      })
    if (first) {
      first.scrollIntoView({ behavior: 'smooth', block: 'center' })
      try {
        first.focus({ preventScroll: true })
      } catch (_focusError) {
        // Older webviews ignore the options argument; the scroll above lands.
      }
    }
  }

  function showSubmissionFailure(status, ref) {
    var message = ''
    if (status === 'invalid') {
      highlightInvalidFields(ref)
      var labels = invalidFieldLabels(ref)
      message = labels.length
        ? 'Please check: ' + labels.join(', ') + '.'
        : 'Please check the highlighted fields and try again.'
    } else if (status === 'verification-failed') {
      message = 'Verification did not pass. Please complete the check again.'
    } else if (status === 'membership-exists') {
      message =
        'You may already be a member. Contact the church office so we can link your existing record.'
    } else if (status === 'closed') {
      message = 'Registration is closed. Please contact the church office.'
    } else if (status === 'event-error') {
      message =
        'Your membership was saved, but the event place was not confirmed. Sign in at office.afcokearo.org/member/login to finish.'
    } else if (status === 'waitlisted') {
      message = 'The event is full. You are on the waitlist.'
    } else {
      message = 'Something went wrong. Please try again.'
    }
    showStatus(message, status === 'waitlisted' ? 'warn' : 'error')
  }

  function showTurnstileHelp(visible) {
    if (turnstileHelp) turnstileHelp.hidden = !visible
  }

  function resetTurnstile() {
    turnstileToken = ''
    turnstileMintedAt = 0
    var field = form.querySelector('input[name="cf-turnstile-response"]')
    if (field) field.value = ''
    if (turnstileWidget !== null && window.turnstile && window.turnstile.reset) {
      window.turnstile.reset(turnstileWidget)
    }
  }

  function retryTurnstile() {
    turnstileAttempts = 0
    turnstileToken = ''
    turnstileWidget = null
    if (turnstileEl) turnstileEl.innerHTML = ''
    showTurnstileHelp(false)
    showStatus('Loading the verification check…', 'info')
    renderTurnstile()
  }

  // Tokens are short-lived: a token minted while the visitor reviews the
  // summary is usually still fresh at submit, so this resolves instantly.
  // Older than two minutes, and we solve again instead of gambling a stale
  // token on the one submit attempt.
  var TURNSTILE_FRESH_MS = 120000

  function turnstileIsFresh() {
    return !!turnstileToken && Date.now() - turnstileMintedAt < TURNSTILE_FRESH_MS
  }

  // Solve the challenge while the visitor reviews the summary, not at the
  // submit press: a failure surfaces here — with the retry control — instead
  // of as a submit error after the wait. Bounded polling: if the Cloudflare
  // script never loads, submit tries again on its own.
  function presolveTurnstile(attempts) {
    if (turnstileToken || !turnstileEl || !sitekey) return
    if (!turnstileWidget) {
      // Slow networks: keep waiting while the confirm step is on screen
      // (the previous 10s cap gave up before api.js arrived, leaving the
      // submit to fail). Slows to 1s polls after the first 20s.
      if (step2 && step2.hidden) return
      var nextAttempts = (attempts || 0) + 1
      setTimeout(
        function () {
          presolveTurnstile(nextAttempts)
        },
        nextAttempts > 40 ? 1000 : 500,
      )
      return
    }
    void ensureTurnstileToken()
  }

  function ensureTurnstileToken() {
    if (!sitekey) return Promise.resolve('')
    if (turnstileIsFresh()) return Promise.resolve(turnstileToken)
    // One in-flight execute at a time: a second execute() while the first
    // challenge is still solving can hand back the first (older) token,
    // which then dies at siteverify as timeout-or-duplicate.
    if (pendingTurnstilePromise) return pendingTurnstilePromise
    turnstileToken = ''
    turnstileMintedAt = 0
    if (!turnstileWidget || !window.turnstile || !window.turnstile.execute) {
      return Promise.resolve('')
    }
    if (turnstileErrored || (turnstileToken && !turnstileIsFresh())) {
      // Errored widget, or a stale token still sitting in it: reset
      // before executing, otherwise execute() hands back the same
      // ageing token and siteverify rejects it as expired.
      turnstileErrored = false
      try {
        window.turnstile.reset(turnstileWidget)
      } catch (_error) {}
    }
    // The token should already exist (pre-solved when the confirm step
    // opened); reaching execute here means it went stale or never minted,
    // so solve now and let submit wait for the callback (30s cap).
    pendingTurnstilePromise = new Promise(function (resolve) {
      var settled = false
      var timer = setTimeout(function () {
        if (settled) return
        settled = true
        pendingTurnstileResolve = null
        resolve('')
      }, 30000)
      pendingTurnstileResolve = function (token) {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(token || '')
      }
      try {
        window.turnstile.execute(turnstileWidget)
      } catch (_error) {
        settled = true
        clearTimeout(timer)
        pendingTurnstileResolve = null
        resolve('')
      }
    }).then(function (value) {
      pendingTurnstilePromise = null
      return value
    })
    return pendingTurnstilePromise
  }

  // Draft restore after a verification-failed redirect: values were
  // stashed server-side (passwords never round-trip), so land straight
  // back on step 3 with a fresh pre-solve instead of an empty form.
  var afcDraft = (window.afcRegistration && window.afcRegistration.draft) || null
  if (afcDraft && typeof afcDraft === 'object') {
    form.querySelectorAll('input, select, textarea').forEach(function (el) {
      var name = el.getAttribute('name')
      if (!name || !(name in afcDraft)) return
      var value = afcDraft[name]
      if (el.type === 'checkbox' || el.type === 'radio') {
        el.checked = value === '1' || value === 'on' || value === true
      } else {
        el.value = value
      }
    })
    var draftParams = new URLSearchParams(window.location.search)
    var draftStatus = draftParams.get('status')
    if (draftStatus === 'verification-failed' || draftStatus === 'invalid') {
      buildSummary()
      if (step1) step1.hidden = true
      if (step2) step2.hidden = false
      renderTurnstile()
      presolveTurnstile()
      if (draftStatus === 'verification-failed') {
        showStatus(
          'Verification did not pass. Please complete the check again — your details are saved below.',
          'error',
        )
      } else {
        showSubmissionFailure('invalid', draftParams.get('ref') || '')
      }
    }
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault()
    if (submitting) return
    var guidelinesBox = document.getElementById('afc-guidelines')
    var guidelinesAccept = document.getElementById('afc-guidelines-accept')
    if (
      guidelinesBox &&
      !guidelinesBox.hidden &&
      guidelinesAccept &&
      !guidelinesAccept.checked
    ) {
      showStatus(
        'Tick “I have read and accept the event guidelines” before submitting.',
        'error',
      )
      guidelinesBox.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    submitting = true
    clearInvalidMarks()
    var submitButton = form.querySelector('[type="submit"]')
    if (submitButton) submitButton.disabled = true
    showStatus('Checking the verification…', 'info')
    try {
      var value = await ensureTurnstileToken()
      if (sitekey && !value) {
        showTurnstileHelp(true)
        if (turnstileEl)
          turnstileEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
        showStatus(
          'The verification check did not finish. Tap “Retry verification”, or open this page in Chrome or Safari.',
          'error',
        )
        return
      }
      showStatus('Submitting your membership and event registration…', 'info')
      // NOTE: form.action is shadowed by the hidden input named "action"
      // (it yields "[object HTMLInputElement]" and every submit 404s), so
      // the attribute — the real admin-post.php URL — is read directly.
      var postUrl = form.getAttribute('action') || ''
      var response = await postWithRetry(postUrl)
      var finalUrl = response.url || ''
      var status = ''
      var ref = ''
      try {
        var parsed = new URL(finalUrl, window.location.origin)
        status = parsed.searchParams.get('status') || ''
        ref = parsed.searchParams.get('ref') || ''
      } catch (_error) {
        status = ''
      }
      if (status === 'success' || status === 'waitlisted') {
        window.location.assign(finalUrl)
        return
      }
      showSubmissionFailure(status, ref)
      resetTurnstile()
    } catch (_error) {
      showStatus(
        'We could not reach the church office. Check your connection and try again.',
        'error',
      )
    } finally {
      submitting = false
      if (submitButton) submitButton.disabled = false
    }
  })

  window.afcTurnstileCallback = function (value) {
    // execute() on an already-solved widget re-fires this callback with
    // the SAME token: only a changed token resets the freshness clock,
    // or a minutes-old token looks fresh here and dies at siteverify as
    // timeout-or-duplicate (Dec 13 burst: 7 rejections in 100s).
    if (value && value !== turnstileToken) {
      turnstileMintedAt = Date.now()
    }
    turnstileToken = value
    turnstileErrored = false
    turnstileErrorRetries = 0
    showTurnstileHelp(false)
    showStatus('', '')
    if (pendingTurnstileResolve) {
      var resolve = pendingTurnstileResolve
      pendingTurnstileResolve = null
      resolve(value)
    }
  }
  window.afcTurnstileError = function () {
    turnstileToken = ''
    turnstileMintedAt = 0
    turnstileErrored = true
    // Transient network blips recover on their own: reset + re-execute up
    // to twice before showing the retry help (and before resolving any
    // pending submit wait with empty).
    if (turnstileErrorRetries < 2 && turnstileWidget && window.turnstile) {
      turnstileErrorRetries += 1
      setTimeout(function () {
        try {
          window.turnstile.reset(turnstileWidget)
          turnstileErrored = false
          window.turnstile.execute(turnstileWidget)
        } catch (_error) {}
      }, 1200)
      return
    }
    showTurnstileHelp(true)
    if (pendingTurnstileResolve) {
      var resolve = pendingTurnstileResolve
      pendingTurnstileResolve = null
      resolve('')
    }
    showStatus(
      'Verification could not load. Tap “Retry verification”, or open this page in Chrome or Safari.',
      'error',
    )
  }

  // POST with one automatic retry on transport failure only (a dropped or
  // stalled connection on a slow network): HTTP answers — even errors — are
  // meaningful and are never retried. A fresh FormData and a fresh one-time
  // Turnstile token are minted per attempt, and the server replays the
  // existing ticket for a duplicate contact+event instead of double
  // booking, so the retry is idempotent.
  function postWithRetry(url) {
    var attempts = 0
    function attempt() {
      attempts += 1
      var controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null
      var timer = null
      if (controller) {
        timer = setTimeout(function () {
          controller.abort()
        }, 60000)
      }
      var payload = new FormData(form)
      if (sitekey && turnstileToken) {
        payload.set('cf-turnstile-response', turnstileToken)
      }
      return fetch(url, {
        method: 'POST',
        body: payload,
        credentials: 'same-origin',
        redirect: 'follow',
        headers: { Accept: 'text/html' },
        signal: controller ? controller.signal : undefined,
      }).then(
        function (response) {
          if (timer) clearTimeout(timer)
          return response
        },
        function (error) {
          if (timer) clearTimeout(timer)
          var aborted = !!error && (error.name === 'AbortError' || error.code === 20)
          var dropped = error instanceof TypeError || aborted
          if (!dropped || attempts >= 2) throw error
          showStatus('Connection stalled — trying again…', 'info')
          // A Turnstile token is one-time: mint a fresh one for the retry.
          turnstileToken = ''
          resetTurnstile()
          return ensureTurnstileToken().then(function () {
            return attempt()
          })
        },
      )
    }
    return attempt()
  }

  function setAddressValue(id, value) {
    var field = document.getElementById(id)
    if (field && value) field.value = value
  }

  // Nigeria-only geocode guard: OpenStreetMap/Photon can return a same-named
  // village abroad (e.g. Itoki in Cameroon) for a Nigerian address search.
  // Restrict the lookup and reject any result outside Nigeria's bounding box.
  var NG_BBOX = '2.5,4.0,15.5,14.0'
  function isNigeriaFeature(feature) {
    if (!feature || !feature.properties || !feature.geometry) return false
    var props = feature.properties
    var countryCode = String(props.countrycode || '').toUpperCase()
    var country = String(props.country || '').toLowerCase()
    if (countryCode && countryCode !== 'NG') return false
    if (!countryCode && country && country !== 'nigeria') return false
    var coords = feature.geometry.coordinates || []
    var lng = Number(coords[0])
    var lat = Number(coords[1])
    return (
      isFinite(lat) && isFinite(lng) && lat >= 4 && lat <= 14 && lng >= 2.5 && lng <= 15.5
    )
  }

  function clearAddressCoords() {
    var lat = document.getElementById('afc-address-latitude')
    var lng = document.getElementById('afc-address-longitude')
    if (!lat && !lng) return
    if ((lat && lat.value !== '') || (lng && lng.value !== '')) {
      if (lat) lat.value = ''
      if (lng) lng.value = ''
      if (addressHelp) {
        addressHelp.textContent =
          'Address changed — choose a suggestion again to place the updated address on the map.'
      }
    }
  }

  function component(components, type) {
    for (var i = 0; i < components.length; i += 1) {
      if (components[i].types.indexOf(type) !== -1) {
        return components[i].long_name || components[i].short_name || ''
      }
    }
    return ''
  }

  function fillAddressFromPlace(place) {
    if (!place || !place.address_components) return
    var components = place.address_components
    setAddressValue('afc-house-number', component(components, 'street_number'))
    setAddressValue('afc-street', component(components, 'route'))
    setAddressValue('afc-lga', component(components, 'administrative_area_level_2'))
    setAddressValue(
      'afc-city',
      component(components, 'locality') ||
        component(components, 'postal_town') ||
        component(components, 'administrative_area_level_3'),
    )
    setAddressValue('afc-state', component(components, 'administrative_area_level_1'))
    setAddressValue('afc-country', component(components, 'country') || 'Nigeria')
    var landmark = place.name && place.name !== addressSearch.value ? place.name : ''
    if (landmark) setAddressValue('afc-landmark', landmark)
    if (place.geometry && place.geometry.location) {
      var lat = document.getElementById('afc-address-latitude')
      var lng = document.getElementById('afc-address-longitude')
      if (lat) lat.value = place.geometry.location.lat()
      if (lng) lng.value = place.geometry.location.lng()
    }
    if (addressHelp) {
      addressHelp.textContent =
        'Address filled from Google. Check each line and add a landmark or bus stop if useful.'
    }
  }

  function photonLabel(props) {
    var parts = []
    var seen = {}
    ;[
      props.name,
      props.street,
      props.city || props.locality,
      props.county,
      props.state,
      props.country,
    ].forEach(function (part) {
      var value = String(part || '').trim()
      if (!value || seen[value.toLowerCase()]) return
      seen[value.toLowerCase()] = true
      parts.push(value)
    })
    return parts.join(', ')
  }

  function hideAddressResults() {
    if (!addressResults) return
    addressResults.hidden = true
    addressResults.innerHTML = ''
  }

  function fillAddressFromPhoton(feature) {
    if (!isNigeriaFeature(feature)) return
    var props = feature.properties
    var street = String(props.street || '').trim()
    var name = String(props.name || '').trim()
    var isStreet = props.osm_key === 'highway' || props.type === 'street'
    if (!street && isStreet) street = name
    setAddressValue('afc-house-number', String(props.housenumber || '').trim())
    setAddressValue('afc-street', street)
    setAddressValue('afc-lga', String(props.county || props.district || '').trim())
    setAddressValue(
      'afc-city',
      String(props.city || props.locality || props.district || '').trim(),
    )
    setAddressValue('afc-state', String(props.state || '').trim())
    setAddressValue('afc-country', String(props.country || 'Nigeria').trim())
    if (name && !isStreet) setAddressValue('afc-landmark', name)
    if (feature.geometry && feature.geometry.coordinates) {
      var lng = document.getElementById('afc-address-longitude')
      var lat = document.getElementById('afc-address-latitude')
      if (lng) lng.value = feature.geometry.coordinates[0]
      if (lat) lat.value = feature.geometry.coordinates[1]
    }
    if (addressSearch) addressSearch.value = photonLabel(props)
    hideAddressResults()
    if (addressHelp) {
      addressHelp.textContent =
        'Address filled from OpenStreetMap. Check each line and add a bus stop or landmark if useful.'
    }
  }

  function renderAddressResults(features) {
    if (!addressResults) return
    features = (features || []).filter(isNigeriaFeature)
    addressResults.innerHTML = ''
    if (!features.length) {
      var empty = document.createElement('button')
      empty.type = 'button'
      empty.disabled = true
      empty.textContent = 'No match. Type the address below.'
      addressResults.appendChild(empty)
      addressResults.hidden = false
      return
    }
    features.forEach(function (feature) {
      var props = feature.properties || {}
      var button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('role', 'option')
      var label = photonLabel(props)
      button.textContent = label || 'Unnamed place'
      var meta = document.createElement('span')
      meta.className = 'afc-address-results__meta'
      meta.textContent = [props.postcode, props.country].filter(Boolean).join(' · ')
      if (meta.textContent) button.appendChild(meta)
      button.addEventListener('mousedown', function (event) {
        event.preventDefault()
      })
      button.addEventListener('click', function () {
        fillAddressFromPhoton(feature)
      })
      addressResults.appendChild(button)
    })
    addressResults.hidden = false
  }

  function searchAddressFallback() {
    if (!addressSearch || !addressResults) return
    var query = addressSearch.value.trim()
    if (query.length < 3) {
      hideAddressResults()
      return
    }
    var seq = ++addressSeq
    fetch(
      'https://photon.komoot.io/api/?q=' +
        encodeURIComponent(query) +
        '&limit=6&lang=en&lat=6.7&lon=3.3&bbox=' +
        NG_BBOX,
    )
      .then(function (response) {
        if (!response.ok) throw new Error('address lookup failed')
        return response.json()
      })
      .then(function (body) {
        if (seq !== addressSeq) return
        renderAddressResults((body && body.features) || [])
      })
      .catch(function () {
        if (seq !== addressSeq) return
        if (addressHelp) {
          addressHelp.textContent =
            'Address search is unavailable. Type the address below; country defaults to Nigeria.'
        }
        hideAddressResults()
      })
  }

  function enablePhotonFallback() {
    if (!addressSearch || !addressResults) return
    addressSearch.hidden = false
    addressSearch.addEventListener('input', function () {
      clearTimeout(addressTimer)
      addressTimer = setTimeout(searchAddressFallback, 450)
    })
    addressSearch.addEventListener('blur', function () {
      setTimeout(hideAddressResults, 180)
    })
    addressSearch.addEventListener('focus', function () {
      addressResults.hidden = true
    })
    if (addressHelp) {
      addressHelp.textContent =
        'Start typing and pick a suggestion from OpenStreetMap, or type the address below. Country defaults to Nigeria.'
    }
  }

  // Manual correction after picking a suggestion must not leave the old
  // suggestion's hidden coordinates attached to the new address text.
  ;[
    'afc-house-number',
    'afc-street',
    'afc-bus-stop',
    'afc-landmark',
    'afc-lga',
    'afc-city',
    'afc-state',
    'afc-country',
  ].forEach(function (id) {
    var field = document.getElementById(id)
    if (field) field.addEventListener('input', clearAddressCoords)
  })

  function googleComponent(components, type) {
    for (var i = 0; i < (components || []).length; i += 1) {
      if ((components[i].types || []).indexOf(type) !== -1) {
        return components[i].longText || components[i].shortText || ''
      }
    }
    return ''
  }

  function fillAddressFromGoogleNew(place) {
    if (!place) return
    var components = place.addressComponents || []
    setAddressValue('afc-house-number', googleComponent(components, 'street_number'))
    setAddressValue('afc-street', googleComponent(components, 'route'))
    setAddressValue('afc-lga', googleComponent(components, 'administrative_area_level_2'))
    setAddressValue(
      'afc-city',
      googleComponent(components, 'locality') ||
        googleComponent(components, 'postal_town') ||
        googleComponent(components, 'administrative_area_level_3'),
    )
    setAddressValue(
      'afc-state',
      googleComponent(components, 'administrative_area_level_1'),
    )
    setAddressValue('afc-country', googleComponent(components, 'country') || 'Nigeria')
    var label = place.formattedAddress || ''
    var display = place.displayName || ''
    if (display && display !== googleComponent(components, 'route')) {
      setAddressValue('afc-landmark', display)
    }
    if (addressSearch) addressSearch.value = label
    if (place.location) {
      var lat = document.getElementById('afc-address-latitude')
      var lng = document.getElementById('afc-address-longitude')
      if (lat) lat.value = place.location.lat()
      if (lng) lng.value = place.location.lng()
    }
    hideAddressResults()
    if (addressHelp) {
      addressHelp.textContent =
        'Address filled from Google Maps. Check each line and add a bus stop or landmark if useful.'
    }
  }

  // Google Places is dormant: the key's project currently denies
  // places.googleapis.com (403 PERMISSION_DENIED), which left visitors
  // with a dead suggestions box and no fallback. Photon (OpenStreetMap)
  // is the live provider until the key is fixed — flip
  // GOOGLE_PLACES_LIVE to re-enable the Google widget.
  var GOOGLE_PLACES_LIVE = false
  window.afcInitPlaces = function () {
    if (!addressSearch || !window.google || !window.google.maps) {
      enablePhotonFallback()
      return
    }
    var places = window.google.maps.places
    if (
      GOOGLE_PLACES_LIVE &&
      places &&
      typeof places.PlaceAutocompleteElement === 'function'
    ) {
      // Places API (New). The key project uses the new API, so the legacy
      // Autocomplete widget is not available.
      addressSearch.hidden = true
      hideAddressResults()
      if (googleAddressWrap) googleAddressWrap.hidden = false
      var widget = new places.PlaceAutocompleteElement({
        includedRegionCodes: ['ng'],
      })
      widget.id = 'afc-google-place-autocomplete'
      widget.addEventListener('gmp-select', function (event) {
        var prediction = event.placePrediction
        if (!prediction || !prediction.toPlace) return
        var place = prediction.toPlace()
        Promise.resolve(
          place.fetchFields({
            fields: ['addressComponents', 'formattedAddress', 'location', 'displayName'],
          }),
        )
          .then(function () {
            fillAddressFromGoogleNew(place)
          })
          .catch(function () {
            if (addressHelp) {
              addressHelp.textContent =
                'Google could not read that address. Type the address below.'
            }
          })
      })
      if (googleAddressWrap) googleAddressWrap.appendChild(widget)
      if (addressHelp) {
        addressHelp.textContent =
          'Start typing and pick a Google address suggestion, or type the address below.'
      }
      return
    }
    if (GOOGLE_PLACES_LIVE && places && typeof places.Autocomplete === 'function') {
      var autocomplete = new places.Autocomplete(addressSearch, {
        types: ['address'],
        componentRestrictions: { country: 'ng' },
        fields: ['address_components', 'formatted_address', 'geometry', 'name'],
      })
      autocomplete.addListener('place_changed', function () {
        fillAddressFromPlace(autocomplete.getPlace())
      })
      return
    }
    enablePhotonFallback()
  }

  var mapsConfig = window.afcRegistration || {}
  if (mapsConfig.googleMapsKey && addressSearch) {
    var mapsScript = document.createElement('script')
    mapsScript.src =
      'https://maps.googleapis.com/maps/api/js?key=' +
      encodeURIComponent(mapsConfig.googleMapsKey) +
      '&libraries=places&callback=afcInitPlaces'
    mapsScript.async = true
    mapsScript.defer = true
    document.head.appendChild(mapsScript)
    setTimeout(function () {
      if (!window.google || !window.google.maps) enablePhotonFallback()
    }, 4000)
  } else {
    enablePhotonFallback()
  }

  // "Create your flyer" on the event page: derive the event slug from the
  // page path so the same theme works for ystc26 and staging clones.
  var flyerLink = document.getElementById('afc-event-flyer-link')
  if (flyerLink) {
    var pathParts = window.location.pathname.split('/').filter(Boolean)
    var eventSlug = pathParts.length ? pathParts[pathParts.length - 1] : ''
    if (eventSlug) {
      flyerLink.href = '/register/confirmation/?event=' + encodeURIComponent(eventSlug)
    }
  }

  function renderTurnstile() {
    if (turnstileWidget !== null || !turnstileEl || !sitekey) return
    if (!window.turnstile) {
      turnstileAttempts += 1
      if (turnstileAttempts === 40) {
        showTurnstileHelp(true)
      }
      // Keep polling (slower after 10s): on slow mobile networks api.js
      // can arrive well past the old 10s give-up point.
      setTimeout(renderTurnstile, turnstileAttempts > 40 ? 1000 : 250)
      return
    }
    turnstileWidget = window.turnstile.render(turnstileEl, {
      sitekey: sitekey,
      theme: 'light',
      size: 'flexible',
      execution: 'execute',
      appearance: 'interaction-only',
      retry: 'auto',
      'refresh-expired': 'auto',
      'refresh-timeout': 'auto',
      callback: window.afcTurnstileCallback,
      'error-callback': window.afcTurnstileError,
      'expired-callback': function () {
        turnstileToken = ''
        turnstileMintedAt = 0
        showTurnstileHelp(false)
        presolveTurnstile()
      },
      'timeout-callback': function () {
        turnstileToken = ''
        turnstileMintedAt = 0
        showTurnstileHelp(false)
        presolveTurnstile()
      },
    })
    showTurnstileHelp(false)
  }

  if (turnstileRetry) {
    turnstileRetry.addEventListener('click', retryTurnstile)
  }

  var inAppHelp = document.getElementById('afc-inapp-help')
  var inAppCopy = document.getElementById('afc-inapp-copy')
  if (inAppBrowser && inAppHelp) {
    inAppHelp.hidden = false
  }
  if (inAppCopy) {
    inAppCopy.addEventListener('click', function () {
      var text = window.location.href
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () {})
      } else {
        window.prompt('Copy this link and open it in Chrome or Safari:', text)
      }
    })
  }

  // Public multi-day schedule (AFC-1361). Sessions come from the portal's
  // public event feed, already filtered to public_visible. Render day tabs
  // with textContent, never innerHTML, because session names are staff data.
  var scheduleRoot = document.getElementById('afc-schedule')
  if (scheduleRoot) {
    var scheduleApi = scheduleRoot.getAttribute('data-api') || ''
    var scheduleSlug = scheduleRoot.getAttribute('data-event') || ''
    var tabsEl = document.getElementById('afc-schedule-tabs')
    var daysEl = document.getElementById('afc-schedule-days')
    var venuesEl = document.getElementById('afc-schedule-venues')
    // The venues row is created client-side so older templates without the
    // container still get venue filtering.
    if (!venuesEl && daysEl && daysEl.parentNode) {
      venuesEl = document.createElement('div')
      venuesEl.id = 'afc-schedule-venues'
      venuesEl.className = 'afc-schedule__venues'
      venuesEl.setAttribute('role', 'group')
      venuesEl.setAttribute('aria-label', 'Filter by venue')
      daysEl.parentNode.insertBefore(venuesEl, daysEl)
    }
    var scheduleDays = {}
    var scheduleDay = ''
    var scheduleVenue = ''
    var scheduleData = []

    function scheduleDayLabel(value) {
      var date = new Date(value + 'T00:00:00')
      if (isNaN(date.getTime())) return value
      return date.toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })
    }

    function scheduleTime(value) {
      return value ? String(value).slice(0, 5) : ''
    }

    function scheduleSpeakers(row) {
      if (Array.isArray(row.speaker_names) && row.speaker_names.length) {
        return row.speaker_names.filter(Boolean).join(', ')
      }
      if (Array.isArray(row.speakers) && row.speakers.length) {
        return row.speakers.filter(Boolean).join(', ')
      }
      return row.speaker || ''
    }

    function dayVenues(day) {
      var seen = {}
      scheduleData.forEach(function (row) {
        if (row.session_date === day && row.venue) seen[row.venue] = true
      })
      return Object.keys(seen).sort()
    }

    function renderScheduleVenues() {
      if (!venuesEl) return
      venuesEl.textContent = ''
      var venues = dayVenues(scheduleDay)
      if (!venues.length) return
      var all = document.createElement('button')
      all.type = 'button'
      all.className = 'afc-schedule__chip' + (scheduleVenue === '' ? ' is-active' : '')
      all.textContent = 'All venues'
      all.setAttribute('aria-pressed', scheduleVenue === '' ? 'true' : 'false')
      all.addEventListener('click', function () {
        scheduleVenue = ''
        renderScheduleVenues()
        renderScheduleDay()
      })
      venuesEl.appendChild(all)
      venues.forEach(function (venue) {
        var chip = document.createElement('button')
        chip.type = 'button'
        chip.className =
          'afc-schedule__chip' + (scheduleVenue === venue ? ' is-active' : '')
        chip.textContent = venue
        chip.setAttribute('aria-pressed', scheduleVenue === venue ? 'true' : 'false')
        chip.addEventListener('click', function () {
          scheduleVenue = scheduleVenue === venue ? '' : venue
          renderScheduleVenues()
          renderScheduleDay()
        })
        venuesEl.appendChild(chip)
      })
    }

    function scheduleCard(row) {
      var item = document.createElement('li')
      item.className = 'afc-schedule__item'
      var time = document.createElement('span')
      time.className = 'afc-schedule__time'
      time.textContent =
        scheduleTime(row.start_time) +
        (row.end_time ? '–' + scheduleTime(row.end_time) : '')
      var copy = document.createElement('div')
      var title = document.createElement('p')
      title.className = 'afc-schedule__title'
      title.textContent = row.session_name || 'Session'
      copy.appendChild(title)
      var meta = document.createElement('p')
      meta.className = 'afc-schedule__meta'
      meta.textContent = [row.venue, scheduleSpeakers(row)].filter(Boolean).join(' · ')
      if (meta.textContent) copy.appendChild(meta)
      if (row.join_url) {
        var join = document.createElement('a')
        join.className = 'afc-schedule__join'
        join.href = row.join_url
        join.target = '_blank'
        join.rel = 'noopener'
        join.textContent = 'Join this session'
        copy.appendChild(join)
      }
      item.appendChild(time)
      item.appendChild(copy)
      return item
    }

    function timeKey(row) {
      return scheduleTime(row.start_time) + '|' + scheduleTime(row.end_time)
    }

    function renderScheduleDay() {
      if (!daysEl) return
      daysEl.textContent = ''
      var rows = scheduleData.filter(function (row) {
        if (row.session_date !== scheduleDay) return false
        if (scheduleVenue && row.venue !== scheduleVenue) return false
        return true
      })
      if (!rows.length) {
        var empty = document.createElement('p')
        empty.className = 'afc-body'
        empty.textContent = scheduleVenue
          ? 'No sessions in this venue on this day yet.'
          : 'No sessions published for this day yet.'
        daysEl.appendChild(empty)
        return
      }
      // A venue filter narrows to one room: keep the flat chronological list.
      if (scheduleVenue) {
        var flat = document.createElement('ul')
        flat.className = 'afc-schedule__list'
        rows.forEach(function (row) {
          flat.appendChild(scheduleCard(row))
        })
        daysEl.appendChild(flat)
        return
      }
      // Otherwise group by time: sessions sharing a slot run in parallel and
      // render side by side, one card per venue.
      var slots = {}
      var order = []
      rows.forEach(function (row) {
        var key = timeKey(row)
        if (!slots[key]) {
          slots[key] = []
          order.push(key)
        }
        slots[key].push(row)
      })
      order.sort()
      var wrap = document.createElement('div')
      wrap.className = 'afc-schedule__slots'
      order.forEach(function (key) {
        var group = slots[key]
        var parallel = group.length > 1
        var block = document.createElement('div')
        block.className = 'afc-schedule__slot' + (parallel ? ' is-parallel' : '')
        if (parallel) {
          var badge = document.createElement('p')
          badge.className = 'afc-schedule__parallel'
          badge.textContent = 'Running in parallel'
          block.appendChild(badge)
        }
        var list = document.createElement('ul')
        list.className =
          'afc-schedule__list' + (parallel ? ' afc-schedule__list--parallel' : '')
        group.forEach(function (row) {
          list.appendChild(scheduleCard(row))
        })
        block.appendChild(list)
        wrap.appendChild(block)
      })
      daysEl.appendChild(wrap)
    }

    function renderScheduleTabs() {
      if (!tabsEl) return
      tabsEl.textContent = ''
      Object.keys(scheduleDays).forEach(function (day) {
        var button = document.createElement('button')
        button.type = 'button'
        button.setAttribute('role', 'tab')
        button.setAttribute('aria-selected', day === scheduleDay ? 'true' : 'false')
        button.className = 'afc-schedule__tab' + (day === scheduleDay ? ' is-active' : '')
        button.textContent = scheduleDayLabel(day)
        button.addEventListener('click', function () {
          scheduleDay = day
          scheduleVenue = ''
          renderScheduleTabs()
          renderScheduleVenues()
          renderScheduleDay()
        })
        tabsEl.appendChild(button)
      })
    }

    function applyGuidelines(data) {
      var box = document.getElementById('afc-guidelines')
      if (!box || !data) return
      var url = typeof data.guidelines_url === 'string' ? data.guidelines_url.trim() : ''
      var summary =
        typeof data.guidelines_summary === 'string' ? data.guidelines_summary.trim() : ''
      if (!url && !summary) {
        box.hidden = true
        return
      }
      var link = document.getElementById('afc-guidelines-link')
      if (link) {
        if (url) {
          link.href = url
          link.hidden = false
        } else {
          link.hidden = true
        }
      }
      var list = document.getElementById('afc-guidelines-list')
      if (list) {
        list.textContent = ''
        summary
          .split(/\n+/)
          .map(function (line) {
            return line.replace(/^[-*•]\s*/, '').trim()
          })
          .filter(Boolean)
          .forEach(function (line) {
            var item = document.createElement('li')
            item.textContent = line
            list.appendChild(item)
          })
        list.hidden = list.children.length === 0
      }
      box.hidden = false
    }

    function applyScheduleData(rows) {
      scheduleData = Array.isArray(rows) ? rows : []
      scheduleData.forEach(function (row) {
        if (row.session_date) scheduleDays[row.session_date] = true
      })
      var days = Object.keys(scheduleDays).sort()
      scheduleDay = days.length ? days[0] : ''
      scheduleVenue = ''
      renderScheduleTabs()
      renderScheduleVenues()
      renderScheduleDay()
    }

    var inlineData = document.getElementById('afc-schedule-data')
    var inlineRows = []
    if (inlineData) {
      try {
        inlineRows = JSON.parse(inlineData.textContent || '[]')
      } catch (_error) {
        inlineRows = []
      }
    }
    if (Array.isArray(inlineRows) && inlineRows.length > 0) {
      applyScheduleData(inlineRows)
    } else if (scheduleRoot.getAttribute('data-ajax')) {
      fetch(scheduleRoot.getAttribute('data-ajax'), { credentials: 'same-origin' })
        .then(function (response) {
          if (!response.ok) throw new Error('schedule unavailable')
          return response.json()
        })
        .then(function (body) {
          applyScheduleData((body && body.data && body.data.schedule) || [])
          applyGuidelines(body && body.data)
        })
        .catch(function () {
          if (daysEl) {
            daysEl.textContent = 'The programme could not load. Please try again shortly.'
          }
        })
    } else if (scheduleApi && scheduleSlug) {
      fetch(scheduleApi + '/api/public/events/' + encodeURIComponent(scheduleSlug))
        .then(function (response) {
          if (!response.ok) throw new Error('schedule unavailable')
          return response.json()
        })
        .then(function (body) {
          applyScheduleData((body && body.data && body.data.schedule) || [])
          applyGuidelines(body && body.data)
        })
        .catch(function () {
          if (daysEl) {
            daysEl.textContent = 'The programme could not load. Please try again shortly.'
          }
        })
    }
  }
})()
