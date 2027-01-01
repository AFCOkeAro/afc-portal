/**
 * Nuxt 3 configuration for the Apostolic Faith Church Portal.
 *
 * Two things here are deliberate and should not be "tidied":
 *
 *  1. `build.transpile` lists `@afc/shared`. The shared package ships TypeScript
 *     source and has no build step, so Nuxt compiles it into the client and
 *     server bundles. Without this the workspace link resolves but the package
 *     is not transformed.
 *
 *  2. `runtimeConfig` keeps the Directus credential on the server side only. The
 *     `public` block holds nothing secret, per repo-plan §6: client-side code
 *     uses only `NUXT_PUBLIC_*` values. The browser never receives the scoped
 *     server token.
 */
import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/eslint'],

  // SSR is a requirement of the brief, not a default: the auth guard and the
  // capabilities endpoint both have to be able to answer before hydration, or
  // an unauthenticated user sees a flash of the staff shell.
  ssr: true,

  components: [
    // Page-scoped components are the default; portal shell components such as
    // PageHeader are shared by several pages and stay in the auto-import root.
    { path: '~/components', pathPrefix: false },
  ],

  devtools: { enabled: false },

  // PWA installability (AFC-686): manifest + icons + theme wiring. The
  // service worker itself ships verbatim from public/sw.js and registers
  // in plugins/pwa.client.ts — no module, no build step.
  app: {
    head: {
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/png', href: '/icons/icon-192.png' },
        {
          rel: 'apple-touch-icon',
          sizes: '180x180',
          href: '/icons/apple-touch-icon.png',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-2048x2732.png',
          media:
            '(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-1668x2388.png',
          media:
            '(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-1536x2048.png',
          media:
            '(device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-1125x2436.png',
          media:
            '(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-1242x2688.png',
          media:
            '(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-828x1792.png',
          media:
            '(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-1242x2208.png',
          media:
            '(device-width: 414px) and (device-height: 736px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)',
        },
        {
          rel: 'apple-touch-startup-image',
          href: '/splash/apple-750x1334.png',
          media:
            '(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)',
        },
      ],
      meta: [
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1, viewport-fit=cover',
        },
        { name: 'theme-color', content: '#182f50' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        {
          name: 'apple-mobile-web-app-status-bar-style',
          content: 'black-translucent',
        },
        { name: 'apple-mobile-web-app-title', content: 'Apostolic Faith Church Portal' },
        { name: 'msapplication-TileColor', content: '#182f50' },
        { name: 'msapplication-config', content: '/browserconfig.xml' },
      ],
    },
  },

  // AFC design tokens (AFC-985 kiosk/badge): the token sheet only declares
  // :root custom properties, so it changes no existing rendering — kiosk
  // styles consume var(--afc-*) directly instead of copying hex values.
  css: ['~/assets/css/main.css', '../../design-system/tokens/afc-tokens.css'],

  runtimeConfig: {
    /** Base URL of the Directus instance. Server-side only. */
    directusUrl: '',
    /** Scoped, short-lived token used for SSR reads. Never sent to the browser. */
    directusServerToken: '',
    /**
     * Connection string for the legal-hold release identity (AFC-243).
     * Server-side only, never sent to the browser. Connects as the dedicated
     * `legal_hold_releaser` role -- never the pooled application identity --
     * so an application-side compromise cannot forge a release. Provisioned
     * out of band by the cluster owner (see the credential inventory); absent
     * means the release route answers 503.
     */
    legalHoldDatabaseUrl: '',
    /**
     * Connection string for the demo seed/clear identity (AFC-1086).
     * Server-side only, never sent to the browser. Staging only: points at
     * a migrator-capable credential so the super-admin demo routes can run
     * the versioned seed/clear scripts and write the audit row. Absent
     * (including every production deployment) means the demo routes answer
     * 503. Never configure this in production: demo data must never exist
     * there, so the credential to plant it must not either.
     */
    demoDatabaseUrl: '',
    /**
     * Token whose Directus policy is the *public* role's. Used only for
     * READS on the unauthenticated surface: the public event feed and the
     * register proxy's event-visibility check. It holds no create on
     * event_registrations (migration 0072 revoked the 0069 grant) — writes
     * ride the writer token below, so a leaked public token can read the
     * public calendar and nothing else. Absent means the public form is
     * closed, and the route answers 503.
     */
    directusPublicToken: '',
    /**
     * Token whose Directus policy is the non-public `registration_writer`
     * role (AFC-1226 G3). Used only by the unauthenticated registration
     * proxy for its single POST (plus nothing else): the role is
     * create-only on event_registrations with the writer allowlist (16
     * public fields + registration_status + idempotency_key — no source,
     * no consent_signed_at, no ticket/status/money columns). Server-side
     * only, never sent to the browser. Absent means the public form is
     * closed, and the route answers 503.
     */
    directusWriterToken: '',
    /**
     * Cloudflare Turnstile secret for the public registration bot gate
     * (AFC-1222 F4, fail-closed AFC-1226 H2/H3). Server-side only, never
     * sent to the browser. When set, POST /api/register requires a valid
     * `turnstile_token` before seat allocation; when absent the honeypot +
     * rate limit + dedupe are the active layers outside production, and IN
     * PRODUCTION the form closes (503) — honeypot-only in prod needs a
     * written CEO risk-acceptance, it is not a default. Enabling
     * enforcement is setting the secret, not a code change — a CTO deploy
     * decision, per the route header.
     */
    turnstileSecretKey: '',
    /**
     * Shared secret with the church website server (AFC_WP_INTERNAL_KEY).
     * Server-side only, never sent to the browser. When set, the WP server
     * may present it as `x-afc-wp-key` on the lookup + member-profile
     * pre-checks instead of a user-solved Turnstile token — one human check
     * stays at submit. Absent (or a wrong key) means those routes keep
     * requiring the user token; an empty presented key never matches.
     */
    wpInternalKey: '',
    /**
     * Signs the short-lived membership claim that bridges step 1 (create the
     * people row) and step 2 (register that person for the event). Server-side
     * only. Absent means the public membership step is closed.
     */
    membershipTokenSecret: '',
    /**
     * Public base URL of the portal as reached from the internet
     * (AFC-1314). Server-side only; used to build the emailed member
     * set-password link. Absent means the member set-password email path
     * is closed and the request route answers 503 — a link built from a
     * wrong base would silently dead-end in a mailbox.
     */
    siteUrl: '',
    /**
     * Meta WhatsApp Business Cloud API DIRECT (AFC-1307a, CTO ADR on
     * AFC-1307 — no BSP). Server-side only, never sent to the browser.
     * Compose maps these from the WHATSAPP_* names in the host .env
     * (services/directus/compose.yml, web service). Absent token or
     * phone-number id means STUB MODE: every WhatsApp leg records its send
     * instead of delivering it, so a deploy stays safe before the
     * credentials land. See apps/web/server/utils/whatsapp-transport.ts.
     */
    whatsappToken: '',
    /** WABA phone number id the messages endpoint is scoped to. */
    whatsappPhoneNumberId: '',
    /** Graph API version segment; empty pins 21.0 in code. */
    whatsappApiVersion: '',
    /**
     * Meta-approved template names. Set only AFTER Meta approves the
     * template — a configured name is the deploy-side approval act; empty
     * means the send is refused `missing_template`, never a forged send.
     */
    whatsappTemplateNameTicket: '',
    /**
     * One-variable template for staff group digests (AFC-1307a Slice 2b);
     * empty means digests fall back to the assistant's email.
     */
    whatsappTemplateNameDigest: '',
    /** Template language code, e.g. en_US; empty pins en_US in code. */
    whatsappTemplateLang: '',
    /**
     * Approved locale of the TICKET template only (e.g. generic 'en' when
     * Meta approved it as plain "English"). Empty falls back to
     * whatsappTemplateLang, so single-locale deploys set nothing extra.
     */
    whatsappTemplateLangTicket: '',
    /** Meta app secret for X-Hub-Signature-256 webhook verification. */
    whatsappAppSecret: '',
    /** Echo token for Meta's GET webhook verification. */
    whatsappVerifyToken: '',
    /** Shared-secret callback-URL fallback until the app secret is in env. */
    whatsappWebhookPathToken: '',
    /**
     * Shared secret for the event reminder cron. The host cron may call
     * through localhost instead; the secret is for an external scheduler.
     */
    cronSecret: '',
    /** Comma-separated recipients for today/weekly event reminder emails. */
    eventReminderEmails: '',
    /** Worker-claim reviewer inbox(es) for new-claim notifications (comma-separated). */
    workerClaimNotifyEmails: '',
    /**
     * Telegram bot token (BotFather). Empty = Telegram transport off:
     * the pastor report route answers telegram_not_configured instead of
     * pretending to send. NUXT_TELEGRAM_BOT_TOKEN.
     */
    telegramBotToken: '',
    /** Comma-separated Telegram chat ids for the pastor report (each pastor
     *  messages the bot once; their chat id is the personal delivery key). */
    telegramPastorChatIds: '',
    /** Single fallback/reporting chat id (ops channel). */
    telegramChatId: '',
    /** Signs the session cookie. Required in any environment but local dev. */
    sessionSecret: '',
    /**
     * When true, login is answered from seeded local identities instead of
     * Directus, so the shell and the auth guard can be exercised before the API
     * exists. Off unless NUXT_STUB_AUTH=true is set explicitly, and it must be
     * off in staging and production — it authenticates nobody.
     */
    stubAuth: false,
    /**
     * Member phone-OTP enablement (AFC-482, ADR-0009 decision 6). Default
     * off: the request/verify/self-service routes answer 503
     * member_otp_disabled. Flipping to NUXT_MEMBER_OTP_ENABLED=true
     * requires the AFC-478 SecurityEngineer re-review verdict plus CTO
     * approval -- it is an enablement action, not a config tweak.
     */
    memberOtpEnabled: false,
    public: {
      appName: 'Apostolic Faith Church Portal',
      /**
       * The deployed build SHA (NUXT_PUBLIC_BUILD_SHA). The deploy-drift
       * guard compares it against /api/health so an old tab behind a fresh
       * deploy reloads itself instead of erroring against a new API.
       */
      buildSha: '',
      /** Browser-visible Directus URL, for file links and the public form. */
      directusUrl: 'http://localhost:8055',
      /**
       * AFC-1283: the single event the public registration page is locked to
       * when the landing page does not pass ?event=<id>. Empty keeps the
       * legacy event picker (useful for multi-event deployments/tests).
       */
      registrationEventId: '',
      /**
       * Public base URL of the portal (compose maps it from the deploy
       * SITE_URL — no duplicate var). Server-side consumers build public
       * links from it: the AFC-1307a QR image links inside WhatsApp
       * template messages (Meta accepts an image only by public link) and
       * the group-digest staff registrations link. Nothing secret here;
       * empty means those links are omitted and the text ticket code stays
       * the source of truth.
       */
      siteUrl: '',
      /**
       * Cloudflare Turnstile site key for the public registration form.
       * Public by design (it ships in the page markup, as on the WordPress
       * form). Empty means the human-verification widget is not rendered;
       * the server still requires a token whenever its secret is set.
       */
      turnstileSiteKey: '',
    },
  },

  build: {
    transpile: ['@afc/shared'],
  },

  routeRules: {
    // The public registration form is the one page that must render without a
    // session. It is a server route writing through the allowlisted proxy, so it
    // is not cacheable.
    '/register': { ssr: true },
    '/membership': { ssr: true },
    '/mindshift-feedback': { ssr: true },
    '/api/**': { cors: false },
    // The worker script and manifest must revalidate, never stick behind an
    // edge cache: a stale worker or manifest poisons installability checks.
    '/pwa-sw.js': {
      headers: { 'cache-control': 'public, max-age=0, must-revalidate' },
    },
    '/manifest.webmanifest': {
      headers: { 'cache-control': 'public, max-age=0, must-revalidate' },
    },
    // AFC-1452: /members is the URL people naturally type for the member
    // area (the confirmation copy says "member login"). Before this, the
    // unknown route bounced visitors into the STAFF login form with a
    // /members redirect — the loop behind the "session ended" reports. The
    // server-side 301 answers the direct hit before any auth machinery;
    // pages/members.vue catches client-side navigations.
    '/members': { redirect: { to: '/member', statusCode: 301 } },
  },

  // The app manifest is Nuxt's build-polling feature for a statically served
  // error page. It is experimental in Nuxt 3, the portal is SSR behind a Nitro
  // server and never serves a static error page, and leaving it on makes
  // `pnpm dev:web` print five blocks of `Failed to resolve import
  // "#app-manifest"` before it will serve anything. The next developer to run
  // the dev server reads that as a broken scaffold.
  experimental: { appManifest: false },
  compatibilityDate: '2025-07-01',

  nitro: {
    compressPublicAssets: true,
  },

  // Tailwind v4 is wired through its Vite plugin rather than through a module.
  // Nuxt UI 3 depends on `@tailwindcss/vite` itself, so this is the same version
  // it resolves; declaring it here makes the requirement visible in this package
  // instead of only in Nuxt UI's dependency tree.
  vite: {
    plugins: [tailwindcss()],
  },

  typescript: {
    strict: true,
    // `nuxt typecheck` runs in CI as its own step. Doing it on every dev build
    // as well doubles the slowest part of the loop for a check that already runs
    // on push.
    typeCheck: false,
  },

  eslint: {
    config: {
      stylistic: true,
    },
  },
})
