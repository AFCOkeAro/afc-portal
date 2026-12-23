<?php
/**
 * Title: Apostolic Faith Church Modern Confirmation
 * Slug: afc-pathway-child/modern-confirmation
 * Categories: afc
 * Description: PATHWAY registration confirmation — modern ticket card, add-to-calendar, friend invitations (WhatsApp deep link / email), and a client-side shareable flyer. The ticket code in the URL is the bearer key; the page reads only safe event facts.
 */
$afc_api  = function_exists( 'afc_portal_base_url' ) ? afc_portal_base_url() : 'https://office.afcokearo.org';
$afc_seal = get_stylesheet_directory_uri() . '/assets/img/afc-seal-jtlw.png';
$afc_status = isset( $_GET['status'] ) ? sanitize_key( wp_unslash( $_GET['status'] ) ) : 'success';
$afc_ref    = isset( $_GET['ref'] ) ? (string) wp_unslash( $_GET['ref'] ) : '';
// Server-render the ticket facts so the code (and QR) survive a blocked
// confirmation script: same shape the JS sets on load, escaped the same way.
$afc_has_code = in_array( $afc_status, array( 'success', 'waitlisted', 'confirmed' ), true )
	&& 1 === preg_match( '/^[A-Za-z0-9._-]{1,64}$/', $afc_ref );
// Successful registrations see Invite-a-friend + Flyer immediately, even
// if the confirmation script or its context fetch fails (Dec 2026: the
// hardcoded hidden attribute left them invisible whenever JS hiccuped).
// The script still hides them again for genuinely unknown ticket codes.
$afc_sections_hidden = $afc_has_code ? '' : ' hidden';
$afc_ticket_code = $afc_has_code ? $afc_ref : '';
$afc_qr_src = $afc_has_code
	? $afc_api . '/api/tickets/qr/' . rawurlencode( $afc_ticket_code )
	: '';
?>
<!-- wp:html -->
<?php echo afc_modern_header( '/', '/ystc26/#register' ); ?>

