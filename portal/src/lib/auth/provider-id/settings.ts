// Provider ID Login settings (ADR 0012, ADR 0021), edited by a Security Administrator on the settings page.
// The Portal signs in with MOPH ID + Provider ID directly, like BackOffice, so it holds the two ministry clients.
import { hkdfSync } from "node:crypto";
import type { AuditLog } from "../../audit";
import { requirePermission, type Principal } from "../authorize";
import { decryptSecret, encryptSecret } from "../totp";
import type { ProviderIdConnection } from "./client";

export type ProviderIdEnvironment = "prd" | "uat";

/** MOPH ID and Provider ID base URLs per environment, as in BackOffice and the radius-server portal. */
export const PROVIDER_ID_ENVIRONMENTS: Record<ProviderIdEnvironment, { healthUrl: string; apiUrl: string }> = {
  prd: { healthUrl: "https://moph.id.th", apiUrl: "https://provider.id.th" },
  uat: { healthUrl: "https://uat-moph.id.th", apiUrl: "https://uat-provider.id.th" },
};

/** PROVIDER_ID_* from the server environment (server-defaults.ts), used where the page leaves a field blank. */
export interface ProviderIdServerDefaults {
  environment?: ProviderIdEnvironment;
  healthClientId?: string;
  healthClientSecret?: string;
  providerClientId?: string;
  providerSecretKey?: string;
}

export interface ProviderIdSettingRecord {
  enabled: boolean;
  /** Null: the server's PROVIDER_ID_ENV, else prd. */
  environment: ProviderIdEnvironment | null;
  healthClientId: string;
  healthClientSecretEnc: string | null;
  providerClientId: string;
  providerSecretKeyEnc: string | null;
  /** Ask for the Portal TOTP code after Provider ID (ADR 0020); on unless turned off. */
  portalMfa: boolean;
  updatedAt?: Date;
  updatedById: string | null;
}

export interface ProviderIdSettingStore {
  get(): Promise<ProviderIdSettingRecord | null>;
  save(record: ProviderIdSettingRecord): Promise<void>;
}

/** What the client needs; only built when Provider ID Login is enabled and complete. */
export interface ActiveProviderId extends ProviderIdConnection {
  portalMfa: boolean;
}

export interface ProviderIdSettingsView {
  enabled: boolean;
  /** The environment in use; storedEnvironment is null when it comes from the server. */
  environment: ProviderIdEnvironment;
  storedEnvironment: ProviderIdEnvironment | null;
  healthClientId: string;
  providerClientId: string;
  hasHealthClientSecret: boolean;
  hasProviderSecretKey: boolean;
  portalMfa: boolean;
  redirectUri: string;
  healthUrl: string;
  apiUrl: string;
  /** What the server supplies; secrets only as set or not. */
  serverDefaults: {
    environment: ProviderIdEnvironment | null;
    healthClientId: string | null;
    healthClientSecret: boolean;
    providerClientId: string | null;
    providerSecretKey: boolean;
  };
  updatedAt: Date | null;
}

export interface ProviderIdSettingsInput {
  enabled: boolean;
  environment: string;
  healthClientId: string;
  /** Blank keeps the stored secret. */
  healthClientSecret: string;
  providerClientId: string;
  /** Blank keeps the stored secret key. */
  providerSecretKey: string;
  portalMfa: boolean;
}

/** A Thai message for the settings form; never contains a secret. */
export class ProviderIdSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderIdSettingsError";
  }
}

type Actor = Principal & { username: string };

const CLIENT_ID = /^[A-Za-z0-9._~:-]{1,64}$/;
const SECRET = /^[\x21-\x7e]{8,256}$/;

export const deriveSettingsKey = (totpKey: Buffer) =>
  Buffer.from(hkdfSync("sha256", totpKey, "", "portal provider-id client secret v1", 32));

export const isProviderIdEnvironment = (value: string): value is ProviderIdEnvironment => value === "prd" || value === "uat";

