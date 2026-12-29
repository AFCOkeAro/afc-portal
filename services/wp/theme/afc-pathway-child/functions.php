<?php
/**
 * AFC Pathway Child — functions.php (AFC-1209 / AFC-1210 / AFC-1243).
 *
 * What this file does (and does not do):
 * - Registers the shared pattern category + block styles. No page builders.
 * - Provides the server-side registration handler. The WP form POSTs to
 *   admin-post.php; this handler validates, then POSTs server-to-server to the
 *   portal endpoint (AFC_PORTAL_REGISTER_URL). WordPress never calls Directus
 *   directly and never holds a Directus token (AFC-1208 ADR §3).
 * - Maps the WP audience form onto the portal's registration contract:
 *   event, first/last name, optional email, phone, age group, guardian fields, Turnstile
 *   token, and an idempotency key. The portal issues the ticket_code and sends
 *   the confirmation email.
 * - WP stores no PII: nothing is written to the database here. The only state
 *   is the redirect to /register/confirmation with the portal ticket_code.
 *
 * Open/close: AFC_YSTC_REGISTRATION_OPEN=closed serves the closed notice.
 * This is the config-flag rollback path — not a redeploy.
 *
 * Config (host .htaccess / PHP-FPM env):
 *   AFC_PORTAL_REGISTER_URL  https://office.afcokearo.org/api/register
 *   AFC_YSTC_REGISTRATION_OPEN  open|closed
 *   AFC_YSTC_EVENT_ID        portal event UUID for this form
 *   AFC_TURNSTILE_SITE_KEY   public Cloudflare Turnstile site key
 *   AFC_WP_INTERNAL_KEY    server-to-server key for the lookup + member-
 *                          profile pre-checks (single submit challenge).
 *                          Never exposed to the browser.
 */

require_once get_stylesheet_directory() . '/inc/modern-chrome.php';

add_filter( 'body_class', function ( $classes ) {
	if ( function_exists( 'wp_get_environment_type' ) && 'staging' === wp_get_environment_type() ) {
		$classes[] = 'afc-staging';
	}
	if (
		function_exists( 'is_front_page' )
		&& ( is_front_page() || is_page( 'ystc26' ) || is_page( 'confirmation' ) )
	) {
		$classes[] = 'afc';
	}
	return $classes;
} );

// /register/ is only the parent of /register/confirmation/. A direct visit
// gets the one public form rather than a blank page.
add_action( 'template_redirect', function () {
	if ( is_page( 'register' ) ) {
		wp_safe_redirect( home_url( '/ystc26/#register' ) );
		exit;
	}
} );

// Front-end helpers: badge + form primitives used by the shared patterns.
add_action( 'wp_enqueue_scripts', function () {
	// Cache-bust theme assets by file mtime. A fixed version string ('1.0.0')
	// leaves browsers and the CDN serving the old JS/CSS after every deploy.
	$afc_ver = function ( $relative ) {
		$path = get_stylesheet_directory() . $relative;
		return file_exists( $path ) ? (string) filemtime( $path ) : '1.0.0';
	};
	// AFC-1304 rev 4: Fraunces / Figtree / Literata are self-hosted in this
	// theme, so no visitor request touches a third-party font host.
	wp_enqueue_style(
		'afc-fonts',
		get_stylesheet_directory_uri() . '/assets/afc-fonts.css',
		array(),
		$afc_ver( '/assets/afc-fonts.css' )
	);
	// AFC-1300/1330: the home, event and confirmation pages use the modern
	// public layer; every other page keeps the original styles.
	$afc_modern = ( function_exists( 'is_front_page' ) && is_front_page() )
		|| ( function_exists( 'is_page' ) && is_page( array( 'ystc26', 'confirmation' ) ) );
	if ( $afc_modern ) {
		wp_enqueue_style(
			'afc-modern',
			get_stylesheet_directory_uri() . '/assets/afc-modern.css',
			array( 'afc-fonts' ),
			$afc_ver( '/assets/afc-modern.css' )
		);
	} else {
		wp_enqueue_style(
			'afc-pathway-child',
			get_stylesheet_directory_uri() . '/assets/afc.css',
			array( 'afc-fonts' ),
			$afc_ver( '/assets/afc.css' )
		);
	}
	if ( function_exists( 'is_page' ) && is_page( 'ystc26' ) ) {
		wp_enqueue_script(
			'afc-registration',
			get_stylesheet_directory_uri() . '/assets/registration.js',
			array(),
			$afc_ver( '/assets/registration.js' ),
			true
		);
		$afc_maps_key = (string) apply_filters(
			'afc_google_maps_key',
			(string) get_option( 'afc_google_maps_key', '' )
		);
		$afc_draft = array();
		if ( isset( $_GET['draft'] ) ) {
			$draft_key = sanitize_text_field( wp_unslash( $_GET['draft'] ) );
			if ( preg_match( '/^[A-Za-z0-9]+$/', $draft_key ) ) {
				$stored = get_transient( 'afc_reg_draft_' . $draft_key );
				if ( is_array( $stored ) ) {
					$afc_draft = $stored;
				}
			}
		}
		wp_localize_script( 'afc-registration', 'afcRegistration', array(
			'draft'         => $afc_draft,
			'googleMapsKey' => $afc_maps_key,
			'country'       => 'NG',
			'ajaxUrl'       => admin_url( 'admin-ajax.php' ),
			'lookupNonce'   => wp_create_nonce( 'afc_ystc_lookup' ),
			'profileNonce'  => wp_create_nonce( 'afc_ystc_profile' ),
			'memberLoginUrl' => afc_member_login_url(),
		) );
		wp_enqueue_script(
			'afc-registration-lookup',
			get_stylesheet_directory_uri() . '/assets/registration-lookup.js',
			array( 'afc-registration' ),
			$afc_ver( '/assets/registration-lookup.js' ),
			true
		);
		wp_enqueue_script(
			'afc-registration-profile',
			get_stylesheet_directory_uri() . '/assets/registration-profile.js',
			array( 'afc-registration', 'afc-registration-lookup' ),
			$afc_ver( '/assets/registration-profile.js' ),
			true
		);
	}
	if ( function_exists( 'is_page' ) && is_page( 'confirmation' ) ) {
		wp_enqueue_style(
			'afc-confirmation',
			get_stylesheet_directory_uri() . '/assets/afc-confirmation.css',
			array( 'afc-modern' ),
			$afc_ver( '/assets/afc-confirmation.css' )
		);
		wp_enqueue_script(
			'afc-confirmation',
			get_stylesheet_directory_uri() . '/assets/confirmation.js',
			array(),
			$afc_ver( '/assets/confirmation.js' ),
			true
		);
		wp_add_inline_script(
			'afc-confirmation',
			'setTimeout(function(){if(window.afcConfirmationReady)return;var el=document.getElementById(\'afc-confirm-script-notice\');if(el)el.hidden=false;},8000);',
			'after'
		);
	}
} );

// Pattern category for the shared family.
add_action( 'init', function () {
	register_block_pattern_category( 'afc', array( 'label' => __( 'Apostolic Faith Church', 'afc-pathway-child' ) ) );
} );

// Pill buttons + badge helpers via block styles (kept minimal; tokens live in theme.json).
add_action( 'init', function () {
	register_block_style( 'core/button', array( 'name' => 'afc-pill', 'label' => __( 'Apostolic Faith Church pill', 'afc-pathway-child' ) ) );
} );

