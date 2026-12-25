import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { InMemoryAuditStore, createAuditLog } from "../../audit";
import { ForbiddenError } from "../authorize";
import { createProviderIdSettings, InMemoryProviderIdSettingStore, ProviderIdSettingsError } from "./settings";

const KEY = Buffer.alloc(32, 5);
const REDIRECT = "https://portal.hospital.example/login/provider-id/callback";
const admin = { id: "u-admin", username: "admin.a", displayName: "Admin", role: "SECURITY_ADMINISTRATOR" as const };
const operator = { id: "u-op", username: "op.a", displayName: "Op", role: "SECURITY_OPERATOR" as const };
const GOOD = { enabled: true, issuer: "https://members.hospital.example/", clientId: "security-portal", clientSecret: "x".repeat(48), caCertPem: "", portalMfa: true };

function setup() {
  const store = new InMemoryProviderIdSettingStore();
  const auditStore = new InMemoryAuditStore();
  const settings = createProviderIdSettings({ store, audit: createAuditLog(auditStore), key: KEY, redirectUri: REDIRECT });
  return { store, auditStore, settings };
}

function selfSignedPem(): string {
  const dir = mkdtempSync(join(tmpdir(), "pid-ca-"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "1",
    "-subj", "/CN=members.hospital.example", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"),
  ], { stdio: "ignore" });
  return readFileSync(join(dir, "c.pem"), "utf8");
}

