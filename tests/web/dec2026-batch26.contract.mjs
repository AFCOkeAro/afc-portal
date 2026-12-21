/**
 * AFC-1476 Dec 2026 batch 26 contract:
 * - Telegram notifications use real new lines (no literal \n), and dynamic text
 *   is escaped for Markdown/HTML in branch submission and email fallback.
 * - Member and staff logins require email verification (6-digit code emailed,
 *   hashed in login_email_verifications, verified before a session is issued).
 * - After a successful login, accounts linked to a person with missing required
 *   profile fields are forced to /member/profile until the record is complete.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('Telegram notification newlines and escaping', () => {
  it('published event notification joins with real new lines, not literal backslash-n', () => {
    const notify = codeOf('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /New event published/)
    assert.match(notify, /\]\.join\('\\n'\),/)
    for (const rel of [
      'apps/web/server/utils/telegram-notify.ts',
      'apps/web/server/utils/telegram-bot.ts',
      'apps/web/server/utils/pastor-report.ts',
      'apps/web/server/utils/telegram-linked.ts',
    ]) {
      const source = read(rel)
      assert.equal(
        source.includes("join('\\\\n')"),
        false,
        `${rel} must not contain literal backslash-n joins`,
      )
    }
  })

  it('escapes dynamic Markdown/HTML text in branch alerts and email fallback', () => {
    const notify = codeOf('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /export function escapeTelegramMarkdown/)
    assert.match(notify, /function escapeTelegramHtml/)
    assert.match(notify, /escapeTelegramMarkdown\(input\.title\)/)
    assert.match(notify, /escapeTelegramMarkdown\(audience\.branchName\)/)
    assert.match(
      notify,
      /\(input\.lines \?\? \[\]\)\.map\(\(line\) => escapeTelegramMarkdown\(line\)\)/,
    )
    assert.match(notify, /escapeTelegramMarkdown\(contact\.name\)/)
    assert.match(notify, /escapeTelegramHtml\(input\.title\)/)
    assert.match(notify, /escapeTelegramHtml\(input\.branchName\)/)
    assert.match(notify, /escapeTelegramHtml\(line\)/)
  })
})

describe('Required email verification on member and staff login', () => {
  it('migration adds directus user verification timestamp and hashed challenge table', () => {
    const file =
      'services/directus/schema/migrations/20261221_0249_login_email_verification.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS email_verified_at timestamptz/)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS login_email_verifications/)
    assert.match(sql, /code_hash/)
    assert.match(sql, /code_salt/)
    assert.match(sql, /interval '15 minutes'/)
    assert.match(sql, /attempt_count >= 0 AND attempt_count <= 5/)
    assert.match(
      sql,
      /GRANT SELECT, INSERT, UPDATE ON login_email_verifications TO directus_app/,
    )
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0249_login_email_verification.down.sql',
        ),
      ),
    )
  })

  it('login holds the session until the emailed code is verified', () => {
    const login = codeOf('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /isUserEmailVerified/)
    assert.match(login, /issueLoginEmailChallenge/)
    assert.match(login, /verification_required: true as const/)
    assert.match(login, /challenge_id: challenge\.id/)
    assert.match(login, /email: challenge\.email/)
    assert.match(login, /profile_status: profileStatus/)
    assert.match(login, /export async function directusSession/)
    assert.match(
      login,
      /await writeSession\(event, \{ accessToken, refreshToken, session \}\)/,
    )
    assert.ok(
      login.indexOf('isUserEmailVerified') <
        login.indexOf(
          'await writeSession(event, { accessToken, refreshToken, session })',
        ),
      'verification gate runs before the session is written',
    )
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/auth/verify-login.post.ts')),
    )
    const verify = codeOf('apps/web/server/api/auth/verify-login.post.ts')
    assert.match(verify, /directusSession\(event, \{/)
    assert.match(verify, /verifyLoginEmailChallenge/)
    assert.match(verify, /challenge_id: z\.string\(\)\.uuid/)
    assert.match(verify, /code:[\s\S]{0,120}\^\\d\{6\}\$/)
    assert.match(
      verify,
      /await writeSession\(event, \{ accessToken, refreshToken, session \}\)/,
    )
    assert.match(verify, /profile_status: profileStatus/)
  })

  it('stores only salted hashes, enforces expiry/attempts and emails a 6-digit code', () => {
    const util = codeOf('apps/web/server/utils/login-verification.ts')
    assert.match(util, /LOGIN_VERIFICATION_CODE_DIGITS = 6/)
    assert.match(util, /LOGIN_VERIFICATION_EXPIRY_MINUTES = 15/)
    assert.match(util, /LOGIN_VERIFICATION_MAX_ATTEMPTS = 5/)
    assert.match(util, /hashLoginVerificationCode/)
    assert.match(util, /timingSafeEqual/)
    assert.match(util, /login_email_verifications/)
    assert.match(util, /consumed_at: verifiedAt/)
    assert.match(util, /attempt_count: Number\(row\.attempt_count \?\? 0\) \+ 1/)
    assert.match(util, /email_verified_at: verifiedAt/)
    const mail = codeOf('apps/web/server/utils/member-mail.ts')
    assert.match(mail, /export async function sendLoginVerificationCodeEmail/)
    assert.match(mail, /Your Apostolic Faith Church sign-in verification code/)
    assert.match(mail, /expires in 15 minutes/)
    assert.match(mail, /login_verification_email/)
  })

  it('login forms and useAuth expose the verification-code step for members and staff', () => {
    const auth = codeOf('apps/web/composables/useAuth.ts')
    assert.match(auth, /verification_required: true/)
    assert.match(auth, /challenge_id: string/)
    assert.match(auth, /async function verifyLogin/)
    assert.match(auth, /\/api\/auth\/verify-login/)
    assert.match(auth, /profileStatus = useState/)
    assert.match(auth, /setProfileStatus/)
    for (const rel of [
      'apps/web/components/MemberLoginForm.vue',
      'apps/web/pages/staff/login.vue',
    ]) {
      const form = codeOf(rel)
      assert.match(form, /Verify your email to sign in/, rel)
      assert.match(form, /auth\.verifyLogin\(/, rel)
      assert.match(form, /challengeId/, rel)
      assert.match(form, /Resend code/, rel)
      assert.match(form, /autocomplete="one-time-code"/, rel)
    }
  })

  it('welcome email confirmation stamps the linked login and email changes clear verification', () => {
    const confirm = codeOf('apps/web/server/api/public/email-confirm.get.ts')
    assert.match(confirm, /body: \{ email_verified_at: verifiedAt \}/)
    assert.match(confirm, /email_verified_at: verifiedAt/)
    assert.match(confirm, /member_person: \{ _eq: claim\.personId \}/)
    const memberPatch = codeOf('apps/web/server/api/member/me.patch.ts')
    assert.match(memberPatch, /body: \{ email: nextEmail, email_verified_at: null \}/)
    assert.match(memberPatch, /updates\.email_verified_at = null/)
  })
})

describe('Forced profile registration after login', () => {
  it('shares one profile status shape including missing fields', () => {
    const shared = codeOf('packages/shared/src/profile-completeness.ts')
    assert.match(shared, /export interface ProfileStatus/)
    assert.match(shared, /export function profileStatusForRow/)
    assert.match(shared, /missing_fields: missing/)
    assert.match(shared, /needs_update: missing\.length > 0 \|\| verificationDue/)
    const helper = codeOf('apps/web/server/utils/login-profile-status.ts')
    assert.match(helper, /export async function loadProfileStatusForPerson/)
    assert.match(helper, /profileStatusForRow\(row\)/)
    assert.match(helper, /REQUIRED_PROFILE_FIELDS/)
  })

  it('login/me responses carry profile_status and middleware forces incomplete profiles', () => {
    const login = codeOf('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /loadProfileStatusForPerson/)
    const verify = codeOf('apps/web/server/api/auth/verify-login.post.ts')
    assert.match(verify, /loadProfileStatusForPerson/)
    const me = codeOf('apps/web/server/api/auth/me.get.ts')
    assert.match(me, /profile_status\?: ProfileStatus \| null/)
    assert.match(me, /profile_status: found/)
    assert.match(me, /loadProfileStatusForPerson/)
    const guard = codeOf('apps/web/middleware/auth.global.ts')
    assert.match(guard, /auth\.profileStatus\.value\?\.missing_fields\?\.length/)
    assert.match(guard, /to\.path !== '\/member\/profile'/)
    assert.match(guard, /path: '\/member\/profile', query: \{ required: '1' \}/)
    const forms = [
      codeOf('apps/web/components/MemberLoginForm.vue'),
      codeOf('apps/web/pages/staff/login.vue'),
    ]
    for (const form of forms) {
      assert.match(form, /result\.profileStatus\?\.missing_fields\?\.length/)
      assert.match(form, /path: '\/member\/profile', query: \{ required: '1' \}/)
    }
    const profilePage = codeOf('apps/web/pages/member/profile.vue')
    assert.match(profilePage, /auth\.setProfileStatus\(status\)/)
    assert.match(profilePage, /isMemberOnlyStaffRoles/)
    const profileForm = codeOf('apps/web/components/MemberProfileForm.vue')
    assert.match(profileForm, /saved: \[status: MemberProfileStatus\]/)
    assert.match(profileForm, /emit\('saved', result\.data\)/)
  })
})