function afc_portal_register_url() {
	$url = getenv( 'AFC_PORTAL_REGISTER_URL' );
	if ( ! is_string( $url ) || '' === trim( $url ) ) {
		$url = isset( $_SERVER['AFC_PORTAL_REGISTER_URL'] ) ? (string) $_SERVER['AFC_PORTAL_REGISTER_URL'] : '';
	}
	if ( '' === trim( $url ) ) {
		return '';
	}
	return esc_url_raw( trim( $url ) );
}

function afc_registration_is_open() {
	$flag = getenv( 'AFC_YSTC_REGISTRATION_OPEN' );
	return 'open' === strtolower( trim( (string) $flag ) );
}

function afc_registration_event_id() {
	$id = getenv( 'AFC_YSTC_EVENT_ID' );
	if ( ! is_string( $id ) || '' === trim( $id ) ) {
		$id = isset( $_SERVER['AFC_YSTC_EVENT_ID'] ) ? (string) $_SERVER['AFC_YSTC_EVENT_ID'] : '';
	}
	return trim( $id );
}

/**
 * Event id used by the public programme section. Prefer the registration
 * form's env id, then a WP option so a host without SetEnv still works.
 */
function afc_public_event_id() {
	$id = afc_registration_event_id();
	if ( '' !== $id ) return $id;
	return trim( (string) get_option( 'afc_public_event_id', '' ) );
}

function afc_turnstile_site_key() {
	$key = getenv( 'AFC_TURNSTILE_SITE_KEY' );
	return is_string( $key ) ? trim( $key ) : '';
}

function afc_wp_internal_key() {
	$key = getenv( 'AFC_WP_INTERNAL_KEY' );
	if ( is_string( $key ) && '' !== trim( $key ) ) {
		return trim( $key );
	}
	if ( isset( $_SERVER['AFC_WP_INTERNAL_KEY'] ) && is_string( $_SERVER['AFC_WP_INTERNAL_KEY'] ) ) {
		return trim( (string) $_SERVER['AFC_WP_INTERNAL_KEY'] );
	}
	return '';
}

function afc_registration_redirect( $status, $ref = '' ) {
	// Retryable failures keep the typed data (Dec 2026): invalid and
	// verification-failed return to the form with a draft transient
	// instead of the confirmation page, so mobile users never retype
	// the whole form after a validation or verification bounce.
	if ( 'invalid' === $status || 'verification-failed' === $status ) {
		afc_redirect_with_draft( $status, $ref );
	}
	$args = array( 'status' => $status );
	if ( '' !== $ref ) {
		$args['ref'] = $ref;
	}
	wp_safe_redirect( add_query_arg( $args, home_url( '/register/confirmation/' ) ) );
	exit;
}

function afc_redirect_with_draft( $status, $ref = '' ) {
	$args = array(
		'status' => $status,
		'draft'  => afc_stash_registration_draft(),
	);
	if ( '' !== $ref ) {
		$args['ref'] = $ref;
	}
	wp_safe_redirect( add_query_arg( $args, home_url( '/ystc26/' ) ) );
	exit;
}

/**
 * Verification-failure redirect that preserves the registrant's typed
 * data (Dec 2026): a failed human check must never cost a mobile user
 * the whole form. The draft (passwords/tokens excluded) rides a 1-hour
 * transient back to /ystc26/, where registration.js restores it onto
 * step 3 so the retry is one press.
 */
function afc_stash_registration_draft() {
	$skip = array(
		'password',
		'password_confirm',
		'membership_token',
		'cf-turnstile-response',
		'turnstile_token',
		'action',
		'_wpnonce',
	);
	$data = array();
	foreach ( $_POST as $key => $value ) {
		if ( in_array( $key, $skip, true ) || ! is_scalar( $value ) ) {
			continue;
		}
		$data[ $key ] = sanitize_text_field( wp_unslash( $value ) );
	}
	$draft_key = wp_generate_password( 24, false, false );
	set_transient( 'afc_reg_draft_' . $draft_key, $data, HOUR_IN_SECONDS );
	return $draft_key;
}

function afc_redirect_verification_failed() {
	afc_redirect_with_draft( 'verification-failed' );
}

// Server-side two-step handler: create/find the membership record, then
// register that person for the event. FREE event: no payment fields are read,
// accepted, or forwarded — by design there is nowhere to put them.
add_action( 'admin_post_nopriv_afc_ystc_register', 'afc_handle_ystc_register' );
add_action( 'admin_post_afc_ystc_register', 'afc_handle_ystc_register' );

function afc_portal_base_url() {
	$url = afc_portal_register_url();
	if ( '' !== $url ) {
		return preg_replace( '#/api/register/?$#', '', $url );
	}
	return 'https://office.afcokearo.org';
}

function afc_portal_membership_url() {
	return afc_portal_base_url() . '/api/public/membership';
}

function afc_portal_lookup_url() {
	return afc_portal_base_url() . '/api/public/registration-lookup';
}

function afc_portal_member_profile_url() {
	return afc_portal_base_url() . '/api/public/member-profile';
}

function afc_member_login_url() {
	return afc_portal_base_url() . '/member/login';
}

function afc_portal_branches_url() {
	return afc_portal_base_url() . '/api/public/branches';
}

/**
 * Public event facts for the WordPress programme section (AFC-1361).
 * Server-to-server, so the browser never needs CORS against the portal.
 */
function afc_get_public_event( $slug ) {
	$slug = sanitize_title( (string) $slug );
	if ( '' === $slug ) return null;
	$key = 'afc_public_event_' . md5( $slug );
	$cached = get_transient( $key );
	if ( is_array( $cached ) ) return $cached;
	$response = wp_remote_get(
		afc_portal_base_url() . '/api/public/events/' . rawurlencode( $slug ),
		array( 'timeout' => 8 )
	);
	if ( is_wp_error( $response ) || 200 !== (int) wp_remote_retrieve_response_code( $response ) ) {
		return null;
	}
	$body = json_decode( wp_remote_retrieve_body( $response ), true );
	if ( ! is_array( $body ) ) return null;
	set_transient( $key, $body, 5 * MINUTE_IN_SECONDS );
	return $body;
}

/**
 * Same-origin schedule proxy for the programme section. The browser never
 * calls the portal cross-origin, so no CORS dependency.
 */
add_action( 'wp_ajax_nopriv_afc_schedule', 'afc_schedule_proxy' );
add_action( 'wp_ajax_afc_schedule', 'afc_schedule_proxy' );
function afc_schedule_proxy() {
	$event = afc_get_public_event( afc_public_event_id() );
	wp_send_json( is_array( $event ) ? $event : array( 'data' => array( 'schedule' => array() ) ) );
}

add_action( 'wp_ajax_nopriv_afc_ystc_lookup', 'afc_handle_ystc_lookup' );
add_action( 'wp_ajax_afc_ystc_lookup', 'afc_handle_ystc_lookup' );
/**
 * Step 0 identity check: surname + email/phone to the portal lookup.
 * Nonce-gated; the portal answers exact/possible/none and no person data
 * is returned or stored — the browser only learns which step comes next.
 */
