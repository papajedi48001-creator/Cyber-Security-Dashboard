# Provider ID Sign-in Implementation Plan

**Goal:** Portal users sign in with Provider ID through the Membership Portal's OpenID Provider, then confirm with their Portal TOTP (ADR 0012).

**Architecture:** Builds on the unmerged PR #3 (MFA challenge as a `Session` row with `mfaPassed = false`, `ExternalIdentity` links). A small OIDC client (`src/lib/auth/provider-id/`) talks to the Membership Portal: discovery, PKCE S256, `client_secret_basic` token exchange, ES256 ID token verification with `node:crypto`. An `ExternalIdentityStore` keeps (issuer, subject) → User links. The auth service gains a pending-MFA session (`Session.mfaPassed = false`, 5 minutes) completed by a TOTP code. Route handlers under `/login/provider-id/` run the redirects; an encrypted `SameSite=Lax` cookie carries the OAuth transaction.

**Tech stack:** Next.js 15 route handlers and server actions, Prisma/MariaDB, Vitest, Playwright.

## Tasks (each test-first: failing test, see it fail, implement, see it pass, commit)

1. **Settings.** `ProviderIdSetting` row edited at `/settings/provider-id` (Security Administrator): enabled, issuer (https), Client ID, client secret (encrypted, generated or typed, blank keeps), optional CA PEM, connection test, registration values. Redirect URI is `PORTAL_BASE_URL/login/provider-id/callback`.
2. **OIDC client** (`client.ts`): `authorizationUrl(state, nonce, verifier)`, `exchange(code, verifier)` → verified claims. Tests with a fake `fetch` and a generated P-256 key: good token; wrong `iss`, `aud`, `nonce`, expired, bad signature, `alg` other than ES256, unknown `kid` refetches JWKS once, issuer unreachable → `ProviderUnavailableError`.
3. **Transaction cookie** (`transaction.ts`): AES-256-GCM sealed JSON (`state`, `nonce`, `verifier`, `purpose`, `sessionId` for linking, expiry 10 minutes), key derived from `SESSION_SECRET` with HKDF. Tests: round trip, tamper, expiry.
4. **Schema and store.** `ExternalIdentity` (`id`, `userId` unique, `issuer`, `subject`, `linkedAt`, `linkedById`, unique (`issuer`, `subject`)) and `ProviderIdSetting`. In-memory and Prisma stores; DB test.
5. **Auth service.** `beginExternalLogin(claims)` → MFA challenge or a reason; `completeMfaChallenge(challenge, code)` with lockout; `linkOwnExternalIdentity`, `unlinkExternalIdentity` (self or Security Administrator), audit for each; `validateSession` refuses pending sessions. Tests with in-memory stores.
6. **Routes and UI.** `/login/provider-id/start` (and `?purpose=link`), `/login/provider-id/callback`, `/login/mfa` page, button on `/login` when configured, `/account` page to link/unlink, link status and unlink on `/settings/users`. Gate already allows `/login/`. End-to-end Playwright test against a fake Membership Portal (`e2e/fake-membership-portal.ts`).
7. **Docs.** Thai runbook `docs/operations/provider-id-login-runbook.md`.
8. **Verify.** typecheck, unit + DB tests, build, Playwright suite.

Production steps (registering the client on the Membership Portal, nginx allow-list, CA trust) are in the runbook and need hospital approval.
