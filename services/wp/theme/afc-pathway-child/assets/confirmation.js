/**
 * AFC PATHWAY confirmation page (AFC-1330).
 *
 * Reads the ticket code/status from the redirect, loads safe event facts from
 * the portal, then powers:
 *  - ticket QR + .ics / Google Calendar links
 *  - friend invitations (WhatsApp deep link from the inviter's own phone,
 *    email through the portal SMTP)
 *  - the client-side flyer generator and social share buttons.
 *
 * No photo or invitee contact is sent anywhere except the explicit email
 * invite request. The ticket code is never logged.
 */
;(function () {
  var root = document.getElementById('afc-confirmation')
  if (!root) return

  var api = (root.dataset.api || '').replace(/\/+$/, '')
  var eventUrl = root.dataset.eventUrl || window.location.origin + '/ystc26/#register'
  var sealUrl = root.dataset.seal || ''
  var params = new URLSearchParams(window.location.search)
  var code = (params.get('ref') || '').trim()
  var status = params.get('status') || 'success'
  // AFC-1454: an existing member re-registering already has a login — the
  // portal emailed a set-password link instead of applying the form password,
  // so the copy says exactly that.
  var accountOutcome = params.get('account') || ''
  // NOTE: `states` is declared below; reading it here would throw on the
  // hoisted-but-unassigned binding for returning members (account=exists)
  // and kill the whole page script. The key always exists, so map first and
  // let the wire-up below render it.
  if (status === 'success' && accountOutcome === 'exists') {
    status = 'success-existing'
  }
  // On a validation failure the same `ref` query carries the field list, not a
  // ticket code. Never render that as a ticket.
  var hasCode = status !== 'invalid' && /^[A-Za-z0-9._-]{1,64}$/.test(code)
  var eventSlug = (params.get('event') || '').trim()
  var flyerOnly = !hasCode && /^[a-z0-9-]{1,80}$/i.test(eventSlug)
  var context = null
  var inviterName = ''

  /**
   * Anonymous flyer reach counter (board direction 2026-12-02). Sends the
   * event + channel only; no ticket, name, photo or contact leaves the page.
   * sendBeacon keeps the row even when the download navigates away.
   */
  function trackFlyer(channel) {
    try {
      var key = (context && context.event && context.event.slug) || eventSlug
      if (!api || !key) return
      var payload = JSON.stringify({ event: key, channel: channel })
      if (navigator.sendBeacon) {
        navigator.sendBeacon(
          api + '/api/public/flyer-generated',
          new Blob([payload], { type: 'text/plain' }),
        )
        return
      }
      fetch(api + '/api/public/flyer-generated', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: payload,
        keepalive: true,
      }).catch(function () {})
    } catch (_error) {}
  }

  var titleEl = document.getElementById('afc-confirm-title')
  var copyEl = document.getElementById('afc-confirm-copy')
  var codeEls = [
    document.getElementById('afc-ticket-ref'),
    document.getElementById('afc-ticket-code'),
  ]
  var statusEl = document.getElementById('afc-ticket-status')
  var codeStrip = document.querySelector('.confirm-ticket-strip')
  var fallbackEl = document.getElementById('afc-confirm-fallback')
  var ticketCard = document.getElementById('afc-ticket-card')
  var inviteCard = document.getElementById('afc-invite-card')
  var flyerCard = document.getElementById('afc-flyer-card')
  // Fail-visible (Dec 2026): a valid ticket code shows Invite + Flyer from
  // the first executable line, so no later hiccup can strand a successful
  // registration without them. Genuinely unknown codes are hidden again
  // by the context 404 path (showTicketNotFound).
  if (hasCode) {
    if (inviteCard) inviteCard.hidden = false
    if (flyerCard) flyerCard.hidden = false
  }
  var qrImg = document.getElementById('afc-confirm-qr')
  var qrPlaceholder = document.getElementById('afc-qr-placeholder')
  var calendarLink = document.getElementById('afc-calendar-link')
  var googleLink = document.getElementById('afc-google-calendar')
  var outlookLink = document.getElementById('afc-cal-outlook')
  var officeLink = document.getElementById('afc-cal-office')
  var yahooLink = document.getElementById('afc-cal-yahoo')
  var calendarToggle = document.getElementById('afc-calendar-toggle')
  var calendarMenu = document.getElementById('afc-calendar-menu')
  var eventTitleEl = document.getElementById('afc-event-title')
  var eventDateEl = document.getElementById('afc-event-date')
  var eventLocationEl = document.getElementById('afc-event-location')
  var inviterEl = document.getElementById('afc-inviter-name')
  var inviteRows = document.getElementById('afc-invite-rows')
  var inviteTemplate = document.getElementById('afc-invite-row-template')
  var inviteCloud = document.getElementById('afc-invite-api-cloud')
  var inviteCloudHint = document.getElementById('afc-invite-cloud-hint')
  var inviteConsent = document.getElementById('afc-invite-consent')
  var inviteModeNote = document.getElementById('afc-invite-mode-note')
  var membershipContinue = document.getElementById('afc-membership-continue')

  /**
   * Friendly names for the portal's field keys (AFC-1350). The server returns
   * a field list on a 400; the confirmation page names what needs attention
   * instead of showing a generic "check the form" line.
   */
  var FIELD_LABELS = {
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
        var label = FIELD_LABELS[field]
        if (label && labels.indexOf(label) === -1) labels.push(label)
      })
    return labels
  }

  var states = {
    success: [
      'You’re registered.',
      'Your place at the Youth Summit + Teen Camp 2026 is reserved. Keep your ticket code for check-in.',
    ],
    // AFC-1454: an existing member just re-registered. Their login already
    // exists, so the form password was not applied — the emailed one-time
    // link is the way in.
    'success-existing': [
      'You’re registered — and your member login already exists.',
      params.urlParams.get('passwordlink') === '1'
        ? 'We did NOT overwrite your password. We emailed you a secure one-time link — open it to set your password, then sign in at office.afcokearo.org/login with your email and that new password.'
        : 'Your password was not changed. If you need a new one, choose “Forgot password?” at office.afcokearo.org/login and we email you a secure link.',
    ],
    waitlisted: [
      'You’re on the waitlist.',
      'The event is full. We saved your details and will contact you if a place opens.',
    ],
    invalid: [
      'We couldn’t complete that registration.',
      'Please check the form fields and try again, or contact the church office.',
    ],
    'consent-required': [
      'Guardian consent is required.',
      'A parent or guardian must confirm a teen registration.',
    ],
    closed: [
      'Registration is closed.',
      'Please contact the church office if you need help.',
    ],
    'membership-exists': [
      'You may already be a member.',
      'Sign in at office.afcokearo.org/login to review your details and finish the event registration there. Otherwise contact the church office so we link the right record.',
    ],
    'verification-failed': [
      'Verification did not pass.',
      'Please reload the page and complete the verification again.',
    ],
    'event-error': [
      'Your membership was saved, but the event place was not confirmed.',
      'Sign in at office.afcokearo.org/login to finish your event registration. Your membership details are already saved.',
    ],
    error: ['Something went wrong.', 'Please try again in a moment.'],
  }

  function showStatus(el, message, isError) {
    if (!el) return
    el.textContent = message || ''
    el.hidden = !message
    if (el.classList.contains('invite-row__status')) {
      el.style.color = isError ? 'var(--afc-danger-600)' : 'var(--afc-status-success)'
    }
  }

  function setCode(value) {
    codeEls.forEach(function (el) {
      if (el) el.textContent = value || '—'
    })
  }

  function hideTicketSections() {
    document.querySelectorAll('[data-requires-ticket]').forEach(function (el) {
      el.hidden = true
    })
    if (codeStrip) codeStrip.hidden = true
  }

  function showTicketSections() {
    if (ticketCard) ticketCard.hidden = false
  }

  /**
   * A ticket code that does not exist in this deployment must not inherit the
   * static Pathway event copy or flyer. Hide every event-specific section and
   * state the problem instead of showing another event's branding.
   */
  function showTicketNotFound() {
    hideTicketSections()
    if (ticketCard) ticketCard.hidden = true
    if (qrImg) qrImg.hidden = true
    if (qrPlaceholder) qrPlaceholder.hidden = false
    if (inviteCard) inviteCard.hidden = true
    if (flyerCard) flyerCard.hidden = true
    if (eventTitleEl) eventTitleEl.textContent = ''
    if (eventDateEl) eventDateEl.textContent = ''
    if (eventLocationEl) eventLocationEl.textContent = ''
    if (statusEl) statusEl.textContent = ''
    if (titleEl) titleEl.textContent = 'Ticket not found.'
    if (copyEl) {
      copyEl.textContent =
        'This ticket code is not recognised for this event. Check the link in your confirmation email or contact the church office.'
    }
    if (fallbackEl) {
      fallbackEl.textContent = ''
      fallbackEl.hidden = true
    }
  }

  function formatDate(value) {
    if (!value) return ''
    var date = new Date(value)
    if (isNaN(date.getTime())) return ''
    return date.toLocaleDateString('en-NG', {
      timeZone: 'Africa/Lagos',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  }

  function formatDateRange(start, end) {
    var s = formatDate(start)
    var e = formatDate(end)
    if (!s) return 'Dec 25–28, 2026'
    if (!e || s === e) return s
    return s + ' – ' + e
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function calendarIso(value) {
    var date = new Date(value)
    if (isNaN(date.getTime())) return ''
    return date.toISOString()
  }

  function compactDate(value) {
    return value.replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  }

  function updateCalendar() {
    if (calendarLink && hasCode) {
      calendarLink.href = api + '/api/tickets/ics/' + encodeURIComponent(code)
    }
    if (!context || !context.event || !context.event.start_at) return

    var startIso = calendarIso(context.event.start_at)
    var endIso = calendarIso(context.event.end_at)
    if (!endIso) {
      var endDateObj = new Date(context.event.start_at)
      endDateObj.setHours(endDateObj.getHours() + 3)
      endIso = calendarIso(endDateObj)
    }
    var startCompact = compactDate(startIso)
    var endCompact = compactDate(endIso)
    var text = context.event.title || 'PATHWAY — Youth Summit + Teen Camp 2026'
    var details = 'PATHWAY — Youth Summit + Teen Camp 2026. Free. Register at ' + eventUrl
    var location =
      context.event.location ||
      'Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro'

    if (googleLink) {
      // The slash between the dates is literal. encodeURIComponent would turn
      // it into %2F, which Google Calendar does not parse, so the page opened
      // with no event prefilled.
      googleLink.href =
        'https://calendar.google.com/calendar/render' +
        '?action=TEMPLATE' +
        '&text=' +
        encodeURIComponent(text) +
        '&dates=' +
        startCompact +
        '/' +
        endCompact +
        '&details=' +
        encodeURIComponent(details) +
        '&location=' +
        encodeURIComponent(location) +
        '&ctz=Africa/Lagos'
    }

    if (outlookLink || officeLink) {
      var outlookQuery =
        '?path=%2Fcalendar%2Faction%2Fcompose' +
        '&rru=addevent' +
        '&startdt=' +
        encodeURIComponent(startIso) +
        '&enddt=' +
        encodeURIComponent(endIso) +
        '&subject=' +
        encodeURIComponent(text) +
        '&body=' +
        encodeURIComponent(details) +
        '&location=' +
        encodeURIComponent(location)
      if (outlookLink) {
        outlookLink.href =
          'https://outlook.live.com/calendar/0/deeplink/compose' + outlookQuery
      }
      if (officeLink) {
        officeLink.href =
          'https://outlook.office.com/calendar/0/deeplink/compose' + outlookQuery
      }
    }

    if (yahooLink) {
      yahooLink.href =
        'https://calendar.yahoo.com/?v=60&view=d&type=20' +
        '&title=' +
        encodeURIComponent(text) +
        '&st=' +
        startCompact +
        '&et=' +
        endCompact +
        '&desc=' +
        encodeURIComponent(details) +
        '&in_loc=' +
        encodeURIComponent(location)
    }
  }

  function applyContext(data) {
    context = data
    inviterName = (data.inviter_name || '').trim()
    if (inviterEl) inviterEl.textContent = inviterName || 'you'
    if (eventTitleEl) eventTitleEl.textContent = data.event.title
    if (eventDateEl)
      eventDateEl.textContent = formatDateRange(data.event.start_at, data.event.end_at)
    if (eventLocationEl)
      eventLocationEl.textContent =
        data.event.location ||
        'Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro'
    if (statusEl && data.status) {
      statusEl.textContent =
        status === 'waitlisted'
          ? 'Waitlisted'
          : data.status === 'confirmed' || data.status === 'pending'
            ? 'Confirmed'
            : data.status
    }
    if (fallbackEl) fallbackEl.hidden = true
    if (inviteCloud) {
      var cloudAvailable = data.whatsapp_invite_available === true
      inviteCloud.disabled = !cloudAvailable
      if (inviteCloudHint) {
        inviteCloudHint.textContent = cloudAvailable
          ? 'Sends an approved Apostolic Faith Church template from the church'
          : 'Pending Meta approval — use My WhatsApp'
      }
      if (!cloudAvailable && inviteCloud.checked) {
        var personal = document.querySelector(
          'input[name="afc-invite-api"][value="personal"]',
        )
        if (personal) personal.checked = true
      }
    }
    if (data.open === false) {
      if (titleEl) titleEl.textContent = 'This event has ended.'
      if (copyEl) copyEl.textContent = 'The flyer creator closed when the event ended.'
      var flyerControls = document.querySelector('.flyer-controls')
      if (flyerControls) flyerControls.hidden = true
    }
    updateCalendar()
    if (!flyerOnly && inviteCard) inviteCard.hidden = false
    if (flyerCard) flyerCard.hidden = false
    setPublicFlyerLink(data.event && data.event.slug)
    applyFlyerTemplate(data.flyer)
    prefillFlyer()
    if (!flyerOnly) ensureInviteRow()
  }

  function setPublicFlyerLink(slug) {
    var link = document.getElementById('afc-flyer-public-link')
    if (!link) return
    var value = slug || eventSlug
    link.href = value
      ? '/register/confirmation/?event=' + encodeURIComponent(value)
      : '/register/confirmation/'
  }

  function contextUrl() {
    if (!api) return ''
    if (hasCode) {
      return api + '/api/tickets/context?code=' + encodeURIComponent(code)
    }
    if (eventSlug) {
      return api + '/api/tickets/flyer-context?event=' + encodeURIComponent(eventSlug)
    }
    return ''
  }

  function loadContext() {
    var url = contextUrl()
    if (!url) return
    fetch(url, {
      headers: { Accept: 'application/json' },
    })
      .then(function (response) {
        if (!response.ok) {
          var error = new Error('context unavailable')
          error.status = response.status
          throw error
        }
        return response.json()
      })
      .then(function (body) {
        if (body && body.data) applyContext(body.data)
      })
      .catch(function (error) {
        if (error && error.status === 404) {
          showTicketNotFound()
          return
        }
        // One retry: a challenge or blip often clears on the second attempt.
        // After that keep everything visible: the server-rendered code and QR,
        // the default invite row and the default flyer all work without the
        // context payload. Hiding the ticket strip here is what produced the
        // "blank" confirmation page.
        if (!loadContext.retried) {
          loadContext.retried = true
          setTimeout(loadContext, 8000)
          return
        }
        if (fallbackEl) {
          fallbackEl.textContent =
            'Live event details could not load. Your ticket code above is still valid: refresh the page or use the link in your confirmation email.'
          fallbackEl.hidden = false
        }
      })
  }

  function combinePhone(country, local) {
    var countryDigits = String(country || '+234').replace(/\D/g, '')
    var localDigits = String(local || '').replace(/\D/g, '')
    if (!localDigits) return ''
    if (localDigits.indexOf('00') === 0) localDigits = localDigits.slice(2)
    if (
      localDigits.indexOf(countryDigits) === 0 &&
      localDigits.length >= countryDigits.length + 7
    ) {
      return localDigits
    }
    if (localDigits.charAt(0) === '0') localDigits = localDigits.slice(1)
    return countryDigits + localDigits
  }

  function inviteLine(name) {
    var event = context ? context.event : null
    var eventName = event ? event.title : 'PATHWAY — Youth Summit + Teen Camp 2026'
    var date = event ? formatDateRange(event.start_at, event.end_at) : 'Dec 25–28, 2026'
    var location = event
      ? event.location || 'Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro'
      : 'Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro'
    var who = inviterName || 'A friend'
    return (
      'Hi ' +
      (name || 'there') +
      ',\n\n' +
      who +
      ' invited you to ' +
      eventName +
      '.\n' +
      date +
      ' · ' +
      location +
      '\nFree — no fees.\n\n' +
      'Register here: ' +
      eventUrl +
      '\n\n— ' +
      who
    )
  }

  function rowValue(row, field) {
    var input = row.querySelector('[data-field="' + field + '"]')
    return input ? input.value.trim() : ''
  }

  function inviteApiMode() {
    var checked = document.querySelector('input[name="afc-invite-api"]:checked')
    return checked ? checked.value : 'personal'
  }

  function inviteWhatsapp(row) {
    if (inviteApiMode() === 'cloud') return inviteWhatsappCloud(row)
    var name = rowValue(row, 'name')
    var country = rowValue(row, 'country')
    var phone = combinePhone(country, rowValue(row, 'phone'))
    var status = row.querySelector('.invite-row__status')
    if (!name) return showStatus(status, 'Add your friend’s name first.', true)
    if (phone.length < 8) return showStatus(status, 'Add a valid WhatsApp number.', true)
    var message = inviteLine(name)
    window.open(
      'https://wa.me/' + phone + '?text=' + encodeURIComponent(message),
      '_blank',
      'noopener',
    )
    showStatus(status, 'WhatsApp opened with your invitation ready to send.', false)
  }

  function inviteWhatsappCloud(row) {
    var name = rowValue(row, 'name')
    var phone = combinePhone(rowValue(row, 'country'), rowValue(row, 'phone'))
    var status = row.querySelector('.invite-row__status')
    var button = row.querySelector('[data-action="whatsapp"]')
    if (!name) return showStatus(status, 'Add your friend’s name first.', true)
    if (phone.length < 8) return showStatus(status, 'Add a valid WhatsApp number.', true)
    if (!inviteConsent || !inviteConsent.checked) {
      return showStatus(status, 'Confirm your friend’s permission first.', true)
    }
    if (!inviteCloud || inviteCloud.disabled) {
      return showStatus(
        status,
        'Church WhatsApp is pending Meta approval. Switch to My WhatsApp.',
        true,
      )
    }
    if (!api) {
      return showStatus(status, 'Invitations are not available right now.', true)
    }
    if (button) button.disabled = true
    showStatus(status, 'Sending from the church WhatsApp…', false)
    fetch(api + '/api/tickets/whatsapp-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        code: code,
        invitee_name: name,
        invitee_phone: phone,
      }),
    })
      .then(function (response) {
        return response
          .json()
          .catch(function () {
            return {}
          })
          .then(function (body) {
            if (!response.ok) {
              var code =
                (body && body.data && body.data.code) ||
                (body && body.code) ||
                'send_failed'
              throw new Error(code)
            }
            return body
          })
      })
      .then(function () {
        showStatus(status, 'Sent from the church WhatsApp.', false)
      })
      .catch(function (error) {
        if (error && error.message === 'template_not_approved') {
          if (inviteCloud) inviteCloud.disabled = true
          if (inviteCloudHint)
            inviteCloudHint.textContent = 'Pending Meta approval — use My WhatsApp'
          return showStatus(
            status,
            'Church WhatsApp is not approved yet. Switch to My WhatsApp.',
            true,
          )
        }
        showStatus(
          status,
          'Church WhatsApp could not send. Switch to My WhatsApp and try again.',
          true,
        )
      })
      .finally(function () {
        if (button) button.disabled = false
      })
  }

  function inviteEmail(row) {
    var name = rowValue(row, 'name')
    var email = rowValue(row, 'email')
    var status = row.querySelector('.invite-row__status')
    var button = row.querySelector('[data-action="email"]')
    if (!name) return showStatus(status, 'Add your friend’s name first.', true)
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return showStatus(status, 'Add a valid email address.', true)
    if (!api) return showStatus(status, 'Invitations are not available right now.', true)
    if (button) button.disabled = true
    showStatus(status, 'Sending…', false)
    fetch(api + '/api/tickets/email-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        code: code,
        invitee_name: name,
        invitee_email: email,
      }),
    })
      .then(function (response) {
        if (!response.ok) throw new Error('send failed')
        return response.json()
      })
      .then(function () {
        showStatus(status, 'Email sent to ' + email + '.', false)
      })
      .catch(function () {
        showStatus(status, 'The email could not be sent. Try again shortly.', true)
      })
      .finally(function () {
        if (button) button.disabled = false
      })
  }

  // One starter row even before the context payload arrives: inviting a
  // friend needs no server data (the invite text already falls back to the
  // static event copy). Guarded so the context arrival never doubles it.
  function ensureInviteRow() {
    if (!inviteTemplate || !inviteRows) return
    if (inviteRows.children.length > 0) return
    addInviteRow()
  }

  function addInviteRow() {
    if (!inviteTemplate || !inviteRows) return
    var row = inviteTemplate.content.firstElementChild.cloneNode(true)
    row.querySelector('[data-action="remove"]').addEventListener('click', function () {
      row.remove()
    })
    row.querySelector('[data-action="whatsapp"]').addEventListener('click', function () {
      inviteWhatsapp(row)
    })
    row.querySelector('[data-action="email"]').addEventListener('click', function () {
      inviteEmail(row)
    })
    inviteRows.appendChild(row)
  }

  function emailEveryone() {
    var rows = inviteRows ? Array.prototype.slice.call(inviteRows.children) : []
    rows.reduce(function (chain, row) {
      return chain.then(function () {
        return new Promise(function (resolve) {
          var email = rowValue(row, 'email')
          if (!email) return resolve()
          inviteEmail(row)
          setTimeout(resolve, 900)
        })
      })
    }, Promise.resolve())
  }

  // --- Flyer generator ----------------------------------------------------

  var canvas = document.getElementById('afc-flyer-canvas')
  var photoInput = document.getElementById('afc-flyer-photo')
  var nameInput = document.getElementById('afc-flyer-name')
  var roleInput = document.getElementById('afc-flyer-role')
  var flyerStatus = document.getElementById('afc-flyer-status')
  var designSelect = document.getElementById('afc-flyer-design')
  var bgInput = document.getElementById('afc-flyer-bg')
  var photo = null
  var seal = null
  var logoImage = null
  var backgroundImage = null
  var nameWrap = false
  var roleWrap = false
  var design = (designSelect && designSelect.value) || 'night'
  // Admin flyer presets (font pair + composition). `classic` is the historical
  // look; both are applied before drawFlyer() runs.
  var fontPreset = 'classic'
  var layoutPreset = 'classic'
  var displayFont = 'Fraunces, Georgia, serif'
  var bodyFont = 'Figtree, Arial, sans-serif'

  function applyTypography() {
    if (fontPreset === 'modern') {
      displayFont = 'Figtree, Arial, sans-serif'
      bodyFont = 'Figtree, Arial, sans-serif'
    } else if (fontPreset === 'editorial') {
      displayFont = 'Fraunces, Georgia, serif'
      bodyFont = 'Fraunces, Georgia, serif'
    } else {
      displayFont = 'Fraunces, Georgia, serif'
      bodyFont = 'Figtree, Arial, sans-serif'
    }
  }

  var customColors = {
    accent: '#F5BE00',
    background: '#090B19',
    ink: '#FFFFFF',
  }
  // Admin-controlled copy (AFC-1345). The event portal sets these; the public
  // page only adds the photo and name.
  var flyerText = {
    headerText: 'APOSTOLIC FAITH CHURCH · OKE ARO · PATHWAY',
    headline: 'I’m attending',
    title: 'PATHWAY',
    subtitle: '',
    footer1: 'Free entry · All are welcome',
    footer2: 'Register: afcokearo.org/ystc26',
    footer3: '#PATHWAY2026',
    showDate: true,
    showLocation: true,
    showFreeEntry: true,
    showInviteLine: true,
    dateText: '',
    locationText: '',
    freeText: '',
    inviteText: '',
    rolePlaceholder: 'Role or company',
    showRoleField: true,
    logoBackground: true,
  }
  if (canvas && sealUrl) {
    seal = new Image()
    seal.onload = function () {
      drawFlyer()
    }
    seal.src = sealUrl
  }

  function roundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.arcTo(x + width, y, x + width, y + height, radius)
    ctx.arcTo(x + width, y + height, x, y + height, radius)
    ctx.arcTo(x, y + height, x, y, radius)
    ctx.arcTo(x, y, x + width, y, radius)
    ctx.closePath()
  }

  function drawImageCover(ctx, image, x, y, width, height) {
    var scale = Math.max(width / image.width, height / image.height)
    var drawWidth = image.width * scale
    var drawHeight = image.height * scale
    ctx.drawImage(
      image,
      x + (width - drawWidth) / 2,
      y + (height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    )
  }

  function fitText(ctx, text, maxWidth, startSize, fontFamily, minSize) {
    var floor = minSize || 28
    var size = startSize
    while (size > floor) {
      ctx.font = '400 ' + size + 'px ' + fontFamily
      if (ctx.measureText(text).width <= maxWidth) return size
      size -= 2
    }
    ctx.font = '400 ' + floor + 'px ' + fontFamily
    return floor
  }

  function truncateLine(ctx, text, maxWidth, fontSize, fontFamily) {
    var value = String(text || '')
    if (ctx.measureText(value).width <= maxWidth) return value
    var ellipsis = String.fromCharCode(8230)
    while (value.length > 0) {
      value = value.slice(0, -1)
      if (ctx.measureText(value + ellipsis).width <= maxWidth) return value + ellipsis
    }
    return ellipsis
  }

  function wrapLines(ctx, text, maxWidth, fontSize, fontFamily, maxLines) {
    ctx.font = '400 ' + fontSize + 'px ' + fontFamily
    var words = String(text || '')
      .split(/\s+/)
      .filter(Boolean)
    var lines = []
    var current = ''
    words.forEach(function (word) {
      var candidate = current ? current + ' ' + word : word
      if (ctx.measureText(candidate).width <= maxWidth || current === '') {
        current = candidate
      } else {
        lines.push(current)
        current = word
      }
    })
    if (current) lines.push(current)
    return lines.length <= maxLines ? lines : null
  }

  function fitWrapped(ctx, text, maxWidth, startSize, fontFamily, maxLines, minSize) {
    var floor = minSize || 20
    var size = startSize
    while (size >= floor) {
      var lines = wrapLines(ctx, text, maxWidth, size, fontFamily, maxLines)
      if (lines) return { size: size, lines: lines }
      size -= 2
    }
    var fallback = wrapLines(ctx, text, maxWidth, floor, fontFamily, 99) || [
      String(text || ''),
    ]
    if (fallback.length > maxLines) fallback = fallback.slice(0, maxLines)
    ctx.font = '400 ' + floor + 'px ' + fontFamily
    fallback = fallback.map(function (line) {
      return truncateLine(ctx, line, maxWidth, floor, fontFamily)
    })
    return { size: floor, lines: fallback }
  }

  function normalizeHex(value, fallback) {
    var hex = typeof value === 'string' ? value.trim() : ''
    return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : fallback
  }

  function hexToRgba(hex, alpha) {
    var value = String(hex || '').replace('#', '')
    if (!/^[0-9a-fA-F]{6}$/.test(value)) value = 'FFFFFF'
    var r = parseInt(value.slice(0, 2), 16)
    var g = parseInt(value.slice(2, 4), 16)
    var b = parseInt(value.slice(4, 6), 16)
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')'
  }

  function designPalette() {
    if (design === 'custom') {
      return {
        bg: customColors.background,
        ink: customColors.ink,
        muted: hexToRgba(customColors.ink, 0.72),
        accent: customColors.accent,
        plate1: hexToRgba(customColors.accent, 0.14),
        plate2: hexToRgba(customColors.accent, 0.24),
        grid: hexToRgba(customColors.accent, 0.1),
        scrim: 'rgba(0,0,0,0.45)',
        placeholderInk: hexToRgba(customColors.ink, 0.38),
        placeholderDot: hexToRgba(customColors.ink, 0.16),
      }
    }
    if (design === 'gold') {
      return {
        bg: '#1A1200',
        ink: '#FFF8E1',
        muted: '#F3E3B0',
        accent: '#FFC928',
        plate1: '#2A1E00',
        plate2: '#4A3200',
        grid: 'rgba(255,255,255,0.10)',
        scrim: 'rgba(0,0,0,0.45)',
        placeholderInk: 'rgba(255,255,255,0.38)',
        placeholderDot: 'rgba(255,255,255,0.16)',
      }
    }
    if (design === 'light') {
      return {
        bg: '#F7F3E8',
        ink: '#14131A',
        muted: '#5B5666',
        accent: '#A97B00',
        plate1: '#E7DFC9',
        plate2: '#D9CDAE',
        grid: 'rgba(0,0,0,0.06)',
        scrim: 'rgba(255,255,255,0.62)',
        placeholderInk: 'rgba(0,0,0,0.42)',
        placeholderDot: 'rgba(0,0,0,0.18)',
      }
    }
    return {
      bg: '#090B19',
      ink: '#FFFFFF',
      muted: '#D4DDEE',
      accent: '#F5BE00',
      plate1: '#1E2029',
      plate2: '#29186B',
      grid: 'rgba(255,255,255,0.10)',
      scrim: 'rgba(0,0,0,0.45)',
      placeholderInk: 'rgba(255,255,255,0.38)',
      placeholderDot: 'rgba(255,255,255,0.16)',
    }
  }

  function initialsFor(name) {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (part) {
        return part.charAt(0).toUpperCase()
      })
      .join('')
  }

  function drawFlyer() {
    if (!canvas) return
    var ctx = canvas.getContext('2d')
    var width = canvas.width
    var height = canvas.height
    var palette = designPalette()
    var name = (nameInput ? nameInput.value.trim() : '') || 'Your Name'
    var roleVisible = roleInput && roleInput.closest('.afc-field')
    // A hidden Role field (showRoleField === false on the portal) contributes
    // no text: falling back to the placeholder here would print
    // "Role or company" on every flyer after the admin hid the field. An
    // empty visible field draws nothing for the same reason — the
    // placeholder is a hint, never content.
    var roleFieldHidden = flyerText.showRoleField === false
    var role =
      !roleFieldHidden && roleInput && (!roleVisible || !roleVisible.hidden)
        ? roleInput.value.trim()
        : ''
    var eventTitle =
      (context && context.event && context.event.title) || 'Youth Summit + Teen Camp 2026'
    var eventDate = context
      ? formatDateRange(context.event.start_at, context.event.end_at)
      : 'Dec 25–28, 2026'
    var location =
      (context && context.event && context.event.location) ||
      'Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro'

    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = palette.bg
    ctx.fillRect(0, 0, width, height)

    if (backgroundImage) {
      drawImageCover(ctx, backgroundImage, 0, 0, width, height)
      // Gradient scrim (Dec 2026): the flat 45% wash buried the event
      // photo and read as a plain colour block. Light at the top keeps
      // the image present; depth at the bottom grounds the text column.
      var scrim = ctx.createLinearGradient(0, 0, 0, height)
      scrim.addColorStop(0, 'rgba(0,0,0,0.22)')
      scrim.addColorStop(0.45, 'rgba(0,0,0,0.18)')
      scrim.addColorStop(1, 'rgba(0,0,0,0.62)')
      ctx.fillStyle = scrim
      ctx.fillRect(0, 0, width, height)
      var topScrim = ctx.createLinearGradient(0, 0, 0, 330)
      topScrim.addColorStop(0, 'rgba(0,0,0,0.42)')
      topScrim.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = topScrim
      ctx.fillRect(0, 0, width, 330)
    } else {
      if (design !== 'light') {
        var gold = ctx.createRadialGradient(160, 950, 20, 160, 950, 600)
        gold.addColorStop(0, 'rgba(245,190,0,0.36)')
        gold.addColorStop(1, 'rgba(245,190,0,0)')
        ctx.fillStyle = gold
        ctx.fillRect(0, 0, width, height)

        var blue = ctx.createRadialGradient(940, 90, 10, 940, 90, 560)
        blue.addColorStop(0, 'rgba(26,99,180,0.50)')
        blue.addColorStop(1, 'rgba(26,99,180,0)')
        ctx.fillStyle = blue
        ctx.fillRect(0, 0, width, height)
      }
      ctx.strokeStyle = palette.grid
      ctx.lineWidth = 1
      for (var gridX = 60; gridX < width; gridX += 90) {
        ctx.beginPath()
        ctx.moveTo(gridX, 0)
        ctx.lineTo(gridX, height)
        ctx.stroke()
      }
      for (var gridY = 90; gridY < height; gridY += 90) {
        ctx.beginPath()
        ctx.moveTo(0, gridY)
        ctx.lineTo(width, gridY)
        ctx.stroke()
      }
    }

    ctx.textAlign = 'left'
    if (flyerText.headerText) {
      var headerSize = fitText(ctx, flyerText.headerText, 740, 24, bodyFont, 18)
      ctx.fillStyle = palette.accent
      ctx.font = '600 ' + headerSize + 'px ' + bodyFont
      var headerValue = flyerText.headerText
      if (ctx.measureText(headerValue).width > 740) {
        headerValue = truncateLine(ctx, headerValue, 740, headerSize, bodyFont)
      }
      ctx.fillText(headerValue, 84, 78)
    }

    var headlineSize = fitText(ctx, flyerText.headline, 912, 58, displayFont, 28)
    ctx.fillStyle = palette.ink
    ctx.font = '400 ' + headlineSize + 'px ' + displayFont
    var headlineValue = flyerText.headline
    if (ctx.measureText(headlineValue).width > 912) {
      headlineValue = truncateLine(ctx, headlineValue, 912, headlineSize, displayFont)
    }
    ctx.textAlign = layoutPreset === 'centred' ? 'center' : 'left'
    ctx.fillText(headlineValue, layoutPreset === 'centred' ? width / 2 : 84, 162)

    var titleSize = fitText(ctx, flyerText.title, 912, 90, displayFont, 42)
    ctx.fillStyle = palette.accent
    ctx.font = '400 ' + titleSize + 'px ' + displayFont
    var titleValue = flyerText.title
    if (ctx.measureText(titleValue).width > 912) {
      titleValue = truncateLine(ctx, titleValue, 912, titleSize, displayFont)
    }
    ctx.textAlign = layoutPreset === 'centred' ? 'center' : 'left'
    ctx.fillText(titleValue, layoutPreset === 'centred' ? width / 2 : 84, 246)
    ctx.fillStyle = palette.accent
    ctx.fillRect(layoutPreset === 'centred' ? width / 2 - 60 : 84, 262, 120, 6)
    ctx.textAlign = 'left'

    var subtitleText = flyerText.subtitle || eventTitle
    var subtitleSize = fitText(ctx, subtitleText, 908, 28, bodyFont, 18)
    ctx.fillStyle = palette.muted
    ctx.font = '400 ' + subtitleSize + 'px ' + bodyFont
    var subtitleValue = subtitleText
    if (ctx.measureText(subtitleValue).width > 908) {
      subtitleValue = truncateLine(ctx, subtitleValue, 908, subtitleSize, bodyFont)
    }
    ctx.textAlign = layoutPreset === 'centred' ? 'center' : 'left'
    ctx.fillText(subtitleValue, layoutPreset === 'centred' ? width / 2 : 88, 292)
    ctx.textAlign = 'left'

    // Square portrait plate (the flyer itself is square, 1080 × 1080).
    var px = layoutPreset === 'mirror' ? 566 : 84
    var py = 330
    var pw = 430
    var ph = 430
    ctx.save()
    roundRect(ctx, px, py, pw, ph, 24)
    ctx.clip()
    if (photo) {
      drawImageCover(ctx, photo, px, py, pw, ph)
    } else {
      var plate = ctx.createLinearGradient(px, py, px + pw, py + ph)
      plate.addColorStop(0, palette.plate1)
      plate.addColorStop(1, palette.plate2)
      ctx.fillStyle = plate
      ctx.fillRect(px, py, pw, ph)
      ctx.fillStyle = palette.placeholderDot
      ctx.beginPath()
      ctx.arc(px + pw / 2, py + ph / 2 - 24, 96, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = palette.placeholderInk
      ctx.font = '400 120px Fraunces, Georgia, serif'
      ctx.textAlign = 'center'
      ctx.fillText(initialsFor(name) || 'AFC', px + pw / 2, py + ph / 2 + 34)
      ctx.textAlign = 'left'
    }
    ctx.restore()
    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 3
    roundRect(ctx, px, py, pw, ph, 24)
    ctx.stroke()

    // Right-hand text column. Keep the page margin identical on both sides:
    // the plate starts at 84 and the column ends at 996 (1080 - 84).
    var colX = layoutPreset === 'mirror' ? 84 : 556
    var colW = 440
    var colRight = colX + colW
    var colTextX = layoutPreset === 'centred' ? colX + colW / 2 : colX
    var colAlign = layoutPreset === 'centred' ? 'center' : 'left'
    var textY = 410

    var nameFont = displayFont
    var nameFit
    if (nameWrap) {
      nameFit = fitWrapped(ctx, name, colW, 46, nameFont, 2, 18)
    } else {
      var singleNameSize = fitText(ctx, name, colW, 54, nameFont, 18)
      ctx.font = '400 ' + singleNameSize + 'px ' + nameFont
      nameFit =
        ctx.measureText(name).width <= colW
          ? { size: singleNameSize, lines: [name] }
          : fitWrapped(ctx, name, colW, 46, nameFont, 2, 18)
    }
    ctx.fillStyle = palette.ink
    ctx.font = '400 ' + nameFit.size + 'px ' + nameFont
    ctx.textAlign = colAlign
    nameFit.lines.forEach(function (line, index) {
      ctx.fillText(line, colTextX, textY + index * nameFit.size)
    })
    textY += nameFit.lines.length * nameFit.size + 12

    if (role !== '') {
      var roleFont = bodyFont
      var roleFit
      if (roleWrap) {
        roleFit = fitWrapped(ctx, role, colW, 22, roleFont, 2, 14)
      } else {
        var singleRoleSize = fitText(ctx, role, colW, 28, roleFont, 16)
        ctx.font = '400 ' + singleRoleSize + 'px ' + roleFont
        roleFit =
          ctx.measureText(role).width <= colW
            ? { size: singleRoleSize, lines: [role] }
            : fitWrapped(ctx, role, colW, 20, roleFont, 2, 14)
      }
      ctx.fillStyle = palette.muted
      ctx.font = '400 ' + roleFit.size + 'px ' + roleFont
      ctx.textAlign = colAlign
      roleFit.lines.forEach(function (line, index) {
        ctx.fillText(line, colTextX, textY + index * (roleFit.size + 2))
      })
      textY += roleFit.lines.length * (roleFit.size + 2) + 14
    }

    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(colX, textY)
    ctx.lineTo(colRight, textY)
    ctx.stroke()
    textY += 30

    function drawFact(value, color, startSize, maxLines, minSize) {
      var fit = fitWrapped(ctx, value, colW, startSize, bodyFont, maxLines, minSize)
      ctx.fillStyle = color
      ctx.font = '400 ' + fit.size + 'px ' + bodyFont
      ctx.textAlign = colAlign
      fit.lines.forEach(function (line, index) {
        ctx.fillText(line, colTextX, textY + index * (fit.size + 2))
      })
      textY += fit.lines.length * (fit.size + 2) + 6
    }

    if (flyerText.showDate !== false) {
      drawFact(flyerText.dateText || eventDate, palette.ink, 26, 2, 16)
    }
    if (flyerText.showLocation !== false) {
      drawFact(flyerText.locationText || location, palette.muted, 24, 2, 14)
    }
    if (flyerText.showFreeEntry !== false) {
      drawFact(flyerText.freeText || 'Free entry', palette.accent, 24, 2, 14)
    }
    if (flyerText.showInviteLine !== false) {
      drawFact(
        flyerText.inviteText || 'Come and bring a friend.',
        palette.muted,
        22,
        2,
        14,
      )
    }

    // The footer rule moves only if the facts genuinely need the space; the
    // page margin remains 84 on both sides.
    ctx.textAlign = 'left'
    var footerRuleY = Math.max(820, textY + 12)
    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(84, footerRuleY)
    ctx.lineTo(996, footerRuleY)
    ctx.stroke()

    function drawFooterLine(text, color, startSize, weight, y) {
      var size = fitText(ctx, text, 912, startSize, bodyFont, 16)
      ctx.fillStyle = color
      ctx.font = (weight || '400') + ' ' + size + 'px ' + bodyFont
      var value = text
      if (ctx.measureText(value).width > 912) {
        value = truncateLine(ctx, value, 912, size, bodyFont)
      }
      ctx.fillText(value, 84, y)
    }

    drawFooterLine(flyerText.footer1, palette.ink, 32, '400', 882)
    drawFooterLine(flyerText.footer2, palette.accent, 30, '600', 938)
    drawFooterLine(flyerText.footer3, palette.muted, 24, '400', 992)

    var mark = logoImage || seal
    if (mark && mark.width > 0 && mark.height > 0) {
      if (flyerText.logoBackground !== false) {
        ctx.fillStyle = 'rgba(255,255,255,0.94)'
        roundRect(ctx, 858, 40, 150, 108, 16)
        ctx.fill()
      }
      var markWidth = 124
      var markHeight = (mark.height / mark.width) * markWidth
      ctx.drawImage(mark, 871, 52 + (84 - markHeight) / 2, markWidth, markHeight)
    }
  }

  function loadFlyerBackground(url) {
    var image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = function () {
      backgroundImage = image
      drawFlyer()
    }
    image.src = url
  }

  function applyFlyerTemplate(template) {
    if (!template || typeof template !== 'object') return
    if (
      template.fontPreset === 'classic' ||
      template.fontPreset === 'modern' ||
      template.fontPreset === 'editorial'
    ) {
      fontPreset = template.fontPreset
    }
    if (
      template.layout === 'classic' ||
      template.layout === 'mirror' ||
      template.layout === 'centred'
    ) {
      layoutPreset = template.layout
    }
    applyTypography()
    if (
      template.design === 'night' ||
      template.design === 'gold' ||
      template.design === 'light' ||
      template.design === 'custom'
    ) {
      design = template.design
    }
    if (template.design === 'custom') {
      customColors.accent = normalizeHex(template.accentColor, customColors.accent)
      customColors.background = normalizeHex(
        template.backgroundColor,
        customColors.background,
      )
      customColors.ink = normalizeHex(template.inkColor, customColors.ink)
    }
    if (typeof template.headline === 'string' && template.headline.trim()) {
      flyerText.headline = template.headline
    }
    if (typeof template.title === 'string' && template.title.trim()) {
      flyerText.title = template.title
    }
    if (typeof template.subtitle === 'string') {
      flyerText.subtitle = template.subtitle
    }
    if (typeof template.footer1 === 'string' && template.footer1.trim()) {
      flyerText.footer1 = template.footer1
    }
    if (typeof template.footer2 === 'string' && template.footer2.trim()) {
      flyerText.footer2 = template.footer2
    }
    if (typeof template.footer3 === 'string' && template.footer3.trim()) {
      flyerText.footer3 = template.footer3
    }
    if (typeof template.headerText === 'string') {
      flyerText.headerText = template.headerText.trim()
    }
    if (typeof template.rolePlaceholder === 'string' && template.rolePlaceholder.trim()) {
      flyerText.rolePlaceholder = template.rolePlaceholder.trim()
    }
    flyerText.showRoleField = template.showRoleField !== false
    flyerText.logoBackground = template.logoBackground !== false
    flyerText.showDate = template.showDate !== false
    flyerText.showLocation = template.showLocation !== false
    flyerText.showFreeEntry = template.showFreeEntry !== false
    flyerText.showInviteLine = template.showInviteLine !== false
    if (typeof template.dateText === 'string') flyerText.dateText = template.dateText
    if (typeof template.locationText === 'string')
      flyerText.locationText = template.locationText
    if (typeof template.freeText === 'string') flyerText.freeText = template.freeText
    if (typeof template.inviteText === 'string')
      flyerText.inviteText = template.inviteText
    nameWrap = template.nameWrap === true
    roleWrap = template.roleWrap === true
    if (typeof template.logoUrl === 'string' && template.logoUrl.trim()) {
      var logo = new Image()
      logo.crossOrigin = 'anonymous'
      logo.onload = function () {
        logoImage = logo
        drawFlyer()
      }
      logo.onerror = function () {
        logoImage = null
        drawFlyer()
      }
      logo.src = template.logoUrl
    } else {
      logoImage = null
    }
    if (typeof template.backgroundUrl === 'string' && template.backgroundUrl) {
      loadFlyerBackground(template.backgroundUrl)
    }
    drawFlyer()
  }

  function prefillFlyer() {
    if (nameInput && !nameInput.value && inviterName) nameInput.value = inviterName
    if (roleInput) {
      roleInput.placeholder = flyerText.rolePlaceholder || 'Role or company'
      var roleField = roleInput.closest('.afc-field')
      if (roleField) roleField.hidden = flyerText.showRoleField === false
    }
    drawFlyer()
  }

  function flyerCaption() {
    return (
      'I’m attending PATHWAY — Youth Summit + Teen Camp 2026, Dec 25–28 at Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro. It’s free. Join me: ' +
      eventUrl
    )
  }

  function flyerFilename() {
    var base = ((nameInput && nameInput.value) || 'afc-pathway').trim()
    return (
      'afc-pathway-' +
      base
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') +
      '.png'
    )
  }

  function downloadFlyer() {
    if (!canvas) return
    canvas.toBlob(function (blob) {
      if (!blob) return
      var url = URL.createObjectURL(blob)
      var link = document.createElement('a')
      link.href = url
      link.download = flyerFilename()
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(function () {
        URL.revokeObjectURL(url)
      }, 1000)
      trackFlyer('download')
      showStatus(flyerStatus, 'Flyer downloaded.', false)
    }, 'image/png')
  }

  function copyCaption() {
    var text = flyerCaption()
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () {
          showStatus(flyerStatus, 'Caption copied.', false)
        },
        function () {
          showStatus(flyerStatus, 'Copy the caption from the preview.', false)
        },
      )
    } else {
      showStatus(flyerStatus, 'Select the caption text to copy it.', false)
    }
  }

  function canShareFlyerFile(file) {
    try {
      return !!(
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      )
    } catch (_error) {
      return false
    }
  }

  function nativeShareFlyer() {
    if (!canvas) return
    canvas.toBlob(function (blob) {
      if (!blob) return
      var file = new File([blob], flyerFilename(), { type: 'image/png' })
      if (canShareFlyerFile(file)) {
        navigator
          .share({
            files: [file],
            title: 'PATHWAY — Youth Summit + Teen Camp 2026',
            text: flyerCaption(),
          })
          .then(
            function () {
              trackFlyer('native')
              showStatus(flyerStatus, 'Flyer shared with the image.', false)
            },
            function (error) {
              if (error && error.name === 'AbortError') return
              downloadFlyer()
              copyCaption()
              showStatus(
                flyerStatus,
                'Sharing was unavailable. The flyer was downloaded and the caption copied — attach the image in your app.',
                false,
              )
            },
          )
      } else {
        downloadFlyer()
        copyCaption()
        showStatus(
          flyerStatus,
          'Flyer downloaded and caption copied. Attach the image in your social app.',
          false,
        )
      }
    }, 'image/png')
  }

  function openNetworkIntent(network) {
    trackFlyer(network)
    var text = flyerCaption()
    var url = eventUrl
    if (network === 'whatsapp') {
      window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener')
      return
    }
    if (network === 'facebook') {
      window.open(
        'https://www.facebook.com/sharer/sharer.php?u=' +
          encodeURIComponent(url) +
          '&quote=' +
          encodeURIComponent(text),
        '_blank',
        'noopener',
      )
      return
    }
    if (network === 'x') {
      window.open(
        'https://twitter.com/intent/tweet?text=' +
          encodeURIComponent(text) +
          '&url=' +
          encodeURIComponent(url),
        '_blank',
        'noopener',
      )
      return
    }
    if (network === 'linkedin') {
      window.open(
        'https://www.linkedin.com/sharing/share-offsite/?url=' + encodeURIComponent(url),
        '_blank',
        'noopener',
      )
      return
    }
    if (network === 'telegram') {
      window.open(
        'https://t.me/share/url?url=' +
          encodeURIComponent(url) +
          '&text=' +
          encodeURIComponent(text),
        '_blank',
        'noopener',
      )
      return
    }
    if (network === 'instagram' || network === 'tiktok') {
      window.open(
        network === 'instagram'
          ? 'https://www.instagram.com/'
          : 'https://www.tiktok.com/upload',
        '_blank',
        'noopener',
      )
    }
  }

  /**
   * Social buttons. On a phone the native sheet is used first so the generated
   * PNG travels with the post; web intents cannot attach a file. Where the
   * browser has no file share, the flyer is downloaded and the intent opens so
   * the user can attach it.
   */
  function shareTo(network) {
    if (!canvas) {
      openNetworkIntent(network)
      return
    }
    canvas.toBlob(function (blob) {
      if (!blob) {
        downloadFlyer()
        openNetworkIntent(network)
        return
      }
      var file = new File([blob], flyerFilename(), { type: 'image/png' })
      if (canShareFlyerFile(file)) {
        navigator
          .share({
            files: [file],
            title: 'PATHWAY — Youth Summit + Teen Camp 2026',
            text: flyerCaption(),
          })
          .then(
            function () {
              trackFlyer('native')
              showStatus(flyerStatus, 'Flyer shared with the image.', false)
            },
            function (error) {
              if (error && error.name === 'AbortError') return
              downloadFlyer()
              openNetworkIntent(network)
              showStatus(
                flyerStatus,
                'Sharing was unavailable. The flyer was downloaded — attach it in the post.',
                false,
              )
            },
          )
        return
      }
      downloadFlyer()
      openNetworkIntent(network)
      showStatus(flyerStatus, 'Flyer downloaded. Attach the image in the post.', false)
    }, 'image/png')
  }

  // --- Wire the page ------------------------------------------------------

  if (states[status] && titleEl && copyEl) {
    titleEl.textContent = states[status][0]
    copyEl.textContent = states[status][1]
    if (membershipContinue) {
      membershipContinue.hidden = status !== 'event-error'
    }
    if (status === 'invalid') {
      var labels = invalidFieldLabels(params.get('ref'))
      if (labels.length > 0) {
        copyEl.textContent = 'Please check: ' + labels.join(', ') + '.'
      }
    }
  }

  if (hasCode) {
    setCode(code)
    if (qrImg) {
      qrImg.src = api + '/api/tickets/qr/' + encodeURIComponent(code)
      qrImg.hidden = false
      if (qrPlaceholder) qrPlaceholder.hidden = true
    }
    updateCalendar()
    showTicketSections()
    if (inviteCard) inviteCard.hidden = false
    if (flyerCard) flyerCard.hidden = false
    prefillFlyer()
    ensureInviteRow()
    loadContext()
  } else if (flyerOnly) {
    // Public flyer page linked to the event: no ticket code needed, stays
    // available until the event ends. Only public event copy is read.
    hideTicketSections()
    if (titleEl) titleEl.textContent = 'Create your flyer.'
    if (copyEl) {
      copyEl.textContent =
        'Pick a design, add your photo and name, then download or share. This page stays open until the event ends.'
    }
    if (flyerCard) flyerCard.hidden = false
    setPublicFlyerLink(eventSlug)
    prefillFlyer()
    loadContext()
  } else {
    hideTicketSections()
    if (fallbackEl) {
      fallbackEl.textContent =
        'We could not find a ticket code in this link. Open the link in your confirmation email or contact the church office.'
      fallbackEl.hidden = false
    }
  }

  // Returning members arrive as success-existing (account=exists remap
  // above); excluding it here hid Invite-a-friend + Flyer for exactly the
  // people most likely to share. Confirmed is accepted for email links.
  if (!['success', 'success-existing', 'waitlisted', 'confirmed'].includes(status)) {
    hideTicketSections()
  }

  // Boot flag for the inline watchdog above: reaching here means the script
  // executed through the wire-up (context itself still loads async).
  window.afcConfirmationReady = true

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      drawFlyer()
    })
  }

  var copyCode = document.getElementById('afc-copy-code')
  if (copyCode) {
    copyCode.addEventListener('click', function () {
      if (!hasCode) return
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () {
          copyCode.textContent = 'Copied'
          setTimeout(function () {
            copyCode.textContent = 'Copy code'
          }, 1600)
        })
      }
    })
  }

  document.querySelectorAll('input[name="afc-invite-api"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      if (!inviteModeNote) return
      inviteModeNote.textContent =
        radio.value === 'cloud'
          ? 'Church WhatsApp sends an approved Apostolic Faith Church template from the church. Your friend must have agreed to receive it.'
          : 'My WhatsApp opens your app with the message ready. Church WhatsApp sends an approved Apostolic Faith Church template from the church.'
    })
  })

  var addInvite = document.getElementById('afc-add-invite')
  if (addInvite) addInvite.addEventListener('click', addInviteRow)
  var emailAll = document.getElementById('afc-email-all')
  if (emailAll) emailAll.addEventListener('click', emailEveryone)

  if (photoInput) {
    photoInput.addEventListener('change', function () {
      var file = photoInput.files && photoInput.files[0]
      if (!file) return
      if (file.size > 10 * 1024 * 1024) {
        showStatus(flyerStatus, 'Choose a photo or video under 10 MB.', true)
        return
      }
      if (file.type && file.type.indexOf('video/') === 0) {
        // A short video is accepted as a portrait source: take a frame near
        // the start and use it for the static flyer.
        var url = URL.createObjectURL(file)
        var video = document.createElement('video')
        video.muted = true
        video.playsInline = true
        video.preload = 'metadata'
        video.onloadedmetadata = function () {
          var at = Math.min(0.6, Math.max(0.1, (video.duration || 1) / 3))
          video.currentTime = at
        }
        video.onseeked = function () {
          var max = 1200
          var scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight))
          var canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
          var context = canvas.getContext('2d')
          if (context) {
            context.drawImage(video, 0, 0, canvas.width, canvas.height)
            photo = canvas
            drawFlyer()
            showStatus(
              flyerStatus,
              'Video frame added — you can try another clip or a photo.',
              false,
            )
          }
          URL.revokeObjectURL(url)
        }
        video.onerror = function () {
          URL.revokeObjectURL(url)
          showStatus(
            flyerStatus,
            'That video could not be read. Try a short MP4 or a photo.',
            true,
          )
        }
        video.src = url
        return
      }
      var reader = new FileReader()
      reader.onload = function () {
        var image = new Image()
        image.onload = function () {
          photo = image
          drawFlyer()
        }
        image.src = String(reader.result)
      }
      reader.readAsDataURL(file)
    })
  }

  if (designSelect) {
    designSelect.addEventListener('change', function () {
      design = designSelect.value || 'night'
      drawFlyer()
    })
  }

  if (bgInput) {
    bgInput.addEventListener('change', function () {
      var file = bgInput.files && bgInput.files[0]
      if (!file) return
      if (file.size > 10 * 1024 * 1024) {
        showStatus(flyerStatus, 'Choose a background under 10 MB.', true)
        return
      }
      var reader = new FileReader()
      reader.onload = function () {
        var image = new Image()
        image.onload = function () {
          backgroundImage = image
          drawFlyer()
        }
        image.src = String(reader.result)
      }
      reader.readAsDataURL(file)
    })
  }

  if (nameInput) nameInput.addEventListener('input', drawFlyer)
  if (roleInput) roleInput.addEventListener('input', drawFlyer)

  var download = document.getElementById('afc-flyer-download')
  if (download) download.addEventListener('click', downloadFlyer)
  var share = document.getElementById('afc-flyer-share')
  if (share) share.addEventListener('click', nativeShareFlyer)
  var copyCaptionButton = document.getElementById('afc-copy-caption')
  if (copyCaptionButton) copyCaptionButton.addEventListener('click', copyCaption)
  document.querySelectorAll('[data-share]').forEach(function (button) {
    button.addEventListener('click', function () {
      shareTo(button.getAttribute('data-share'))
    })
  })

  if (calendarToggle && calendarMenu) {
    calendarToggle.addEventListener('click', function (event) {
      event.stopPropagation()
      var willOpen = calendarMenu.hidden
      calendarMenu.hidden = !willOpen
      calendarToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false')
    })
    calendarMenu.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        calendarMenu.hidden = true
        calendarToggle.setAttribute('aria-expanded', 'false')
      })
    })
    document.addEventListener('click', function (event) {
      if (calendarMenu.hidden) return
      if (calendarMenu.contains(event.target) || calendarToggle.contains(event.target)) {
        return
      }
      calendarMenu.hidden = true
      calendarToggle.setAttribute('aria-expanded', 'false')
    })
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(drawFlyer)
  }
  drawFlyer()
})()
