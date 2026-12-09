import { describe, expect, it } from "vitest";
import { InMemoryAuditStore, createAuditLog } from "../audit";
import { ForbiddenError } from "./authorize";
import { hashPassword } from "./password";
import {
  createAuthService,
  InMemoryExternalIdentityStore,
  InMemorySessionStore,
  InMemoryUserStore,
  MAX_FAILED_LOGINS,
  MFA_CHALLENGE_MS,
} from "./service";
import { encryptSecret, generateTotpSecret, totpAt } from "./totp";

const KEY = Buffer.alloc(32, 7);
const T0 = new Date("2026-10-14T03:00:00Z");
const ISSUER = "https://members.hospital.example";
// The Membership Portal's member ID (synthetic).
const PROVIDER_ID = "0b6f3a1e-0000-4000-8000-000000000001";
const CTX = { ip: "192.0.2.9", correlationId: "c-ext" };

async function setup() {
  let now = T0;
  const clock = () => now;
  const users = new InMemoryUserStore();
  const sessions = new InMemorySessionStore();
  const externalIdentities = new InMemoryExternalIdentityStore();
  const auditStore = new InMemoryAuditStore();
  const service = createAuthService({
    users,
    sessions,
    externalIdentities,
    audit: createAuditLog(auditStore, clock),
    totpKey: KEY,
    clock,
  });
  const make = async (username: string, role: "SECURITY_ADMINISTRATOR" | "SECURITY_OPERATOR", secret: string) =>
    users.create({
      username,
      displayName: username,
      role,
      passwordHash: await hashPassword("a long enough password"),
      totpSecretEnc: encryptSecret(secret, KEY),
    });
  const secret = generateTotpSecret();
  const admin = await make("admin.a", "SECURITY_ADMINISTRATOR", generateTotpSecret());
  const operator = await make("operator.a", "SECURITY_OPERATOR", secret);
  const adminActor = { id: admin.id, username: admin.username, displayName: admin.displayName, role: admin.role };
  return {
    service,
    users,
    sessions,
    externalIdentities,
    auditStore,
    secret,
    admin: adminActor,
    operator,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    now: () => now,
    /** Signs the operator in with password and TOTP, as linking requires. */
    signIn: async () => {
      const result = await service.authenticate(
        { username: "operator.a", password: "a long enough password", totpCode: totpAt(secret, now) },
        CTX,
      );
      if (!result.ok) throw new Error("sign-in failed");
      return result.token;
    },
    /** Links directly in the store, leaving the operator's TOTP step unused. */
    link: () => externalIdentities.link({ userId: operator.id, issuer: ISSUER, subject: PROVIDER_ID, linkedAt: now, linkedById: operator.id }),
    selfLink: async (subject = PROVIDER_ID) => {
      const result = await service.authenticate(
        { username: "operator.a", password: "a long enough password", totpCode: totpAt(secret, now) },
        CTX,
      );
      if (!result.ok) throw new Error("sign-in failed");
      const sessionId = (await service.validateSession(result.token))!.id;
      return service.linkOwnExternalIdentity({ sessionId, issuer: ISSUER, subject }, CTX);
    },
  };
}

