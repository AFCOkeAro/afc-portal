/**
 * AFC PATHWAY registration — step 1b ownership proof + prefill.
 *
 * After step 0 reports an exact surname+contact hit, the visitor proves the
 * record is theirs: either their existing member password (verify) or a new
 * one (create). The server answers with the stored profile (never without
 * that proof) and this script fills step 1 for review, then reveals it.
 * No-login and ambiguous records never reach this panel.
 */
;(function () {
  var form = document.getElementById('afc-registration-form')
  if (!form) return
  var step0 = form.querySelector('[data-afc-step="0"]')
  var step1 = form.querySelector('[data-afc-step="1"]')
  if (!step0 || !step1) return

  var cfg = window.afcRegistration || {}
  var ajaxUrl = cfg.ajaxUrl || ''
  var profileNonce = cfg.profileNonce || ''
  var memberLoginUrl = cfg.memberLoginUrl || 'https://office.afcokearo.org/member/login'

  var panel = document.getElementById('afc-profile-step')
  if (!panel) return
  var alertBox = document.getElementById('afc-profile-alert')
  var alertText = document.getElementById('afc-profile-alert-text')
  var statusEl = document.getElementById('afc-profile-status')
  var nextBtn = document.getElementById('afc-profile-next')
  var haveWrap = document.getElementById('afc-profile-have-wrap')
  var createWrap = document.getElementById('afc-profile-create-wrap')
  var passwordEl = document.getElementById('afc-profile-password')
  var newEl = document.getElementById('afc-profile-new')
  var newConfirmEl = document.getElementById('afc-profile-new-confirm')
  // Single-Turnstile form: the only human challenge is the submit widget.
  // The profile check rides server-to-server trust (X-AFC-WP-Key), so no
  // sitekey is read here and turnstileToken() below resolves empty.
  var sitekey = ''
  var profileToken = ''
  var profileWidget = null

  // Turnstile tokens are single-use: a token the server has verified is
  // spent, and sending it again fails closed. Take it exactly once per
  // read and reset the widget so the next attempt mints a fresh one.
  function takeProfileToken() {
    var t = profileToken || ''
    profileToken = ''
    try {
      if (profileWidget && window.turnstile && window.turnstile.reset)
        window.turnstile.reset(profileWidget)
    } catch (e) {}
    return t
  }
  var lastIdentity = null

  function showAlert(message) {
    if (!alertBox) return
    if (alertText) alertText.textContent = message
    alertBox.hidden = !message
  }

  function showStaffPortalAlert() {
    if (!alertBox) return
    if (alertText) {
      alertText.textContent = 'This email belongs to a church staff account. '
      var link = document.createElement('a')
      link.href = 'https://office.afcokearo.org/staff/forgot'
      link.target = '_blank'
      link.rel = 'noopener'
      link.textContent = 'Reset your staff password'
      alertText.appendChild(link)
      alertText.appendChild(
        document.createTextNode(' or sign in at the staff portal to update your record.'),
      )
    }
    alertBox.hidden = false
  }

  function showStatus(message) {
    if (!statusEl) return
    statusEl.textContent = message || ''
    statusEl.hidden = !message
  }

  function selectedMode() {
    var checked = form.querySelector('input[name="afc-profile-mode"]:checked')
    return checked ? checked.value : 'verify'
  }

  function setWrapDisabled(wrap, disabled) {
    if (!wrap) return
    var inputs = wrap.querySelectorAll('input')
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].disabled = !!disabled
    }
  }

  function syncMode() {
    var mode = selectedMode()
    if (haveWrap) haveWrap.hidden = mode !== 'verify'
    if (createWrap) createWrap.hidden = mode !== 'create'
    setWrapDisabled(haveWrap, mode !== 'verify')
    setWrapDisabled(createWrap, mode !== 'create')
    showAlert('')
  }

  var modeRadios = form.querySelectorAll('input[name="afc-profile-mode"]')
  for (var i = 0; i < modeRadios.length; i++) {
    modeRadios[i].addEventListener('change', syncMode)
  }
  syncMode()

  function turnstileToken() {
    if (!sitekey) return Promise.resolve('')
    if (profileToken) return Promise.resolve(takeProfileToken())
    if (!profileWidget || !window.turnstile || !window.turnstile.execute) {
      return Promise.resolve('')
    }
    try {
      window.turnstile.execute(profileWidget)
    } catch (e) {
      return Promise.resolve('')
    }
    return new Promise(function (resolve) {
      var waited = 0
      var timer = setInterval(function () {
        waited += 250
        if (profileToken || waited >= 30000) {
          clearInterval(timer)
          resolve(takeProfileToken())
        }
      }, 250)
    })
  }

  function setInput(id, value) {
    if (value === null || value === undefined || value === '') return
    var el = document.getElementById(id)
    if (!el) return
    if (el.type === 'checkbox') {
      el.checked = !!value && value !== '0' && value !== 0
    } else {
      el.value = String(value)
    }
    fireChange(el)
  }

  function setSelect(id, value) {
    if (value === null || value === undefined || value === '') return
    var el = document.getElementById(id)
    if (!el) return
    var found = false
    for (var k = 0; k < el.options.length; k++) {
      if (el.options[k].value === String(value)) {
        found = true
        break
      }
    }
    if (!found) return
    el.value = String(value)
    fireChange(el)
  }

  function setRadio(name, value) {
    if (!value) return
    var el = form.querySelector('input[name="' + name + '"][value="' + value + '"]')
    if (!el) return
    el.checked = true
    fireChange(el)
  }

  function fireChange(el) {
    try {
      el.dispatchEvent(new Event('change', { bubbles: true }))
      el.dispatchEvent(new Event('input', { bubbles: true }))
    } catch (e) {
      /* Older webviews: the value is set; dependent sections refresh on submit validation. */
    }
  }

  function fillStep1(profile) {
    if (!profile) return
    setInput('afc-first-name', profile.first_name)
    setInput('afc-last-name', profile.last_name)
    setInput('afc-other-names', profile.other_names)
    setRadio('gender', profile.gender)
    setInput('afc-dob', profile.date_of_birth)
    setInput('afc-email', profile.email)
    var country = document.getElementById('afc-phone-country')
    if (country && profile.phone_country) {
      var has = false
      for (var c = 0; c < country.options.length; c++) {
        if (country.options[c].value === profile.phone_country) {
          has = true
          break
        }
      }
      if (has) {
        country.value = profile.phone_country
        fireChange(country)
      }
    }
    setInput('afc-phone', profile.phone)
    var altCountry = document.getElementById('afc-alt-phone-country')
    if (altCountry && profile.alternate_phone_country) {
      altCountry.value = profile.alternate_phone_country
      fireChange(altCountry)
    }
    setInput('afc-alt-phone', profile.alternate_phone)
    setSelect('afc-marital', profile.marital_status)
    setRadio('member_origin', profile.member_origin)
    setSelect('afc-branch', profile.branch_code)
    setInput('afc-other-area', profile.other_area)
    setInput('afc-other-branch', profile.other_branch)
    setSelect('afc-education', profile.education_level)
    setSelect('afc-primary-level', profile.primary_level)
    setSelect('afc-secondary-level', profile.secondary_level)
    setSelect('afc-secondary-department', profile.secondary_department)
    setSelect('afc-post-secondary-status', profile.post_secondary_status)
    setSelect('afc-post-secondary-level', profile.post_secondary_level)
    setSelect('afc-undergraduate-level', profile.undergraduate_level)
    setInput('afc-admission-year', profile.admission_year)
    setInput('afc-course', profile.course_of_study)
    setInput('afc-institution', profile.institution)
    setInput('afc-graduation-year', profile.graduation_year)
    setSelect('afc-post-tertiary-status', profile.post_tertiary_status)
    setSelect('afc-employment', profile.employment_status)
    setInput('afc-occupation', profile.occupation)
    setInput('afc-years-experience', profile.years_experience)
    setInput('afc-house-number', profile.address_house_number)
    setInput('afc-street', profile.address_street)
    setInput('afc-bus-stop', profile.address_bus_stop)
    setInput('afc-landmark', profile.address_landmark)
    setInput('afc-lga', profile.address_lga)
    setInput('afc-city', profile.address_city)
    setInput('afc-state', profile.address_state)
    setInput('afc-country', profile.address_country)
    setInput('afc-guardian-name', profile.guardian_name)
    var gCountry = document.getElementById('afc-guardian-phone-country')
    if (gCountry && profile.guardian_phone_country) {
      gCountry.value = profile.guardian_phone_country
      fireChange(gCountry)
    }
    setInput('afc-guardian-phone', profile.guardian_phone)
    setInput('afc-guardian-email', profile.guardian_email)
    setInput('afc-allergies', profile.allergies)
    setInput('afc-medical', profile.medical_notes)
    setInput('afc-emergency-name', profile.emergency_contact_name)
    var eCountry = document.getElementById('afc-emergency-phone-country')
    if (eCountry) {
      /* Emergency line keeps the default country code. */
    }
    setInput('afc-emergency-phone', profile.emergency_contact_phone)
    var consentMap = {
      consent_data: profile.consent_data,
      consent_media: profile.consent_media,
      consent_whatsapp: profile.consent_whatsapp,
    }
    Object.keys(consentMap).forEach(function (name) {
      var box = form.querySelector('input[name="' + name + '"]')
      if (
        box &&
        box.type === 'checkbox' &&
        consentMap[name] !== null &&
        consentMap[name] !== undefined
      ) {
        box.checked = !!consentMap[name]
        fireChange(box)
      }
    })
  }

  function showStep1Framed(text) {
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
    note.textContent = text
    var progressBar = document.getElementById('afc-progress-bar')
    var progressLabel = document.getElementById('afc-progress-label')
    var progressPct = document.getElementById('afc-progress-pct')
    if (progressBar) progressBar.style.width = '60%'
    if (progressLabel) progressLabel.textContent = 'Step 2 of 3 — membership'
    if (progressPct) progressPct.textContent = 'Step 2 of 3'
    step0.hidden = true
    panel.hidden = true
    step1.hidden = false
    step1.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function revealStep1(mode) {
    setMainPasswordVisible(false)
    showStep1Framed(
      mode === 'verify'
        ? 'Welcome back — your saved details are filled below. Review and update anything, then continue.'
        : 'Your login is created — review the form below and continue to register for the event.',
    )
  }

  var skipBtn = document.getElementById('afc-profile-skip')
  if (skipBtn) {
    skipBtn.addEventListener('click', function () {
      showAlert('')
      showStatus('')
      showStep1Framed(
        'We found your record — review and update your details below, then set your member password to create your login.',
      )
    })
  }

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

  function setStep0Visible(visible) {
    var ids = ['afc-lookup-fields', 'afc-lookup-check-help', 'afc-lookup-actions']
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i])
      if (el) el.hidden = !visible
    }
  }

  window.afcLookupIdentity = function (identity) {
    lastIdentity = identity || null
    if (!identity) return
    panel.hidden = false
    setStep0Visible(false)
    showAlert('')
    showStatus('')
  }

  window.afcLookupNoRecord = function () {
    panel.hidden = true
    setStep0Visible(true)
  }

  var backBtn = document.getElementById('afc-profile-back')
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      lastIdentity = null
      panel.hidden = true
      showAlert('')
      showStatus('')
      setStep0Visible(true)
      setMainPasswordVisible(true)
      if (step0) {
        step0.hidden = false
        step0.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
      var surnameEl = document.getElementById('afc-lookup-surname')
      if (surnameEl) surnameEl.focus()
    })
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', function () {
      showAlert('')
      showStatus('')
      if (!lastIdentity) {
        showAlert('Check your record first, then continue.')
        return
      }
      var mode = selectedMode()
      var password = ''
      if (mode === 'verify') {
        password = passwordEl ? passwordEl.value : ''
        if (!password) {
          showAlert('Enter your member password to load your details.')
          return
        }
      } else {
        var p1 = newEl ? newEl.value : ''
        var p2 = newConfirmEl ? newEl && newConfirmEl.value : ''
        if (p1.length < 8 || p1 !== p2) {
          showAlert('Choose a password of at least 8 characters and repeat it exactly.')
          return
        }
        password = p1
      }
      nextBtn.disabled = true
      showStatus('Checking — this takes a moment…')
      turnstileToken().then(function (token) {
        var body = new URLSearchParams()
        body.append('action', 'afc_ystc_profile')
        body.append('nonce', profileNonce)
        body.append('_ajax_nonce', profileNonce)
        body.append('surname', lastIdentity.surname)
        body.append('first_name', lastIdentity.first_name || '')
        body.append('email', lastIdentity.email)
        body.append('phone_country', lastIdentity.phone_country || '+234')
        body.append('phone', lastIdentity.phone)
        body.append('password', password)
        body.append('intent', mode)
        body.append('turnstile_token', token)
        return fetch(ajaxUrl, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: body.toString(),
        })
          .then(function (response) {
            var httpGone = response.status === 404
            return response
              .json()
              .catch(function () {
                return null
              })
              .then(function (payload) {
                return { httpGone: httpGone, payload: payload }
              })
          })
          .then(function (result) {
            var payload = result.payload
            nextBtn.disabled = false
            if (result.httpGone) {
              showStep1Framed(
                'We found your record — review and update your details below, then set your member password to create your login.',
              )
              return
            }
            if (
              !payload ||
              payload.success !== true ||
              !payload.data ||
              !payload.data.profile
            ) {
              var code =
                payload && payload.data && payload.data.code ? payload.data.code : ''
              if (code === 'no_login') {
                showAlert(
                  'No member login exists for this record yet — choose “Create my member login now”.',
                )
              } else if (code === 'has_login') {
                showAlert(
                  'A portal login already exists for this record — enter its password instead. If this is a staff account, use https://office.afcokearo.org/staff/forgot to reset it.',
                )
              } else if (code === 'account_exists_contact_office') {
                showStaffPortalAlert()
              } else if (code === 'invalid_login') {
                showAlert('That password does not match our records — try again.')
              } else {
                showAlert(
                  'The human check did not finish — tap the button again, or reload the page.',
                )
              }
              showStatus('')
              return
            }
            showStatus('')
            fillStep1(payload.data.profile)
            // AFC-1452: carry the signed 30-minute claim the portal minted
            // AFTER the password proof. The membership step honours it when
            // the reviewed details no longer match the record exactly, so a
            // corrected phone or spelling still completes in one pass.
            var tokenInput = form.querySelector('input[name="membership_token"]')
            if (!tokenInput && payload.data.membership_token) {
              tokenInput = document.createElement('input')
              tokenInput.type = 'hidden'
              tokenInput.name = 'membership_token'
              form.appendChild(tokenInput)
            }
            if (tokenInput && payload.data.membership_token) {
              tokenInput.value = payload.data.membership_token
            }
            panel.hidden = true
            revealStep1(mode)
          })
          .catch(function () {
            nextBtn.disabled = false
            showStatus('')
            showAlert(
              'The human check did not finish — tap the button again, or reload the page.',
            )
          })
      })
    })
  }
})()
