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
    expect((await settings.active())?.clientSecret).toBe("x".repeat(48));
  });

  it("generates a new secret, returns it once and stores it encrypted", async () => {
    const { settings } = setup();
    await settings.save(admin, { ...GOOD, enabled: false, clientSecret: "" }, "c1");
    const secret = await settings.generateSecret(admin, "c2");
    expect(secret).toMatch(/^[A-Za-z0-9_-]{64}$/);
    await settings.save(admin, { ...GOOD, clientSecret: "" }, "c3");
    expect((await settings.active())?.clientSecret).toBe(secret);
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
    expect((await settings.active())?.caCertPem).toBe(pem.trim());
  });

  it("is for Security Administrators only", async () => {
    const { settings } = setup();
    await expect(settings.view(operator)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(settings.save(operator, GOOD, "c1")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(settings.generateSecret(operator, "c1")).rejects.toBeInstanceOf(ForbiddenError);
  });
});