function afc_handle_ystc_lookup() {
	check_ajax_referer( 'afc_ystc_lookup' );
	$surname    = isset( $_POST['surname'] ) ? sanitize_text_field( wp_unslash( $_POST['surname'] ) ) : '';
	$first_name = isset( $_POST['first_name'] ) ? sanitize_text_field( wp_unslash( $_POST['first_name'] ) ) : '';
	$email_raw  = isset( $_POST['email'] ) ? trim( (string) wp_unslash( $_POST['email'] ) ) : '';
	$email      = '' !== $email_raw ? sanitize_email( $email_raw ) : '';
	$phone      = afc_combine_phone(
		isset( $_POST['phone_country'] ) ? sanitize_text_field( wp_unslash( $_POST['phone_country'] ) ) : '+234',
		isset( $_POST['phone'] ) ? wp_unslash( $_POST['phone'] ) : ''
	);
	$token      = isset( $_POST['turnstile_token'] ) ? sanitize_text_field( wp_unslash( $_POST['turnstile_token'] ) ) : '';
	if ( '' === $surname || ( '' === $email && '' === trim( $phone, " +\t\n\r\0\x0B" ) ) ) {
		wp_send_json_error( array( 'code' => 'invalid_lookup' ), 400 );
	}
	if ( '' !== $email_raw && ( '' === $email || ! is_email( $email ) ) ) {
		wp_send_json_error( array( 'code' => 'invalid_lookup' ), 400 );
	}
	error_log( 'afc_diag lookup entry token_len=' . strlen( $token ) );
	$response = afc_post_json(
		afc_portal_lookup_url(),
		array(
			'surname'         => $surname,
			'first_name'      => $first_name,
			'email'           => $email,
			'phone'           => $phone,
			'turnstile_token' => $token,
		),
		wp_generate_uuid4(),
		afc_wp_internal_key()
	);
	if ( is_wp_error( $response ) ) {
		error_log( 'afc_diag lookup portal unreachable' );
		wp_send_json_error( array( 'code' => 'lookup_unavailable' ), 503 );
	}
	if ( 200 !== (int) wp_remote_retrieve_response_code( $response ) ) {
		$diag_code = (int) wp_remote_retrieve_response_code( $response );
		$diag_body = json_decode( wp_remote_retrieve_body( $response ), true );
		$diag_reason = ( is_array( $diag_body ) && isset( $diag_body['data']['code'] ) ) ? sanitize_key( (string) $diag_body['data']['code'] ) : 'none';
		error_log( 'afc_diag lookup portal_code=' . $diag_code . ' reason=' . $diag_reason . ' token_len=' . strlen( $token ) );
		wp_send_json_error( array( 'code' => 'lookup_unavailable' ), 503 );
	}
	$body   = json_decode( wp_remote_retrieve_body( $response ), true );
	$status = isset( $body['data']['status'] ) ? (string) $body['data']['status'] : '';
	if ( ! in_array( $status, array( 'exact', 'possible', 'none' ), true ) ) {
		wp_send_json_error( array( 'code' => 'lookup_unavailable' ), 503 );
	}
	error_log( 'afc_diag lookup ok status=' . sanitize_key( $status ) );
	$out = array( 'status' => $status );
	if ( isset( $body['data']['lookup_claim'] ) && is_string( $body['data']['lookup_claim'] ) ) {
		$out['lookup_claim'] = sanitize_text_field( $body['data']['lookup_claim'] );
	}
	wp_send_json_success( $out );
}

add_action( 'wp_ajax_nopriv_afc_ystc_profile', 'afc_handle_ystc_profile' );
add_action( 'wp_ajax_afc_ystc_profile', 'afc_handle_ystc_profile' );
/**
 * Step 1b ownership proof: verify an existing member password or mint the
 * first login, then return the stored profile for prefill. Gated exactly
 * like the lookup (nonce + human + exact contact match enforced by the
 * portal); the browser only sees the record after proving ownership.
 */
function afc_handle_ystc_profile() {
	check_ajax_referer( 'afc_ystc_profile' );
	$surname    = isset( $_POST['surname'] ) ? sanitize_text_field( wp_unslash( $_POST['surname'] ) ) : '';
	$first_name = isset( $_POST['first_name'] ) ? sanitize_text_field( wp_unslash( $_POST['first_name'] ) ) : '';
	$email      = isset( $_POST['email'] ) ? sanitize_email( wp_unslash( $_POST['email'] ) ) : '';
	$phone      = afc_combine_phone(
		isset( $_POST['phone_country'] ) ? sanitize_text_field( wp_unslash( $_POST['phone_country'] ) ) : '+234',
		isset( $_POST['phone'] ) ? wp_unslash( $_POST['phone'] ) : ''
	);
	$password   = isset( $_POST['password'] ) ? (string) wp_unslash( $_POST['password'] ) : '';
	$intent     = isset( $_POST['intent'] ) ? sanitize_key( wp_unslash( $_POST['intent'] ) ) : '';
	$token      = isset( $_POST['turnstile_token'] ) ? sanitize_text_field( wp_unslash( $_POST['turnstile_token'] ) ) : '';
	if ( '' === $surname || '' === $email || ! is_email( $email ) || '' === trim( $phone, " +\t\n\r\0\x0B" ) ) {
		wp_send_json_error( array( 'code' => 'invalid_profile' ), 400 );
	}
	if ( strlen( $password ) < 8 ) {
		wp_send_json_error( array( 'code' => 'invalid_profile' ), 400 );
	}
	if ( ! in_array( $intent, array( 'verify', 'create' ), true ) ) {
		wp_send_json_error( array( 'code' => 'invalid_profile' ), 400 );
	}
	error_log( 'afc_diag profile entry intent=' . $intent . ' token_len=' . strlen( $token ) );
	$response = afc_post_json(
		afc_portal_member_profile_url(),
		array(
			'surname'         => $surname,
			'first_name'      => $first_name,
			'email'           => $email,
			'phone'           => $phone,
			'password'        => $password,
			'intent'          => $intent,
			'turnstile_token' => $token,
		),
		wp_generate_uuid4(),
		afc_wp_internal_key()
	);
	if ( is_wp_error( $response ) ) {
		error_log( 'afc_diag profile portal unreachable intent=' . $intent );
		wp_send_json_error( array( 'code' => 'profile_unavailable' ), 503 );
	}
	$code = (int) wp_remote_retrieve_response_code( $response );
	if ( 200 !== $code ) {
		$body = json_decode( wp_remote_retrieve_body( $response ), true );
		$reason = isset( $body['data']['code'] ) ? (string) $body['data']['code'] : 'profile_unavailable';
		$status = in_array( $code, array( 400, 401, 403, 409, 429 ), true ) ? $code : 503;
		error_log( 'afc_diag profile portal_code=' . $code . ' reason=' . sanitize_key( $reason ) . ' intent=' . $intent . ' token_len=' . strlen( $token ) );
		wp_send_json_error( array( 'code' => $reason ), $status );
	}
	error_log( 'afc_diag profile ok intent=' . $intent );
	$body = json_decode( wp_remote_retrieve_body( $response ), true );
	if ( ! is_array( $body ) || ! isset( $body['data']['profile'] ) || ! is_array( $body['data']['profile'] ) ) {
		wp_send_json_error( array( 'code' => 'profile_unavailable' ), 503 );
	}
	wp_send_json_success( $body['data'] );
}

