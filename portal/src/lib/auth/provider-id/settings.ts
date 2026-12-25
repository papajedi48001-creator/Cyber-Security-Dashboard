// Provider ID Login settings (ADR 0012), edited by a Security Administrator on the settings page
// like the other hospital systems that sign in through the Membership Portal.
import { hkdfSync, randomBytes, X509Certificate } from "node:crypto";
import type { AuditLog } from "../../audit";
import { requirePermission, type Principal } from "../authorize";
import { decryptSecret, encryptSecret } from "../totp";
import { MOPH_ENDPOINTS, type MophEnvironment } from "./moph-client";

/**
 * membership: through the hospital Membership Portal as an OIDC client (ADR 0012).
 * moph: straight to MOPH ID and Provider ID, like BackOffice (ADR 0021).
 */
export type ProviderIdMode = "membership" | "moph";

export interface ProviderIdSettingRecord {
  enabled: boolean;
  issuer: string;
  clientId: string;
  clientSecretEnc: string | null;
  caCertPem: string | null;
  /** Ask for the Portal TOTP code after the Membership Portal (ADR 0020); on unless turned off. */
  portalMfa: boolean;
  /** Missing on rows saved before ADR 0021: membership. */
  mode?: ProviderIdMode;
  mophEnv?: MophEnvironment;
  healthClientId?: string;
  healthClientSecretEnc?: string | null;
  providerClientId?: string;
  providerSecretKeyEnc?: string | null;
  updatedAt?: Date;
  updatedById: string | null;
}

export interface ProviderIdSettingStore {
  get(): Promise<ProviderIdSettingRecord | null>;
  save(record: ProviderIdSettingRecord): Promise<void>;
}

/** What a sign-in needs; only built when Provider ID Login is enabled and complete. */
export type ActiveProviderId = ActiveMembershipProviderId | ActiveMophProviderId;

export interface ActiveMophProviderId {
  mode: "moph";
  mophEnv: MophEnvironment;
  healthUrl: string;
  apiUrl: string;
  healthClientId: string;
  healthClientSecret: string;
  providerClientId: string;
  providerSecretKey: string;
  redirectUri: string;
  portalMfa: boolean;
}

/**
 * Values the server itself supplies for the moph mode (PROVIDER_ID_* environment, or *_FILE),
 * so a host that already holds BackOffice's ministry client can share it. The settings page wins.
 */
export interface MophServerDefaults {
  mophEnv?: MophEnvironment;
  healthClientId?: string;
  healthClientSecret?: string;
  providerClientId?: string;
  providerSecretKey?: string;
}

export interface ActiveMembershipProviderId {
  mode: "membership";
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  caCertPem: string | null;
  portalMfa: boolean;
}

export interface ProviderIdSettingsView {
  mode: ProviderIdMode;
  mophEnv: MophEnvironment;
  healthClientId: string;
  hasHealthClientSecret: boolean;
  providerClientId: string;
  hasProviderSecretKey: boolean;
  /** Which moph values the server supplies when the page leaves them blank (never the values of secrets). */
  serverDefaults: { mophEnv: MophEnvironment | null; healthClientId: string | null; healthClientSecret: boolean; providerClientId: string | null; providerSecretKey: boolean };
  enabled: boolean;
  issuer: string;
  clientId: string;
  hasClientSecret: boolean;
  caCertPem: string;
  portalMfa: boolean;
  redirectUri: string;
  updatedAt: Date | null;
}

export interface ProviderIdSettingsInput {
  enabled: boolean;
  issuer: string;
  clientId: string;
  /** Blank keeps the stored secret. */
  clientSecret: string;
  caCertPem: string;
  portalMfa: boolean;
  /** Absent: membership (forms and callers from before ADR 0021). */
  mode?: ProviderIdMode;
  mophEnv?: MophEnvironment;
  healthClientId?: string;
  /** Blank keeps the stored value. */
  healthClientSecret?: string;
  providerClientId?: string;
  /** Blank keeps the stored value. */
  providerSecretKey?: string;
}

/** A Thai message for the settings form; never contains the secret. */
export class ProviderIdSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderIdSettingsError";
  }
}

type Actor = Principal & { username: string };

const CLIENT_ID = /^[A-Za-z0-9._-]{1,64}$/;
const MOPH_CLIENT_ID = /^[A-Za-z0-9._-]{1,128}$/;
const MIN_SECRET_LENGTH = 32;
const PEM_BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

export const deriveSettingsKey = (totpKey: Buffer) =>
  Buffer.from(hkdfSync("sha256", totpKey, "", "portal provider-id client secret v1", 32));

function normalizeIssuer(value: string): string {
  const text = value.trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ProviderIdSettingsError("ที่อยู่ portal ต้องเป็น URL แบบ https:// เช่น https://aut-waritch-hosp.moph.go.th");
  }
  if (url.protocol !== "https:" || url.search || url.hash || url.username || url.password)
    throw new ProviderIdSettingsError("ที่อยู่ portal ต้องเป็น https:// ไม่มี query หรือ #");
  return text;
}

