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
 *   event, first/last name, email, phone, age group, guardian fields, Turnstile
 *   token, and an idempotency key. The portal issues the ticket_code and sends
 *   the confirmation email.
 * - WP stores no PII: nothing is written to the database here. The only state
 *   is the redirect to /register/confirmation with the portal ticket_code.
 *
 * Open/close: AFC_YSTC_REGISTRATION_OPEN=closed serves the closed notice.
 * This is the config-flag rollback path — not a redeploy.
 *
 * Config (host .htaccess / PHP-FPM env):
 *   AFC_PORTAL_REGISTER_URL  https://afc.afcokearo.org/api/register
 *   AFC_YSTC_REGISTRATION_OPEN  open|closed
 *   AFC_YSTC_EVENT_ID        portal event UUID for this form
 *   AFC_TURNSTILE_SITE_KEY   public Cloudflare Turnstile site key
 */

add_filter( 'body_class', function ( $classes ) {
	if ( function_exists( 'wp_get_environment_type' ) && 'staging' === wp_get_environment_type() ) {
		$classes[] = 'afc-staging';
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
	wp_enqueue_style(
		'afc-pathway-child',
		get_stylesheet_directory_uri() . '/assets/afc.css',
		array(),
		'2.1.5'
	);
} );

// Pattern category for the shared family.
add_action( 'init', function () {
	register_block_pattern_category( 'afc', array( 'label' => __( 'AFC', 'afc-pathway-child' ) ) );
} );

// Pill buttons + badge helpers via block styles (kept minimal; tokens live in theme.json).
add_action( 'init', function () {
	register_block_style( 'core/button', array( 'name' => 'afc-pill', 'label' => __( 'AFC pill', 'afc-pathway-child' ) ) );
} );

function afc_portal_register_url() {
	$url = getenv( 'AFC_PORTAL_REGISTER_URL' );
	if ( ! is_string( $url ) || '' === trim( $url ) ) {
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
	return is_string( $id ) ? trim( $id ) : '';
}

function afc_turnstile_site_key() {
	$key = getenv( 'AFC_TURNSTILE_SITE_KEY' );
	return is_string( $key ) ? trim( $key ) : '';
}

function afc_registration_redirect( $status, $ref = '' ) {
	$args = array( 'status' => $status );
	if ( '' !== $ref ) {
		$args['ref'] = $ref;
	}
	wp_safe_redirect( add_query_arg( $args, home_url( '/register/confirmation/' ) ) );
	exit;
}

// Server-side registration handler: audience + guardian gate, then
// server-to-server POST to the portal. FREE event: no payment fields are read,
// accepted, or forwarded — by design there is nowhere to put them.
add_action( 'admin_post_nopriv_afc_ystc_register', 'afc_handle_ystc_register' );
add_action( 'admin_post_afc_ystc_register', 'afc_handle_ystc_register' );

function afc_handle_ystc_register() {
	if ( ! afc_registration_is_open() ) {
		afc_registration_redirect( 'closed' );
	}
	check_admin_referer( 'afc_ystc_register' );

	$audience = isset( $_POST['audience'] ) ? sanitize_key( wp_unslash( $_POST['audience'] ) ) : '';
	if ( ! in_array( $audience, array( 'youth-self', 'guardian-teen' ), true ) ) {
		afc_registration_redirect( 'invalid' );
	}

	$name  = isset( $_POST['full_name'] ) ? sanitize_text_field( wp_unslash( $_POST['full_name'] ) ) : '';
	$email = isset( $_POST['email'] ) ? sanitize_email( wp_unslash( $_POST['email'] ) ) : '';
	$phone = isset( $_POST['phone'] ) ? preg_replace( '/[^0-9]/', '', (string) wp_unslash( $_POST['phone'] ) ) : '';
	if ( strlen( $name ) < 2 || '' === $email || ! is_email( $email ) || 11 !== strlen( $phone ) ) {
		afc_registration_redirect( 'invalid' );
	}

	$is_teen = ( 'guardian-teen' === $audience );
	$guardian_name  = isset( $_POST['guardian_name'] ) ? sanitize_text_field( wp_unslash( $_POST['guardian_name'] ) ) : '';
	$guardian_phone = isset( $_POST['guardian_phone'] ) ? preg_replace( '/[^0-9]/', '', (string) wp_unslash( $_POST['guardian_phone'] ) ) : '';
	$guardian_email = isset( $_POST['guardian_email'] ) ? sanitize_email( wp_unslash( $_POST['guardian_email'] ) ) : '';

	if ( $is_teen ) {
		if ( empty( $_POST['guardian_consent'] ) ) {
			afc_registration_redirect( 'consent-required' );
		}
		if ( strlen( $guardian_name ) < 2 || 11 !== strlen( $guardian_phone ) ) {
			afc_registration_redirect( 'invalid' );
		}
	}

	// The portal enforces Turnstile when the deploy set a secret. Require the
	// widget token here so a JS-disabled browser fails before a network call.
	$turnstile = isset( $_POST['cf-turnstile-response'] ) ? sanitize_text_field( wp_unslash( $_POST['cf-turnstile-response'] ) ) : '';
	if ( '' === $turnstile ) {
		afc_registration_redirect( 'invalid' );
	}

	$event_id = afc_registration_event_id();
	$portal   = afc_portal_register_url();
	if ( '' === $event_id || '' === $portal ) {
		// Fail closed: no event/endpoint configured means registration is
		// closed, never an open door that drops data.
		afc_registration_redirect( 'closed' );
	}

	// Split the one "full name" field into the portal's two fields. A single
	// word is kept as both halves so the required last-name field is never
	// empty; the portal rejects empty first/last names.
	$parts = preg_split( '/\s+/', trim( $name ), -1, PREG_SPLIT_NO_EMPTY );
	$first = isset( $parts[0] ) ? $parts[0] : $name;
	$last  = count( $parts ) > 1 ? implode( ' ', array_slice( $parts, 1 ) ) : $first;

	$payload = array(
		'event'                    => $event_id,
		'registrant_first_name'    => $first,
		'registrant_last_name'     => $last,
		'email'                    => $email,
		'phone'                    => $phone,
		'age_group'                => $is_teen ? 'teen' : 'youth',
		'guardian_consent'         => $is_teen ? true : false,
		'medical_notes'            => '',
		'allergies'                => '',
		'emergency_contact_name'   => '',
		'emergency_contact_phone'  => '',
		'turnstile_token'          => $turnstile,
	);
	if ( $is_teen ) {
		$payload['guardian_name']  = $guardian_name;
		$payload['guardian_phone'] = $guardian_phone;
		if ( '' !== $guardian_email && is_email( $guardian_email ) ) {
			$payload['guardian_email'] = $guardian_email;
		}
	}

	$response = wp_remote_post( $portal, array(
		'timeout' => 20,
		'headers' => array(
			'Content-Type'    => 'application/json',
			'Idempotency-Key' => wp_generate_uuid4(),
		),
		'body'    => wp_json_encode( $payload ),
	) );
	if ( is_wp_error( $response ) ) {
		afc_registration_redirect( 'error' );
	}

	$code = (int) wp_remote_retrieve_response_code( $response );
	if ( 200 !== $code && 201 !== $code ) {
		if ( 409 === $code ) {
			afc_registration_redirect( 'waitlisted' );
		}
		if ( 400 === $code ) {
			afc_registration_redirect( 'invalid' );
		}
		afc_registration_redirect( 'error' );
	}

	$body = json_decode( wp_remote_retrieve_body( $response ), true );
	$ref  = is_array( $body ) && isset( $body['ticket_code'] ) ? sanitize_text_field( (string) $body['ticket_code'] ) : '';
	afc_registration_redirect( 'success', $ref );
}