function afc_get_branches() {
	$cached = get_transient( 'afc_public_branches' );
	if ( is_array( $cached ) ) {
		return $cached;
	}
	$response = wp_remote_get( afc_portal_branches_url(), array( 'timeout' => 8 ) );
	if ( is_wp_error( $response ) || 200 !== (int) wp_remote_retrieve_response_code( $response ) ) {
		return array();
	}
	$body = json_decode( wp_remote_retrieve_body( $response ), true );
	$rows = isset( $body['data'] ) && is_array( $body['data'] ) ? $body['data'] : array();
	$branches = array();
	foreach ( $rows as $row ) {
		if ( ! empty( $row['code'] ) && ! empty( $row['name'] ) ) {
			$branches[] = array(
				'code' => (string) $row['code'],
				'name' => (string) $row['name'],
			);
		}
	}
	set_transient( 'afc_public_branches', $branches, 5 * MINUTE_IN_SECONDS );
	return $branches;
}

/**
 * Country dial codes offered by the public phone fields. NG +234 is the
 * default and the first option. The same short list ships in the portal
 * PhoneInput component so a number means the same thing on both surfaces.
 */
function afc_phone_countries() {
	return array(
		'+234' => 'NG +234',
		'+233' => 'GH +233',
		'+254' => 'KE +254',
		'+27'  => 'ZA +27',
		'+225' => 'CI +225',
		'+237' => 'CM +237',
		'+221' => 'SN +221',
		'+256' => 'UG +256',
		'+255' => 'TZ +255',
		'+260' => 'ZM +260',
		'+263' => 'ZW +263',
		'+267' => 'BW +267',
		'+264' => 'NA +264',
		'+44'  => 'GB +44',
		'+353' => 'IE +353',
		'+1'   => 'US/CA +1',
		'+61'  => 'AU +61',
		'+64'  => 'NZ +64',
		'+971' => 'AE +971',
		'+966' => 'SA +966',
		'+974' => 'QA +974',
		'+91'  => 'IN +91',
		'+63'  => 'PH +63',
		'+86'  => 'CN +86',
		'+49'  => 'DE +49',
		'+33'  => 'FR +33',
		'+31'  => 'NL +31',
		'+39'  => 'IT +39',
		'+34'  => 'ES +34',
		'+351' => 'PT +351',
		'+46'  => 'SE +46',
		'+47'  => 'NO +47',
		'+45'  => 'DK +45',
		'+41'  => 'CH +41',
		'+55'  => 'BR +55',
	);
}

/**
 * Combine a selected dial code and a national number into E.164.
 * A number that already carries the country code is accepted as-is; the
 * national trunk zero is stripped before the code is prepended.
 */
function afc_combine_phone( $country, $local ) {
	$country = preg_replace( '/[^0-9]/', '', (string) $country );
	$local   = preg_replace( '/[^0-9]/', '', (string) $local );
	if ( '' === $local ) {
		return '';
	}
	if ( '' === $country ) {
		$country = '234';
	}
	if ( 0 === strpos( $local, '00' ) ) {
		$local = substr( $local, 2 );
	}
	if ( 0 === strpos( $local, $country ) && strlen( $local ) >= strlen( $country ) + 7 ) {
		return '+' . $local;
	}
	if ( 0 === strpos( $local, '0' ) ) {
		$local = substr( $local, 1 );
	}
	return '+' . $country . $local;
}

function afc_phone_is_valid( $phone ) {
	return is_string( $phone ) && 1 === preg_match( '/^\+\d{7,15}$/', $phone );
}

function afc_age_from_dob( $dob ) {
	$date = DateTime::createFromFormat( 'Y-m-d', (string) $dob, new DateTimeZone( 'UTC' ) );
	if ( ! $date || $date->format( 'Y-m-d' ) !== (string) $dob ) {
		return null;
	}
	$now = new DateTime( 'now', new DateTimeZone( 'UTC' ) );
	if ( $date > $now ) {
		return null;
	}
	$age = (int) $now->diff( $date )->y;
	return ( $age >= 0 && $age <= 120 ) ? $age : null;
}

function afc_age_group( $age ) {
	if ( $age < 13 ) {
		return 'child';
	}
	if ( $age < 18 ) {
		return 'teen';
	}
	return 'youth';
}

function afc_post_json( $url, $payload, $key, $server_key = '' ) {
	$headers = array(
		'Content-Type'    => 'application/json',
		'Idempotency-Key' => $key,
	);
	if ( is_string( $server_key ) && '' !== $server_key ) {
		// Server-to-server trust for the pre-check calls (lookup + member
		// profile): lets those two run without a user-solved challenge so
		// the single visible Turnstile stays at submit. Never sent from the
		// browser; the membership + event writes always carry the human
		// token instead.
		$headers['X-AFC-WP-Key'] = $server_key;
	}
	return wp_remote_post(
		$url,
		array(
			'timeout' => 25,
			'headers' => $headers,
			'body'    => wp_json_encode( $payload ),
		)
	);
}


/**
 * Nigerian tertiary institutions for the membership datalist (AFC-1355).
 * Curated, not an accreditation register; the form accepts "Other".
 */
