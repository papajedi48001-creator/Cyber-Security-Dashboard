// Provider ID Login settings (ADR 0012), edited by a Security Administrator on the settings page
// like the other hospital systems that sign in through the Membership Portal.
import { hkdfSync, randomBytes, X509Certificate } from "node:crypto";
import type { AuditLog } from "../../audit";
import { requirePermission, type Principal } from "../authorize";
import { decryptSecret, encryptSecret } from "../totp";

export interface ProviderIdSettingRecord {
  enabled: boolean;
  issuer: string;
  clientId: string;
  clientSecretEnc: string | null;
  caCertPem: string | null;
  /** Ask for the Portal TOTP code after the Membership Portal (ADR 0020); on unless turned off. */
  portalMfa: boolean;
  updatedAt?: Date;
  updatedById: string | null;
}

export interface ProviderIdSettingStore {
  get(): Promise<ProviderIdSettingRecord | null>;
  save(record: ProviderIdSettingRecord): Promise<void>;
}

/** What the OIDC client needs; only built when Provider ID Login is enabled and complete. */
export interface ActiveProviderId {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  caCertPem: string | null;
  portalMfa: boolean;
}

export interface ProviderIdSettingsView {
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
}) {
  const { store, audit, key, redirectUri } = deps;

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
      if (!r?.enabled || !r.issuer || !r.clientId || !r.clientSecretEnc) return null;
      let clientSecret: string;
      try {
        clientSecret = decryptSecret(r.clientSecretEnc, key);
      } catch {
        // TOTP_ENCRYPTION_KEY changed: Provider ID stays off (the button hides) until a new secret is set.
        console.warn("Provider ID client secret cannot be decrypted; Provider ID Login is off until it is set again");
        return null;
      }
      return { issuer: r.issuer, clientId: r.clientId, clientSecret, redirectUri, caCertPem: r.caCertPem, portalMfa: r.portalMfa };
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
      if (input.enabled && (!issuer || !clientId || !clientSecretEnc))
        throw new ProviderIdSettingsError("ก่อนเปิดใช้ ต้องใส่ที่อยู่ portal, Client ID และ Client secret ให้ครบ");
      await write(
        actor,
        { enabled: input.enabled, issuer, clientId, clientSecretEnc, caCertPem, portalMfa: input.portalMfa, updatedById: actor.id },
        { enabled: input.enabled, issuer, clientId, rotated: Boolean(secret), withCa: Boolean(caCertPem), portalMfa: input.portalMfa },
        correlationId,
      );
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
