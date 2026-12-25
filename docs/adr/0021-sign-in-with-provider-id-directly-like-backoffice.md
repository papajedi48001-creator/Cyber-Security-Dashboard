# Sign in with Provider ID directly against MOPH ID, like BackOffice

- Status: Accepted
- Date: 2026-12-25
- Supersedes the sign-in route of [ADR 0012](0012-sign-in-with-provider-id-through-membership-portal.md); [ADR 0020](0020-provider-id-access-requests-and-optional-portal-mfa.md) still holds

On 2026-12-18 the hospital administrator reported that Provider ID sign-in did not work: the Portal showed "Provider ID ใช้งานไม่ได้ชั่วคราว" because it could not reach the Membership Portal (`aut-waritch-hosp.moph.go.th`). On 2026-12-25 they asked for the Portal's Provider ID sign-in to work the way BackOffice's does. BackOffice stopped going through the Membership Portal on 2026-11-10 (BackOffice spec `2026-11-10-provider-id-direct-design.md`) because the Membership Portal answers only inside the hospital and only to hosts on its nginx allow list; it signs in against the ministry's own MOPH ID and Provider ID services, as the Membership Portal itself does.

## Decision

- **The Portal signs in with MOPH ID and Provider ID itself, with the same four requests as BackOffice.**
  1. `/login/provider-id/start` redirects to `<health>/oauth/redirect?client_id&redirect_uri&response_type=code&state`.
  2. The callback exchanges the code: `POST <health>/api/v1/token` (form: `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `client_secret`) gives an `access_token`.
  3. `POST <provider>/api/v1/services/token` (JSON: `client_id`, `secret_key`, `token_by: "Health ID"`, `token`) gives a service `access_token`.
  4. `GET <provider>/api/v1/services/profile` (Bearer token plus `client-id` and `secret-key` headers) gives `account_id`, `firstname_th`, `lastname_th`.
  Either service may wrap its answer as `{ data: {...} }`. Requests time out after 10 seconds and never follow redirects. A 4xx answer or a profile without `account_id` is "rejected"; a network error, timeout, 5xx or non-JSON answer is "unavailable".
- **Environments are fixed.** `prd` is `https://moph.id.th` + `https://provider.id.th` (the default); `uat` is `https://uat-moph.id.th` + `https://uat-provider.id.th`. `PROVIDER_ID_HEALTH_URL` and `PROVIDER_ID_API_URL` override them only for the browser tests, and only with an `https://` or a loopback `http://` address.
- **The identity is (`<provider base URL>`, `account_id`).** The Portal keeps only that pair in a Provider ID Link and the Thai name in an access request. It never stores or logs `hash_cid`, organizations, positions or tokens. Links made through the Membership Portal carry its issuer and stop matching; each user links again from **บัญชีของฉัน** with the Local Account and MFA (linking replaces the old link).
- **Settings stay on the settings page.** A Security Administrator sets the environment, the MOPH ID Client ID and secret, and the Provider ID Client ID and secret key at **ตั้งค่าระบบ › เข้าสู่ระบบด้วย Provider ID**. Both secrets are typed (the ministry issues them), stored AES-256-GCM encrypted as before, and never shown again. Like BackOffice, the server may supply the same values as `PROVIDER_ID_ENV`, `PROVIDER_ID_HEALTH_CLIENT_ID`, `PROVIDER_ID_HEALTH_CLIENT_SECRET(_FILE)`, `PROVIDER_ID_CLIENT_ID` and `PROVIDER_ID_SECRET_KEY(_FILE)`, so a host that already holds BackOffice's ministry client can hand it to the Portal without anyone pasting a secret; a value on the page wins field by field, and Provider ID still turns on only from the page's **เปิดใช้**. The connection test checks that the Portal server reaches both ministry hosts. The Membership Portal address, its CA certificate and the "generate secret" button are removed.
- **Unchanged from ADR 0012 and 0020:** no account is created automatically (a first sign-in becomes an access request), the Portal TOTP step is on unless turned off, the Local Account stays as break-glass, the OAuth transaction rides in an encrypted `__Host-` cookie, and every step is audited without codes or tokens. The `state` in that cookie is the only check on the callback; MOPH ID offers no `nonce` or PKCE, as in BackOffice.

## Consequences

- The redirect URI (`PORTAL_BASE_URL` + `/login/provider-id/callback`) must be registered on the MOPH ID client. BackOffice reuses the Membership Portal's PRD clients after adding its own callback; the Portal can do the same. Registering it is a change at the ministry and needs hospital approval.
- The Portal server needs outbound https to `moph.id.th` and `provider.id.th`, and staff browsers need to reach `moph.id.th`. The Membership Portal's allow list no longer matters for sign-in.
- The Membership Portal's own check that a member is `approved` no longer applies. Access still needs a Security Administrator to approve the access request, so nobody gets in on Provider ID alone.
