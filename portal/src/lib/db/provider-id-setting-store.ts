import type { Prisma, PrismaClient } from "@prisma/client";
import type { ProviderIdSettingRecord, ProviderIdSettingStore } from "../auth/provider-id/settings";

type Db = PrismaClient | Prisma.TransactionClient;
const ID = "default";

export class PrismaProviderIdSettingStore implements ProviderIdSettingStore {
  constructor(private readonly db: Db) {}

  async get(): Promise<ProviderIdSettingRecord | null> {
    const r = await this.db.providerIdSetting.findUnique({ where: { id: ID } });
    return r
      ? {
          enabled: r.enabled,
          issuer: r.issuer,
          clientId: r.clientId,
          clientSecretEnc: r.clientSecretEnc,
          caCertPem: r.caCertPem,
          portalMfa: r.portalMfa,
          mode: r.mode === "moph" ? "moph" : "membership",
          mophEnv: r.mophEnv === "uat" ? "uat" : "prd",
          healthClientId: r.healthClientId,
          healthClientSecretEnc: r.healthClientSecretEnc,
          providerClientId: r.providerClientId,
          providerSecretKeyEnc: r.providerSecretKeyEnc,
          updatedAt: r.updatedAt,
          updatedById: r.updatedById,
        }
      : null;
  }

  async save(record: ProviderIdSettingRecord): Promise<void> {
    const data = {
      enabled: record.enabled,
      issuer: record.issuer,
      clientId: record.clientId,
      clientSecretEnc: record.clientSecretEnc,
      caCertPem: record.caCertPem,
      portalMfa: record.portalMfa,
      mode: record.mode ?? "membership",
      mophEnv: record.mophEnv ?? "prd",
      healthClientId: record.healthClientId ?? "",
      healthClientSecretEnc: record.healthClientSecretEnc ?? null,
      providerClientId: record.providerClientId ?? "",
      providerSecretKeyEnc: record.providerSecretKeyEnc ?? null,
      updatedById: record.updatedById,
    };
    await this.db.providerIdSetting.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
  }
}
