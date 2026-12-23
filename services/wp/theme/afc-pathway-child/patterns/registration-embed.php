<?php
/**
 * Title: Apostolic Faith Church Registration Embed
 * Slug: afc-pathway-child/registration-embed
 * Categories: afc
 * Description: FREE two-step registration — membership first, then the Youth Summit + Teen Camp event. No payment fields. WP stores no PII.
 */
?>
<!-- wp:group -->
<div class="wp-block-group" id="register"><!-- wp:heading {"level":2} --><h2>Two steps. Membership first, then the event.</h2><!-- /wp:heading -->
<!-- wp:paragraph --><p>Step 1 creates your church membership record. Step 2 registers that member for PATHWAY. It is free, and WordPress does not store your details.</p><!-- /wp:paragraph -->
<!-- wp:html -->
<?php
$afc_branch_rows = function_exists( 'afc_get_branches' ) ? afc_get_branches() : array();
$afc_site_key     = function_exists( 'afc_turnstile_site_key' ) ? afc_turnstile_site_key() : '';
?>
<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" class="afc-register" id="afc-registration-form">
<?php wp_nonce_field( 'afc_ystc_register' ); ?>
<input type="hidden" name="action" value="afc_ystc_register" />

<div data-afc-step="1">
<fieldset class="afc-audience">
<legend>Step 1 — Membership</legend>
<p><label for="afc-first-name">First name *</label><input id="afc-first-name" name="first_name" type="text" autocomplete="given-name" required="required" minlength="1" maxlength="120" placeholder="First name" /></p>
<p><label for="afc-last-name">Surname *</label><input id="afc-last-name" name="last_name" type="text" autocomplete="family-name" required="required" minlength="1" maxlength="120" placeholder="Surname" /></p>
<p><label>Sex *</label>
<label><input type="radio" name="gender" value="male" required="required" /> Male</label>
<label><input type="radio" name="gender" value="female" /> Female</label>
</p>
<p><label for="afc-email">Email <span>(optional)</span></label><input id="afc-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" /><small>Optional. Your ticket code is shown on the confirmation page, and emailed when you give an email address.</small></p>
<p><label for="afc-phone">Phone / WhatsApp *</label><input id="afc-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required="required" maxlength="20" title="Enter 11 digits; spaces are allowed." placeholder="0803 123 4567" /><small>11 digits; spaces are allowed. WhatsApp is preferred but any phone is welcome.</small></p>
<p><label for="afc-password">Member password *</label><input id="afc-password" name="password" type="password" autocomplete="new-password" minlength="8" required="required" placeholder="At least 8 characters" /><small>You will use this to sign in to the member portal. Existing members can keep using their current password.</small></p>
<p><label for="afc-password-confirm">Confirm password *</label><input id="afc-password-confirm" name="password_confirm" type="password" autocomplete="new-password" minlength="8" required="required" placeholder="Repeat the password" /></p>
<p><label for="afc-dob">Date of birth *</label><input id="afc-dob" name="date_of_birth" type="date" required="required" /></p>
<p><label for="afc-marital">Marital status *</label>
<select id="afc-marital" name="marital_status" required="required">
<option value="">Select marital status</option>
<option value="single">Single</option>
<option value="married">Married</option>
<option value="widowed">Widowed</option>
<option value="divorced">Divorced</option>
<option value="separated">Separated</option>
</select></p>
<p><label for="afc-branch">Branch *</label>
<select id="afc-branch" name="branch_code" required="required">
<option value="">Select your branch</option>
<?php foreach ( $afc_branch_rows as $afc_branch ) : ?>
<option value="<?php echo esc_attr( $afc_branch['code'] ); ?>"><?php echo esc_html( $afc_branch['name'] ); ?> (<?php echo esc_html( $afc_branch['code'] ); ?>)</option>
<?php endforeach; ?>
</select>
<?php if ( empty( $afc_branch_rows ) ) : ?><small>Branch list could not load. Please reload the page or contact the church office.</small><?php endif; ?>
</p>
<p><label for="afc-education">Education *</label>
<select id="afc-education" name="education_level" required="required">
<option value="">Select education</option>
<option value="none">None</option>
<option value="primary">Primary</option>
<option value="secondary">Secondary</option>
<option value="post_secondary">Post Secondary</option>
<option value="undergraduate">Undergraduate</option>
<option value="post_tertiary">Post Tertiary</option>
</select></p>
<p><label for="afc-employment">Category *</label>
<select id="afc-employment" name="employment_status" required="required">
<option value="">Select category</option>
<option value="unemployed">Unemployed</option>
<option value="employed">Employed</option>
<option value="self_employed">Self-Employed / Business Owner</option>
</select></p>
<p><label for="afc-occupation">Profession / Field of study</label><input id="afc-occupation" name="occupation" type="text" maxlength="200" placeholder="e.g. Teacher, Undergraduate, Business" /></p>
<fieldset class="afc-consent">
<legend>Consent</legend>
<label><input type="checkbox" name="consent_data" value="1" required="required" /> I consent to Apostolic Faith Church storing and using these details for membership and event administration. Read our <a href="<?php echo esc_url( home_url( '/privacy-policy/' ) ); ?>">Privacy Policy</a>. *</label>
<label><input type="checkbox" name="consent_media" value="1" /> I consent to photographs or video at church events. <span>(optional)</span></label>
<label><input type="checkbox" name="consent_whatsapp" value="1" /> Send my ticket and event updates to this WhatsApp number. <span>(optional)</span></label>
</fieldset>
<fieldset class="afc-guardian" id="afc-guardian-fields" hidden>
<legend>Guardian details <span>(required for under-18s)</span></legend>
<p><label for="afc-guardian-name">Guardian full name *</label><input id="afc-guardian-name" name="guardian_name" type="text" autocomplete="name" minlength="2" placeholder="Guardian full name" /></p>
<p><label for="afc-guardian-phone">Guardian phone *</label><input id="afc-guardian-phone" name="guardian_phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" title="Enter 11 digits; spaces are allowed." placeholder="0803 123 4567" /></p>
<p><label for="afc-guardian-email">Guardian email <span>(optional)</span></label><input id="afc-guardian-email" name="guardian_email" type="email" autocomplete="email" placeholder="guardian@example.com" /></p>
<p class="afc-guardian-consent"><label><input type="checkbox" name="guardian_consent" value="1" /> I am the guardian and I consent to this membership and event registration. *</label></p>
</fieldset>
<p><button type="button" class="wp-element-button" id="afc-step1-next">Continue to event registration</button></p>
</div>