<main id="main">
<div class="confirm-page" id="afc-confirmation"
  data-api="<?php echo esc_url( $afc_api ); ?>"
  data-event-url="<?php echo esc_url( home_url( '/ystc26/#register' ) ); ?>"
  data-seal="<?php echo esc_url( $afc_seal ); ?>">

  <div class="page-head confirm-head">
    <div class="page-head__inner">
      <p class="afc-label">PATHWAY · registration confirmation</p>
      <h1 id="afc-confirm-title">You’re registered.</h1>
      <p class="page-head__lead" id="afc-confirm-copy">Your place at the Youth Summit + Teen Camp 2026 is reserved. Keep your ticket code for check-in.</p>
      <div class="confirm-ticket-strip">
        <span class="afc-label afc-label--muted">Ticket code</span>
        <strong id="afc-ticket-ref"><?php echo $afc_has_code ? esc_html( $afc_ticket_code ) : '—'; ?></strong>
        <button type="button" class="afc-btn afc-btn--secondary afc-btn--sm" id="afc-copy-code">Copy code</button>
        <span class="afc-badge afc-badge--info" id="afc-ticket-status">Confirmed</span>
      </div>
      <p class="afc-meta" id="afc-confirm-fallback">If your code does not appear, keep this page or contact the church office. If you gave an email, the link is also in your confirmation email.</p>
      <p class="afc-meta" id="afc-confirm-script-notice" hidden>Interactive parts (invite-a-friend, flyer and calendar links) did not load. Refresh the page once — if they still do not appear, open this page in Chrome or Safari. Your ticket code above stays valid.</p>
      <p id="afc-membership-continue" hidden style="margin-top:var(--afc-space-3)">
        <a class="afc-btn afc-btn--primary" href="https://office.afcokearo.org/member/login">Sign in to finish event registration</a>
      </p>
    </div>
  </div>

  <div class="afc-container confirm-body">
    <div class="confirm-grid">
      <div class="confirm-main">

        <section class="confirm-card" id="afc-ticket-card" data-requires-ticket>
          <div class="confirm-card__head">
            <div>
              <p class="afc-label afc-label--muted">Your ticket</p>
              <h2 class="afc-h2">Show this at the door.</h2>
            </div>
            <span class="afc-badge afc-badge--free">Free</span>
          </div>
          <div class="confirm-ticket-grid">
            <div class="confirm-qr">
              <img id="afc-confirm-qr" alt="Your PATHWAY ticket QR code" width="220" height="220"<?php echo $afc_has_code ? ' src="' . esc_url( $afc_qr_src ) . '"' : ' hidden'; ?>>
              <div class="confirm-qr__placeholder" id="afc-qr-placeholder"<?php echo $afc_has_code ? " hidden" : ""; ?>>QR loads with your code</div>
            </div>
            <div class="confirm-ticket-copy">
              <p class="afc-label afc-label--muted">Ticket code</p>
              <p class="confirm-code" id="afc-ticket-code"><?php echo $afc_has_code ? esc_html( $afc_ticket_code ) : "—"; ?></p>
              <p class="afc-body">Keep this code. It is the only thing you need at check-in if the camera cannot read the QR, and it is also in your confirmation email when you gave an email address.</p>
              <div class="confirm-actions confirm-actions--calendar">
                <div class="calendar-menu">
                  <button type="button" class="afc-btn afc-btn--primary" id="afc-calendar-toggle" aria-haspopup="true" aria-expanded="false">
                    Add to calendar <span aria-hidden="true">▾</span>
                  </button>
                  <div class="calendar-menu__list" id="afc-calendar-menu" hidden>
                    <a id="afc-google-calendar" href="#" target="_blank" rel="noopener">Google Calendar</a>
                    <a id="afc-cal-outlook" href="#" target="_blank" rel="noopener">Outlook.com</a>
                    <a id="afc-cal-office" href="#" target="_blank" rel="noopener">Microsoft 365</a>
                    <a id="afc-cal-yahoo" href="#" target="_blank" rel="noopener">Yahoo Calendar</a>
                    <a id="afc-calendar-link" href="#">Download .ics</a>
                  </div>
                </div>
                <a class="afc-btn afc-btn--ghost" href="/ystc26/">Event page</a>
              </div>
            </div>
          </div>
        </section>

        <section class="confirm-card" id="afc-invite-card" data-requires-ticket<?php echo $afc_sections_hidden; ?>>
          <div class="confirm-card__head">
            <div>
              <p class="afc-label afc-label--muted">Bring a friend</p>
              <h2 class="afc-h2">Invite someone.</h2>
            </div>
          </div>
          <p class="afc-body">Add a friend’s name and phone and/or email. Choose how WhatsApp is sent: <strong>My WhatsApp</strong> opens your own app with the message ready; <strong>Church WhatsApp</strong> sends an approved Apostolic Faith Church template from the church. Email is sent by the church. Every invitation is signed by <strong id="afc-inviter-name">you</strong>.</p>

          <div class="invite-channel" role="radiogroup" aria-label="WhatsApp sending method">
            <label class="afc-choice">
              <input type="radio" name="afc-invite-api" value="personal" checked>
              <span class="afc-choice__text">My WhatsApp <span class="afc-choice__hint">Opens your app with the message ready</span></span>
            </label>
            <label class="afc-choice">
              <input type="radio" name="afc-invite-api" value="cloud" id="afc-invite-api-cloud" disabled>
              <span class="afc-choice__text">Church WhatsApp <span class="afc-choice__hint" id="afc-invite-cloud-hint">Checking availability…</span></span>
            </label>
          </div>
          <label class="afc-choice invite-consent">
            <input type="checkbox" id="afc-invite-consent">
            <span class="afc-choice__text">I have my friend’s permission to send this WhatsApp invitation. <span class="afc-choice__hint">Required for Church WhatsApp.</span></span>
          </label>
          <p class="afc-meta" id="afc-invite-mode-note">My WhatsApp opens your app with the message ready. Church WhatsApp sends an approved Apostolic Faith Church template from the church.</p>

          <div class="invite-list" id="afc-invite-rows"></div>

          <template id="afc-invite-row-template">
            <div class="invite-row">
              <div class="invite-row__top">
                <div class="afc-field">
                  <label class="afc-field__label">Friend’s name <span class="afc-field__req">*</span></label>
                  <input class="afc-input" data-field="name" type="text" maxlength="120" placeholder="Friend’s full name">
                </div>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-action="remove">Remove</button>
              </div>
              <div class="invite-row__grid">
                <div class="afc-field">
                  <label class="afc-field__label">Phone / WhatsApp</label>
                  <div class="afc-phone">
                    <select class="afc-select afc-phone__code" data-field="country" aria-label="Friend’s country code">
                      <?php foreach ( afc_phone_countries() as $afc_code => $afc_label ) : ?>
                        <option value="<?php echo esc_attr( $afc_code ); ?>" <?php selected( '+234', $afc_code ); ?>><?php echo esc_html( $afc_label ); ?></option>
                      <?php endforeach; ?>
                    </select>
                    <input class="afc-input" data-field="phone" type="tel" inputmode="tel" maxlength="15" placeholder="803 123 4567">
                  </div>
                </div>
                <div class="afc-field">
                  <label class="afc-field__label">Email</label>
                  <input class="afc-input" data-field="email" type="email" maxlength="255" placeholder="friend@example.com">
                </div>
              </div>
              <div class="invite-row__actions">
                <button type="button" class="afc-btn afc-btn--primary" data-action="whatsapp">Send WhatsApp</button>
                <button type="button" class="afc-btn afc-btn--secondary" data-action="email">Send email</button>
                <span class="invite-row__status" role="status"></span>
              </div>
            </div>
          </template>

          <div class="confirm-actions">
            <button type="button" class="afc-btn afc-btn--secondary" id="afc-add-invite">Add another friend</button>
            <button type="button" class="afc-btn afc-btn--ghost" id="afc-email-all">Email everyone with an address</button>
          </div>
          <p class="afc-meta">Personal WhatsApp opens your app; Church WhatsApp sends from Apostolic Faith Church. Email invites are sent by the church.</p>
        </section>

        <section class="confirm-card" id="afc-flyer-card" data-requires-ticket<?php echo $afc_sections_hidden; ?>>
          <div class="confirm-card__head">
            <div>
              <p class="afc-label afc-label--muted">Share the moment</p>
              <h2 class="afc-h2">Make your flyer.</h2>
            </div>
          </div>
          <p class="afc-body">Add your photo and name, then download or share. The event team sets the design and text. Everything stays in your browser and is never uploaded. <a id="afc-flyer-public-link" href="/register/confirmation/">Create a flyer anytime</a> — the page stays open until the event ends.</p>

          <div class="flyer-grid">
            <div class="flyer-preview">
              <canvas id="afc-flyer-canvas" width="1080" height="1080" aria-label="Your PATHWAY flyer preview"></canvas>
            </div>
            <div class="flyer-controls">
              <div class="afc-field">
                <label class="afc-field__label" for="afc-flyer-photo">Your photo</label>
                <input class="afc-input afc-input--file" id="afc-flyer-photo" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime">
                <p class="afc-field__help">Photo or a short video · max 10 MB · a clear, well-lit portrait works best.</p>
              </div>

              <div class="afc-field">
                <label class="afc-field__label" for="afc-flyer-name">Your name <span class="afc-field__req">*</span></label>
                <input class="afc-input" id="afc-flyer-name" type="text" maxlength="70" placeholder="Your Name">
              </div>
              <div class="afc-field">
                <label class="afc-field__label" for="afc-flyer-role">Role or company <span class="afc-field__optional">optional</span></label>
                <input class="afc-input" id="afc-flyer-role" type="text" maxlength="70" placeholder="e.g. Youth, Oke Aro branch">
              </div>
              <div class="confirm-actions">
                <button type="button" class="afc-btn afc-btn--primary" id="afc-flyer-download">Download flyer</button>
                <button type="button" class="afc-btn afc-btn--secondary" id="afc-flyer-share">Share flyer</button>
              </div>
              <div class="flyer-social" aria-label="Share your flyer">
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-share="whatsapp">WhatsApp</button>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-share="instagram">Instagram</button>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-share="facebook">Facebook</button>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-share="tiktok">TikTok</button>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-share="x">X</button>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-share="linkedin">LinkedIn</button>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" data-share="telegram">Telegram</button>
                <button type="button" class="afc-btn afc-btn--ghost afc-btn--sm" id="afc-copy-caption">Copy caption</button>
              </div>
              <p class="afc-meta">Instagram and TikTok do not support a prefilled web post; those buttons download the flyer and copy your caption so you can attach it in the app.</p>
              <p class="afc-meta" id="afc-flyer-status" role="status"></p>
            </div>
          </div>
        </section>

        <section class="confirm-card" id="afc-next-card">
          <div class="confirm-card__head">
            <div>
              <p class="afc-label afc-label--muted">Next</p>
              <h2 class="afc-h2">What happens next.</h2>
            </div>
          </div>
          <ol class="next-steps">
            <li><span class="afc-steps__num">1</span><p>Save your ticket code above. If you gave an email address, watch for your confirmation email — it repeats the code and includes a calendar file.</p></li>
            <li><span class="afc-steps__num">2</span><p>Bring the QR or the ticket code to check-in on Dec 25 at the Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro.</p></li>
            <li><span class="afc-steps__num">3</span><p>Invite a friend. Every place is free, and a guardian consents for anyone under 18.</p></li>
          </ol>
        </section>
      </div>

      <aside class="confirm-rail" aria-label="Event summary">
        <div class="afc-card afc-card--flush rail-card">
          <div class="afc-card__head">
            <p class="afc-label afc-label--muted">You are registered for</p>
          </div>
          <div class="afc-card__body">
            <p class="afc-h3" id="afc-event-title" style="margin:0 0 var(--afc-space-4)">Youth Summit + Teen Camp 2026 — PATHWAY</p>
            <dl class="rail-facts">
              <div><dt class="afc-label afc-label--muted">Dates</dt><dd id="afc-event-date">Dec 25–28, 2026</dd></div>
              <div><dt class="afc-label afc-label--muted">Where</dt><dd id="afc-event-location">Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro</dd><dd class="afc-meta">11-17, Folashade Campbell Avenue, Off Matogun Road, Oke Aro, Ogun, Nigeria</dd></div>
              <div><dt class="afc-label afc-label--muted">Fee</dt><dd>Free — no fees</dd></div>
            </dl>
          </div>
        </div>
        <div class="afc-card rail-card">
          <p class="afc-label afc-label--muted" style="margin:0 0 var(--afc-space-3)">Need help?</p>
          <p class="afc-body" style="font-size:var(--afc-text-sm); color:var(--afc-text-secondary)">Write to <!--email_off--><a class="afc-link afc-link--tall" href="mailto:events@afcokearo.org">events@afcokearo.org</a><!--/email_off--> — or ask an usher after any Sunday service.</p>
        </div>
      </aside>
    </div>
  </div>
</div>
</main>

<?php echo afc_modern_footer( '/' ); ?>
<!-- /wp:html -->
