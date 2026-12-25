import type { Prisma, PrismaClient } from "@prisma/client";
import { isProviderIdEnvironment, type ProviderIdSettingRecord, type ProviderIdSettingStore } from "../auth/provider-id/settings";

type Db = PrismaClient | Prisma.TransactionClient;
const ID = "default";

export class PrismaProviderIdSettingStore implements ProviderIdSettingStore {
  constructor(private readonly db: Db) {}

  async get(): Promise<ProviderIdSettingRecord | null> {
    const r = await this.db.providerIdSetting.findUnique({ where: { id: ID } });
    return r
      ? {
          enabled: r.enabled,
          environment: r.environment && isProviderIdEnvironment(r.environment) ? r.environment : null,
          healthClientId: r.healthClientId,
          healthClientSecretEnc: r.healthClientSecretEnc,
          providerClientId: r.providerClientId,
          providerSecretKeyEnc: r.providerSecretKeyEnc,
          portalMfa: r.portalMfa,
          updatedAt: r.updatedAt,
          updatedById: r.updatedById,
        }
      : null;
  }

  async save(record: ProviderIdSettingRecord): Promise<void> {
    const data = {
      enabled: record.enabled,
      environment: record.environment,
      healthClientId: record.healthClientId,
      healthClientSecretEnc: record.healthClientSecretEnc,
      providerClientId: record.providerClientId,
      providerSecretKeyEnc: record.providerSecretKeyEnc,
      portalMfa: record.portalMfa,
      updatedById: record.updatedById,
    };
    await this.db.providerIdSetting.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
  }
}
