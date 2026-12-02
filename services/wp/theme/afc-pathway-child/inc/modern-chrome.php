<?php
/**
 * AFC public chrome for the modern home and registration pages (AFC-1300).
 *
 * The home page uses in-page anchors ('' prefix); the event page prefixes the
 * same anchors with '/' so they return to the home page. The register button
 * is passed in because it points at the form on the event page from home and
 * at the form on the same page from the event page.
 *
 * No third-party fonts, scripts or images: the seals are local PNGs and the
 * type is the self-hosted AFC-1304 rev 4 set.
 */

function afc_modern_header( $section_prefix = '', $register_href = '/ystc26/#register' ) {
	$img = esc_url( get_stylesheet_directory_uri() . '/assets/img/afc-seal-jtlw.png' );
	$p   = ( '/' === $section_prefix ) ? '/' : '';
	ob_start();
	?>
<a class="afc-skip-link" href="#main">Skip to content</a>

<header class="site-header">
  <div class="site-header__inner">
    <a href="/" class="afc-seal" data-seal="jtlw" style="text-decoration:none">
      <img src="<?php echo $img; ?>" alt="" width="68" height="40">
      <span class="afc-seal__text">
        <span class="afc-seal__name">Apostolic Faith Church</span>
        <span class="afc-seal__sub">Oke Aro · Lagos North Area</span>
      </span>
    </a>
    <nav class="site-nav" aria-label="Primary">
      <a href="<?php echo $p; ?>#services">Services</a>
      <a href="<?php echo $p; ?>#about">About</a>
      <a href="<?php echo $p; ?>#ystc26">Youth Summit 2026</a>
      <a href="<?php echo $p; ?>#ministries">Ministries</a>
      <a href="<?php echo $p; ?>#new-here">New here</a>
      <a href="<?php echo $p; ?>#contact">Contact</a>
    </nav>
    <a class="afc-btn afc-btn--primary" href="<?php echo esc_url( $register_href ); ?>">Register · free</a>
    <details class="site-burger">
      <summary class="afc-btn afc-btn--secondary afc-btn--icon" aria-label="Open menu">☰</summary>
      <div class="site-burger__panel">
        <a href="<?php echo $p; ?>#services">Services</a>
        <a href="<?php echo $p; ?>#about">About</a>
        <a href="<?php echo $p; ?>#ystc26">Youth Summit 2026</a>
        <a href="<?php echo $p; ?>#ministries">Ministries</a>
        <a href="<?php echo $p; ?>#new-here">New here</a>
        <a href="<?php echo $p; ?>#contact">Contact</a>
      </div>
    </details>
  </div>
</header>
	<?php
	return ob_get_clean();
}

function afc_modern_footer( $section_prefix = '' ) {
	$base = get_stylesheet_directory_uri() . '/assets/img/';
	$img  = esc_url( $base . 'afc-seal-jtlw.png' );
	$p    = ( '/' === $section_prefix ) ? '/' : '';
	ob_start();
	?>
<footer class="site-footer" id="contact">
  <div class="site-footer__inner">
    <div class="footer-grid">
      <div class="footer-col">
        <p class="afc-h4">Apostolic Faith Church, Oke Aro</p>
        <address>
          Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro<br>
          11-17, Folashade Campbell Avenue, Off Matogun Road, Oke Aro, Ogun, Nigeria
        </address>
        <p>Questions? Write to <!--email_off--><a class="afc-link afc-link--tall" href="mailto:events@afcokearo.org">events@afcokearo.org</a><!--/email_off--></p>
      </div>
      <div class="footer-col">
        <p class="afc-h4">Visit</p>
        <nav aria-label="Footer">
          <a href="<?php echo $p; ?>#services">Service times</a>
          <a href="<?php echo $p; ?>#new-here">What to expect</a>
          <a href="<?php echo $p; ?>#ministries">Ministries</a>
          <a href="<?php echo $p; ?>#ystc26">Youth Summit + Teen Camp 2026</a>
        </nav>
      </div>
      <div class="footer-col">
        <p class="afc-h4">The wider family</p>
        <p>We sit under the world headquarters in Portland, Oregon, alongside churches across West &amp; Central Africa and on six continents.</p>
      </div>
    </div>
    <div class="seal-family" aria-label="The Apostolic Faith Church family of ministries">
      <span class="afc-seal" data-seal="jtlw"><img src="<?php echo esc_url( $base . 'afc-seal-apostolic-faith.png' ); ?>" alt="" height="32"><span class="afc-seal__text"><span class="afc-seal__name" style="font-size:var(--afc-text-sm)">Apostolic Faith</span><span class="afc-seal__sub">since 1906</span></span></span>
      <span class="afc-seal" data-seal="weca"><img src="<?php echo esc_url( $base . 'afc-seal-weca.png' ); ?>" alt="" height="32"><span class="afc-seal__text"><span class="afc-seal__name" style="font-size:var(--afc-text-sm)">West &amp; Central Africa</span><span class="afc-seal__sub">since 1944</span></span></span>
      <span class="afc-seal" data-seal="ydd"><img src="<?php echo esc_url( $base . 'afc-seal-youth.png' ); ?>" alt="" height="32"><span class="afc-seal__text"><span class="afc-seal__name" style="font-size:var(--afc-text-sm)">Youth Development</span><span class="afc-seal__sub">teens · youth · young adults</span></span></span>
      <span class="afc-seal" data-seal="afcf"><img src="<?php echo esc_url( $base . 'afc-seal-afcf.png' ); ?>" alt="" height="32"><span class="afc-seal__text"><span class="afc-seal__name" style="font-size:var(--afc-text-sm)">Campus Fellowship</span><span class="afc-seal__sub">AFCF</span></span></span>
      <span class="afc-seal" data-seal="afc4c"><img src="<?php echo esc_url( $base . 'afc-seal-afc4c.png' ); ?>" alt="" height="32"><span class="afc-seal__text"><span class="afc-seal__name" style="font-size:var(--afc-text-sm)">Africa for Christ</span><span class="afc-seal__sub">outreach</span></span></span>
    </div>
    <div class="footer-bottom">
      <p class="footer-motto">Pray · Preach · Publish</p>
      <p>© 2026 Apostolic Faith Church · Lagos North Area.</p>
    </div>
  </div>
</footer>
	<?php
	return ob_get_clean();
}