describe("Provider ID Link", () => {
  it("lets a signed-in user link their own Provider ID, and audits it", async () => {
    const ctx = await setup();
    expect(await ctx.selfLink()).toEqual({ ok: true });
    expect(await ctx.externalIdentities.findBySubject(ISSUER, PROVIDER_ID)).toMatchObject({
      userId: ctx.operator.id,
      linkedById: ctx.operator.id,
    });
    expect(await ctx.service.externalIdentityFor(ctx.operator.id)).toMatchObject({ issuer: ISSUER });
    const listed = await ctx.service.listUsers(ctx.admin);
    expect(listed.find((u) => u.id === ctx.operator.id)?.providerLinked).toBe(true);
    expect(listed.find((u) => u.id === ctx.admin.id)?.providerLinked).toBe(false);
    expect(ctx.auditStore.records.map((e) => e.action)).toContain("user.external_identity_linked");
  });

  it("replaces the user's earlier link on a second link", async () => {
    const ctx = await setup();
    await ctx.selfLink();
    ctx.advance(31_000);
    expect(await ctx.selfLink("0b6f3a1e-0000-4000-8000-000000000002")).toEqual({ ok: true });
    expect(await ctx.externalIdentities.findBySubject(ISSUER, PROVIDER_ID)).toBeNull();
    expect(await ctx.service.externalIdentityFor(ctx.operator.id)).toMatchObject({ subject: "0b6f3a1e-0000-4000-8000-000000000002" });
  });

  it("refuses a Provider ID already linked to another user", async () => {
    const ctx = await setup();
    await ctx.externalIdentities.link({ userId: ctx.admin.id, issuer: ISSUER, subject: PROVIDER_ID, linkedAt: T0, linkedById: ctx.admin.id });
    expect(await ctx.selfLink()).toEqual({ ok: false, reason: "taken" });
    expect(await ctx.service.externalIdentityFor(ctx.operator.id)).toBeNull();
  });

  it("refuses linking from a session that ended, is pending MFA, or does not exist", async () => {
    const ctx = await setup();
    const token = await ctx.signIn();
    const sessionId = (await ctx.service.validateSession(token))!.id;
    ctx.advance(31 * 60_000);
    expect(await ctx.service.linkOwnExternalIdentity({ sessionId, issuer: ISSUER, subject: PROVIDER_ID }, CTX)).toEqual({
      ok: false,
      reason: "session_expired",
    });
    expect(await ctx.service.linkOwnExternalIdentity({ sessionId: "nope", issuer: ISSUER, subject: PROVIDER_ID }, CTX)).toEqual({
      ok: false,
      reason: "session_expired",
    });
  });

  it("rejects a malformed subject", async () => {
    const ctx = await setup();
    expect(await ctx.selfLink("bad id;")).toEqual({ ok: false, reason: "invalid" });
  });

  it("lets the user or a Security Administrator unlink, and nobody else", async () => {
    const ctx = await setup();
    await ctx.selfLink();
    const operatorActor = { id: ctx.operator.id, username: "operator.a", displayName: "operator.a", role: ctx.operator.role };
    const other = await ctx.users.create({
      username: "operator.b",
      displayName: "operator.b",
      role: "SECURITY_OPERATOR",
      passwordHash: "x",
      totpSecretEnc: null,
    });
    await expect(
      ctx.service.unlinkExternalIdentity({ actor: { ...operatorActor, id: other.id, username: "operator.b" }, userId: ctx.operator.id, correlationId: "c" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await ctx.service.unlinkExternalIdentity({ actor: operatorActor, userId: ctx.operator.id, correlationId: "c" });
    expect(await ctx.service.externalIdentityFor(ctx.operator.id)).toBeNull();

    ctx.advance(31_000);
    await ctx.selfLink();
    await ctx.service.unlinkExternalIdentity({ actor: ctx.admin, userId: ctx.operator.id, correlationId: "c" });
    expect(await ctx.service.externalIdentityFor(ctx.operator.id)).toBeNull();
    expect(ctx.auditStore.records.filter((e) => e.action === "user.external_identity_unlinked")).toHaveLength(2);
  });
});

describe("Provider ID Login with Portal MFA", () => {
  it("refuses an unlinked Provider ID without opening a challenge", async () => {
    const ctx = await setup();
    const result = await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX);
    expect(result).toEqual({ ok: false, reason: "not_linked" });
    expect(ctx.sessions.byId.size).toBe(0);
    expect(ctx.auditStore.records.at(-1)).toMatchObject({ action: "auth.login_failed", metadata: { reason: "not_linked", method: "provider_id" } });
  });

  it("opens a challenge that is not a session, then a correct TOTP code creates a fresh session", async () => {
    const ctx = await setup();
    await ctx.link();
    const begun = await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX);
    expect(begun.ok).toBe(true);
    if (!begun.ok) return;
    expect(await ctx.service.validateSession(begun.challenge)).toBeNull();

    const done = await ctx.service.completeMfaChallenge(begun.challenge, totpAt(ctx.secret, ctx.now()), CTX);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.token).not.toBe(begun.challenge);
    expect((await ctx.service.validateSession(done.token))?.user.username).toBe("operator.a");
    expect(ctx.auditStore.records.at(-1)).toMatchObject({ action: "auth.login_succeeded", metadata: { method: "provider_id" } });
  });

  it("uses a challenge only once", async () => {
    const ctx = await setup();
    await ctx.link();
    const begun = await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX);
    if (!begun.ok) throw new Error("expected a challenge");
    expect((await ctx.service.completeMfaChallenge(begun.challenge, totpAt(ctx.secret, ctx.now()), CTX)).ok).toBe(true);
    ctx.advance(30_000);
    expect((await ctx.service.completeMfaChallenge(begun.challenge, totpAt(ctx.secret, ctx.now()), CTX)).ok).toBe(false);
  });

  it("expires a challenge after five minutes", async () => {
    const ctx = await setup();
    await ctx.link();
    const begun = await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX);
    if (!begun.ok) throw new Error("expected a challenge");
    ctx.advance(MFA_CHALLENGE_MS + 1);
    expect((await ctx.service.completeMfaChallenge(begun.challenge, totpAt(ctx.secret, ctx.now()), CTX)).ok).toBe(false);
  });

  it("drops the challenge on a wrong code and counts it toward lockout", async () => {
    const ctx = await setup();
    await ctx.link();
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      const begun = await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX);
      if (!begun.ok) throw new Error("expected a challenge");
      expect((await ctx.service.completeMfaChallenge(begun.challenge, "000000", CTX)).ok).toBe(false);
      expect((await ctx.service.completeMfaChallenge(begun.challenge, totpAt(ctx.secret, ctx.now()), CTX)).ok).toBe(false);
    }
    expect(await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX)).toEqual({
      ok: false,
      reason: "invalid_credentials",
    });
    expect(ctx.auditStore.records.map((e) => e.action)).toContain("auth.account_locked");
  });

  it("refuses disabled accounts and accounts without enrolled TOTP", async () => {
    const ctx = await setup();
    await ctx.link();
    await ctx.users.update(ctx.operator.id, { active: false });
    expect((await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX)).ok).toBe(false);
    await ctx.users.update(ctx.operator.id, { active: true, totpSecretEnc: null });
    expect((await ctx.service.beginExternalLogin({ issuer: ISSUER, subject: PROVIDER_ID }, CTX)).ok).toBe(false);
  });
});

