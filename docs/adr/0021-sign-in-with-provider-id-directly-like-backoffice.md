# Sign in with Provider ID directly against MOPH, like BackOffice

- Status: Accepted
- Date: 2026-12-25
- Amends [ADR 0012](0012-sign-in-with-provider-id-through-membership-portal.md): the Membership Portal becomes one of two ways, not the only one

On 2026-12-25 the hospital administrator asked to move the Portal to another server and to make Provider ID Login "work like BackOffice" (`papajedi48001-creator/BackOffice`). BackOffice no longer signs in through the Membership Portal. It talks to the ministry itself, as the Membership Portal does: the MOPH ID (Health ID) authorization code goes to the MOPH ID token endpoint, that token is swapped for a Provider ID service token, and the Provider ID profile names the account. Going through the Membership Portal needs the Portal server and every staff browser in that portal's nginx allow-list, and a client registered there, so it breaks whenever the Portal moves.

## Decision

- **Two ways, chosen on the settings page.** `ProviderIdSetting.mode` is `membership` (ADR 0012, unchanged) or `moph` (this ADR). Rows saved before this ADR stay `membership`. Switching keeps the other way's values.
- **The `moph` way follows BackOffice.** Same endpoints per environment (`prd`: `moph.id.th`, `provider.id.th`; `uat`: `uat-moph.id.th`, `uat-provider.id.th`), the same requests, and the same Client of the ministry if the hospital wants (one MOPH ID client and one Provider ID client, the Callback URL `PORTAL_BASE_URL` + `/login/provider-id/callback` added to the MOPH ID client). MOPH ID takes neither nonce nor PKCE; `state` in the sealed transaction cookie still ties the callback to the browser that started it.
- **Secrets as in BackOffice.** The settings page stores both secrets AES-256-GCM encrypted (same key as the Membership Portal client secret) and never shows them. A blank field falls back to the server's `PROVIDER_ID_ENV`, `PROVIDER_ID_HEALTH_CLIENT_ID`, `PROVIDER_ID_HEALTH_CLIENT_SECRET`, `PROVIDER_ID_CLIENT_ID`, `PROVIDER_ID_SECRET_KEY`, each also readable from `NAME_FILE`, the names BackOffice uses, so a host that already holds BackOffice's secret files can give them to the Portal without anyone typing them.
- **Identity.** A Provider ID identity is (Provider ID address, `account_id`). The Portal keeps only that and the Thai name for an Access Request. It drops `hash_cid`, organizations and positions. BackOffice uses `hash_cid` to link a person automatically from its HR register; the Portal has no such register, so the rest of ADR 0012 and ADR 0020 stays: a first sign-in is an Access Request, a Security Administrator approves it, a User can link their own Provider ID from บัญชีของฉัน, and Portal MFA after Provider ID is still a setting.
- **No hospital check from the ministry.** The Membership Portal only issued codes for approved members of the hospital. The ministry signs in any Provider ID holder, so with `moph` anyone can file an Access Request; only a Security Administrator's approval lets them in, and the Portal stays reachable only from the management network.
- **The Local Account stays** the break-glass path. Unlike BackOffice, the password form is not turned off when Provider ID is ready: the Portal is internal and must stay usable when the ministry is down.

## Consequences

- Links made through the Membership Portal carry that portal's issuer and member ID; they do not match a `moph` sign-in. After switching, people sign in again with Provider ID (an Access Request) or link again from บัญชีของฉัน, and an administrator removes the old link.
- The Portal server needs outbound https to `moph.id.th` and `provider.id.th` (or the uat hosts). The hospital adds the Callback URL to the MOPH ID client; that is a change at the ministry and needs hospital approval.
