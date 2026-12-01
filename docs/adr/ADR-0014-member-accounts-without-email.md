# ADR-0014 — Member accounts require an email address (v1); email-less members provision through a branch-assisted set-password link

**Status:** Accepted · **Date:** 2026-12-01 · **Owner:** CTO (MediaTech) · **Issue:** AFC-1314 (parent AFC-1296; go-live parent AFC-1282)
**Sources:** `apps/web/server/api/auth/member-password/request.post.ts` · `apps/web/server/api/auth/member-password/reset.post.ts` · `docs/adr/ADR-0009` (decision 6, member OTP hard gate) · AFC-478 verdict (CHANGES-REQUIRED) · `apps/web/server/api/public/membership.post.ts` (the public form already requires email)

## Context

The member portal (AFC-1296) authenticates members with email + password.
The public membership form requires an email address, but the
branch-assisted household wizard can create `people` rows without one — a
branch records a household and its members on behalf of a person who never
typed an email into anything.

Two questions follow. Can such a member log in at all in v1? And if not by
email, by what — phone, membership number, name+branch?

This ADR records the CTO decision (build-vs-buy and identity anchor,
2026-12-01) that AFC-1314 implements.

## Decision

**v1 portal accounts require an email address.** Members created without
email follow a branch-assisted path:

1. The branch records or corrects an email on the `people` row through the
   existing household edit flow (no new admin surface, no new permission).
2. The member then provisions through the same emailed set-password link as
   a forgotten password (AFC-1314 item 2b: the reset route creates the
   Directus login when none exists — No Access role, `staff_role: 'none'`,
   person link).

One emailed link, two entry points: "Forgot password?" (has an account) and
"Set your password" (never had one). The link is single-use and expires in
60 minutes; only a keyed hash of the token is stored.

## Alternatives considered

- **Alternate-identifier login (membership number, name+branch) for
  email-less members** — rejected for v1. It is a new authentication
  surface with enumeration risk (a membership number is guessable in a way a
  256-bit token is not), and it has no verified contact anchor: the portal
  could not prove the person at the keyboard owns the record. Email is the
  one identifier the public form already verifies by possession.
- **Directus native `/api/auth/password/request`** — rejected (build-vs-buy
  same decision). Production Directus mail delivery is unconfirmed, and the
  member experience must stay on the portal rather than jump to a Directus
  screen mid-flow; the portal already owns SMTP delivery in Nuxt
  (`NUXT_SMTP_*`, ticket email transport). Implemented instead as
  portal-owned routes over the same transport.
- **Phone OTP for email-less members** — not an alternative: OTP stays
  hard-gated per AFC-478 (the SecurityEngineer verdict was
  CHANGES-REQUIRED). Enablement requires a SecurityEngineer re-review plus
  CTO approval; it is an enablement action, not a config tweak, and this ADR
  does not grant it.

## Consequences

- A branch-assisted member with no email cannot log in until a branch adds
  one. The branch-assisted path is the documented remedy, not a blocker.
- The reset route is also the provisioning route: members who registered
  before the password field existed claim their account from the emailed
  link (AFC-1314 item 2b).
- A staff-email collision is refused, not silently degraded, on both paths
  (`account_exists_contact_office`, AFC-1314 item 4) — the member is told to
  contact the office instead of being left with a password that never
  worked.
- Session note (accepted risk, v1): the sealed session cookie is stateless,
  so an existing cookie stays valid up to its 8h ceiling after a reset —
  same bound as the AFC-482 S5 session rule; no cookie-revocation machinery
  in v1.
- **Revisit trigger:** if data shows material email-less membership (the
  branch-assisted path becomes the norm rather than the exception), reopen
  the alternate-identifier question with numbers rather than assumption.

## CTO approval note

This ADR records a CTO decision on an authentication surface. There is no
independent security reviewer on this team (the seat was declined by the
board on cost); a CTO self-review is a recorded degradation, not independent
review. The set-password implementation (routes and migration
`20261130_0075`) is additionally named for the SecurityEngineer sibling
review before the migration may apply.
