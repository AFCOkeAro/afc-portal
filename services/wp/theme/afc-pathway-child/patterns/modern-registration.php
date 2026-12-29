<?php
/**
 * Title: Apostolic Faith Church Modern Registration
 * Slug: afc-pathway-child/modern-registration
 * Categories: afc
 * Description: PATHWAY registration page — modern two-step form (membership first, then event), event rail, programme and FAQ. WP stores no PII; the handler posts server-to-server to the portal.
 */
$afc_branch_rows = function_exists( 'afc_get_branches' ) ? afc_get_branches() : array();
$afc_institutions = function_exists( 'afc_nigerian_institutions' ) ? afc_nigerian_institutions() : array();
$afc_public_event = function_exists( 'afc_get_public_event' ) && function_exists( 'afc_public_event_id' )
	? afc_get_public_event( afc_public_event_id() )
	: null;
$afc_schedule = isset( $afc_public_event['data']['schedule'] ) && is_array( $afc_public_event['data']['schedule'] ) ? $afc_public_event['data']['schedule'] : array();
$afc_site_key    = function_exists( 'afc_turnstile_site_key' ) ? afc_turnstile_site_key() : '';
$afc_action      = esc_url( admin_url( 'admin-post.php' ) );
?>
<!-- wp:html -->
<?php echo afc_modern_header( '/', '#register' ); ?>

<div class="page-head">
  <div class="page-head__inner">
    <p class="afc-label">2026 Youth Summit + Teen Camp · registration</p>
    <h1>Register for PATHWAY</h1>
    <ul class="page-head__meta">
      <li>Dec 25–28, 2026</li>
      <li>Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro<br /><span class="afc-meta">11-17, Folashade Campbell Avenue, Off Matogun Road, Oke Aro, Ogun, Nigeria</span></li>
      <li>Residential · four days</li>
    </ul>
    <span class="badge--free">Free — no fees, no payment step</span>
    <p class="page-head__trust">
      <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>No account needed</span>
      <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>About three minutes</span>
      <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>Guardian consent for under-18s</span>
    </p>
  </div>
</div>