describe("Provider ID settings", () => {
  it("starts off, with the callback URL to register on the Membership Portal", async () => {
    const { settings } = setup();
    expect(await settings.view(admin)).toMatchObject({ enabled: false, issuer: "", clientId: "", hasClientSecret: false, redirectUri: REDIRECT });
    expect(await settings.active()).toBeNull();
  });

  it("saves, encrypts the secret and becomes active", async () => {
    const { settings, store, auditStore } = setup();
    await settings.save(admin, GOOD, "c1");
    const stored = await store.get();
    expect(stored?.clientSecretEnc).toBeTruthy();
    expect(stored?.clientSecretEnc).not.toContain("x".repeat(48));
    expect(await settings.active()).toEqual({
      mode: "membership",
      issuer: "https://members.hospital.example",
      clientId: "security-portal",
      clientSecret: "x".repeat(48),
      redirectUri: REDIRECT,
      caCertPem: null,
      portalMfa: true,
    });
    const view = await settings.view(admin);
    expect(view).toMatchObject({ enabled: true, hasClientSecret: true });
    expect(JSON.stringify(view)).not.toContain("x".repeat(48));
    const record = auditStore.records.find((r) => r.action === "config.provider_id_updated");
    expect(record?.metadata).toMatchObject({ enabled: true, clientId: "security-portal", rotated: true });
    expect(JSON.stringify(auditStore.records)).not.toContain("x".repeat(48));
  });

  it("asks for Portal MFA unless a Security Administrator turns it off", async () => {
    const { settings, auditStore } = setup();
    expect((await settings.view(admin)).portalMfa).toBe(true);
    await settings.save(admin, { ...GOOD, portalMfa: false }, "c1");
    expect((await settings.view(admin)).portalMfa).toBe(false);
    expect((await settings.active())?.portalMfa).toBe(false);
    expect(auditStore.records.at(-1)?.metadata).toMatchObject({ portalMfa: false });
    await settings.generateSecret(admin, "c2");
    expect((await settings.active())?.portalMfa).toBe(false);
  });

  it("keeps the stored secret when the field is left blank", async () => {
    const { settings } = setup();
    await settings.save(admin, GOOD, "c1");
    await settings.save(admin, { ...GOOD, clientSecret: "" }, "c2");
    expect(((await settings.active()) as { clientSecret?: string } | null)?.clientSecret).toBe("x".repeat(48));
  });

  it("generates a new secret, returns it once and stores it encrypted", async () => {
    const { settings } = setup();
    await settings.save(admin, { ...GOOD, enabled: false, clientSecret: "" }, "c1");
    const secret = await settings.generateSecret(admin, "c2");
    expect(secret).toMatch(/^[A-Za-z0-9_-]{64}$/);
    await settings.save(admin, { ...GOOD, clientSecret: "" }, "c3");
    expect(((await settings.active()) as { clientSecret?: string } | null)?.clientSecret).toBe(secret);
  });

  it("is not active when the stored secret cannot be decrypted (key changed)", async () => {
    const { store, settings } = setup();
    await settings.save(admin, GOOD, "c1");
    const other = createProviderIdSettings({ store, audit: createAuditLog(new InMemoryAuditStore()), key: Buffer.alloc(32, 6), redirectUri: REDIRECT });
    expect(await other.active()).toBeNull();
  });

  it("is not active while disabled", async () => {
    const { settings } = setup();
    await settings.save(admin, { ...GOOD, enabled: false }, "c1");
    expect(await settings.active()).toBeNull();
  });

  it.each([
    ["an http issuer", { issuer: "http://members.hospital.example" }],
    ["an issuer with a query", { issuer: "https://members.hospital.example/?a=1" }],
    ["a bad client ID", { clientId: "has space" }],
    ["a short secret", { clientSecret: "short" }],
    ["a CA that is not a certificate", { caCertPem: "-----BEGIN CERTIFICATE-----\nnope\n-----END CERTIFICATE-----" }],
  ])("refuses %s", async (_label, patch) => {
    const { settings } = setup();
    await expect(settings.save(admin, { ...GOOD, ...patch }, "c1")).rejects.toBeInstanceOf(ProviderIdSettingsError);
  });

  it("refuses to enable without a secret", async () => {
    const { settings } = setup();
    await expect(settings.save(admin, { ...GOOD, clientSecret: "" }, "c1")).rejects.toBeInstanceOf(ProviderIdSettingsError);
  });

  it("accepts a CA certificate in PEM", async () => {
    const { settings } = setup();
    const pem = selfSignedPem();
    await settings.save(admin, { ...GOOD, caCertPem: pem }, "c1");
    expect(((await settings.active()) as { caCertPem?: string } | null)?.caCertPem).toBe(pem.trim());
  });

  it("is for Security Administrators only", async () => {
    const { settings } = setup();
    await expect(settings.view(operator)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(settings.save(operator, GOOD, "c1")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(settings.generateSecret(operator, "c1")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("Provider ID settings, straight to MOPH (ADR 0021)", () => {
  const MOPH = {
    ...GOOD,
    issuer: "",
    clientId: "",
    clientSecret: "",
    mode: "moph" as const,
    mophEnv: "uat" as const,
    healthClientId: "health-client",
    healthClientSecret: "h".repeat(40),
    providerClientId: "provider-client",
    providerSecretKey: "p".repeat(40),
  };

  function setupWith(serverDefaults = {}) {
    const store = new InMemoryProviderIdSettingStore();
    const auditStore = new InMemoryAuditStore();
    const settings = createProviderIdSettings({ store, audit: createAuditLog(auditStore), key: KEY, redirectUri: REDIRECT, serverDefaults });
    return { store, auditStore, settings };
  }

  it("signs in against the ministry with both clients, secrets encrypted and kept out of the audit", async () => {
    const { settings, store, auditStore } = setupWith();
    await settings.save(admin, MOPH, "c1");
    expect(await settings.active()).toEqual({
      mode: "moph",
      mophEnv: "uat",
      healthUrl: "https://uat-moph.id.th",
      apiUrl: "https://uat-provider.id.th",
      healthClientId: "health-client",
      healthClientSecret: "h".repeat(40),
      providerClientId: "provider-client",
      providerSecretKey: "p".repeat(40),
      redirectUri: REDIRECT,
      portalMfa: true,
    });
    const stored = JSON.stringify(await store.get());
    expect(stored).not.toContain("h".repeat(40));
    expect(stored).not.toContain("p".repeat(40));
    expect(JSON.stringify(auditStore.records)).not.toContain("h".repeat(40));
    expect(auditStore.records.at(-1)?.metadata).toMatchObject({ mode: "moph", rotatedMophId: true, rotatedProviderId: true });
    expect(await settings.view(admin)).toMatchObject({ mode: "moph", hasHealthClientSecret: true, hasProviderSecretKey: true });
  });

  it("keeps the membership values and the stored secrets when the fields are left blank", async () => {
    const { settings } = setupWith();
    await settings.save(admin, GOOD, "c1");
    await settings.save(admin, MOPH, "c2");
    await settings.save(admin, { ...MOPH, healthClientSecret: "", providerSecretKey: "" }, "c3");
    expect(await settings.active()).toMatchObject({ mode: "moph", healthClientSecret: "h".repeat(40), providerSecretKey: "p".repeat(40) });
    await settings.save(admin, { ...GOOD, clientSecret: "", mode: "membership" }, "c4");
    expect(await settings.active()).toMatchObject({ mode: "membership", clientSecret: "x".repeat(48) });
  });

  it("fills blank values from the server (PROVIDER_ID_*), the page winning", async () => {
    const { settings } = setupWith({ mophEnv: "prd", healthClientId: "env-health", healthClientSecret: "env-h", providerClientId: "env-provider", providerSecretKey: "env-p" });
    await settings.save(admin, { ...MOPH, mophEnv: undefined, healthClientId: "", healthClientSecret: "", providerSecretKey: "" }, "c1");
    expect(await settings.active()).toMatchObject({
      mophEnv: "prd",
      healthUrl: "https://moph.id.th",
      healthClientId: "env-health",
      healthClientSecret: "env-h",
      providerClientId: "provider-client",
      providerSecretKey: "env-p",
    });
    const view = await settings.view(admin);
    expect(view.serverDefaults).toEqual({ mophEnv: "prd", healthClientId: "env-health", healthClientSecret: true, providerClientId: "env-provider", providerSecretKey: true });
    expect(JSON.stringify(view)).not.toContain("env-h\"");
  });

  it("refuses to enable without all four ministry values", async () => {
    const { settings } = setupWith();
    await expect(settings.save(admin, { ...MOPH, providerSecretKey: "" }, "c1")).rejects.toBeInstanceOf(ProviderIdSettingsError);
    await settings.save(admin, { ...MOPH, enabled: false, providerSecretKey: "" }, "c2");
    expect(await settings.active()).toBeNull();
  });
});
