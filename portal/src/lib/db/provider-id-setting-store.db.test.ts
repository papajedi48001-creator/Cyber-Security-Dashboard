import { afterAll, describe, expect, it } from "vitest";
import { testDatabaseUrl, testPrisma } from "./test-db";
import { PrismaProviderIdSettingStore } from "./provider-id-setting-store";

describe.skipIf(!testDatabaseUrl)("Provider ID setting store (MariaDB)", () => {
  const prisma = testPrisma();
  afterAll(async () => {
    await prisma.providerIdSetting.deleteMany();
    await prisma.$disconnect();
  });

  it("keeps a single row and updates it in place", async () => {
    await prisma.providerIdSetting.deleteMany();
    const store = new PrismaProviderIdSettingStore(prisma);
    expect(await store.get()).toBeNull();
    const base = { environment: "prd" as const, healthClientId: "health-client", providerClientId: "provider-client", portalMfa: true, updatedById: null };
    await store.save({ ...base, enabled: false, healthClientSecretEnc: "enc-h1", providerSecretKeyEnc: null });
    await store.save({ ...base, environment: "uat", enabled: true, healthClientSecretEnc: "enc-h2", providerSecretKeyEnc: "enc-p2", portalMfa: false });
    expect(await prisma.providerIdSetting.count()).toBe(1);
    expect(await store.get()).toMatchObject({
      enabled: true,
      environment: "uat",
      healthClientSecretEnc: "enc-h2",
      providerSecretKeyEnc: "enc-p2",
      portalMfa: false,
    });
  });
});