<main id="main">
<div class="reg-layout" id="register">

  <aside class="reg-layout__rail" aria-label="Event summary">
    <div class="afc-card afc-card--flush rail-card">
      <div class="afc-card__head">
        <p class="afc-label afc-label--muted">You are registering for</p>
      </div>
      <div class="afc-card__body">
        <p class="afc-h3" style="margin:0 0 var(--afc-space-4)">Youth Summit + Teen Camp 2026 — PATHWAY</p>
        <dl class="rail-facts">
          <div><dt class="afc-label afc-label--muted">Dates</dt><dd>Dec 25–28, 2026</dd></div>
          <div><dt class="afc-label afc-label--muted">Where</dt><dd>Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro</dd><dd class="afc-meta">11-17, Folashade Campbell Avenue, Off Matogun Road, Oke Aro, Ogun, Nigeria</dd></div>
          <div><dt class="afc-label afc-label--muted">Who</dt><dd>Teens · youth · young adults</dd></div>
          <div><dt class="afc-label afc-label--muted">Fee</dt><dd>Free — no fees</dd></div>
        </dl>
      </div>
      <div class="afc-card__foot">
        <span class="afc-meta">One event · one form per person.</span>
      </div>
    </div>

    <div class="afc-card rail-card">
      <p class="afc-label afc-label--muted" style="margin:0 0 var(--afc-space-3)">What to bring</p>
      <ul class="rail-list">
        <li>Your Bible and a notebook</li>
        <li>Toiletries and bedding for four days</li>
        <li>Modest clothing for services and activities</li>
        <li>Your ticket code — shown on the confirmation page, and emailed when you give an email address</li>
      </ul>
    </div>

    <div class="afc-card rail-card">
      <p class="afc-label afc-label--muted" style="margin:0 0 var(--afc-space-3)">Questions</p>
      <p class="afc-body" style="font-size:var(--afc-text-sm); color:var(--afc-text-secondary)">Write to <!--email_off--><a class="afc-link afc-link--tall" href="mailto:events@afcokearo.org">events@afcokearo.org</a><!--/email_off--> — or ask an usher after any Sunday service.</p>
      <p class="afc-body" style="font-size:var(--afc-text-sm); color:var(--afc-text-secondary); margin-top:var(--afc-space-3)">Already a member? <a class="afc-link afc-link--tall" href="https://office.afcokearo.org/login">Sign in to the member portal</a>.</p>
    </div>
  </aside>

  <div class="reg-layout__form reg-form-column">

    <div class="form-progress" role="status" aria-label="Form progress">
      <p class="afc-label afc-label--muted" style="margin:0" id="afc-progress-label">Step 1 of 3 — find your record</p>
      <div class="afc-progress" aria-hidden="true"><div class="afc-progress__bar" id="afc-progress-bar" style="width:20%"></div></div>
      <span class="form-progress__pct" id="afc-progress-pct">Step 1 of 3</span>
    </div>

    <div class="afc-alert afc-alert--danger form-alert" id="afc-form-alert" role="alert" hidden>
      <div class="afc-alert__body">
        <p class="afc-alert__title">Check the highlighted fields and submit again</p>
        <span id="afc-form-alert-text">Some required details are missing or do not match.</span>
      </div>
    </div>

    <form method="post" action="<?php echo $afc_action; ?>" class="afc-register" id="afc-registration-form" aria-label="PATHWAY registration form">
      <?php echo wp_nonce_field( 'afc_ystc_register', '_wpnonce', true, false ); ?>
      <input type="hidden" name="action" value="afc_ystc_register" />

      <div id="afc-inapp-help" class="afc-alert afc-alert--warn" hidden>
        <p><strong>Opened inside another app?</strong> WhatsApp, Facebook and Instagram browsers sometimes cannot run the verification check. If it does not appear, copy this link and open it in Chrome or Safari.</p>
        <p><button type="button" id="afc-inapp-copy" class="afc-btn afc-btn--ghost">Copy page link</button></p>
      </div>

      <div data-afc-step="0">
        <section class="form-section" aria-labelledby="afc-sec0-title">
          <div class="form-section__head">
            <h2 class="form-section__title" id="afc-sec0-title">Find your record first</h2>
          </div>
          <p class="afc-body" style="font-size:var(--afc-text-sm); color:var(--afc-text-secondary)">
            Tell us who you are. If we already hold your membership record you will
            review and update it and create your login; otherwise you continue to
            the full membership form.
          </p>
          <div class="afc-alert afc-alert--danger form-alert" id="afc-lookup-alert" role="alert" hidden>
            <span id="afc-lookup-alert-text">Enter your surname plus an email address or phone number.</span>
          </div>
          <div class="afc-field-grid afc-field-grid--2" id="afc-lookup-fields">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-lookup-first">First name</label>
              <input class="afc-input" id="afc-lookup-first" type="text" autocomplete="given-name" maxlength="120" placeholder="First name">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-lookup-surname">Surname <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-lookup-surname" type="text" autocomplete="family-name" maxlength="120" placeholder="Surname">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-lookup-email">Email address <span class="afc-field__optional">optional</span></label>
              <input class="afc-input" id="afc-lookup-email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="255" placeholder="you@example.com">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-lookup-phone">Phone / WhatsApp <span class="afc-field__optional">optional</span></label>
              <div class="afc-phone">
                <select class="afc-select afc-phone__code" id="afc-lookup-phone-country" aria-label="Country code">
                  <?php foreach ( afc_phone_countries() as $afc_code => $afc_label ) : ?>
                    <option value="<?php echo esc_attr( $afc_code ); ?>" <?php selected( '+234', $afc_code ); ?>><?php echo esc_html( $afc_label ); ?></option>
                  <?php endforeach; ?>
                </select>
                <input class="afc-input" id="afc-lookup-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="15" pattern="[0-9 ]{6,14}" placeholder="803 123 4567">
              </div>
              <p class="afc-field__help">Email or phone is enough — one of them plus your surname.</p>
            </div>
          </div>
          <?php if ( '' !== $afc_site_key ) : ?>
            <p class="afc-field__help" id="afc-lookup-check-help">Complete the human check, then continue.</p>
          <?php endif; ?>
          <p id="afc-lookup-status" class="afc-alert afc-alert--warn" role="status" hidden style="margin-top:var(--afc-space-4)"></p>
          <div id="afc-lookup-possible" hidden style="margin-top:var(--afc-space-4)">
            <p class="afc-body" style="font-size:var(--afc-text-sm)">
              We hold record(s) that could be yours but cannot match them exactly.
              If you already have a member login, please
              <a class="afc-link" id="afc-lookup-login-link" href="#">sign in to the member portal</a>
              to review your details and finish the event registration there. Otherwise,
              contact the church office (events@afcokearo.org) so we link the right
              record — or check the spelling above and try again.
            </p>
          </div>
          <div id="afc-profile-step" hidden style="margin-top:var(--afc-space-4)">
            <div class="form-section" aria-labelledby="afc-profile-title">
              <h3 class="form-section__title" id="afc-profile-title">Confirm it is you</h3>
              <p class="afc-body" style="font-size:var(--afc-text-sm); color:var(--afc-text-secondary)">
                We found your record. Prove it is yours and we will fill the form with
                your saved details for review.
              </p>
              <div class="afc-alert afc-alert--danger form-alert" id="afc-profile-alert" role="alert" hidden>
                <span id="afc-profile-alert-text">That did not match. Try again.</span>
              </div>
              <div class="afc-field">
                <label class="afc-choice"><input type="radio" name="afc-profile-mode" value="verify" checked> <span class="afc-choice__text">I already have a member password</span></label>
                <label class="afc-choice"><input type="radio" name="afc-profile-mode" value="create"> <span class="afc-choice__text">Create my member login now</span></label>
              </div>
              <div class="afc-field" id="afc-profile-have-wrap">
                <label class="afc-field__label" for="afc-profile-password">Member password</label>
                <input class="afc-input" id="afc-profile-password" type="password" autocomplete="current-password" placeholder="Your member password">
              </div>
              <div id="afc-profile-create-wrap" hidden>
                <div class="afc-field-grid afc-field-grid--2">
                  <div class="afc-field">
                    <label class="afc-field__label" for="afc-profile-new">Create password</label>
                    <input class="afc-input" id="afc-profile-new" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters">
                  </div>
                  <div class="afc-field">
                    <label class="afc-field__label" for="afc-profile-new-confirm">Confirm password</label>
                    <input class="afc-input" id="afc-profile-new-confirm" type="password" autocomplete="new-password" minlength="8" placeholder="Repeat the password">
                  </div>
                </div>
              </div>
              <p id="afc-profile-status" class="afc-alert afc-alert--warn" role="status" hidden style="margin-top:var(--afc-space-4)"></p>
              <div class="submit-row" style="margin-top:var(--afc-space-4)">
                <button type="button" class="afc-btn afc-btn--primary afc-btn--lg afc-btn--block" id="afc-profile-next">Confirm &amp; load my details</button>
                <p style="margin-top:var(--afc-space-2); text-align:center"><button type="button" class="afc-link-button" id="afc-profile-skip">Skip — I will fill the form myself</button></p>
                <p style="margin-top:var(--afc-space-2); text-align:center"><button type="button" class="afc-link-button" id="afc-profile-back">&larr; Use different details</button></p>
              </div>
            </div>
          </div>

          <div class="submit-row" id="afc-lookup-actions" style="margin-top:var(--afc-space-4)">
            <button type="button" class="afc-btn afc-btn--primary afc-btn--lg afc-btn--block" id="afc-lookup-next">Check my record &amp; continue</button>
          </div>
        </section>
      </div>

      <div data-afc-step="1">

        <section class="form-section" aria-labelledby="afc-sec1-title">
          <div class="form-section__head">
            <span class="form-section__num" aria-hidden="true">1</span>
            <div>
              <h2 class="form-section__title" id="afc-sec1-title">Who is attending</h2>
              <p class="form-section__hint">One form per person — register each camper separately. A guardian consents for anyone under 18.</p>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-first-name">First name <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-first-name" name="first_name" type="text" autocomplete="given-name" required="required" minlength="1" maxlength="120" placeholder="First name">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-last-name">Surname <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-last-name" name="last_name" type="text" autocomplete="family-name" required="required" minlength="1" maxlength="120" placeholder="Surname">
            </div>
          </div>

          <div class="afc-field" style="margin-top:var(--afc-space-5)">
            <label class="afc-field__label" for="afc-other-names">Other name <span class="afc-field__optional">optional</span></label>
            <input class="afc-input" id="afc-other-names" name="other_names" type="text" maxlength="255" placeholder="Middle name, maiden name or other name">
          </div>

          <div class="afc-field" style="margin-top:var(--afc-space-5)">
            <span class="afc-field__label">Sex <span class="afc-field__req">*</span></span>
            <div class="afc-choice-row">
              <label class="afc-choice"><input type="radio" name="gender" value="male" required="required"> <span class="afc-choice__text">Male</span></label>
              <label class="afc-choice"><input type="radio" name="gender" value="female"> <span class="afc-choice__text">Female</span></label>
            </div>
          </div>

          <div class="afc-field" style="margin-top:var(--afc-space-5)">
            <label class="afc-field__label" for="afc-marital">Marital status <span class="afc-field__req">*</span></label>
            <select class="afc-select" id="afc-marital" name="marital_status" required="required">
              <option value="">Select marital status</option>
              <option value="single">Single</option>
              <option value="married">Married</option>
              <option value="widowed">Widowed</option>
              <option value="divorced">Divorced</option>
              <option value="separated">Separated</option>
            </select>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-dob">Date of birth <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-dob" name="date_of_birth" type="date" required="required">
              <p class="afc-field__help">Used to confirm the age group and to ask for guardian consent when needed.</p>
            </div>
            <div class="afc-field">
              <span class="afc-field__label">Age group</span>
              <p class="afc-body" id="afc-age-group" style="font-size:var(--afc-text-sm); color:var(--afc-text-secondary); margin:0">Calculated from the date of birth.</p>
              <p class="afc-field__help">Teens and children need a guardian’s consent below.</p>
            </div>
          </div>
        </section>

        <section class="form-section" aria-labelledby="afc-sec2-title">
          <div class="form-section__head">
            <span class="form-section__num" aria-hidden="true">2</span>
            <div>
              <h2 class="form-section__title" id="afc-sec2-title">How we reach you</h2>
              <p class="form-section__hint">Email is optional. Your ticket code stays on the confirmation page, and we email it when you give an email address. A complete home address is required.</p>
            </div>
          </div>
          <div class="afc-field-grid afc-field-grid--2">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-email">Email address <span class="afc-field__optional">optional</span></label>
              <input class="afc-input" id="afc-email" name="email" type="email" autocomplete="email" placeholder="you@example.com">
              <p class="afc-field__help">Optional — leave blank if you do not have an email. Your ticket code will still appear on the confirmation page.</p>
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-phone">Phone / WhatsApp <span class="afc-field__req">*</span></label>
              <div class="afc-phone">
                <select class="afc-select afc-phone__code" id="afc-phone-country" name="phone_country" aria-label="Country code">
                  <?php foreach ( afc_phone_countries() as $afc_code => $afc_label ) : ?>
                    <option value="<?php echo esc_attr( $afc_code ); ?>" <?php selected( '+234', $afc_code ); ?>><?php echo esc_html( $afc_label ); ?></option>
                  <?php endforeach; ?>
                </select>
                <input class="afc-input" id="afc-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required="required" maxlength="15" pattern="[0-9 ]{6,14}" title="Enter the local number without the country code." placeholder="803 123 4567">
              </div>
              <p class="afc-field__help">Country code defaults to NG +234. Enter the local number without the country code. WhatsApp is fine.</p>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-alt-phone">Alternate number <span class="afc-field__optional">optional</span></label>
              <div class="afc-phone">
                <select class="afc-select afc-phone__code" id="afc-alt-phone-country" name="alternate_phone_country" aria-label="Alternate country code">
                  <?php foreach ( afc_phone_countries() as $afc_code => $afc_label ) : ?>
                    <option value="<?php echo esc_attr( $afc_code ); ?>" <?php selected( '+234', $afc_code ); ?>><?php echo esc_html( $afc_label ); ?></option>
                  <?php endforeach; ?>
                </select>
                <input class="afc-input" id="afc-alt-phone" name="alternate_phone" type="tel" inputmode="tel" maxlength="15" pattern="[0-9 ]{6,14}" placeholder="803 123 4567">
              </div>
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-address-search">Find your address <span class="afc-field__optional">optional</span></label>
              <input class="afc-input" id="afc-address-search" type="text" autocomplete="off" placeholder="Start typing a place or street">
              <div class="afc-google-address" id="afc-google-address" hidden></div>
              <div class="afc-address-results" id="afc-address-results" role="listbox" aria-label="Address suggestions" hidden></div>
              <p class="afc-field__help" id="afc-address-help">Pick a suggestion to fill the address, or type it below. A complete address is required; country defaults to Nigeria.</p>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-house-number">House number <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-house-number" name="address_house_number" type="text" maxlength="120" required="required" placeholder="e.g. 11-17">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-street">Street <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-street" name="address_street" type="text" maxlength="200" required="required" placeholder="e.g. Folashade Campbell Avenue">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-bus-stop">Nearest bus stop</label>
              <input class="afc-input" id="afc-bus-stop" name="address_bus_stop" type="text" maxlength="200" placeholder="e.g. Oke Aro Market">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-landmark">Landmark</label>
              <input class="afc-input" id="afc-landmark" name="address_landmark" type="text" maxlength="200" placeholder="e.g. Beside the filling station">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-lga">LGA <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-lga" name="address_lga" type="text" maxlength="120" required="required" placeholder="Local government area">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-city">City / Town <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-city" name="address_city" type="text" maxlength="120" required="required" placeholder="City or town">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-state">State <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-state" name="address_state" type="text" maxlength="120" required="required" placeholder="State">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-country">Country <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-country" name="address_country" type="text" maxlength="80" required="required" value="Nigeria">
            </div>
          </div>
          <input type="hidden" id="afc-address-latitude" name="address_latitude" value="">
          <input type="hidden" id="afc-address-longitude" name="address_longitude" value="">
        </section>

        <section class="form-section" aria-labelledby="afc-sec3-title">
          <div class="form-section__head">
            <span class="form-section__num" aria-hidden="true">3</span>
            <div>
              <h2 class="form-section__title" id="afc-sec3-title">Membership details</h2>
              <p class="form-section__hint">Step 1 creates your church membership record. Step 2 registers that member for PATHWAY. WordPress does not store these details.</p>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" id="afc-password-grid">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-password">Member password <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-password" name="password" type="password" autocomplete="new-password" minlength="8" required="required" placeholder="At least 8 characters">
              <p class="afc-field__help">You will use this to sign in to the member portal.</p>
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-password-confirm">Confirm password <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-password-confirm" name="password_confirm" type="password" autocomplete="new-password" minlength="8" required="required" placeholder="Repeat the password">
            </div>
          </div>

          <div class="afc-field" style="margin-top:var(--afc-space-5)">
            <span class="afc-field__label">How are you joining? <span class="afc-field__req">*</span></span>
            <div class="afc-choice-row">
              <label class="afc-choice"><input type="radio" name="member_origin" value="member" checked required="required"> <span class="afc-choice__text">Member of this area</span></label>
              <label class="afc-choice"><input type="radio" name="member_origin" value="other_area"> <span class="afc-choice__text">Member of another area</span></label>
              <label class="afc-choice"><input type="radio" name="member_origin" value="visitor"> <span class="afc-choice__text">Visitor</span></label>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)" id="afc-member-branch-wrap">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-branch">Branch <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-branch" name="branch_code">
                <option value="">Select your branch</option>
                <?php foreach ( $afc_branch_rows as $afc_branch ) : ?>
                  <option value="<?php echo esc_attr( $afc_branch['code'] ); ?>"><?php echo esc_html( $afc_branch['name'] ); ?> (<?php echo esc_html( $afc_branch['code'] ); ?>)</option>
                <?php endforeach; ?>
              </select>
              <?php if ( empty( $afc_branch_rows ) ) : ?><p class="afc-field__help">Branch list could not load. Please reload the page or contact the church office.</p><?php endif; ?>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)" id="afc-other-area-wrap" hidden>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-other-area">Area <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-other-area" name="other_area" type="text" maxlength="160" placeholder="e.g. Lagos Mainland Area">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-other-branch">Branch <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-other-branch" name="other_branch" type="text" maxlength="160" placeholder="e.g. Ikeja Branch">
            </div>
          </div>
          <p class="afc-field__help" id="afc-visitor-help" hidden>Visitors are welcome. We will keep a visitor record and you can join the membership path later.</p>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-education">Education <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-education" name="education_level" required="required">
                <option value="">Select education</option>
                <option value="none">None</option>
                <option value="primary">Primary</option>
                <option value="secondary">Secondary</option>
                <option value="post_secondary">Post Secondary</option>
                <option value="undergraduate">Undergraduate</option>
                <option value="post_tertiary">Post Tertiary</option>
              </select>
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-employment">Category <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-employment" name="employment_status" required="required">
                <option value="">Select category</option>
                <option value="unemployed">Unemployed</option>
                <option value="employed">Employed</option>
                <option value="self_employed">Self-Employed / Business Owner</option>
              </select>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)" id="afc-primary-wrap" hidden>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-primary-level">Primary class <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-primary-level" name="primary_level">
                <option value="">Select class</option>
                <option value="basic_1">Basic 1</option>
                <option value="basic_2">Basic 2</option>
                <option value="basic_3">Basic 3</option>
                <option value="basic_4">Basic 4</option>
                <option value="basic_5">Basic 5</option>
                <option value="basic_6">Basic 6</option>
                <option value="basic_7">Basic 7</option>
                <option value="basic_8">Basic 8</option>
                <option value="basic_9">Basic 9</option>
              </select>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)" id="afc-secondary-wrap" hidden>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-secondary-level">Secondary class <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-secondary-level" name="secondary_level">
                <option value="">Select class</option>
                <option value="upper_basic_1">Upper Basic 1</option>
                <option value="upper_basic_2">Upper Basic 2</option>
                <option value="upper_basic_3">Upper Basic 3</option>
              </select>
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-secondary-department">Secondary department <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-secondary-department" name="secondary_department">
                <option value="">Select department</option>
                <option value="art">Art</option>
                <option value="commercial">Commercial</option>
                <option value="science">Science</option>
              </select>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)" id="afc-post-secondary-wrap" hidden>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-post-secondary-status">Post-secondary status <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-post-secondary-status" name="post_secondary_status">
                <option value="">Select status</option>
                <option value="awaiting_result">Awaiting result</option>
                <option value="processing_admission">Processing admission</option>
              </select>
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-post-secondary-level">ND / HND class</label>
              <select class="afc-select" id="afc-post-secondary-level" name="post_secondary_level">
                <option value="">Select class (if applicable)</option>
                <option value="nd_1">ND 1</option>
                <option value="nd_2">ND 2</option>
                <option value="hnd_1">HND 1</option>
                <option value="hnd_2">HND 2</option>
              </select>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)" id="afc-undergraduate-wrap" hidden>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-undergraduate-level">Level <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-undergraduate-level" name="undergraduate_level">
                <option value="">Select level</option>
                <option value="100">100</option>
                <option value="200">200</option>
                <option value="300">300</option>
                <option value="400">400</option>
                <option value="500">500</option>
                <option value="600">600</option>
              </select>
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-admission-year">Admission year <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-admission-year" name="admission_year" type="number" min="1950" max="2100" placeholder="e.g. 2024">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-course">Course of study <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-course" name="course_of_study" type="text" maxlength="200" placeholder="e.g. Computer Science">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-institution">Institution <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-institution" name="institution" type="text" maxlength="255" list="afc-institutions" placeholder="Start typing your institution">
              <datalist id="afc-institutions">
                <?php foreach ( $afc_institutions as $afc_institution ) : ?>
                  <option value="<?php echo esc_attr( $afc_institution ); ?>"></option>
                <?php endforeach; ?>
              </datalist>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)" id="afc-post-tertiary-wrap" hidden>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-graduation-year">Graduation year <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-graduation-year" name="graduation_year" type="number" min="1950" max="2100" placeholder="e.g. 2022">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-post-tertiary-status">Post-tertiary status <span class="afc-field__req">*</span></label>
              <select class="afc-select" id="afc-post-tertiary-status" name="post_tertiary_status">
                <option value="">Select status</option>
                <option value="graduated">Graduated</option>
                <option value="nysc_awaiting">NYSC awaiting call-up</option>
                <option value="nysc_serving">NYSC serving corps member</option>
                <option value="postgraduate">Post-graduate student</option>
              </select>
            </div>
          </div>

          <div class="afc-field-grid afc-field-grid--2" style="margin-top:var(--afc-space-5)">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-occupation">Profession / Industry <span class="afc-field__optional">optional</span></label>
              <input class="afc-input" id="afc-occupation" name="occupation" type="text" maxlength="200" placeholder="e.g. Teacher, Software, Business">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-years-experience">Years of experience <span class="afc-field__optional">optional</span></label>
              <input class="afc-input" id="afc-years-experience" name="years_experience" type="number" min="0" max="80" placeholder="e.g. 5">
            </div>
          </div>
        </section>

        <section class="form-section" aria-labelledby="afc-sec4-title">
          <div class="form-section__head">
            <span class="form-section__num" aria-hidden="true">4</span>
            <div>
              <h2 class="form-section__title" id="afc-sec4-title">Consent</h2>
              <p class="form-section__hint">Apostolic Faith Church stores these details for membership and event administration only. Read our <a href="<?php echo esc_url( home_url( '/privacy-policy/' ) ); ?>">Privacy Policy</a>.</p>
            </div>
          </div>
          <div class="afc-field">
            <label class="afc-choice">
              <input type="checkbox" name="consent_data" value="1" required="required">
              <span class="afc-choice__text">I consent to Apostolic Faith Church storing and using these details for membership and event administration. <span class="afc-field__req">*</span></span>
            </label>
            <label class="afc-choice">
              <input type="checkbox" name="consent_media" value="1">
              <span class="afc-choice__text">I consent to photographs or video at church events. <span class="afc-choice__hint">Optional</span></span>
            </label>
            <label class="afc-choice">
              <input type="checkbox" name="consent_whatsapp" value="1">
              <span class="afc-choice__text">Send my ticket and event updates to this WhatsApp number. <span class="afc-choice__hint">Optional</span></span>
            </label>
          </div>
        </section>

        <section class="form-section" id="afc-guardian-section" aria-labelledby="afc-sec5-title" hidden>
          <div class="form-section__head">
            <span class="form-section__num" aria-hidden="true">5</span>
            <div>
              <h2 class="form-section__title" id="afc-sec5-title">Guardian consent</h2>
              <p class="form-section__hint">Required because the registrant is under 18. A parent or guardian must consent and be reachable.</p>
            </div>
          </div>
          <div class="afc-field-grid afc-field-grid--2">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-guardian-name">Guardian full name <span class="afc-field__req">*</span></label>
              <input class="afc-input" id="afc-guardian-name" name="guardian_name" type="text" autocomplete="name" minlength="2" placeholder="Guardian full name">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-guardian-phone">Guardian phone <span class="afc-field__req">*</span></label>
              <div class="afc-phone">
                <select class="afc-select afc-phone__code" id="afc-guardian-phone-country" name="guardian_phone_country" aria-label="Guardian country code">
                  <?php foreach ( afc_phone_countries() as $afc_code => $afc_label ) : ?>
                    <option value="<?php echo esc_attr( $afc_code ); ?>" <?php selected( '+234', $afc_code ); ?>><?php echo esc_html( $afc_label ); ?></option>
                  <?php endforeach; ?>
                </select>
                <input class="afc-input" id="afc-guardian-phone" name="guardian_phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="15" pattern="[0-9 ]{6,14}" placeholder="803 123 4567">
              </div>
            </div>
          </div>
          <div class="afc-field">
            <label class="afc-field__label" for="afc-guardian-email">Guardian email <span class="afc-field__optional">optional</span></label>
            <input class="afc-input" id="afc-guardian-email" name="guardian_email" type="email" autocomplete="email" placeholder="guardian@example.com">
          </div>
          <div class="afc-field">
            <label class="afc-choice">
              <input type="checkbox" id="afc-guardian-consent" name="guardian_consent" value="1">
              <span class="afc-choice__text">I am the parent or legal guardian of the registrant, and I consent to this membership and event registration. <span class="afc-field__req">*</span></span>
            </label>
          </div>
        </section>

        <div class="submit-row" style="margin-top:var(--afc-space-6)">
          <button type="button" class="afc-btn afc-btn--primary afc-btn--lg afc-btn--block" id="afc-step1-next">Continue to event registration</button>
          <p class="submit-row__note">Step 3 of 3 — you can go back and edit before submitting.</p>
        </div>
      </div>

      <div data-afc-step="2" hidden>
        <section class="form-section" aria-labelledby="afc-sec6-title">
          <div class="form-section__head">
            <span class="form-section__num" aria-hidden="true">6</span>
            <div>
              <h2 class="form-section__title" id="afc-sec6-title">Event registration</h2>
              <p class="form-section__hint">Step 2 registers the membership you just created for PATHWAY. Health details are optional.</p>
            </div>
          </div>

          <div class="afc-card afc-card--raised" style="margin-bottom:var(--afc-space-5)">
            <div class="afc-card__body">
              <p class="afc-label afc-label--muted" style="margin:0 0 var(--afc-space-2)">Check your details</p>
              <ul class="rail-list" id="afc-summary"></ul>
            </div>
          </div>

          <div class="afc-field">
            <label class="afc-field__label" for="afc-allergies">Allergies <span class="afc-field__optional">optional</span></label>
            <textarea class="afc-textarea" id="afc-allergies" name="allergies" rows="2" placeholder="e.g. peanuts, dust, a medicine"></textarea>
          </div>
          <div class="afc-field">
            <label class="afc-field__label" for="afc-medical">Medical notes the camp nurse should know <span class="afc-field__optional">optional</span></label>
            <textarea class="afc-textarea" id="afc-medical" name="medical_notes" rows="3" placeholder="Anything the camp nurse should know"></textarea>
            <p class="afc-field__help">Only church staff permitted to see this field will read it.</p>
          </div>
          <div class="afc-field-grid afc-field-grid--2">
            <div class="afc-field">
              <label class="afc-field__label" for="afc-emergency-name">Emergency contact <span class="afc-field__optional">optional</span></label>
              <input class="afc-input" id="afc-emergency-name" name="emergency_contact_name" type="text" maxlength="200" placeholder="Full name">
            </div>
            <div class="afc-field">
              <label class="afc-field__label" for="afc-emergency-phone">Emergency phone <span class="afc-field__optional">optional</span></label>
              <div class="afc-phone">
                <select class="afc-select afc-phone__code" id="afc-emergency-phone-country" name="emergency_contact_phone_country" aria-label="Emergency contact country code">
                  <?php foreach ( afc_phone_countries() as $afc_code => $afc_label ) : ?>
                    <option value="<?php echo esc_attr( $afc_code ); ?>" <?php selected( '+234', $afc_code ); ?>><?php echo esc_html( $afc_label ); ?></option>
                  <?php endforeach; ?>
                </select>
                <input class="afc-input" id="afc-emergency-phone" name="emergency_contact_phone" type="tel" inputmode="tel" maxlength="15" pattern="[0-9 ]{6,14}" placeholder="803 123 4567">
              </div>
            </div>
          </div>
        </section>

        <section class="submit-card" id="afc-guidelines" aria-labelledby="afc-guidelines-title" hidden>
          <div>
            <h2 class="form-section__title" id="afc-guidelines-title" style="margin:0">Event guidelines</h2>
            <p class="form-section__hint" style="margin-top:2px">
              <a id="afc-guidelines-link" href="#" target="_blank" rel="noopener">Read the full guidelines</a>
            </p>
          </div>
          <ul id="afc-guidelines-list" class="next-steps" style="list-style:disc;padding-left:20px"></ul>
          <label style="display:flex;gap:10px;align-items:flex-start;margin-top:12px">
            <input type="checkbox" id="afc-guidelines-accept" style="margin-top:4px">
            <span>I have read and accept the event guidelines.</span>
          </label>
        </section>

        <section class="submit-card" aria-labelledby="afc-submit-title">
          <div>
            <h2 class="form-section__title" id="afc-submit-title" style="margin:0">Before you submit</h2>
            <p class="form-section__hint" style="margin-top:2px">What happens after you press the button:</p>
          </div>
          <ol class="next-steps">
            <li><span class="afc-steps__num">1</span><p>We save this registration and show the ticket code on the confirmation page. If you gave an email, we also email it to <strong id="afc-confirm-email">your email address</strong>.</p></li>
            <li><span class="afc-steps__num">2</span><p>The youth team reviews registrations and your branch youth leader may contact the guardian.</p></li>
            <li><span class="afc-steps__num">3</span><p>Bring the ticket code to check-in on Dec 25. If the event fills up, you keep your place on the waiting list.</p></li>
          </ol>
          <p class="data-use">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
            <span>Apostolic Faith Church stores these details for event administration only. Medical notes are visible only to permitted church staff. Nothing is shared with third parties, and there is no payment step anywhere on this page.</span>
          </p>

          <?php if ( '' !== $afc_site_key ) : ?>
            <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
            <div id="afc-turnstile" class="cf-turnstile" data-sitekey="<?php echo esc_attr( $afc_site_key ); ?>" data-theme="light"></div>
            <p id="afc-turnstile-help" class="afc-help" hidden>
