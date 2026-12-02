<?php
/**
 * Title: Apostolic Faith Church Modern Home
 * Slug: afc-pathway-child/modern-home
 * Categories: afc
 * Description: Modern Apostolic Faith Church, Oke Aro landing page from the AFC-1301 mockups and the AFC-1304 rev 4 type system. The page is static copy with in-page anchors; registration and the event programme live on /ystc26/.
 */
$main = <<<'HTML'
<main id="main">

<!-- ======================= hero ======================= -->
<section class="hero" aria-labelledby="hero-title">
  <div class="hero__glow" aria-hidden="true"></div>
  <div class="hero__rules" aria-hidden="true"></div>
  <div class="hero__inner">
    <p class="afc-label afc-label--on-dark">Apostolic Faith Church · Lagos North Area</p>
    <h1 id="hero-title">Come and worship with us.</h1>
    <p class="hero__lede">A Bible-believing church, rooted in holiness. We preach Christ in every service — salvation, sanctification, and the baptism of the Holy Spirit.</p>
    <p class="hero__verse"><strong>“Earnestly contend for the faith which was once delivered unto the saints.”</strong> — Jude 3</p>
    <div class="hero__ctas">
      <a class="afc-btn afc-btn--primary afc-btn--lg" href="#services">Join us this Sunday</a>
      <a class="afc-btn afc-btn--on-dark afc-btn--lg" href="#ystc26">Youth Summit 2026</a>
    </div>
  </div>
  <div class="hero__foot">
    <div class="hero__fact"><p class="afc-label afc-label--on-dark">Every Sunday · Oke Aro</p><strong>Sunday School · Worship · Prayer</strong></div>
    <div class="hero__fact"><p class="afc-label afc-label--on-dark">Youth Summit + Teen Camp</p><strong>Dec 25–28, 2026 · Residential</strong></div>
    <div class="hero__fact"><p class="afc-label afc-label--on-dark">Registration</p><strong>Free — no fees, no account</strong></div>
  </div>
</section>

<!-- ======================= services ======================= -->
<section class="band band--inset" id="services" aria-labelledby="services-title">
  <div class="afc-container">
    <div class="band__head">
      <p class="afc-label">Service times · Oke Aro</p>
      <h2 class="afc-h2" id="services-title">Join us this Sunday</h2>
      <p class="afc-lede">Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro — 11-17, Folashade Campbell Avenue, Off Matogun Road, Oke Aro, Ogun, Nigeria. Come as you are — someone will welcome you at the door and show you where to sit. Service times are confirmed with the church office — call ahead if you are travelling from outside Oke Aro.</p>
    </div>
    <div class="afc-grid afc-grid--3">
      <div class="service-card">
        <p class="afc-label afc-label--muted">Sunday School</p>
        <div class="service-card__time">9:30<small> AM</small></div>
        <p class="service-card__note">Lessons for every age — elementary, junior, and senior classes.</p>
      </div>
      <div class="service-card">
        <p class="afc-label afc-label--muted">Morning worship</p>
        <div class="service-card__time">11:00<small> AM</small></div>
        <p class="service-card__note">Hymns, prayer, and a sermon from the open Bible.</p>
      </div>
      <div class="service-card">
        <p class="afc-label afc-label--muted">Bible study &amp; prayer</p>
        <div class="service-card__time">Tue · 6:30<small> PM</small></div>
        <p class="service-card__note">Midweek gathering around the word, with a prayer line at the close.</p>
      </div>
    </div>
  </div>
</section>

