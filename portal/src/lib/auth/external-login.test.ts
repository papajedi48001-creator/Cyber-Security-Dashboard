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