<div data-afc-step="2" hidden>
<fieldset class="afc-audience">
<legend>Step 2 — Event registration</legend>
<p><strong>PATHWAY — Youth Summit + Teen Camp 2026</strong><br />Dec 25–28, 2026 · Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro · 11-17, Folashade Campbell Avenue, Off Matogun Road, Oke Aro, Ogun, Nigeria · <span class="afc-badge afc-badge--free">FREE — no fees</span></p>
<ul id="afc-summary"></ul>
<p><small>Your ticket code and QR check-in pass appear on the confirmation page. If you give an email address, we also email them. Your membership record is created first.</small></p>
</fieldset>
<?php if ( '' !== $afc_site_key ) : ?>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
<div id="afc-turnstile" class="cf-turnstile" data-sitekey="<?php echo esc_attr( $afc_site_key ); ?>" data-theme="light"></div>
<p id="afc-turnstile-help" class="afc-help" hidden>
Verification not loading? <button type="button" id="afc-turnstile-retry" class="afc-link-button">Retry verification</button>. If it still fails, open this page in Chrome or Safari.
</p>
<?php endif; ?>
<p id="afc-form-status" role="alert" hidden></p>
<p><button type="button" class="wp-element-button is-style-outline" id="afc-step2-back">Back</button> <button type="submit" class="wp-element-button" id="afc-submit">Complete registration — free</button></p>
</div>
</form>
<!-- /wp:html -->
</div>
<!-- /wp:group -->
