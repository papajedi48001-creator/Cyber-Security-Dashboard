# Sign in to the Portal with Provider ID through the hospital membership portal

- Status: Accepted
- Date: 2026-12-08

The hospital administrator asked (2026-12-08) for Portal users to sign in with Provider ID, pointing at `papajedi48001-creator/radius-server`. That repository's membership portal (`https://aut-waritch-hosp.moph.go.th`) already signs staff in with MOPH Provider ID and acts as an OpenID Provider for other hospital systems (its ADR 0010 for BackOffice, ADR 0018 for CCTV Dashboard and later apps): authorization code with PKCE S256, `client_secret_basic` at the token endpoint, ES256 ID tokens valid 5 minutes, and codes issued only to `approved` members. The design's identity transition (spec, Phase 4) names AD/LDAP; this ADR adds Provider ID beside the Local Account and leaves the AD/LDAP step as written.

## Decision

- **The Portal is one more OIDC client of the membership portal.** It does not register its own client with MOPH. It reads the issuer's discovery document, sends the browser to `/oidc/authorize` with `state`, `nonce` and a PKCE S256 challenge, exchanges the code server-side with `client_secret_basic`, and verifies the ID token (ES256 against the issuer's JWKS, exact `iss`, `aud` = our client ID, `exp`, `nonce`). The redirect URI is `PORTAL_BASE_URL` + `/auth/provider-id/callback`, registered exactly on the membership portal (**ระบบที่เชื่อม** tab).
- **No account is created automatically.** A Provider ID identity is the pair (issuer, `sub`), where `sub` is the membership portal's member ID. It signs in only after it is linked to an existing Portal User. A User links their own Provider ID while signed in with a Local Account and MFA; a Security Administrator can remove a link. Roles still come only from the Portal.
- **Portal MFA is still required.** The membership portal reuses its own session without asking for Provider ID again (its ADR 0010), so a shared computer could carry the previous person. After the callback the Portal holds a pending sign-in for 5 minutes and asks for the User's TOTP code; only then does it create a session. TOTP failures count toward the same lockout as the password form.
- **The Local Account stays.** Username, password and TOTP still work, and are the break-glass path when the membership portal or MOPH is unavailable. The Provider ID button appears only when `PROVIDER_ID_SSO_ISSUER` is set; an unreachable issuer shows "ใช้งานไม่ได้ชั่วคราว" and points to the password form.
- **Minimal data.** The Portal stores the issuer, `sub`, link time and who linked it. It stores no Provider ID token, name from the token, citizen ID or `hash_cid`, and it does not log token contents. The short-lived OAuth transaction (`state`, `nonce`, PKCE verifier, purpose) lives in an encrypted `__Host-` cookie with `SameSite=Lax`, because the callback is a cross-site redirect; the Strict session cookie is not sent there, so linking binds to the session recorded inside that transaction.
- **Every step is audited:** link, unlink, Provider ID sign-in success and failure (with a reason code, not token contents).

## Consequences

- The Portal server must reach the membership portal over https and trust its certificate, and the membership portal's nginx allow-list must include the Portal server and the staff browsers that use the Portal. Registering the client and opening those paths are production changes that need hospital approval; this repository prepares them in the runbook.
- A Portal sign-in now depends on a member staying `approved` in the membership portal; suspending a member there stops their Provider ID sign-in here (the Local Account is separate and must be disabled in the Portal).
- Members are identified by the membership portal's member ID. If the hospital rebuilds that database, links must be made again.
