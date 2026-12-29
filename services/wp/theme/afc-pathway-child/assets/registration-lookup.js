/**
 * AFC PATHWAY registration — step 0 identity check.
 *
 * Before the membership form, the visitor enters first name, surname, email
 * and phone. The server checks the portal register (surname plus a contact
 * channel) and answers exact / possible / none with no person data:
 *
 * - exact    → the full form is shown as "welcome back": review and update
 *              your details below; the password creates your member login.
 * - none     → the full form is shown as a new membership.
 * - possible → the form stays hidden; the visitor either signs in to the
 *              member portal to finish there or contacts the church office.
 *
 * The main registration script owns steps 1–2 untouched; this module only
 * gates which framing they open with. Human verification uses its own
 * Turnstile widget executed on demand, mirroring the main form.
 */
;(function () {
  var form = document.getElementById('afc-registration-form')
  if (!form) return
  var step0 = form.querySelector('[data-afc-step="0"]')
  var step1 = form.querySelector('[data-afc-step="1"]')
  if (!step0 || !step1) return

  var cfg = window.afcRegistration || {}
  var ajaxUrl = cfg.ajaxUrl || ''
  var lookupNonce = cfg.lookupNonce || ''
  var memberLoginUrl = cfg.memberLoginUrl || 'https://office.afcokearo.org/member/login'

  var firstEl = document.getElementById('afc-lookup-first')
  var surnameEl = document.getElementById('afc-lookup-surname')
  var emailEl = document.getElementById('afc-lookup-email')
  var phoneCountryEl = document.getElementById('afc-lookup-phone-country')
  var phoneEl = document.getElementById('afc-lookup-phone')
  var checkBtn = document.getElementById('afc-lookup-next')
  var statusEl = document.getElementById('afc-lookup-status')
  var alertBox = document.getElementById('afc-lookup-alert')
  var alertText = document.getElementById('afc-lookup-alert-text')
  var possibleBox = document.getElementById('afc-lookup-possible')
  var loginLink = document.getElementById('afc-lookup-login-link')
  var progressBar = document.getElementById('afc-progress-bar')
  var progressLabel = document.getElementById('afc-progress-label')
  var progressPct = document.getElementById('afc-progress-pct')
  // Single-Turnstile form: the only human challenge is the submit widget.
  // The lookup rides server-to-server trust (X-AFC-WP-Key), so no sitekey
  // is read here and turnstileToken() below resolves empty.
  var sitekey = ''
  var lookupToken = ''
  var lookupWidget = null

  // Turnstile tokens are single-use: a token the server has verified is
  // spent, and sending it again fails closed. Take it exactly once per
  // read and reset the widget so the next attempt mints a fresh one.
  function takeLookupToken() {
    var t = lookupToken || ''
    lookupToken = ''
    try {
      if (lookupWidget && window.turnstile && window.turnstile.reset)
        window.turnstile.reset(lookupWidget)
    } catch (e) {}
    return t
  }

  function showAlert(message) {
    if (!alertBox) return
    if (alertText) alertText.textContent = message
    alertBox.hidden = !message
  }

  function showStatus(message) {
    if (!statusEl) return
    statusEl.textContent = message || ''
    statusEl.hidden = !message
  }

  function setProgress(width, label, pct) {
    if (progressBar) progressBar.style.width = width
    if (progressLabel) progressLabel.textContent = label
    if (progressPct) progressPct.textContent = pct
  }

  function turnstileToken() {
    if (!sitekey) return Promise.resolve('')
    if (lookupToken) return Promise.resolve(takeLookupToken())
    if (!lookupWidget || !window.turnstile || !window.turnstile.execute) {
      return Promise.resolve('')
    }
    try {
      window.turnstile.execute(lookupWidget)
    } catch (e) {
      return Promise.resolve('')
    }
    return new Promise(function (resolve) {
      var waited = 0
      var timer = setInterval(function () {
        waited += 250
        if (lookupToken || waited >= 30000) {
          clearInterval(timer)
          resolve(takeLookupToken())
        }
      }, 250)
    })
  }

  // Steps 1–2 stay hidden until step 0 resolves.
  step1.hidden = true

  // Main-form password is redundant once step 1b has proven ownership
  // (verify) or minted the login (create): the server ignores a repeat
  // password when a login already exists. Hide + disable it then; the
  // step-1 validator skips disabled fields and the submit omits them.
  function setMainPasswordVisible(visible) {
    var grid = document.getElementById('afc-password-grid')
    if (grid) grid.hidden = !visible
    var fields = form.querySelectorAll('#afc-password-grid input')
    for (var i = 0; i < fields.length; i++) {
      fields[i].disabled = !visible
      fields[i].required = !!visible
    }
    window.afcIdentityProven = !!visible === false
  }

  function copyIntoForm() {
    var map = [
      ['afc-first-name', firstEl],
      ['afc-last-name', surnameEl],
      ['afc-email', emailEl],
    ]
    map.forEach(function (pair) {
      var target = document.getElementById(pair[0])
      var source = pair[1]
      if (target && source && source.value) target.value = source.value
    })
    var targetPhone = document.getElementById('afc-phone')
    var targetCountry = document.getElementById('afc-phone-country')
    if (targetPhone && phoneEl) targetPhone.value = phoneEl.value
    if (targetCountry && phoneCountryEl) targetCountry.value = phoneCountryEl.value
  }

  function openForm(mode) {
    setMainPasswordVisible(true)
    copyIntoForm()
    var note = document.getElementById('afc-lookup-mode-note')
    if (!note) {
      note = document.createElement('p')
      note.id = 'afc-lookup-mode-note'
      note.className = 'afc-body'
      note.style.fontSize = 'var(--afc-text-sm)'
      note.style.color = 'var(--afc-text-secondary)'
      var sec1 = step1.querySelector('.form-section')
      if (sec1) sec1.insertBefore(note, sec1.firstChild)
    }
    var hasEmail = !!(
      document.getElementById('afc-email') &&
      document.getElementById('afc-email').value.trim()
    )
    if (mode === 'returning') {
      note.textContent = hasEmail
        ? 'Welcome back — we found your record. Review and update your details below, then set your member password to create your login.'
        : 'Welcome back — we found your record. Review and update your details below. Email is optional for this event; add one if you want a member login.'
    } else {
      note.textContent = hasEmail
        ? 'No record found — complete the membership form below and it will create your record and login.'
        : 'No record found — complete the membership form below. Email is optional for this event; add one if you want a member login.'
    }
    step0.hidden = true
    step1.hidden = false
    setProgress('60%', 'Step 2 of 3 — membership', 'Step 2 of 3')
    step1.scrollIntoView({ behavior: 'smooth', block: 'start' })
    addRestart()
  }

  function addRestart() {
    if (document.getElementById('afc-lookup-restart')) return
    var btn = document.createElement('button')
    btn.type = 'button'
    btn.id = 'afc-lookup-restart'
    btn.className = 'afc-btn afc-btn--ghost'
    btn.textContent = '← Check a different record'
    btn.addEventListener('click', function () {
      step1.hidden = true
      var step2 = form.querySelector('[data-afc-step="2"]')
      if (step2) step2.hidden = true
      setMainPasswordVisible(true)
      step0.hidden = false
      var step0Ids = ['afc-lookup-fields', 'afc-lookup-check-help', 'afc-lookup-actions']
      for (var r = 0; r < step0Ids.length; r++) {
        var rEl = document.getElementById(step0Ids[r])
        if (rEl) rEl.hidden = false
      }
      if (possibleBox) possibleBox.hidden = true
      showStatus('')
      showAlert('')
      setProgress('20%', 'Step 1 of 3 — find your record', 'Step 1 of 3')
      step0.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    var sec1 = step1.querySelector('.form-section')
    if (sec1) sec1.insertBefore(btn, sec1.firstChild)
  }

  function showPossible() {
    if (loginLink) loginLink.href = memberLoginUrl
    if (possibleBox) possibleBox.hidden = false
    showStatus('We found possible match(es) — see below.')
    if (possibleBox) {
      possibleBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }

  if (loginLink) loginLink.href = memberLoginUrl

  if (checkBtn) {
    checkBtn.addEventListener('click', function () {
      showAlert('')
      showStatus('')
      if (possibleBox) possibleBox.hidden = true
      var surname = surnameEl ? surnameEl.value.trim() : ''
      var email = emailEl ? emailEl.value.trim() : ''
      var phone = phoneEl ? phoneEl.value.trim() : ''
      if (!surname || (!email && !phone)) {
        showAlert('Enter your surname plus an email address or phone number.')
        return
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showAlert('That email address does not look complete.')
        return
      }
      checkBtn.disabled = true
      // AFC-1456: name the human-check phase honestly - the member sees a
      // silent pause for up to 30s while the token mints, which read as
      // "Turnstile will not load".
      showStatus('Verifying you are human, then checking our records…')
      turnstileToken().then(function (token) {
        var body = new URLSearchParams()
        body.append('action', 'afc_ystc_lookup')
        body.append('nonce', lookupNonce)
        body.append('_ajax_nonce', lookupNonce)
        body.append('surname', surname)
        body.append('first_name', firstEl ? firstEl.value.trim() : '')
        body.append('email', email)
        body.append('phone_country', phoneCountryEl ? phoneCountryEl.value : '+234')
        body.append('phone', phone)
        body.append('turnstile_token', token)
        return fetch(ajaxUrl, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: body.toString(),
        })
          .then(function (response) {
            return response.json().catch(function () {
              return null
            })
          })
          .then(function (payload) {
            checkBtn.disabled = false
            if (!payload || payload.success !== true || !payload.data) {
              showStatus('')
              showAlert(
                'The human check did not finish. Tap “Check my record & continue” again — or reload the page if it keeps failing.',
              )
              return
            }
            var status = payload.data.status
            if (status === 'exact') {
              // Carry the lookup claim through the skip-fill path so edited
              // contacts update the found record instead of duplicating it.
              if (payload.data.lookup_claim) {
                var claimInput = form.querySelector('input[name="membership_token"]')
                if (!claimInput) {
                  claimInput = document.createElement('input')
                  claimInput.type = 'hidden'
                  claimInput.name = 'membership_token'
                  form.appendChild(claimInput)
                }
                claimInput.value = payload.data.lookup_claim
              }
              showStatus('')
              var identity = {
                surname: surname,
                first_name: firstEl ? firstEl.value.trim() : '',
                email: email,
                phone_country: phoneCountryEl ? phoneCountryEl.value : '+234',
                phone: phone,
              }
              // Ownership proof for prefill needs the member login email; the
              // current event form allows phone-only visitors, so go straight
              // to the prefilled membership form when no email was entered.
              if (!email) {
                openForm('returning')
              } else if (typeof window.afcLookupIdentity === 'function') {
                window.afcLookupIdentity(identity)
              } else {
                openForm('returning')
              }
            } else if (status === 'none') {
              showStatus('')
              if (typeof window.afcLookupNoRecord === 'function') {
                window.afcLookupNoRecord()
              }
              openForm('new')
            } else {
              showPossible()
            }
          })
          .catch(function () {
            checkBtn.disabled = false
            showStatus('')
            showAlert(
              'The human check did not finish. Tap “Check my record & continue” again — or reload the page if it keeps failing.',
            )
          })
      })
    })
  }
})()
