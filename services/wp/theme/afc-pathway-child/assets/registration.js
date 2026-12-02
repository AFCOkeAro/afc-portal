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
  var secondaryWrap = document.getElementById('afc-secondary-wrap')
  var postSecondaryWrap = document.getElementById('afc-post-secondary-wrap')
  var undergraduateWrap = document.getElementById('afc-undergraduate-wrap')
  var postTertiaryWrap = document.getElementById('afc-post-tertiary-wrap')
  var addressSearch = document.getElementById('afc-address-search')
  var addressHelp = document.getElementById('afc-address-help')
  var turnstileEl = document.getElementById('afc-turnstile')
  var sitekey = turnstileEl ? turnstileEl.getAttribute('data-sitekey') : ''
  var turnstileToken = ''
  var turnstileWidget = null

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
    if (secondaryWrap) secondaryWrap.hidden = level !== 'secondary'
    if (postSecondaryWrap) postSecondaryWrap.hidden = level !== 'post_secondary'
    if (undergraduateWrap) undergraduateWrap.hidden = level !== 'undergraduate'
    if (postTertiaryWrap) postTertiaryWrap.hidden = level !== 'post_tertiary'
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
    var rows = [
      ['Name', ((first ? first.value : '') + ' ' + (last ? last.value : '')).trim()],
      ['Email', email ? email.value : ''],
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
    if (confirmEmail && email && email.value) confirmEmail.textContent = email.value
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
      if (progressLabel) progressLabel.textContent = 'Step 2 of 2 — event registration'
      if (progressPct) progressPct.textContent = 'Step 2 of 2'
      renderTurnstile()
      step2.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  var back = document.getElementById('afc-step2-back')
  if (back) {
    back.addEventListener('click', function () {
      step2.hidden = true
      step1.hidden = false
      if (progressBar) progressBar.style.width = '35%'
      if (progressLabel) progressLabel.textContent = 'Step 1 of 2 — membership'
      if (progressPct) progressPct.textContent = 'Step 1 of 2'
      step1.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  form.addEventListener('submit', function (event) {
    var field = form.querySelector('input[name="cf-turnstile-response"]')
    var value = turnstileToken || (field && field.value) || ''
    if (sitekey && !value) {
      event.preventDefault()
      showStatus(
        'Please wait for the verification check to finish, then try again. If it does not appear, reload the page.',
        'error',
      )
      return
    }
    showStatus('Submitting your membership and event registration…', 'info')
  })

  window.afcTurnstileCallback = function (value) {
    turnstileToken = value
    showStatus('', '')
  }
  window.afcTurnstileError = function () {
    showStatus(
      'Verification could not load. Please reload the page and try again.',
      'error',
    )
  }

  function setAddressValue(id, value) {
    var field = document.getElementById(id)
    if (field && value) field.value = value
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
        component(components, 'administrative_area_level_3')
    )
    setAddressValue('afc-state', component(components, 'administrative_area_level_1'))
    setAddressValue('afc-country', component(components, 'country') || 'Nigeria')
    var landmark =
      place.name && place.name !== addressSearch.value ? place.name : ''
    if (landmark) setAddressValue('afc-landmark', landmark)
    if (place.geometry && place.geometry.location) {
      var lat = document.getElementById('afc-address-latitude')
      var lng = document.getElementById('afc-address-longitude')
      if (lat) lat.value = place.geometry.location.lat()
      if (lng) lng.value = place.geometry.location.lng()
    }
    if (addressHelp) {
      addressHelp.textContent = 'Address filled from Google. Check each line and add a landmark or bus stop if useful.'
    }
  }

  window.afcInitPlaces = function () {
    if (!addressSearch || !window.google || !window.google.maps || !window.google.maps.places) {
      return
    }
    var autocomplete = new window.google.maps.places.Autocomplete(addressSearch, {
      types: ['address'],
      componentRestrictions: { country: 'ng' },
      fields: ['address_components', 'formatted_address', 'geometry', 'name'],
    })
    autocomplete.addListener('place_changed', function () {
      fillAddressFromPlace(autocomplete.getPlace())
    })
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
  } else if (addressHelp) {
    addressHelp.textContent =
      'Type the address below. Country defaults to Nigeria.'
  }

  // "Create your flyer" on the event page: derive the event slug from the
  // page path so the same theme works for ystc26 and staging clones.
  var flyerLink = document.getElementById('afc-event-flyer-link')
  if (flyerLink) {
    var pathParts = window.location.pathname.split('/').filter(Boolean)
    var eventSlug = pathParts.length ? pathParts[pathParts.length - 1] : ''
    if (eventSlug) {
      flyerLink.href =
        '/register/confirmation/?event=' + encodeURIComponent(eventSlug)
    }
  }

  function renderTurnstile() {
    if (turnstileWidget !== null || !turnstileEl || !sitekey) return
    if (!window.turnstile) {
      setTimeout(renderTurnstile, 250)
      return
    }
    turnstileWidget = window.turnstile.render(turnstileEl, {
      sitekey: sitekey,
      theme: 'light',
      callback: window.afcTurnstileCallback,
      'error-callback': window.afcTurnstileError,
      'expired-callback': function () {
        turnstileToken = ''
      },
    })
  }
})()