export function createProviderIdSettings(deps: {
  store: ProviderIdSettingStore;
  audit: AuditLog;
  /** Key for the secrets at rest (see deriveSettingsKey). */
  key: Buffer;
  redirectUri: string;
  /** PROVIDER_ID_HEALTH_URL / PROVIDER_ID_API_URL, for the browser tests' fake ministry only (validated in config). */
  endpointOverride?: { healthUrl?: string; apiUrl?: string };
  serverDefaults?: ProviderIdServerDefaults;
}) {
  const { store, audit, key, redirectUri, endpointOverride } = deps;
  const defaults = deps.serverDefaults ?? {};
  const environmentOf = (r: ProviderIdSettingRecord | null): ProviderIdEnvironment => r?.environment ?? defaults.environment ?? "prd";

  const endpoints = (environment: ProviderIdEnvironment) => ({
    healthUrl: endpointOverride?.healthUrl ?? PROVIDER_ID_ENVIRONMENTS[environment].healthUrl,
    apiUrl: endpointOverride?.apiUrl ?? PROVIDER_ID_ENVIRONMENTS[environment].apiUrl,
  });

  function clientId(value: string, label: string): string {
    const text = value.trim();
    if (text && !CLIENT_ID.test(text)) throw new ProviderIdSettingsError(`${label} ใช้ได้เฉพาะ A-Z a-z 0-9 . _ ~ : - ยาวไม่เกิน 64 ตัวอักษร`);
    return text;
  }

  function secret(value: string, label: string): string {
    const text = value.trim();
    if (text && !SECRET.test(text)) throw new ProviderIdSettingsError(`${label} ต้องยาว 8-256 ตัวอักษร ไม่มีช่องว่างหรือขึ้นบรรทัดใหม่`);
    return text;
  }

  return {
    redirectUri,
    endpoints,

    async view(actor: Actor): Promise<ProviderIdSettingsView> {
      requirePermission(actor, "config.manage");
      const r = await store.get();
      const environment = environmentOf(r);
      return {
        enabled: r?.enabled ?? false,
        environment,
        storedEnvironment: r?.environment ?? null,
        healthClientId: r?.healthClientId ?? "",
        providerClientId: r?.providerClientId ?? "",
        hasHealthClientSecret: Boolean(r?.healthClientSecretEnc),
        hasProviderSecretKey: Boolean(r?.providerSecretKeyEnc),
        portalMfa: r?.portalMfa ?? true,
        redirectUri,
        ...endpoints(environment),
        serverDefaults: {
          environment: defaults.environment ?? null,
          healthClientId: defaults.healthClientId ?? null,
          healthClientSecret: Boolean(defaults.healthClientSecret),
          providerClientId: defaults.providerClientId ?? null,
          providerSecretKey: Boolean(defaults.providerSecretKey),
        },
        updatedAt: r?.updatedAt ?? null,
      };
    },

    /** The settings for a sign-in, or null when Provider ID Login is off or incomplete. */
    async active(): Promise<ActiveProviderId | null> {
      const r = await store.get();
      if (!r?.enabled) return null;
      const healthClientId = r.healthClientId || defaults.healthClientId || "";
      const providerClientId = r.providerClientId || defaults.providerClientId || "";
      let healthClientSecret: string;
      let providerSecretKey: string;
      try {
        healthClientSecret = (r.healthClientSecretEnc ? decryptSecret(r.healthClientSecretEnc, key) : defaults.healthClientSecret) ?? "";
        providerSecretKey = (r.providerSecretKeyEnc ? decryptSecret(r.providerSecretKeyEnc, key) : defaults.providerSecretKey) ?? "";
      } catch {
        // TOTP_ENCRYPTION_KEY changed: Provider ID stays off (the button hides) until the secrets are set again.
        console.warn("Provider ID secrets cannot be decrypted; Provider ID Login is off until they are set again");
        return null;
      }
      if (!healthClientId || !providerClientId || !healthClientSecret || !providerSecretKey) return null;
      return {
        ...endpoints(environmentOf(r)),
        healthClientId,
        healthClientSecret,
        providerClientId,
        providerSecretKey,
        redirectUri,
        portalMfa: r.portalMfa,
      };
    },

    async save(actor: Actor, input: ProviderIdSettingsInput, correlationId: string): Promise<void> {
      requirePermission(actor, "config.manage");
      const current = await store.get();
      const environmentText = input.environment.trim();
      if (environmentText && !isProviderIdEnvironment(environmentText)) throw new ProviderIdSettingsError("สภาพแวดล้อมต้องเป็น prd หรือ uat");
      const environment = environmentText ? (environmentText as ProviderIdEnvironment) : null;
      const healthClientId = clientId(input.healthClientId, "Client ID ของ MOPH ID");
      const providerClientId = clientId(input.providerClientId, "Client ID ของ Provider ID");
      const healthSecret = secret(input.healthClientSecret, "Client secret ของ MOPH ID");
      const providerSecret = secret(input.providerSecretKey, "Secret key ของ Provider ID");
      const healthClientSecretEnc = healthSecret ? encryptSecret(healthSecret, key) : (current?.healthClientSecretEnc ?? null);
      const providerSecretKeyEnc = providerSecret ? encryptSecret(providerSecret, key) : (current?.providerSecretKeyEnc ?? null);
      const complete =
        (healthClientId || defaults.healthClientId) &&
        (healthClientSecretEnc || defaults.healthClientSecret) &&
        (providerClientId || defaults.providerClientId) &&
        (providerSecretKeyEnc || defaults.providerSecretKey);
      if (input.enabled && !complete)
        throw new ProviderIdSettingsError("ก่อนเปิดใช้ ต้องใส่ Client ID และ secret ของ MOPH ID และของ Provider ID ให้ครบ (หรือตั้ง PROVIDER_ID_* บนเซิร์ฟเวอร์)");
      await store.save({
        enabled: input.enabled,
        environment,
        healthClientId,
        healthClientSecretEnc,
        providerClientId,
        providerSecretKeyEnc,
        portalMfa: input.portalMfa,
        updatedById: actor.id,
      });
      await audit.append({
        actor: { id: actor.id, label: actor.username },
        action: "config.provider_id_updated",
        target: { type: "ProviderIdSetting", id: "default" },
        metadata: {
          enabled: input.enabled,
          environment: environment ?? "server",
          healthClientId,
          providerClientId,
          healthRotated: Boolean(healthSecret),
          providerRotated: Boolean(providerSecret),
          portalMfa: input.portalMfa,
        },
        correlationId,
      });
    },
  };
}

export type ProviderIdSettings = ReturnType<typeof createProviderIdSettings>;

export class InMemoryProviderIdSettingStore implements ProviderIdSettingStore {
  private record: ProviderIdSettingRecord | null = null;
  async get() {
    return this.record;
  }
  async save(record: ProviderIdSettingRecord) {
    this.record = { ...record, updatedAt: new Date() };
  }
}