Verification not loading? <button type="button" id="afc-turnstile-retry" class="afc-link-button">Retry verification</button>. If it still fails, open this page in Chrome or Safari.
            </p>
          <?php endif; ?>
          <p id="afc-form-status" class="afc-alert afc-alert--warn" role="alert" hidden style="margin-top:var(--afc-space-4)"></p>

          <div class="submit-row" style="margin-top:var(--afc-space-4)">
            <button type="button" class="afc-btn afc-btn--ghost" id="afc-step2-back">Back to membership details</button>
            <button type="submit" class="afc-btn afc-btn--primary afc-btn--lg afc-btn--block" id="afc-submit">Submit registration — free</button>
            <p class="submit-row__note">Prefer to register in person? Ask an usher after any Sunday service, or write to events@afcokearo.org.</p>
          </div>
        </section>
      </div>
    </form>
  </div>
</div>

<section class="band band--inset" id="programme" aria-labelledby="programme-title">
  <div class="afc-container">
    <div class="band__head">
      <p class="afc-label afc-label--muted">PATHWAY · programme</p>
      <h2 class="afc-h2" id="programme-title">Four days, end to end.</h2>
      <p class="afc-lede">Pick a day to see the sessions. Times and rooms are confirmed by the youth team before camp.</p>
    </div>
    <div class="afc-schedule" id="afc-schedule" data-event="ystc26" data-api="<?php echo esc_url( afc_portal_base_url() ); ?>" data-ajax="<?php echo esc_url( admin_url( 'admin-ajax.php?action=afc_schedule' ) ); ?>">
      <script type="application/json" id="afc-schedule-data"><?php echo wp_json_encode( $afc_schedule, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ); ?></script>
      <div class="afc-schedule__tabs" id="afc-schedule-tabs" role="tablist" aria-label="Programme days"></div>
      <div class="afc-schedule__days" id="afc-schedule-days">
        <p class="afc-body">Loading the programme…</p>
      </div>
    </div>
  </div>