<!-- ======================= about ======================= -->
<section class="band" id="about" aria-labelledby="about-title">
  <div class="afc-container">
    <div class="about-grid">
      <div class="about-copy">
        <p class="afc-label">Who we are</p>
        <h2 class="afc-h2" id="about-title">A Bible-believing church, rooted in holiness.</h2>
        <p class="afc-body">The Apostolic Faith Church sprang from the Azusa Street Revival of 1906. The work in Nigeria began in 1944, and today every branch sits under the world headquarters in Portland, Oregon. We are a traditional, Bible-believing church — conservative in nature, and earnest about the faith.</p>
        <p class="quote-motto">“Earnestly contend for the faith which was once delivered unto the saints.” — Jude 3, our church motto</p>
        <div class="doctrine-chips" aria-label="Core doctrines">
          <span class="afc-badge">Salvation</span>
          <span class="afc-badge">Sanctification</span>
          <span class="afc-badge">Baptism of the Holy Spirit</span>
          <span class="afc-badge">Divine healing</span>
          <span class="afc-badge">The Lord’s Supper</span>
        </div>
        <div class="mission-row">
          <div class="mission">
            <p class="afc-label afc-label--muted">Pray</p>
            <p>Prayer is the basis of every ministry. Every service opens and closes in prayer.</p>
          </div>
          <div class="mission">
            <p class="afc-label afc-label--muted">Preach</p>
            <p>We preach Christ in every service — salvation, sanctification, and the baptism of the Holy Spirit.</p>
          </div>
          <div class="mission">
            <p class="afc-label afc-label--muted">Publish</p>
            <p>The Apostolic Faith magazine has published the gospel since 1906, from Azusa Street to today.</p>
          </div>
        </div>
      </div>
      <figure class="photo-frame">
        <div class="photo-plate" role="img" aria-label="The choir and orchestra at Apostolic Faith Church, Oke Aro">
          <div class="photo-plate__inner">
            <span class="photo-plate__glyph" aria-hidden="true">
              <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/></svg>
            </span>
            <p class="afc-label afc-label--muted photo-plate__label">Choir &amp; orchestra</p>
            <p class="photo-plate__dir">The choir and orchestra minister in nearly every service — a tradition that goes back to 1918.</p>
          </div>
          <span class="photo-plate__chip">Apostolic Faith Church, Oke Aro</span>
        </div>
        <figcaption>The choir and orchestra lead worship in nearly every service — a tradition that goes back to 1918.</figcaption>
      </figure>
    </div>
  </div>
</section>

<!-- ======================= event feature ======================= -->
<section class="band band--dark" id="ystc26" aria-labelledby="event-title">
  <div class="afc-container">
    <div class="event-grid">
      <div>
        <p class="afc-label afc-label--on-dark">December 2026 · Youth Summit + Teen Camp</p>
        <h2 class="afc-h2" id="event-title" style="color:var(--afc-paper-50)">PATHWAY</h2>
        <p class="hero__verse" style="margin-top:var(--afc-space-4)"><strong>“And thine ears shall hear a word behind thee, saying, This is the way, walk ye in it…”</strong> — Isaiah 30:21</p>
        <p class="hero__lede" style="margin-top:var(--afc-space-5)">One combined residential programme for teenagers, youth, and young adults. Four days of Word, skills, identity, and community.</p>
        <ul class="event-meta">
          <li>Dec 25–28, 2026</li>
          <li>Apostolic Faith Church, Lagos North Area Headquarters, Oke Aro<br /><span class="afc-meta">11-17, Folashade Campbell Avenue, Off Matogun Road, Oke Aro, Ogun, Nigeria</span></li>
          <li>Residential · four days</li>
        </ul>
        <span class="badge--free">Free — no fees, no payment step</span>
        <div class="event-ctas" style="margin-top:var(--afc-space-6)">
          <a class="afc-btn afc-btn--primary afc-btn--lg" href="/ystc26/#register">Register now · free</a>
          <a class="afc-btn afc-btn--on-dark" href="/ystc26/#programme">View the programme</a>
        </div>
        <p id="programme-note" class="band__note" style="margin-top:var(--afc-space-5); color:var(--afc-text-on-dark-muted)">The full day-by-day programme, FAQ, and what-to-bring list live on the event page.</p>
      </div>
      <figure class="photo-frame">
        <div class="photo-plate photo-plate--dark" role="img" aria-label="Camp meeting at the Apostolic Faith Church, Oke Aro tabernacle">
          <div class="photo-plate__inner">
            <span class="photo-plate__glyph" aria-hidden="true">
              <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/></svg>
            </span>
            <p class="afc-label afc-label--on-dark photo-plate__label">Camp meeting</p>
            <p class="photo-plate__dir">Camp meeting in the tabernacle — a campground tradition in Lagos since 1966.</p>
          </div>
          <span class="photo-plate__chip">PATHWAY</span>
        </div>
        <figcaption>Camp meeting in the tabernacle — a campground tradition in Lagos since 1966.</figcaption>
      </figure>
    </div>
  </div>
</section>