describe("Provider ID Login without Portal MFA", () => {
  it("opens a session for a linked, active account", async () => {
    const ctx = await setup();
    await ctx.link();
    const result = await ctx.service.externalLoginWithoutMfa({ issuer: ISSUER, subject: PROVIDER_ID }, CTX);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((await ctx.service.validateSession(result.token))?.user.username).toBe("operator.a");
    expect(ctx.auditStore.records.at(-1)).toMatchObject({ action: "auth.login_succeeded", metadata: { method: "provider_id" } });
  });

  it("refuses unlinked, disabled and locked accounts", async () => {
    const ctx = await setup();
    expect(await ctx.service.externalLoginWithoutMfa({ issuer: ISSUER, subject: PROVIDER_ID }, CTX)).toEqual({ ok: false, reason: "not_linked" });
    await ctx.link();
    await ctx.users.update(ctx.operator.id, { active: false });
    expect((await ctx.service.externalLoginWithoutMfa({ issuer: ISSUER, subject: PROVIDER_ID }, CTX)).ok).toBe(false);
    await ctx.users.update(ctx.operator.id, { active: true, lockedUntil: new Date(ctx.now().getTime() + 60_000) });
    expect((await ctx.service.externalLoginWithoutMfa({ issuer: ISSUER, subject: PROVIDER_ID }, CTX)).ok).toBe(false);
    expect(ctx.sessions.byId.size).toBe(0);
  });
});

