# Provider ID access requests and optional Portal MFA

- Status: Accepted
- Date: 2026-12-09
- Amends [ADR 0012](0012-sign-in-with-provider-id-through-membership-portal.md) (the "Portal MFA is still required" and "No account is created automatically" points)

On 2026-12-09, while testing Provider ID Login, the hospital administrator asked for two changes: a user who signs in with Provider ID should not also be asked for the Portal TOTP code, and a person's first Provider ID sign-in should become a request to use the Portal that an administrator approves. ADR 0015 already allowed dropping the Portal's own TOTP step once the hospital confirms that the provider's sign-in meets the MFA requirement; the hospital administrator made that call for the Membership Portal.

## Decision

- **Portal MFA after Provider ID is a setting, on by default.** The Provider ID settings page has a "ถามรหัส MFA ของ Portal ต่อหลังเข้าด้วย Provider ID" checkbox (`ProviderIdSetting.portalMfa`). When it is on, nothing changes from ADR 0012. When it is off, a Provider ID sign-in of a linked, active, unlocked Portal User opens a session straight away. The page warns that the Membership Portal remembers its sign-in in the browser, so a shared computer must sign out of it, and the change is audited (`config.provider_id_updated` with `portalMfa`).
- **The callback answers with a small page, not a redirect, when it opens a session.** The callback is a cross-site navigation, so the Strict session cookie is not sent on redirects that follow it. The callback sets the session cookie on a `200` page that moves to `/` with `<meta http-equiv="refresh">`; that navigation starts on the Portal and is same-site.
- **A first sign-in becomes an Access Request.** When a Provider ID is not linked, the Portal records one pending request per (issuer, `sub`) with the name and the `preferred_username` from the ID token, and tells the person that an administrator must approve. A second attempt while pending says it is still waiting. Nothing else from the token is stored, and the member ID stays out of the audit trail.
- **A Security Administrator approves or rejects on ตั้งค่าระบบ › ผู้ใช้และสิทธิ์.** Approving picks the username, display name and role, creates the Portal User with an unknown random password and no TOTP (so the local form cannot sign them in), links the Provider ID and deletes the request. Rejecting deletes the request; a later sign-in asks again. Both are audited (`user.access_requested`, `user.access_approved`, `user.access_rejected`).
- **With Portal MFA on, an approved Provider ID user needs TOTP first.** The administrator uses "รีเซ็ต MFA" on that user to give them an Authenticator secret; until then the sign-in is refused like any account without enrolled MFA.
- **The Provider ID button shows the Provider ID logo** on the login page, above the password form, which stays the break-glass path.

## Consequences

- With Portal MFA off, the strength of a Portal sign-in is the Membership Portal's: its session, which does not expire on its own, and MOPH Provider ID behind it. Portal access is still limited to the management VLAN or the MFA VPN, and the Portal's own session limits still apply.
- The Portal now briefly holds a staff member's name and network username from the Membership Portal for each pending request. That is staff data, not patient data; it leaves with the request when approved (as the user's display name) or rejected.
- Self-linking from บัญชีของฉัน (ADR 0012) still works for existing Local Accounts.