function afc_nigerian_institutions() {
	return array(
		'Abia State University, Uturu',
		'Abubakar Tafawa Balewa University, Bauchi',
		'Ahmadu Bello University, Zaria',
		'Air Force Institute of Technology, Kaduna',
		'Akwa Ibom State University, Mkpat Enin',
		'Alex Ekwueme Federal University, Ndufu-Alike',
		'Ambrose Alli University, Ekpoma',
		'Anambra State University, Uli',
		'Auchi Polytechnic, Auchi',
		'Bayero University, Kano',
		'Bells University of Technology, Ota',
		'Benue State University, Makurdi',
		'Bingham University, Karu',
		'Bowen University, Iwo',
		'Caleb University, Imota',
		'Chukwuemeka Odumegwu Ojukwu University, Uli',
		'Covenant University, Ota',
		'Crawford University, Igbesa',
		'Cross River State University of Technology, Calabar',
		'Delta State University, Abraka',
		'Delta State Polytechnic, Otefe-Oghara',
		'Ebonyi State University, Abakaliki',
		'Ekiti State University, Ado-Ekiti',
		'Elizade University, Ilara-Mokin',
		'Enugu State University of Science and Technology, Enugu',
		'Federal Polytechnic, Ado-Ekiti',
		'Federal Polytechnic, Bauchi',
		'Federal Polytechnic, Bida',
		'Federal Polytechnic, Ede',
		'Federal Polytechnic, Idah',
		'Federal Polytechnic, Ilaro',
		'Federal Polytechnic, Kaduna',
		'Federal Polytechnic, Nekede',
		'Federal Polytechnic, Offa',
		'Federal Polytechnic, Oko',
		'Federal University of Agriculture, Abeokuta',
		'Federal University of Agriculture, Makurdi',
		'Federal University of Technology, Akure',
		'Federal University of Technology, Minna',
		'Federal University of Technology, Owerri',
		'Federal University, Birnin Kebbi',
		'Federal University, Dutse',
		'Federal University, Dutsin-Ma',
		'Federal University, Gashua',
		'Federal University, Gusau',
		'Federal University, Kafanchan',
		'Federal University, Kashere',
		'Federal University, Lafia',
		'Federal University, Lokoja',
		'Federal University, Ndifreke',
		'Federal University, Otuoke',
		'Federal University, Oye-Ekiti',
		'Federal University, Wukari',
		'Federal University, Yola',
		'Federal University of Health Sciences, Otukpo',
		'First Technical University, Ibadan',
		'Fountain University, Osogbo',
		'Godfrey Okoye University, Enugu',
		'Gregory University, Uturu',
		'Hallmark University, Ijebu-Itele',
		'Ibrahim Badamasi Babangida University, Lapai',
		'Ignatius Ajuru University of Education, Port Harcourt',
		'Imo State University, Owerri',
		'Joseph Ayo Babalola University, Ikeji-Arakeji',
		'Kaduna State University, Kaduna',
		'Kano University of Science and Technology, Wudil',
		'Katsina University, Katsina',
		'Kebbi State University of Science and Technology, Aliero',
		'Kogi State University, Anyigba',
		'Kwara State University, Malete',
		'Kwara State Polytechnic, Ilorin',
		'Ladoke Akintola University of Technology, Ogbomoso',
		'Lagos State University, Ojo',
		'Lagos State University of Education, Ijanikin',
		'Lagos State University of Science and Technology, Ikorodu',
		'Lagos State Polytechnic, Ikorodu',
		'Lead City University, Ibadan',
		'Michael Okpara University of Agriculture, Umudike',
		'Modibbo Adama University, Yola',
		'Moshood Abiola Polytechnic, Abeokuta',
		'Nasarawa State University, Keffi',
		'National Open University of Nigeria, Abuja',
		'Niger Delta University, Wilberforce Island',
		'Nigerian Army University, Biu',
		'Nigerian Defence Academy, Kaduna',
		'Nigerian Maritime University, Okerenkoko',
		'Nnamdi Azikiwe University, Awka',
		'Novena University, Ogume',
		'Obafemi Awolowo University, Ile-Ife',
		'Olabisi Onabanjo University, Ago-Iwoye',
		'Ondo State University of Science and Technology, Okitipupa',
		'Osun State University, Osogbo',
		'Osun State Polytechnic, Iree',
		'Pan-Atlantic University, Lagos',
		'Plateau State University, Bokkos',
		'Port Harcourt Polytechnic, Port Harcourt',
		'Redeemer’s University, Ede',
		'Rivers State University, Port Harcourt',
		'Sokoto State University, Sokoto',
		'Tai Solarin University of Education, Ijagun',
		'Taraba State University, Jalingo',
		'The Polytechnic, Ibadan',
		'University of Abuja, Abuja',
		'University of Agriculture and Environmental Sciences, Umuagwo',
		'University of Benin, Benin City',
		'University of Calabar, Calabar',
		'University of Ibadan, Ibadan',
		'University of Ilorin, Ilorin',
		'University of Jos, Jos',
		'University of Lagos, Akoka',
		'University of Maiduguri, Maiduguri',
		'University of Nigeria, Nsukka',
		'University of Port Harcourt, Choba',
		'University of Uyo, Uyo',
		'Usmanu Danfodiyo University, Sokoto',
		'Veritas University, Abuja',
		'Yaba College of Technology, Lagos',
		'Yobe State University, Damaturu',
		'Zamfara State University, Talata Mafara',
		'Other',
	);
}

