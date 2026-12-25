import { describe, expect, it } from "vitest";
import { InMemoryAuditStore, createAuditLog } from "../../audit";
import { ForbiddenError } from "../authorize";
import {
  createProviderIdSettings,
  InMemoryProviderIdSettingStore,
  ProviderIdSettingsError,
  type ProviderIdServerDefaults,
  type ProviderIdSettingsInput,
} from "./settings";

const KEY = Buffer.alloc(32, 5);
const REDIRECT = "https://portal.hospital.example/login/provider-id/callback";
const admin = { id: "u-admin", username: "admin.a", displayName: "Admin", role: "SECURITY_ADMINISTRATOR" as const };
const operator = { id: "u-op", username: "op.a", displayName: "Op", role: "SECURITY_OPERATOR" as const };
const HEALTH_SECRET = "health-secret-not-real-000";
const PROVIDER_SECRET = "provider-secret-not-real-000";
const GOOD: ProviderIdSettingsInput = {
  enabled: true,
  environment: "prd",
  healthClientId: "health-client",
  healthClientSecret: HEALTH_SECRET,
  providerClientId: "provider-client",
  providerSecretKey: PROVIDER_SECRET,
  portalMfa: true,
};

function setup(override?: { healthUrl?: string; apiUrl?: string }, serverDefaults?: ProviderIdServerDefaults) {
  const store = new InMemoryProviderIdSettingStore();
  const auditStore = new InMemoryAuditStore();
  const settings = createProviderIdSettings({ store, audit: createAuditLog(auditStore), key: KEY, redirectUri: REDIRECT, endpointOverride: override, serverDefaults });
  return { store, auditStore, settings };
}

