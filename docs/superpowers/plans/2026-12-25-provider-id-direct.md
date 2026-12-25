# Provider ID Sign-in Directly (like BackOffice) Implementation Plan

**Goal:** The Portal signs in with MOPH ID + Provider ID itself, the way BackOffice does, instead of through the Membership Portal ([ADR 0021](../../adr/0021-sign-in-with-provider-id-directly-like-backoffice.md)).

**Architecture:** Keep the `ProviderIdClient` seam (`authorizationUrl`, `exchange`, `check`) and the flow, MFA, access-request and link code. Replace the OIDC client with the four-request client from BackOffice (`packages/core/src/identity/provider-id-client.ts`), the settings record with the six MOPH ID / Provider ID values, and the fake Membership Portal in the browser tests with a fake ministry. Supersedes PR #14, keeping its idea of a fixed failure code in the log and a Thai hint on the connection test.

## Tasks (each test-first: failing test, see it fail, implement, see it pass)

1. **Client** (`client.ts`): `authorizationUrl({ state })` → `<health>/oauth/redirect`; `exchange({ code })` → health token → service token → profile → `{ issuer: apiUrl, subject: account_id, name }`; `{data}` unwrap; 4xx/no `account_id` → `ProviderRejectedError`; network, timeout, 5xx, non-JSON → `ProviderUnavailableError` with a fixed code (e.g. `unreachable: ENOTFOUND`); `redirect: "error"`; `check()` reaches both hosts.
2. **Transaction and flow**: drop `nonce` and PKCE `verifier` from the transaction; log the unavailable reason code (never the code, token or secret).
3. **Settings** (`settings.ts`, store, Prisma model, migration `20261225020000_provider_id_direct`): `environment` (`prd`/`uat`), `healthClientId`, `healthClientSecretEnc`, `providerClientId`, `providerSecretKeyEnc`, `portalMfa`, `enabled`; blank secret keeps; enable needs all six; `PROVIDER_ID_HEALTH_URL`/`PROVIDER_ID_API_URL` overrides from config (https or loopback http only).
4. **Settings page**: new fields, connection test, registration help (register the callback on the MOPH ID client), Thai hints.
5. **Browser tests**: `e2e/fake-moph-id.ts` serving the four endpoints on a fixed loopback port; update `provider-id-link.spec.ts`.
6. **Docs**: Thai runbook, CONTEXT.md terms.
7. **Verify**: `npm run typecheck`, `npx vitest run`, `npm run build`, Playwright when a MariaDB is available.

Production steps (registering the callback with MOPH ID, outbound firewall) are in the runbook and need hospital approval.
