import { describe, expect, it } from "vitest";
import { InMemoryAuditStore, createAuditLog } from "../../audit";
import type { ExternalLoginResult, LinkResult } from "../service";
import { ProviderRejectedError, ProviderUnavailableError, type ProviderIdClient } from "./client";
import { createProviderIdFlow } from "./flow";
import type { ActiveProviderId } from "./settings";
import { openTransaction, sealTransaction } from "./transaction";

const SECRET = "session-secret-for-tests-only-0000000000";
const NOW = new Date("2026-12-08T05:00:00Z");
const CTX = { ip: "192.0.2.10", correlationId: "c-pid" };
const ACTIVE: ActiveProviderId = {
  issuer: "https://members.hospital.example",
  clientId: "security-portal",
  clientSecret: "x".repeat(48),
  redirectUri: "https://portal.hospital.example/login/provider-id/callback",
  caCertPem: null,
  portalMfa: true,
};

function setup(options: { active?: ActiveProviderId | null; outcome?: Error; subject?: string } = {}) {
  const exchanged: { code: string; verifier: string; nonce: string }[] = [];
  const begun: { issuer: string; subject: string }[] = [];
  const linked: { sessionId: string; issuer: string; subject: string }[] = [];
  let loginResult: ExternalLoginResult = { ok: true, challenge: "challenge-token" };
  const direct: { issuer: string; subject: string }[] = [];
  let request: (identity: unknown) => { status: "requested" | "pending" } = () => ({ status: "requested" });
  let linkResult: LinkResult = { ok: true };
  const client: ProviderIdClient = {
    authorizationUrl: async ({ state, nonce }) => `${ACTIVE.issuer}/oidc/authorize?state=${state}&nonce=${nonce}`,
    exchange: async (input) => {
      exchanged.push(input);
      if (options.outcome) throw options.outcome;
      return { issuer: ACTIVE.issuer, subject: options.subject ?? "member-1", name: "Member One", username: "member.one" };
    },
    check: async () => ({ keys: 1 }),
  };
  const auditStore = new InMemoryAuditStore();
  const flow = createProviderIdFlow({
    active: async () => (options.active === undefined ? ACTIVE : options.active),
    clientFor: () => client,
    auth: {
      beginExternalLogin: async (identity) => {
        begun.push(identity);
        return loginResult;
      },
      externalLoginWithoutMfa: async (identity) => {
        direct.push(identity);
        return { ok: true, token: "session-token", user: { id: "u1", username: "op.a", displayName: "Op", role: "SECURITY_OPERATOR" } };
      },
      requestAccess: async (identity) => request(identity),
      linkOwnExternalIdentity: async (input) => {
        linked.push(input);
        return linkResult;
      },
    },
    audit: createAuditLog(auditStore),
    sessionSecret: SECRET,
    clock: () => NOW,
  });
  return {
    flow,
    exchanged,
    begun,
    direct,
    linked,
    auditStore,
    setLogin: (r: ExternalLoginResult) => (loginResult = r),
    setLink: (r: LinkResult) => (linkResult = r),
    setRequest: (f: typeof request) => (request = f),
  };
}

async function started(ctx: ReturnType<typeof setup>, purpose: "login" | "link" = "login", sessionId?: string) {
  const result = await ctx.flow.start(purpose, sessionId);
  if (result.status !== "redirect") throw new Error(`not started: ${result.status}`);
  const url = new URL(result.url);
  return { cookie: result.cookie, state: url.searchParams.get("state")!, nonce: url.searchParams.get("nonce")! };
}