function afc_handle_ystc_register() {
	if ( ! afc_registration_is_open() ) {
		afc_registration_redirect( 'closed' );
	}
	check_admin_referer( 'afc_ystc_register' );

	$first         = isset( $_POST['first_name'] ) ? sanitize_text_field( wp_unslash( $_POST['first_name'] ) ) : '';
	$last          = isset( $_POST['last_name'] ) ? sanitize_text_field( wp_unslash( $_POST['last_name'] ) ) : '';
	$other_names   = isset( $_POST['other_names'] ) ? sanitize_text_field( wp_unslash( $_POST['other_names'] ) ) : '';
	$gender        = isset( $_POST['gender'] ) ? sanitize_key( wp_unslash( $_POST['gender'] ) ) : '';
	$email_raw     = isset( $_POST['email'] ) ? trim( (string) wp_unslash( $_POST['email'] ) ) : '';
	$email         = '' !== $email_raw ? sanitize_email( $email_raw ) : '';
	$phone_country = isset( $_POST['phone_country'] ) ? sanitize_text_field( wp_unslash( $_POST['phone_country'] ) ) : '+234';
	$phone         = afc_combine_phone( $phone_country, isset( $_POST['phone'] ) ? wp_unslash( $_POST['phone'] ) : '' );
	$dob           = isset( $_POST['date_of_birth'] ) ? sanitize_text_field( wp_unslash( $_POST['date_of_birth'] ) ) : '';
	$marital       = isset( $_POST['marital_status'] ) ? sanitize_key( wp_unslash( $_POST['marital_status'] ) ) : '';
	$member_origin = isset( $_POST['member_origin'] ) ? sanitize_key( wp_unslash( $_POST['member_origin'] ) ) : 'member';
	$branch_code   = isset( $_POST['branch_code'] ) ? sanitize_text_field( wp_unslash( $_POST['branch_code'] ) ) : '';
	$other_area    = isset( $_POST['other_area'] ) ? sanitize_text_field( wp_unslash( $_POST['other_area'] ) ) : '';
	$other_branch  = isset( $_POST['other_branch'] ) ? sanitize_text_field( wp_unslash( $_POST['other_branch'] ) ) : '';
	$education     = isset( $_POST['education_level'] ) ? sanitize_key( wp_unslash( $_POST['education_level'] ) ) : '';
	$primary_level = isset( $_POST['primary_level'] ) ? sanitize_key( wp_unslash( $_POST['primary_level'] ) ) : '';
	$secondary_level = isset( $_POST['secondary_level'] ) ? sanitize_key( wp_unslash( $_POST['secondary_level'] ) ) : '';
	$secondary_department = isset( $_POST['secondary_department'] ) ? sanitize_key( wp_unslash( $_POST['secondary_department'] ) ) : '';
	$post_secondary_status = isset( $_POST['post_secondary_status'] ) ? sanitize_key( wp_unslash( $_POST['post_secondary_status'] ) ) : '';
	$post_secondary_level = isset( $_POST['post_secondary_level'] ) ? sanitize_key( wp_unslash( $_POST['post_secondary_level'] ) ) : '';
	$undergraduate_level = isset( $_POST['undergraduate_level'] ) ? sanitize_key( wp_unslash( $_POST['undergraduate_level'] ) ) : '';
	$admission_year = isset( $_POST['admission_year'] ) ? (int) $_POST['admission_year'] : 0;
	$course_of_study = isset( $_POST['course_of_study'] ) ? sanitize_text_field( wp_unslash( $_POST['course_of_study'] ) ) : '';
	$institution   = isset( $_POST['institution'] ) ? sanitize_text_field( wp_unslash( $_POST['institution'] ) ) : '';
	$graduation_year = isset( $_POST['graduation_year'] ) ? (int) $_POST['graduation_year'] : 0;
	$post_tertiary_status = isset( $_POST['post_tertiary_status'] ) ? sanitize_key( wp_unslash( $_POST['post_tertiary_status'] ) ) : '';
	$employment    = isset( $_POST['employment_status'] ) ? sanitize_key( wp_unslash( $_POST['employment_status'] ) ) : '';
	$occupation    = isset( $_POST['occupation'] ) ? sanitize_text_field( wp_unslash( $_POST['occupation'] ) ) : '';
	$years_experience = isset( $_POST['years_experience'] ) ? (int) $_POST['years_experience'] : 0;
	$alternate_phone_country = isset( $_POST['alternate_phone_country'] ) ? sanitize_text_field( wp_unslash( $_POST['alternate_phone_country'] ) ) : '+234';
	$alternate_phone = afc_combine_phone( $alternate_phone_country, isset( $_POST['alternate_phone'] ) ? wp_unslash( $_POST['alternate_phone'] ) : '' );
	$allergies     = isset( $_POST['allergies'] ) ? sanitize_textarea_field( wp_unslash( $_POST['allergies'] ) ) : '';
	$medical_notes = isset( $_POST['medical_notes'] ) ? sanitize_textarea_field( wp_unslash( $_POST['medical_notes'] ) ) : '';
	$emergency_name  = isset( $_POST['emergency_contact_name'] ) ? sanitize_text_field( wp_unslash( $_POST['emergency_contact_name'] ) ) : '';
	$emergency_phone_country = isset( $_POST['emergency_contact_phone_country'] ) ? sanitize_text_field( wp_unslash( $_POST['emergency_contact_phone_country'] ) ) : '+234';
	$emergency_phone = afc_combine_phone( $emergency_phone_country, isset( $_POST['emergency_contact_phone'] ) ? wp_unslash( $_POST['emergency_contact_phone'] ) : '' );
	$consent_data  = ! empty( $_POST['consent_data'] );
	$consent_media = ! empty( $_POST['consent_media'] );
	$consent_whatsapp = ! empty( $_POST['consent_whatsapp'] );
	$guardian_name  = isset( $_POST['guardian_name'] ) ? sanitize_text_field( wp_unslash( $_POST['guardian_name'] ) ) : '';
	$guardian_phone_country = isset( $_POST['guardian_phone_country'] ) ? sanitize_text_field( wp_unslash( $_POST['guardian_phone_country'] ) ) : '+234';
	$guardian_phone = afc_combine_phone( $guardian_phone_country, isset( $_POST['guardian_phone'] ) ? wp_unslash( $_POST['guardian_phone'] ) : '' );
	$guardian_email = isset( $_POST['guardian_email'] ) ? sanitize_email( wp_unslash( $_POST['guardian_email'] ) ) : '';
	$guardian_consent = ! empty( $_POST['guardian_consent'] );
	$address_house_number = isset( $_POST['address_house_number'] ) ? sanitize_text_field( wp_unslash( $_POST['address_house_number'] ) ) : '';
	$address_street = isset( $_POST['address_street'] ) ? sanitize_text_field( wp_unslash( $_POST['address_street'] ) ) : '';
	$address_bus_stop = isset( $_POST['address_bus_stop'] ) ? sanitize_text_field( wp_unslash( $_POST['address_bus_stop'] ) ) : '';
	$address_landmark = isset( $_POST['address_landmark'] ) ? sanitize_text_field( wp_unslash( $_POST['address_landmark'] ) ) : '';
	$address_lga    = isset( $_POST['address_lga'] ) ? sanitize_text_field( wp_unslash( $_POST['address_lga'] ) ) : '';
	$address_city   = isset( $_POST['address_city'] ) ? sanitize_text_field( wp_unslash( $_POST['address_city'] ) ) : '';
	$address_state  = isset( $_POST['address_state'] ) ? sanitize_text_field( wp_unslash( $_POST['address_state'] ) ) : '';
	$address_country = isset( $_POST['address_country'] ) ? sanitize_text_field( wp_unslash( $_POST['address_country'] ) ) : 'Nigeria';
	$address_latitude = isset( $_POST['address_latitude'] ) && '' !== $_POST['address_latitude'] ? (float) $_POST['address_latitude'] : null;
	$address_longitude = isset( $_POST['address_longitude'] ) && '' !== $_POST['address_longitude'] ? (float) $_POST['address_longitude'] : null;
	$turnstile      = isset( $_POST['cf-turnstile-response'] ) ? sanitize_text_field( wp_unslash( $_POST['cf-turnstile-response'] ) ) : '';
	$password        = isset( $_POST['password'] ) ? (string) wp_unslash( $_POST['password'] ) : '';
	$password_confirm = isset( $_POST['password_confirm'] ) ? (string) wp_unslash( $_POST['password_confirm'] ) : '';
	// AFC-1452: the step-1b ownership proof (member-profile) mints a signed,
	// 30-minute membership claim; the portal honours it when the prefilled
	// details were edited and the contact no longer matches the record.
	$membership_token = isset( $_POST['membership_token'] ) ? sanitize_text_field( wp_unslash( $_POST['membership_token'] ) ) : '';

	$age      = afc_age_from_dob( $dob );
	$is_minor = null !== $age && $age < 18;

	$allowed_marital    = array( 'single', 'married', 'widowed', 'divorced', 'separated' );
	$allowed_origins    = array( 'member', 'other_area', 'visitor' );
	$allowed_education  = array( 'none', 'primary', 'secondary', 'post_secondary', 'undergraduate', 'post_tertiary' );
	$allowed_employment = array( 'unemployed', 'employed', 'self_employed' );

	$branch_valid = 'member' === $member_origin
		? '' !== $branch_code
		: ( 'other_area' === $member_origin
			? ( '' !== $other_area && '' !== $other_branch )
			: true );

	$education_valid = true;
	if ( 'primary' === $education ) {
		$education_valid = in_array( $primary_level, array( 'basic_1', 'basic_2', 'basic_3', 'basic_4', 'basic_5', 'basic_6', 'basic_7', 'basic_8', 'basic_9' ), true );
	} elseif ( 'secondary' === $education ) {
		$education_valid = in_array( $secondary_level, array( 'upper_basic_1', 'upper_basic_2', 'upper_basic_3' ), true )
			&& in_array( $secondary_department, array( 'art', 'commercial', 'science' ), true );
	} elseif ( 'post_secondary' === $education ) {
		$education_valid = in_array( $post_secondary_status, array( 'awaiting_result', 'processing_admission' ), true )
			&& ( '' === $post_secondary_level || in_array( $post_secondary_level, array( 'nd_1', 'nd_2', 'hnd_1', 'hnd_2' ), true ) );
	} elseif ( 'undergraduate' === $education ) {
		$education_valid = in_array( $undergraduate_level, array( '100', '200', '300', '400', '500', '600' ), true )
			&& $admission_year >= 1950 && $admission_year <= 2100
			&& '' !== $course_of_study && '' !== $institution;
	} elseif ( 'post_tertiary' === $education ) {
		$education_valid = $graduation_year >= 1950 && $graduation_year <= 2100
			&& in_array( $post_tertiary_status, array( 'graduated', 'nysc_awaiting', 'nysc_serving', 'postgraduate' ), true );
	}

	// AFC-1457: name the failing check in the redirect ref. The generic
	// 'invalid' redirect with no field list was the "yet another error"
	// report: the member sees 'check the highlighted fields' with nothing
	// highlighted, because the JS mirror does not cover every server check
	// (branch validity per origin, education sub-fields, employment). Each
	// check now redirects with its own field names; the confirmation page
	// lists them.
	$invalid_fields = array();
	if ( strlen( $first ) < 1 || strlen( $last ) < 1 ) {
		$invalid_fields[] = 'first_name,last_name';
	}
	if ( ! in_array( $gender, array( 'male', 'female' ), true ) ) {
		$invalid_fields[] = 'gender';
	}
	if ( '' !== $email_raw && ( '' === $email || ! is_email( $email ) ) ) {
		$invalid_fields[] = 'email';
	}
	if ( ! afc_phone_is_valid( $phone ) ) {
		$invalid_fields[] = 'phone';
	}
	if ( null === $age ) {
		$invalid_fields[] = 'date_of_birth';
	}
	if ( ! in_array( $marital, $allowed_marital, true ) ) {
		$invalid_fields[] = 'marital_status';
	}
	if ( ! in_array( $member_origin, $allowed_origins, true ) ) {
		$invalid_fields[] = 'member_origin';
	}
	if ( ! $branch_valid ) {
		$invalid_fields[] = 'member_origin' === $member_origin ? 'branch_code' : 'other_area,other_branch';
	}
	if ( ! in_array( $education, $allowed_education, true ) ) {
		$invalid_fields[] = 'education_level';
	}
	if ( ! $education_valid ) {
		$invalid_fields[] = 'education_level';
	}
	if ( ! in_array( $employment, $allowed_employment, true ) ) {
		$invalid_fields[] = 'employment_status';
	}
	if ( ! $consent_data ) {
		$invalid_fields[] = 'consent_data';
	}
	if ( ! empty( $invalid_fields ) ) {
		afc_registration_redirect( 'invalid', implode( ',', $invalid_fields ) );
	}

	// Owner rule 2026-12-02: a complete address is required before a
	// membership can be submitted. Bus stop and landmark stay optional. Name
	// the empty fields in `ref` so the confirmation page lists them.
	$missing_address = array();
	if ( '' === trim( $address_house_number ) ) {
		$missing_address[] = 'address_house_number';
	}
	if ( '' === trim( $address_street ) ) {
		$missing_address[] = 'address_street';
	}
	if ( '' === trim( $address_lga ) ) {
		$missing_address[] = 'address_lga';
	}
	if ( '' === trim( $address_city ) ) {
		$missing_address[] = 'address_city';
	}
	if ( '' === trim( $address_state ) ) {
		$missing_address[] = 'address_state';
	}
	if ( '' === trim( $address_country ) ) {
		$missing_address[] = 'address_country';
	}
	if ( ! empty( $missing_address ) ) {
		afc_registration_redirect( 'invalid', implode( ',', $missing_address ) );
	}

	if ( '' !== $alternate_phone && ! afc_phone_is_valid( $alternate_phone ) ) {
		afc_registration_redirect( 'invalid', 'alternate_phone' );
	}

	if ( '' !== $guardian_phone && ! afc_phone_is_valid( $guardian_phone ) ) {
		afc_registration_redirect( 'invalid', 'guardian_phone' );
	}
	if ( '' !== $emergency_phone && ! afc_phone_is_valid( $emergency_phone ) ) {
		afc_registration_redirect( 'invalid', 'emergency_contact_phone' );
	}

	if ( $is_minor ) {
		$guardian_invalid = array();
		if ( strlen( $guardian_name ) < 2 ) {
			$guardian_invalid[] = 'guardian_name';
		}
		if ( ! afc_phone_is_valid( $guardian_phone ) ) {
			$guardian_invalid[] = 'guardian_phone';
		}
		if ( ! $guardian_consent ) {
			$guardian_invalid[] = 'guardian_consent';
		}
		if ( ! empty( $guardian_invalid ) ) {
			afc_registration_redirect( 'invalid', implode( ',', $guardian_invalid ) );
		}
	}

	if ( '' === $turnstile ) {
		afc_redirect_verification_failed();
	}
	// Step 1b hides + disables the main-form password once ownership is
	// proven (verify) or the login is minted (create): the signed membership
	// claim it posts is the stronger proof and the portal re-verifies it.
	// Requiring a password here fails every returning member, whose disabled
	// fields are (correctly) omitted from the submit.
	$membership_token_present = '' !== $membership_token;
	if ( ! $membership_token_present && ( strlen( $password ) < 8 || $password !== $password_confirm ) ) {
		afc_registration_redirect( 'invalid', 'password,password_confirm' );
	}

	$event_id      = afc_registration_event_id();
	$register_url  = afc_portal_register_url();
	if ( '' === $event_id || '' === $register_url ) {
		afc_registration_redirect( 'closed' );
	}

	$membership_payload = array(
		'first_name'        => $first,
		'last_name'         => $last,
		'gender'            => $gender,
		'email'             => $email,
		'phone'             => $phone,
		'date_of_birth'     => $dob,
		'other_names'       => $other_names,
		'marital_status'    => $marital,
		'member_origin'     => $member_origin,
		'branch_code'       => $branch_code,
		'other_area'        => $other_area,
		'other_branch'      => $other_branch,
		'education_level'   => $education,
		'primary_level'     => $primary_level,
		'secondary_level'   => $secondary_level,
		'secondary_department' => $secondary_department,
		'post_secondary_status' => $post_secondary_status,
		'post_secondary_level' => $post_secondary_level,
		'undergraduate_level' => $undergraduate_level,
		'admission_year'    => $admission_year > 0 ? $admission_year : null,
		'course_of_study'   => $course_of_study,
		'institution'       => $institution,
		'graduation_year'   => $graduation_year > 0 ? $graduation_year : null,
		'post_tertiary_status' => $post_tertiary_status,
		'employment_status' => $employment,
		'occupation'        => $occupation,
		'years_experience'  => $years_experience > 0 ? $years_experience : null,
		'alternate_phone'   => $alternate_phone,
		'address_house_number' => $address_house_number,
		'address_street'    => $address_street,
		'address_bus_stop'  => $address_bus_stop,
		'address_landmark'  => $address_landmark,
		'address_lga'       => $address_lga,
		'address_city'      => $address_city,
		'address_state'     => $address_state,
		'address_country'   => '' !== $address_country ? $address_country : 'Nigeria',
		'address_latitude'  => $address_latitude,
		'address_longitude' => $address_longitude,
		'password'          => $password,
		'membership_token'  => $membership_token,
		'consent_data'      => true,
		'consent_media'     => $consent_media,
		'consent_whatsapp'  => $consent_whatsapp,
		'guardian_name'     => $guardian_name,
		'guardian_phone'    => $guardian_phone,
		'guardian_email'    => $guardian_email,
		'guardian_consent'  => $guardian_consent,
		'turnstile_token'   => $turnstile,
	);

	// The portal schema treats an absent optional field as "not supplied".
	// Drop the form's empty-string sentinels so an unused education sub-field
	// cannot fail an otherwise complete registration.
	$membership_payload = array_filter(
		$membership_payload,
		static function ( $value ) {
			return '' !== $value && null !== $value;
		}
	);

	$turnstile_receipt = '';
	$membership_response = afc_post_json( afc_portal_membership_url(), $membership_payload, wp_generate_uuid4() );
	if ( is_wp_error( $membership_response ) ) {
		afc_registration_redirect( 'error' );
	}
	$membership_code = (int) wp_remote_retrieve_response_code( $membership_response );
	if ( 403 === $membership_code ) {
		afc_redirect_verification_failed();
	}
	if ( 409 === $membership_code ) {
		// Partial existing-member match: continue to the event step WITHOUT
		// a person claim (the portal resolves surname + contact itself, so a
		// known member is never stranded). Step 1 already redeemed the
		// single-use Turnstile token, so carry its short-lived signed
		// receipt to the event call instead of resending the spent token.
		$membership_body   = json_decode( wp_remote_retrieve_body( $membership_response ), true );
		$turnstile_receipt = ( is_array( $membership_body ) && isset( $membership_body['data']['turnstile_receipt'] ) && is_string( $membership_body['data']['turnstile_receipt'] ) )
			? sanitize_text_field( $membership_body['data']['turnstile_receipt'] )
			: '';
		$membership_token = '';
		$person_id        = '';
		error_log( 'afc_registration_membership_exists_continue receipt=' . ( '' !== $turnstile_receipt ? '1' : '0' ) );
	} else {
		if ( 400 === $membership_code ) {
			$membership_body = json_decode( wp_remote_retrieve_body( $membership_response ), true );
			$fields = array();
			if ( isset( $membership_body['data']['fields'] ) && is_array( $membership_body['data']['fields'] ) ) {
				$fields = array_keys( $membership_body['data']['fields'] );
			}
			// Field names only; no values and no personal data.
			error_log( 'afc_registration_membership_invalid fields=' . implode( ',', array_map( 'sanitize_key', $fields ) ) );
			afc_registration_redirect( 'invalid', implode( ',', array_map( 'sanitize_key', $fields ) ) );
		}
		if ( 200 !== $membership_code && 201 !== $membership_code ) {
			afc_registration_redirect( 'event-error' );
		}
		$membership_body = json_decode( wp_remote_retrieve_body( $membership_response ), true );
		$person_id       = isset( $membership_body['data']['person_id'] ) ? (string) $membership_body['data']['person_id'] : '';
		$membership_token = isset( $membership_body['data']['membership_token'] ) ? (string) $membership_body['data']['membership_token'] : '';
		if ( '' === $person_id || '' === $membership_token ) {
			afc_registration_redirect( 'event-error' );
		}
	}

	$age_group = afc_age_group( $age );
	$event_payload = array(
		'event'                    => $event_id,
		'registrant_first_name'    => $first,
		'registrant_last_name'     => $last,
		'gender'                   => $gender,
		'email'                    => $email,
		'phone'                    => $phone,
		'date_of_birth'            => $dob,
		'age_group'                => $age_group,
		'branch'                   => 'member' === $member_origin ? $branch_code : '',
		'guardian_consent'         => $is_minor ? true : false,
		'guardian_name'            => $is_minor ? $guardian_name : '',
		'guardian_phone'           => $is_minor ? $guardian_phone : '',
		'guardian_email'           => $is_minor ? $guardian_email : '',
		'consent_whatsapp'         => $consent_whatsapp,
		'medical_notes'            => $medical_notes,
		'allergies'                => $allergies,
		'emergency_contact_name'   => $emergency_name,
		'emergency_contact_phone'  => $emergency_phone,
	);
	// The membership claim rides only when the membership step issued one.
	// Without it the portal resolves surname + contact itself. The event
	// step always carries its own one-time Turnstile token: the claim
	// path skips verification via tv, but the token-less path must pass
	// the challenge itself.
	$event_payload['turnstile_token'] = $turnstile;
	if ( '' !== $turnstile_receipt ) {
		$event_payload['turnstile_receipt'] = $turnstile_receipt;
	}
	if ( '' !== $membership_token ) {
		$event_payload['membership_token'] = $membership_token;
	}

	$event_response = afc_post_json( $register_url, $event_payload, wp_generate_uuid4() );
	if ( is_wp_error( $event_response ) ) {
		afc_registration_redirect( 'event-error' );
	}
	$event_code = (int) wp_remote_retrieve_response_code( $event_response );
	if ( 409 === $event_code ) {
		afc_registration_redirect( 'waitlisted' );
	}
	if ( 400 === $event_code ) {
		$event_body = json_decode( wp_remote_retrieve_body( $event_response ), true );
		$event_code_name = ( is_array( $event_body ) && isset( $event_body['data']['code'] ) ) ? (string) $event_body['data']['code'] : '';
		$event_fields = array();
		if ( is_array( $event_body ) && isset( $event_body['data']['fields'] ) && is_array( $event_body['data']['fields'] ) ) {
			$event_fields = array_keys( $event_body['data']['fields'] );
		}
		// Field names only; no values and no personal data.
		error_log( 'afc_registration_event_invalid code=' . sanitize_key( $event_code_name ) . ' fields=' . implode( ',', array_map( 'sanitize_key', $event_fields ) ) );
		if ( 'membership_mismatch' === $event_code_name ) {
			// The membership claim contact must match the event contact: the
			// visitor has to reconcile email/phone, so name them.
			afc_registration_redirect( 'invalid', 'email,phone' );
		}
		afc_registration_redirect( 'invalid', implode( ',', array_map( 'sanitize_key', $event_fields ) ) );
	}
	if ( 403 === $event_code ) {
		afc_redirect_verification_failed();
	}
	if ( 200 !== $event_code && 201 !== $event_code ) {
		afc_registration_redirect( 'event-error' );
	}

	$event_body = json_decode( wp_remote_retrieve_body( $event_response ), true );
	$ref        = is_array( $event_body ) && isset( $event_body['ticket_code'] ) ? sanitize_text_field( (string) $event_body['ticket_code'] ) : '';
	$reg_status = is_array( $event_body ) && isset( $event_body['registration_status'] ) ? sanitize_key( (string) $event_body['registration_status'] ) : 'pending';
	// Identity outcome only (linked / created / ambiguous / ...); no PII.
	// Proves the portal match engaged on the token-less path.
	$identity_status = is_array( $event_body ) && isset( $event_body['identity']['status'] ) ? sanitize_key( (string) $event_body['identity']['status'] ) : '';
	if ( '' !== $identity_status ) {
		error_log( 'afc_registration_identity status=' . $identity_status );
	}
	// AFC-1454: the membership step reports the login outcome so the
	// confirmation page can say the ONE true thing: a brand-new member logs
	// in with the password they chose; an existing member whose account
	// predates the form gets a set-password LINK in their email instead
	// (the form password is never applied blind — that would be a takeover
	// primitive). No PII travels in the redirect args.
	$account_exists     = isset( $membership_body['data']['account_exists'] ) ? (bool) $membership_body['data']['account_exists'] : false;
	$password_link_sent = isset( $membership_body['data']['password_link_sent'] ) ? (bool) $membership_body['data']['password_link_sent'] : false;
	$status             = 'waitlisted' === $reg_status ? 'waitlisted' : 'success';
	if ( 'success' === $status && $account_exists ) {
		wp_safe_redirect(
			add_query_arg(
				array(
					'status'      => 'success',
					'ref'         => $ref,
					'account'     => 'exists',
					'passwordlink' => $password_link_sent ? '1' : '0',
				),
				home_url( '/register/confirmation/' )
			)
		);
		exit;
	}
	afc_registration_redirect( $status, $ref );
}