describe("Provider ID settings (MOPH ID + Provider ID, ADR 0021)", () => {
  it("starts off on the production environment, with the callback URL to register on MOPH ID", async () => {
    const { settings } = setup();
    expect(await settings.view(admin)).toMatchObject({
      enabled: false,
      environment: "prd",
      healthClientId: "",
      providerClientId: "",
      hasHealthClientSecret: false,
      hasProviderSecretKey: false,
      portalMfa: true,
      redirectUri: REDIRECT,
      healthUrl: "https://moph.id.th",
      apiUrl: "https://provider.id.th",
    });
    expect(await settings.active()).toBeNull();
  });

  it("saves, encrypts both secrets and becomes active on the ministry's production hosts", async () => {
    const { settings, store, auditStore } = setup();
    await settings.save(admin, GOOD, "c1");
    const stored = JSON.stringify(await store.get());
    expect(stored).not.toContain(HEALTH_SECRET);
    expect(stored).not.toContain(PROVIDER_SECRET);
    expect(await settings.active()).toEqual({
      healthUrl: "https://moph.id.th",
      apiUrl: "https://provider.id.th",
      healthClientId: "health-client",
      healthClientSecret: HEALTH_SECRET,
      providerClientId: "provider-client",
      providerSecretKey: PROVIDER_SECRET,
      redirectUri: REDIRECT,
      portalMfa: true,
    });
    const view = await settings.view(admin);
    expect(view).toMatchObject({ enabled: true, hasHealthClientSecret: true, hasProviderSecretKey: true });
    expect(JSON.stringify(view)).not.toContain(HEALTH_SECRET);
    const record = auditStore.records.find((r) => r.action === "config.provider_id_updated");
    expect(record?.metadata).toMatchObject({
      enabled: true,
      environment: "prd",
      healthClientId: "health-client",
      providerClientId: "provider-client",
      healthRotated: true,
      providerRotated: true,
    });
    expect(JSON.stringify(auditStore.records)).not.toContain(HEALTH_SECRET);
    expect(JSON.stringify(auditStore.records)).not.toContain(PROVIDER_SECRET);
  });

  it("uses the UAT hosts for the uat environment", async () => {
    const { settings } = setup();
    await settings.save(admin, { ...GOOD, environment: "uat" }, "c1");
    expect(await settings.active()).toMatchObject({ healthUrl: "https://uat-moph.id.th", apiUrl: "https://uat-provider.id.th" });
  });

  it("lets the browser tests point at a fake ministry", async () => {
    const { settings } = setup({ healthUrl: "http://127.0.0.1:3190", apiUrl: "http://127.0.0.1:3190" });
    await settings.save(admin, GOOD, "c1");
    expect(await settings.active()).toMatchObject({ healthUrl: "http://127.0.0.1:3190", apiUrl: "http://127.0.0.1:3190" });
  });

  it("asks for Portal MFA unless a Security Administrator turns it off", async () => {
    const { settings, auditStore } = setup();
    await settings.save(admin, { ...GOOD, portalMfa: false }, "c1");
    expect((await settings.view(admin)).portalMfa).toBe(false);
    expect((await settings.active())?.portalMfa).toBe(false);
    expect(auditStore.records.at(-1)?.metadata).toMatchObject({ portalMfa: false });
  });

  it("keeps each stored secret when its field is left blank", async () => {
    const { settings, auditStore } = setup();
    await settings.save(admin, GOOD, "c1");
    await settings.save(admin, { ...GOOD, healthClientSecret: "", providerSecretKey: "" }, "c2");
    expect(await settings.active()).toMatchObject({ healthClientSecret: HEALTH_SECRET, providerSecretKey: PROVIDER_SECRET });
    expect(auditStore.records.at(-1)?.metadata).toMatchObject({ healthRotated: false, providerRotated: false });
    await settings.save(admin, { ...GOOD, healthClientSecret: "", providerSecretKey: "another-provider-secret-1" }, "c3");
    expect(await settings.active()).toMatchObject({ healthClientSecret: HEALTH_SECRET, providerSecretKey: "another-provider-secret-1" });
  });

  it("is not active when a stored secret cannot be decrypted (key changed)", async () => {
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
    ["an unknown environment", { environment: "dev" }],
    ["a bad MOPH ID Client ID", { healthClientId: "has space" }],
    ["a bad Provider ID Client ID", { providerClientId: "a/b" }],
    ["a secret with a line break", { healthClientSecret: "abc\ndef-ghi-jkl" }],
  ])("refuses %s", async (_label, patch) => {
    const { settings } = setup();
    await expect(settings.save(admin, { ...GOOD, ...patch } as ProviderIdSettingsInput, "c1")).rejects.toBeInstanceOf(ProviderIdSettingsError);
  });

  it.each([
    ["MOPH ID Client ID", { healthClientId: "" }],
    ["MOPH ID secret", { healthClientSecret: "" }],
    ["Provider ID Client ID", { providerClientId: "" }],
    ["Provider ID secret key", { providerSecretKey: "" }],
  ])("refuses to enable without the %s", async (_label, patch) => {
    const { settings } = setup();
    await expect(settings.save(admin, { ...GOOD, ...patch }, "c1")).rejects.toBeInstanceOf(ProviderIdSettingsError);
    await settings.save(admin, { ...GOOD, ...patch, enabled: false }, "c2");
  });

  it("falls back to the server's PROVIDER_ID_* values, like BackOffice, while the page wins", async () => {
    const server = { environment: "uat" as const, healthClientId: "bo-health", healthClientSecret: "bo-health-secret-1", providerClientId: "bo-provider", providerSecretKey: "bo-provider-key-1" };
    const { settings } = setup(undefined, server);
    expect(await settings.view(admin)).toMatchObject({
      environment: "uat",
      healthClientId: "",
      hasHealthClientSecret: false,
      serverDefaults: { environment: "uat", healthClientId: "bo-health", healthClientSecret: true, providerClientId: "bo-provider", providerSecretKey: true },
    });
    // Enabling with every field blank uses the server's client.
    await settings.save(admin, { ...GOOD, environment: "", healthClientId: "", healthClientSecret: "", providerClientId: "", providerSecretKey: "" }, "c1");
    expect(await settings.active()).toMatchObject({
      healthUrl: "https://uat-moph.id.th",
      healthClientId: "bo-health",
      healthClientSecret: "bo-health-secret-1",
      providerClientId: "bo-provider",
      providerSecretKey: "bo-provider-key-1",
    });
    await settings.save(admin, { ...GOOD, healthClientSecret: "", providerSecretKey: "" }, "c2");
    expect(await settings.active()).toMatchObject({
      healthUrl: "https://moph.id.th",
      healthClientId: "health-client",
      healthClientSecret: "bo-health-secret-1",
      providerClientId: "provider-client",
    });
  });

  it("is for Security Administrators only", async () => {
    const { settings } = setup();
    await expect(settings.view(operator)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(settings.save(operator, GOOD, "c1")).rejects.toBeInstanceOf(ForbiddenError);
  });
});