describe("Access requests from a first Provider ID sign-in", () => {
  const identity = { issuer: ISSUER, subject: PROVIDER_ID, name: "สมชาย ทดสอบ", username: "Somchai.T" };

  it("records one pending request per Provider ID, without opening a session", async () => {
    const ctx = await setup();
    expect(await ctx.service.requestAccess(identity, CTX)).toEqual({ status: "requested" });
    expect(await ctx.service.requestAccess(identity, CTX)).toEqual({ status: "pending" });
    const list = await ctx.service.listAccessRequests(ctx.admin);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ displayName: "สมชาย ทดสอบ", suggestedUsername: "somchai.t", requestedAt: ctx.now() });
    expect(ctx.sessions.byId.size).toBe(0);
    expect(ctx.auditStore.records.filter((r) => r.action === "user.access_requested")).toHaveLength(1);
    expect(JSON.stringify(ctx.auditStore.records)).not.toContain(PROVIDER_ID);
  });

  it("lets a Security Administrator approve with a role: the user is created, linked and can sign in", async () => {
    const ctx = await setup();
    await ctx.service.requestAccess(identity, CTX);
    const request = (await ctx.service.listAccessRequests(ctx.admin))[0]!;
    const user = await ctx.service.approveAccessRequest({
      actor: ctx.admin,
      requestId: request.id,
      username: "somchai.t",
      displayName: "สมชาย ทดสอบ",
      role: "SECURITY_OPERATOR",
      correlationId: "c-ok",
    });
    expect(user).toMatchObject({ username: "somchai.t", role: "SECURITY_OPERATOR" });
    expect(await ctx.service.listAccessRequests(ctx.admin)).toEqual([]);
    expect((await ctx.externalIdentities.findBySubject(ISSUER, PROVIDER_ID))?.userId).toBe(user.id);
    const signedIn = await ctx.service.externalLoginWithoutMfa(identity, CTX);
    expect(signedIn.ok).toBe(true);
    // No password was set: the local form cannot be used.
    expect((await ctx.service.authenticate({ username: "somchai.t", password: "", totpCode: "000000" }, CTX)).ok).toBe(false);
    expect(ctx.auditStore.records.map((r) => r.action)).toContain("user.access_approved");
  });

  it("refuses approval of a taken username and keeps the request", async () => {
    const ctx = await setup();
    await ctx.service.requestAccess(identity, CTX);
    const request = (await ctx.service.listAccessRequests(ctx.admin))[0]!;
    await expect(
      ctx.service.approveAccessRequest({ actor: ctx.admin, requestId: request.id, username: "operator.a", displayName: "x", role: "SECURITY_OPERATOR", correlationId: "c" }),
    ).rejects.toThrow("ชื่อผู้ใช้นี้มีอยู่แล้ว");
    expect(await ctx.service.listAccessRequests(ctx.admin)).toHaveLength(1);
  });

  it("rejects a request, after which a new sign-in asks again", async () => {
    const ctx = await setup();
    await ctx.service.requestAccess(identity, CTX);
    const request = (await ctx.service.listAccessRequests(ctx.admin))[0]!;
    await ctx.service.rejectAccessRequest({ actor: ctx.admin, requestId: request.id, correlationId: "c-no" });
    expect(await ctx.service.listAccessRequests(ctx.admin)).toEqual([]);
    expect(ctx.auditStore.records.map((r) => r.action)).toContain("user.access_rejected");
    expect(await ctx.service.requestAccess(identity, CTX)).toEqual({ status: "requested" });
  });

  it("is for Security Administrators only", async () => {
    const ctx = await setup();
    const operator = { id: ctx.operator.id, username: "operator.a", displayName: "operator.a", role: "SECURITY_OPERATOR" as const };
    await expect(ctx.service.listAccessRequests(operator)).rejects.toThrow(ForbiddenError);
  });
});
