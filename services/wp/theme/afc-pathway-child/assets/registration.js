(function () {
  var form = document.getElementById('afc-registration-form');
  if (!form) return;

  var step1 = form.querySelector('[data-afc-step="1"]');
  var step2 = form.querySelector('[data-afc-step="2"]');
  var guardian = document.getElementById('afc-guardian-fields');
  var dob = document.getElementById('afc-dob');
  var statusEl = document.getElementById('afc-form-status');
  var summary = document.getElementById('afc-summary');
  var turnstileEl = document.getElementById('afc-turnstile');
  var sitekey = turnstileEl ? turnstileEl.getAttribute('data-sitekey') : '';
  var token = '';
  var turnstileWidget = null;

  function showStatus(message, kind) {
    if (!statusEl) return;
    if (!message) {
      statusEl.hidden = true;
      statusEl.textContent = '';
      return;
    }
    statusEl.hidden = false;
    statusEl.textContent = message;
    statusEl.style.margin = '12px 0 0';
    statusEl.style.padding = '10px 12px';
    statusEl.style.borderRadius = '8px';
    statusEl.style.background = kind === 'error' ? '#fee2e2' : '#e0f2fe';
    statusEl.style.color = kind === 'error' ? '#991b1b' : '#075985';
  }

  function ageFromDob(value) {
    if (!value) return null;
    var born = new Date(value + 'T00:00:00Z');
    if (isNaN(born.getTime())) return null;
    var now = new Date();
    var age = now.getUTCFullYear() - born.getUTCFullYear();
    var month = now.getUTCMonth() - born.getUTCMonth();
    if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) {
      age -= 1;
    }
    if (age < 0 || age > 120) return null;
    return age;
  }

  function ageGroup(age) {
    if (age === null) return '';
    if (age < 13) return 'Child';
    if (age < 18) return 'Teen';
    return 'Youth';
  }

  function syncGuardian() {
    if (!guardian) return;
    var age = ageFromDob(dob.value);
    var minor = age !== null && age < 18;
    guardian.hidden = !minor;
    guardian.querySelectorAll('input').forEach(function (input) {
      input.disabled = !minor;
      if (
        input.name === 'guardian_name' ||
        input.name === 'guardian_phone' ||
        input.name === 'guardian_consent'
      ) {
        input.required = minor;
      }
    });
  }

  function validateStep1() {
    var ok = true;
    step1.querySelectorAll('input,select').forEach(function (input) {
      if (input.disabled) return;
      if (!input.checkValidity()) {
        input.reportValidity();
        ok = false;
      }
    });
    return ok;
  }

  function buildSummary() {
    if (!summary) return;
    var age = ageFromDob(dob.value);
    var first = form.querySelector('[name="first_name"]');
    var last = form.querySelector('[name="last_name"]');
    var email = form.querySelector('[name="email"]');
    var phone = form.querySelector('[name="phone"]');
    var branch = form.querySelector('[name="branch_code"]');
    var rows = [
      ['Name', ((first ? first.value : '') + ' ' + (last ? last.value : '')).trim()],
      ['Email', email ? email.value : ''],
      ['Phone', phone ? phone.value : ''],
      ['Branch', branch && branch.selectedOptions[0] ? branch.selectedOptions[0].textContent : ''],
      ['Age group', ageGroup(age)],
    ];
    summary.innerHTML = '';
    rows.forEach(function (row) {
      var li = document.createElement('li');
      li.textContent = row[0] + ': ' + row[1];
      summary.appendChild(li);
    });
  }

  if (dob) {
    dob.addEventListener('change', syncGuardian);
    dob.addEventListener('input', syncGuardian);
    syncGuardian();
  }

  var next = document.getElementById('afc-step1-next');
  if (next) {
    next.addEventListener('click', function () {
      if (!validateStep1()) return;
      buildSummary();
      step1.hidden = true;
      step2.hidden = false;
      renderTurnstile();
      step2.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  var back = document.getElementById('afc-step2-back');
  if (back) {
    back.addEventListener('click', function () {
      step2.hidden = true;
      step1.hidden = false;
      step1.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  form.addEventListener('submit', function (event) {
    var field = form.querySelector('input[name="cf-turnstile-response"]');
    var value = token || (field && field.value) || '';
    if (!value) {
      event.preventDefault();
      showStatus(
        'Please wait for the verification check to finish, then try again. If it does not appear, reload the page.',
        'error',
      );
      return;
    }
    showStatus('Submitting your membership and event registration…', 'info');
  });

  window.afcTurnstileCallback = function (value) {
    token = value;
    showStatus('', '');
  };
  window.afcTurnstileError = function () {
    showStatus('Verification could not load. Please reload the page and try again.', 'error');
  };

  function renderTurnstile() {
    if (turnstileWidget !== null || !turnstileEl || !sitekey) return;
    if (!window.turnstile) {
      setTimeout(renderTurnstile, 250);
      return;
    }
    turnstileWidget = window.turnstile.render(turnstileEl, {
      sitekey: sitekey,
      theme: 'light',
      callback: window.afcTurnstileCallback,
      'error-callback': window.afcTurnstileError,
      'expired-callback': function () {
        token = '';
      },
    });
  }
})();