describe("Provider ID flow: start", () => {
  it("is disabled without active settings", async () => {
    expect(await setup({ active: null }).flow.start("login")).toEqual({ status: "disabled" });
  });

  it("seals a fresh state, nonce and verifier into the transaction cookie", async () => {
    const ctx = setup();
    const a = await started(ctx);
    const b = await started(ctx);
    expect(a.state).not.toBe(b.state);
    expect(a.nonce).not.toBe(a.state);
    const tx = openTransaction(a.cookie, SECRET, NOW)!;
    expect(tx).toMatchObject({ state: a.state, nonce: a.nonce, purpose: "login" });
    expect(tx.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("needs a session to start linking", async () => {
    expect(await setup().flow.start("link")).toEqual({ status: "bad_request" });
    const ctx = setup();
    const { cookie } = await started(ctx, "link", "s".repeat(64));
    expect(openTransaction(cookie, SECRET, NOW)).toMatchObject({ purpose: "link", sessionId: "s".repeat(64) });
  });

  it("reports an unreachable Membership Portal as unavailable", async () => {
    const ctx = setup();
    const warnings: string[] = [];
    const flow = createProviderIdFlow({
      active: async () => ACTIVE,
      clientFor: () => ({
        authorizationUrl: async () => {
          throw new ProviderUnavailableError("unreachable: ENOTFOUND");
        },
        exchange: async () => ({ issuer: "", subject: "" }),
        check: async () => ({ keys: 0 }),
      }),
      auth: {
        beginExternalLogin: async () => ({ ok: true, challenge: "" }),
        externalLoginWithoutMfa: async () => ({ ok: false, reason: "invalid_credentials" }),
        requestAccess: async () => ({ status: "requested" }),
        linkOwnExternalIdentity: async () => ({ ok: true }) },
      audit: createAuditLog(ctx.auditStore),
      sessionSecret: SECRET,
      clock: () => NOW,
      warn: (message) => warnings.push(message),
    });
    expect(await flow.start("login")).toEqual({ status: "provider_unavailable" });
    // The page only says "temporarily unavailable"; the server log keeps the cause for the admin.
    expect(warnings).toEqual(["Provider ID unavailable (login start): unreachable: ENOTFOUND"]);
  });
});

describe("Provider ID flow: callback", () => {
  it("exchanges the code with the sealed verifier and nonce, then opens an MFA challenge", async () => {
    const ctx = setup();
    const { cookie, state, nonce } = await started(ctx);
    const result = await ctx.flow.callback({ code: "auth-code", state }, cookie, CTX);
    expect(result).toEqual({ purpose: "login", ok: true, challenge: "challenge-token" });
    const tx = openTransaction(cookie, SECRET, NOW)!;
    expect(ctx.exchanged).toEqual([{ code: "auth-code", verifier: tx.verifier, nonce }]);
    expect(ctx.begun).toEqual([{ issuer: ACTIVE.issuer, subject: "member-1" }]);
  });

  it("opens a session straight away when Portal MFA is turned off", async () => {
    const ctx = setup({ active: { ...ACTIVE, portalMfa: false } });
    const { cookie, state } = await started(ctx);
    expect(await ctx.flow.callback({ code: "auth-code", state }, cookie, CTX)).toEqual({ purpose: "login", ok: true, sessionToken: "session-token" });
    expect(ctx.direct).toEqual([{ issuer: ACTIVE.issuer, subject: "member-1" }]);
    expect(ctx.begun).toEqual([]);
  });

  it("links to the session that started the link", async () => {
    const ctx = setup();
    const { cookie, state } = await started(ctx, "link", "s".repeat(64));
    expect(await ctx.flow.callback({ code: "c", state }, cookie, CTX)).toEqual({ purpose: "link", ok: true });
    expect(ctx.linked).toEqual([{ sessionId: "s".repeat(64), issuer: ACTIVE.issuer, subject: "member-1" }]);
    expect(ctx.begun).toEqual([]);
    ctx.setLink({ ok: false, reason: "taken" });
    const again = await started(ctx, "link", "s".repeat(64));
    expect(await ctx.flow.callback({ code: "c", state: again.state }, again.cookie, CTX)).toEqual({ purpose: "link", ok: false, reason: "taken" });
  });

  it("refuses a missing, foreign or mismatched state before any exchange", async () => {
    const ctx = setup();
    const { cookie, state } = await started(ctx);
    expect(await ctx.flow.callback({ code: "c", state }, undefined, CTX)).toMatchObject({ ok: false, reason: "bad_request" });
    expect(await ctx.flow.callback({ code: "c", state: "other" }, cookie, CTX)).toMatchObject({ ok: false, reason: "bad_request" });
    const foreign = sealTransaction({ state, nonce: "n", verifier: "v".repeat(43), purpose: "login" }, "another-secret-000000000000000000", NOW);
    expect(await ctx.flow.callback({ code: "c", state }, foreign, CTX)).toMatchObject({ ok: false, reason: "bad_request" });
    expect(ctx.exchanged).toEqual([]);
  });

  it("treats an error redirect as a refusal without exchanging", async () => {
    const ctx = setup();
    const { cookie, state } = await started(ctx);
    expect(await ctx.flow.callback({ state, error: "access_denied" }, cookie, CTX)).toMatchObject({ ok: false, reason: "provider_rejected" });
    expect(ctx.exchanged).toEqual([]);
  });

  it("reports an unreachable Membership Portal as unavailable, not as bad credentials", async () => {
    const ctx = setup({ outcome: new ProviderUnavailableError("down") });
    const { cookie, state } = await started(ctx);
    expect(await ctx.flow.callback({ code: "c", state }, cookie, CTX)).toMatchObject({ ok: false, reason: "provider_unavailable" });
  });

  it("reports a refused code or bad token as rejected, and audits without token contents", async () => {
    const ctx = setup({ outcome: new ProviderRejectedError("bad signature") });
    const { cookie, state } = await started(ctx);
    expect(await ctx.flow.callback({ code: "secret-code-value", state }, cookie, CTX)).toMatchObject({ ok: false, reason: "provider_rejected" });
    const audit = JSON.stringify(ctx.auditStore.records);
    expect(audit).toContain("provider_rejected");
    expect(audit).not.toContain("secret-code-value");
  });

  it("is disabled when the settings were turned off mid-flow", async () => {
    let active: ActiveProviderId | null = ACTIVE;
    const ctx = setup();
    const { cookie, state } = await started(ctx);
    const flow = createProviderIdFlow({
      active: async () => active,
      clientFor: () => {
        throw new Error("no client");
      },
      auth: {
        beginExternalLogin: async () => ({ ok: true, challenge: "" }),
        externalLoginWithoutMfa: async () => ({ ok: false, reason: "invalid_credentials" }),
        requestAccess: async () => ({ status: "requested" }),
        linkOwnExternalIdentity: async () => ({ ok: true }),
      },
      audit: createAuditLog(ctx.auditStore),
      sessionSecret: SECRET,
      clock: () => NOW,
    });
    active = null;
    expect(await flow.callback({ code: "c", state }, cookie, CTX)).toMatchObject({ ok: false, reason: "provider_unavailable" });
  });
});

describe("Provider ID flow: first sign-in", () => {
  it("turns an unlinked sign-in into an access request with the name from the ID token", async () => {
    const requested: unknown[] = [];
    const ctx = setup();
    ctx.setLogin({ ok: false, reason: "not_linked" });
    ctx.setRequest((identity) => {
      requested.push(identity);
      return { status: "requested" };
    });
    const { cookie, state } = await started(ctx);
    expect(await ctx.flow.callback({ code: "c", state }, cookie, CTX)).toEqual({ purpose: "login", ok: false, reason: "access_requested" });
    expect(requested).toEqual([{ issuer: ACTIVE.issuer, subject: "member-1", name: "Member One", username: "member.one" }]);
    ctx.setRequest(() => ({ status: "pending" }));
    const again = await started(ctx);
    expect(await ctx.flow.callback({ code: "c", state: again.state }, again.cookie, CTX)).toEqual({ purpose: "login", ok: false, reason: "access_pending" });
  });
});
