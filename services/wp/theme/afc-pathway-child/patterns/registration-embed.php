<?php
/**
 * Title: AFC Registration Embed
 * Slug: afc-pathway-child/registration-embed
 * Categories: afc
 * Description: FREE registration form — audience selector (youth self / guardian for teen), no payment fields, server-side submit to the portal. WP stores no PII.
 */
?>
<!-- wp:group -->
<div class="wp-block-group" id="register"><!-- wp:heading {"level":2} --><h2>One flow. Who are you registering?</h2><!-- /wp:heading -->
<!-- wp:paragraph --><p>Single column, one question per screen on mobile. Inline validation, review-before-submit, confirmation with reference ID.</p><!-- /wp:paragraph -->
<!-- wp:html -->
<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" class="afc-register" id="afc-registration-form">
<?php wp_nonce_field( 'afc_ystc_register' ); ?>
<input type="hidden" name="action" value="afc_ystc_register" />
<fieldset class="afc-audience">
<legend>Step 1 — Audience</legend>
<label><input type="radio" name="audience" value="youth-self" checked="checked" /> <strong>Youth — registering myself</strong><br /><span>Your name, email, phone. Guardian details are not required.</span></label>
<label><input type="radio" name="audience" value="guardian-teen" /> <strong>Guardian — registering a teen</strong><br /><span>Guardian details first, then the teen's details + consent.</span></label>
</fieldset>
<p><label for="afc-name">Full name *</label><input id="afc-name" name="full_name" type="text" autocomplete="name" required="required" minlength="2" placeholder="Enter your full name" /></p>
<p><label for="afc-email">Email *</label><input id="afc-email" name="email" type="email" autocomplete="email" required="required" placeholder="you@example.com" /><small>Your ticket code is sent here.</small></p>
<p><label for="afc-phone">Phone *</label><input id="afc-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required="required" maxlength="20" title="Enter 11 digits; spaces are allowed." placeholder="0803 123 4567" /><small>11 digits; spaces are allowed.</small></p>
<fieldset class="afc-guardian" id="afc-guardian-fields" hidden>
<legend>Guardian details <span>(only when registering a teen)</span></legend>
<p><label for="afc-guardian-name">Guardian full name</label><input id="afc-guardian-name" name="guardian_name" type="text" autocomplete="name" minlength="2" placeholder="Guardian full name" /></p>
<p><label for="afc-guardian-phone">Guardian phone</label><input id="afc-guardian-phone" name="guardian_phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" title="Enter 11 digits; spaces are allowed." placeholder="0803 123 4567" /></p>
<p><label for="afc-guardian-email">Guardian email <span>(optional)</span></label><input id="afc-guardian-email" name="guardian_email" type="email" autocomplete="email" placeholder="guardian@example.com" /></p>
<p class="afc-guardian-consent"><label><input type="checkbox" name="guardian_consent" value="1" /> I am the guardian and I consent to this teen's registration. <span class="afc-badge afc-badge--tba">Required for teen path</span></label></p>
</fieldset>
<p><span class="afc-badge afc-badge--free">FREE — no payment step</span></p>
<?php $afc_site_key = getenv( 'AFC_TURNSTILE_SITE_KEY' ); if ( is_string( $afc_site_key ) && '' !== trim( $afc_site_key ) ) : ?>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
<div id="afc-turnstile" class="cf-turnstile" data-sitekey="<?php echo esc_attr( trim( $afc_site_key ) ); ?>" data-theme="light"></div>
<?php endif; ?>
<p id="afc-form-status" role="alert" hidden></p>
<p><button type="submit" class="wp-element-button" id="afc-submit">Submit registration — free</button></p>
<p><small>Submits server-side to the portal; no details are stored in WordPress.</small></p>
</form>
<script>
(function () {
  var form = document.getElementById('afc-registration-form');
  if (!form) return;
  var guardian = document.getElementById('afc-guardian-fields');
  var statusEl = document.getElementById('afc-form-status');
  var token = '';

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

  function syncAudience() {
    if (!guardian) return;
    var selected = form.querySelector('input[name="audience"]:checked');
    var isTeen = !!selected && selected.value === 'guardian-teen';
    guardian.hidden = !isTeen;
    guardian.querySelectorAll('input').forEach(function (input) {
      input.disabled = !isTeen;
      if (input.name === 'guardian_name' || input.name === 'guardian_phone' || input.name === 'guardian_consent') {
        input.required = isTeen;
      }
    });
    showStatus('', '');
  }

  form.querySelectorAll('input[name="audience"]').forEach(function (input) {
    input.addEventListener('change', syncAudience);
  });
  syncAudience();

  form.addEventListener('submit', function (event) {
    var field = form.querySelector('input[name="cf-turnstile-response"]');
    var value = token || (field && field.value) || '';
    if (!value) {
      event.preventDefault();
      showStatus('Please wait for the verification check to finish, then try again. If it does not appear, reload the page.', 'error');
      return;
    }
    showStatus('Submitting your registration…', 'info');
  });

  window.afcTurnstileCallback = function (value) {
    token = value;
    showStatus('', '');
  };
  window.afcTurnstileError = function () {
    showStatus('Verification could not load. Please reload the page and try again.', 'error');
  };

  function renderTurnstile() {
    if (!document.getElementById('afc-turnstile')) return;
    if (!window.turnstile) {
      setTimeout(renderTurnstile, 250);
      return;
    }
    window.turnstile.render('#afc-turnstile', {
      sitekey: '<?php echo esc_js( trim( (string) getenv( 'AFC_TURNSTILE_SITE_KEY' ) ) ); ?>',
      theme: 'light',
      callback: window.afcTurnstileCallback,
      'error-callback': window.afcTurnstileError,
      'expired-callback': function () { token = ''; }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderTurnstile);
  } else {
    renderTurnstile();
  }
})();
</script>
<!-- /wp:html -->
</div>
<!-- /wp:group -->
