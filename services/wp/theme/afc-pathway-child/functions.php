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
	return 'https://afc.afcokearo.org';
}

function afc_portal_membership_url() {
	return afc_portal_base_url() . '/api/public/membership';
}

function afc_portal_branches_url() {
	return afc_portal_base_url() . '/api/public/branches';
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

function afc_post_json( $url, $payload, $key ) {
	return wp_remote_post(
		$url,
		array(
			'timeout' => 25,
			'headers' => array(
				'Content-Type'    => 'application/json',
				'Idempotency-Key' => $key,
			),
			'body'    => wp_json_encode( $payload ),
		)
	);
}

function afc_handle_ystc_register() {
	if ( ! afc_registration_is_open() ) {
		afc_registration_redirect( 'closed' );
	}
	check_admin_referer( 'afc_ystc_register' );

	$first         = isset( $_POST['first_name'] ) ? sanitize_text_field( wp_unslash( $_POST['first_name'] ) ) : '';
	$last          = isset( $_POST['last_name'] ) ? sanitize_text_field( wp_unslash( $_POST['last_name'] ) ) : '';
	$gender        = isset( $_POST['gender'] ) ? sanitize_key( wp_unslash( $_POST['gender'] ) ) : '';
	$email         = isset( $_POST['email'] ) ? sanitize_email( wp_unslash( $_POST['email'] ) ) : '';
	$phone_country = isset( $_POST['phone_country'] ) ? sanitize_text_field( wp_unslash( $_POST['phone_country'] ) ) : '+234';
	$phone         = afc_combine_phone( $phone_country, isset( $_POST['phone'] ) ? wp_unslash( $_POST['phone'] ) : '' );
	$dob           = isset( $_POST['date_of_birth'] ) ? sanitize_text_field( wp_unslash( $_POST['date_of_birth'] ) ) : '';
	$marital       = isset( $_POST['marital_status'] ) ? sanitize_key( wp_unslash( $_POST['marital_status'] ) ) : '';
	$branch_code   = isset( $_POST['branch_code'] ) ? sanitize_text_field( wp_unslash( $_POST['branch_code'] ) ) : '';
	$education     = isset( $_POST['education_level'] ) ? sanitize_key( wp_unslash( $_POST['education_level'] ) ) : '';
	$employment    = isset( $_POST['employment_status'] ) ? sanitize_key( wp_unslash( $_POST['employment_status'] ) ) : '';
	$occupation    = isset( $_POST['occupation'] ) ? sanitize_text_field( wp_unslash( $_POST['occupation'] ) ) : '';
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
	$turnstile      = isset( $_POST['cf-turnstile-response'] ) ? sanitize_text_field( wp_unslash( $_POST['cf-turnstile-response'] ) ) : '';
	$password        = isset( $_POST['password'] ) ? (string) wp_unslash( $_POST['password'] ) : '';
	$password_confirm = isset( $_POST['password_confirm'] ) ? (string) wp_unslash( $_POST['password_confirm'] ) : '';

	$age      = afc_age_from_dob( $dob );
	$is_minor = null !== $age && $age < 18;

	$allowed_marital    = array( 'single', 'married', 'widowed', 'divorced', 'separated', 'unspecified' );
	$allowed_education  = array( 'secondary', 'undergraduate', 'postgraduate' );
	$allowed_employment = array( 'unemployed', 'employed', 'self_employed' );

	if (
		strlen( $first ) < 1 ||
		strlen( $last ) < 1 ||
		! in_array( $gender, array( 'male', 'female' ), true ) ||
		'' === $email ||
		! is_email( $email ) ||
		! afc_phone_is_valid( $phone ) ||
		null === $age ||
		! in_array( $marital, $allowed_marital, true ) ||
		'' === $branch_code ||
		! in_array( $education, $allowed_education, true ) ||
		! in_array( $employment, $allowed_employment, true ) ||
		! $consent_data
	) {
		afc_registration_redirect( 'invalid' );
	}

	if ( '' !== $guardian_phone && ! afc_phone_is_valid( $guardian_phone ) ) {
		afc_registration_redirect( 'invalid' );
	}
	if ( '' !== $emergency_phone && ! afc_phone_is_valid( $emergency_phone ) ) {
		afc_registration_redirect( 'invalid' );
	}

	if ( $is_minor ) {
		if (
			strlen( $guardian_name ) < 2 ||
			! afc_phone_is_valid( $guardian_phone ) ||
			! $guardian_consent
		) {
			afc_registration_redirect( 'invalid' );
		}
	}

	if ( '' === $turnstile ) {
		afc_registration_redirect( 'verification-failed' );
	}
	if ( strlen( $password ) < 8 || $password !== $password_confirm ) {
		afc_registration_redirect( 'invalid' );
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
		'marital_status'    => $marital,
		'branch_code'       => $branch_code,
		'education_level'   => $education,
		'employment_status' => $employment,
		'occupation'        => $occupation,
		'password'          => $password,
		'consent_data'      => true,
		'consent_media'     => $consent_media,
		'consent_whatsapp'  => $consent_whatsapp,
		'guardian_name'     => $guardian_name,
		'guardian_phone'    => $guardian_phone,
		'guardian_email'    => $guardian_email,
		'guardian_consent'  => $guardian_consent,
		'turnstile_token'   => $turnstile,
	);

	$membership_response = afc_post_json( afc_portal_membership_url(), $membership_payload, wp_generate_uuid4() );
	if ( is_wp_error( $membership_response ) ) {
		afc_registration_redirect( 'error' );
	}
	$membership_code = (int) wp_remote_retrieve_response_code( $membership_response );
	if ( 403 === $membership_code ) {
		afc_registration_redirect( 'verification-failed' );
	}
	if ( 409 === $membership_code ) {
		afc_registration_redirect( 'membership-exists' );
	}
	if ( 400 === $membership_code ) {
		afc_registration_redirect( 'invalid' );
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

	$age_group = afc_age_group( $age );
	$event_payload = array(
		'event'                    => $event_id,
		'registrant_first_name'    => $first,
		'registrant_last_name'     => $last,
		'email'                    => $email,
		'phone'                    => $phone,
		'date_of_birth'            => $dob,
		'age_group'                => $age_group,
		'branch'                   => $branch_code,
		'guardian_consent'         => $is_minor ? true : false,
		'guardian_name'            => $is_minor ? $guardian_name : '',
		'guardian_phone'           => $is_minor ? $guardian_phone : '',
		'guardian_email'           => $is_minor ? $guardian_email : '',
		'medical_notes'            => $medical_notes,
		'allergies'                => $allergies,
		'emergency_contact_name'   => $emergency_name,
		'emergency_contact_phone'  => $emergency_phone,
		'membership_token'         => $membership_token,
	);

	$event_response = afc_post_json( $register_url, $event_payload, wp_generate_uuid4() );
	if ( is_wp_error( $event_response ) ) {
		afc_registration_redirect( 'event-error' );
	}
	$event_code = (int) wp_remote_retrieve_response_code( $event_response );
	if ( 409 === $event_code ) {
		afc_registration_redirect( 'waitlisted' );
	}
	if ( 400 === $event_code ) {
		afc_registration_redirect( 'invalid' );
	}
	if ( 403 === $event_code ) {
		afc_registration_redirect( 'verification-failed' );
	}
	if ( 200 !== $event_code && 201 !== $event_code ) {
		afc_registration_redirect( 'event-error' );
	}

	$event_body = json_decode( wp_remote_retrieve_body( $event_response ), true );
	$ref        = is_array( $event_body ) && isset( $event_body['ticket_code'] ) ? sanitize_text_field( (string) $event_body['ticket_code'] ) : '';
	$reg_status = is_array( $event_body ) && isset( $event_body['registration_status'] ) ? sanitize_key( (string) $event_body['registration_status'] ) : 'pending';
	afc_registration_redirect( 'waitlisted' === $reg_status ? 'waitlisted' : 'success', $ref );
}