function normalizeCa(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const blocks = text.match(PEM_BLOCK);
  if (!blocks) throw new ProviderIdSettingsError("ใบรับรอง CA ต้องเป็น PEM (-----BEGIN CERTIFICATE-----)");
  for (const block of blocks) {
    try {
      new X509Certificate(block);
    } catch {
      throw new ProviderIdSettingsError("อ่านใบรับรอง CA ไม่ได้ ตรวจว่าคัดลอกมาครบทั้งไฟล์");
    }
  }
  return text;
}

export function createProviderIdSettings(deps: {
  store: ProviderIdSettingStore;
  audit: AuditLog;
  /** Key for the client secret at rest (see deriveSettingsKey). */
  key: Buffer;
  redirectUri: string;
  serverDefaults?: MophServerDefaults;
}) {
  const { store, audit, key, redirectUri } = deps;
  const defaults = deps.serverDefaults ?? {};

  function decrypt(value: string | null | undefined): string | null {
    if (!value) return null;
    try {
      return decryptSecret(value, key);
    } catch {
      // TOTP_ENCRYPTION_KEY changed: Provider ID stays off (the button hides) until the secret is set again.
      console.warn("A Provider ID secret cannot be decrypted; Provider ID Login is off until it is set again");
      return null;
    }
  }

  /** The record's moph fields, unchanged where the input leaves a value blank. */
  function mophFields(input: ProviderIdSettingsInput, current: ProviderIdSettingRecord | null) {
    const mophEnv: MophEnvironment = input.mophEnv === "uat" ? "uat" : input.mophEnv === "prd" ? "prd" : (current?.mophEnv ?? "prd");
    const healthClientId = (input.healthClientId ?? current?.healthClientId ?? "").trim();
    const providerClientId = (input.providerClientId ?? current?.providerClientId ?? "").trim();
    for (const [label, value] of [["Client ID ของ MOPH ID", healthClientId], ["Client ID ของ Provider ID", providerClientId]] as const)
      if (value && !MOPH_CLIENT_ID.test(value)) throw new ProviderIdSettingsError(`${label} ใช้ได้เฉพาะ A-Z a-z 0-9 . _ - ยาวไม่เกิน 128 ตัวอักษร`);
    const healthSecret = input.healthClientSecret?.trim() ?? "";
    const providerSecret = input.providerSecretKey?.trim() ?? "";
    if ((healthSecret && healthSecret.length > 512) || (providerSecret && providerSecret.length > 512))
      throw new ProviderIdSettingsError("Secret ยาวเกิน 512 ตัวอักษร");
    return {
      mophEnv,
      healthClientId,
      providerClientId,
      healthClientSecretEnc: healthSecret ? encryptSecret(healthSecret, key) : (current?.healthClientSecretEnc ?? null),
      providerSecretKeyEnc: providerSecret ? encryptSecret(providerSecret, key) : (current?.providerSecretKeyEnc ?? null),
      rotatedHealth: Boolean(healthSecret),
      rotatedProvider: Boolean(providerSecret),
    };
  }

  /** The moph values to sign in with: the page first, then the server defaults. Null while any is missing. */
  function mophActive(r: ProviderIdSettingRecord): ActiveMophProviderId | null {
    const mophEnv = r.mophEnv ?? defaults.mophEnv ?? "prd";
    const healthClientId = r.healthClientId || defaults.healthClientId || "";
    const providerClientId = r.providerClientId || defaults.providerClientId || "";
    const healthClientSecret = (r.healthClientSecretEnc ? decrypt(r.healthClientSecretEnc) : defaults.healthClientSecret) || "";
    const providerSecretKey = (r.providerSecretKeyEnc ? decrypt(r.providerSecretKeyEnc) : defaults.providerSecretKey) || "";
    if (!healthClientId || !providerClientId || !healthClientSecret || !providerSecretKey) return null;
    return { mode: "moph", mophEnv, ...MOPH_ENDPOINTS[mophEnv], healthClientId, healthClientSecret, providerClientId, providerSecretKey, redirectUri, portalMfa: r.portalMfa };
  }

  async function write(actor: Actor, record: ProviderIdSettingRecord, metadata: Record<string, unknown>, correlationId: string) {
    await store.save(record);
    await audit.append({
      actor: { id: actor.id, label: actor.username },
      action: "config.provider_id_updated",
      target: { type: "ProviderIdSetting", id: "default" },
      metadata,
      correlationId,
    });
  }

  return {
    redirectUri,

    async view(actor: Actor): Promise<ProviderIdSettingsView> {
      requirePermission(actor, "config.manage");
      const r = await store.get();
      return {
        mode: r?.mode ?? "membership",
        mophEnv: r?.mophEnv ?? defaults.mophEnv ?? "prd",
        healthClientId: r?.healthClientId ?? "",
        hasHealthClientSecret: Boolean(r?.healthClientSecretEnc),
        providerClientId: r?.providerClientId ?? "",
        hasProviderSecretKey: Boolean(r?.providerSecretKeyEnc),
        serverDefaults: {
          mophEnv: defaults.mophEnv ?? null,
          healthClientId: defaults.healthClientId ?? null,
          healthClientSecret: Boolean(defaults.healthClientSecret),
          providerClientId: defaults.providerClientId ?? null,
          providerSecretKey: Boolean(defaults.providerSecretKey),
        },
        enabled: r?.enabled ?? false,
        issuer: r?.issuer ?? "",
        clientId: r?.clientId ?? "",
        hasClientSecret: Boolean(r?.clientSecretEnc),
        caCertPem: r?.caCertPem ?? "",
        portalMfa: r?.portalMfa ?? true,
        redirectUri,
        updatedAt: r?.updatedAt ?? null,
      };
    },

    /** The settings for a sign-in, or null when Provider ID Login is off or incomplete. */
    async active(): Promise<ActiveProviderId | null> {
      const r = await store.get();
      if (!r?.enabled) return null;
      if (r.mode === "moph") return mophActive(r);
      if (!r.issuer || !r.clientId || !r.clientSecretEnc) return null;
      const clientSecret = decrypt(r.clientSecretEnc);
      if (!clientSecret) return null;
      return { mode: "membership", issuer: r.issuer, clientId: r.clientId, clientSecret, redirectUri, caCertPem: r.caCertPem, portalMfa: r.portalMfa };
    },

    async save(actor: Actor, input: ProviderIdSettingsInput, correlationId: string): Promise<void> {
      requirePermission(actor, "config.manage");
      const current = await store.get();
      const issuer = input.issuer.trim() ? normalizeIssuer(input.issuer) : "";
      const clientId = input.clientId.trim();
      if (clientId && !CLIENT_ID.test(clientId)) throw new ProviderIdSettingsError("Client ID ใช้ได้เฉพาะ A-Z a-z 0-9 . _ - ยาวไม่เกิน 64 ตัวอักษร");
      const secret = input.clientSecret.trim();
      if (secret && secret.length < MIN_SECRET_LENGTH)
        throw new ProviderIdSettingsError(`Client secret ต้องยาวอย่างน้อย ${MIN_SECRET_LENGTH} ตัวอักษร หรือกด "สร้าง secret ใหม่"`);
      const clientSecretEnc = secret ? encryptSecret(secret, key) : (current?.clientSecretEnc ?? null);
      const caCertPem = normalizeCa(input.caCertPem);
      const mode: ProviderIdMode = input.mode ?? current?.mode ?? "membership";
      const moph = mophFields(input, current);
      const record: ProviderIdSettingRecord = {
        enabled: input.enabled,
        mode,
        issuer,
        clientId,
        clientSecretEnc,
        caCertPem,
        portalMfa: input.portalMfa,
        mophEnv: moph.mophEnv,
        healthClientId: moph.healthClientId,
        healthClientSecretEnc: moph.healthClientSecretEnc,
        providerClientId: moph.providerClientId,
        providerSecretKeyEnc: moph.providerSecretKeyEnc,
        updatedById: actor.id,
      };
      if (input.enabled && mode === "membership" && (!issuer || !clientId || !clientSecretEnc))
        throw new ProviderIdSettingsError("ก่อนเปิดใช้ ต้องใส่ที่อยู่ portal, Client ID และ Client secret ให้ครบ");
      if (input.enabled && mode === "moph" && !mophActive(record))
        throw new ProviderIdSettingsError("ก่อนเปิดใช้ ต้องมี Client ID และ secret ของ MOPH ID และ Provider ID ครบทั้ง 4 ค่า (จากหน้านี้หรือจากเซิร์ฟเวอร์)");
      await write(actor, record, {
        enabled: input.enabled,
        mode,
        issuer,
        clientId,
        rotated: Boolean(secret),
        withCa: Boolean(caCertPem),
        portalMfa: input.portalMfa,
        mophEnv: moph.mophEnv,
        healthClientId: moph.healthClientId,
        providerClientId: moph.providerClientId,
        rotatedMophId: moph.rotatedHealth,
        rotatedProviderId: moph.rotatedProvider,
      }, correlationId);
    },

    /** Stores a new random secret and returns it once, to paste into the Membership Portal. */
    async generateSecret(actor: Actor, correlationId: string): Promise<string> {
      requirePermission(actor, "config.manage");
      const current = await store.get();
      const secret = randomBytes(48).toString("base64url");
      await write(
        actor,
        {
          enabled: current?.enabled ?? false,
          issuer: current?.issuer ?? "",
          clientId: current?.clientId ?? "",
          clientSecretEnc: encryptSecret(secret, key),
          caCertPem: current?.caCertPem ?? null,
          portalMfa: current?.portalMfa ?? true,
          mode: current?.mode ?? "membership",
          mophEnv: current?.mophEnv,
          healthClientId: current?.healthClientId,
          healthClientSecretEnc: current?.healthClientSecretEnc ?? null,
          providerClientId: current?.providerClientId,
          providerSecretKeyEnc: current?.providerSecretKeyEnc ?? null,
          updatedById: actor.id,
        },
        { rotated: true },
        correlationId,
      );
      return secret;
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