<!-- ======================= ministries ======================= -->
<section class="band band--inset" id="ministries" aria-labelledby="ministries-title">
  <div class="afc-container">
    <div class="band__head band__head--row">
      <div style="display:flex;flex-direction:column;gap:var(--afc-space-3)">
        <p class="afc-label">Ministries</p>
        <h2 class="afc-h2" id="ministries-title">One church, every generation.</h2>
      </div>
      <p class="band__note">From Sunday School to campus — every age has a place here.</p>
    </div>
    <div class="afc-grid afc-grid--3">
      <div class="mini-card">
        <span class="mini-card__icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M5 21V9l7-4 7 4v12"/><path d="M9 21v-6h6v6"/></svg>
        </span>
        <h3>Sunday School</h3>
        <p>Lessons for elementary, junior, and senior levels, every Sunday morning. Children learn the Bible from their first Sunday here.</p>
      </div>
      <div class="mini-card">
        <span class="mini-card__icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/></svg>
        </span>
        <h3>Youth Development</h3>
        <p>The Youth Summit, teen camps, and year-round discipleship for teens, youth, and young adults across the area.</p>
      </div>
      <div class="mini-card">
        <span class="mini-card__icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21l3-3M9 3l12 12-6 6L3 9l6-6z"/><path d="M13 19l2 2M16 16l2 2"/></svg>
        </span>
        <h3>Campus Fellowship</h3>
        <p>AFCF serves students on campus through the school year — Bible study, coaching, and fellowship away from home.</p>
      </div>
      <div class="mini-card">
        <span class="mini-card__icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
        </span>
        <h3>Choir &amp; orchestra</h3>
        <p>A full choir in nearly every service, with strings, piano, and organ. Classical and West African airs, sung to God’s glory.</p>
      </div>
      <div class="mini-card">
        <span class="mini-card__icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/></svg>
        </span>
        <h3>Outreach</h3>
        <p>Gospel tracts and street outreach across Oke Aro and the neighbouring towns — the good news, hand to hand.</p>
      </div>
      <div class="mini-card">
        <span class="mini-card__icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8M12 18v3M7 10l3 3 4-4 3 3"/></svg>
        </span>
        <h3>Webcast &amp; radio</h3>
        <p>Live webcasts of major services, online radio around the clock, and a public prayer-request channel.</p>
      </div>
    </div>
  </div>
</section>

<!-- ======================= new here + register ======================= -->
<section class="band" id="new-here" aria-labelledby="expect-title">
  <div class="afc-container">
    <div class="band__head">
      <p class="afc-label">New here?</p>
      <h2 class="afc-h2" id="expect-title">Come as you are. Leave encouraged.</h2>
      <p class="afc-lede">A service at Oke Aro follows a simple, familiar shape. Here is what your first Sunday looks like.</p>
    </div>
    <div class="afc-grid afc-grid--3">
      <div class="expect-step">
        <span class="expect-step__num" aria-hidden="true">1</span>
        <h3>A welcome at the door</h3>
        <p>An usher greets you, finds you a seat, and answers any question. You will not be singled out or asked to stand.</p>
      </div>
      <div class="expect-step">
        <span class="expect-step__num" aria-hidden="true">2</span>
        <h3>Hymns, prayer, and the Word</h3>
        <p>We sing from the hymnal, pray together, and hear a sermon from the open Bible. The service opens and closes in prayer.</p>
      </div>
      <div class="expect-step">
        <span class="expect-step__num" aria-hidden="true">3</span>
        <h3>A prayer line at the close</h3>
        <p>Ministers pray with anyone who comes — for salvation, healing, or any need. Come as you are; many of us choose formal or traditional attire for worship.</p>
      </div>
    </div>
    <div class="register-band" style="margin-top:var(--afc-space-7)" id="register">
      <div class="register-band__copy">
        <h3 class="afc-h3">Registering for Youth Summit + Teen Camp 2026?</h3>
        <p>One form, about three minutes. No account needed. A guardian consents for anyone under 18.</p>
      </div>
      <a class="afc-btn afc-btn--primary afc-btn--lg" href="/ystc26/#register">Start registration</a>
    </div>
  </div>
</section>

</main>
HTML;
echo '<!-- wp:html -->';
echo afc_modern_header( '', '/ystc26/#register' );
echo $main;
echo afc_modern_footer( '' );
echo '<!-- /wp:html -->';