</section>

<section class="band" id="faq" aria-labelledby="faq-title">
  <div class="afc-container">
    <div class="band__head">
      <p class="afc-label afc-label--muted">Questions</p>
      <h2 class="afc-h2" id="faq-title">Answers for youth, teens and parents.</h2>
    </div>
    <div class="afc-grid afc-grid--3">
      <div class="mini-card"><h3>Is it really free?</h3><p>Yes — attendance is free. No fees, no tiers, no payment step.</p></div>
      <div class="mini-card"><h3>Can a guardian register a teen?</h3><p>Yes. Enter the teen’s details, then the guardian’s name, phone and consent. The form asks automatically when the date of birth shows the registrant is under 18.</p></div>
      <div class="mini-card"><h3>What about groups?</h3><p>Register each person separately. The youth team can link fellowship groups after registration.</p></div>
      <div class="mini-card"><h3>Medical or dietary needs?</h3><p>Add them in the optional health section. Only permitted church staff can read medical notes.</p></div>
      <div class="mini-card"><h3>Phones at camp?</h3><p>The youth team confirms the phone policy before camp. A guardian can always reach the church office.</p></div>
      <div class="mini-card"><h3>Who do I contact?</h3><p>Write to <!--email_off--><a class="afc-link" href="mailto:events@afcokearo.org">events@afcokearo.org</a><!--/email_off--> for registration and safeguarding questions.</p></div>
    </div>
  </div>
</section>
</main>

<?php echo afc_modern_footer( '/' ); ?>
<!-- /wp:html -->
