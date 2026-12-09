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
    const base = { issuer: "https://members.hospital.example", clientId: "security-portal", caCertPem: null, portalMfa: true, updatedById: null };
    await store.save({ ...base, enabled: false, clientSecretEnc: "enc-1" });
    await store.save({ ...base, enabled: true, clientSecretEnc: "enc-2", caCertPem: "-----BEGIN CERTIFICATE-----\n…", portalMfa: false });
    expect(await prisma.providerIdSetting.count()).toBe(1);
    expect(await store.get()).toMatchObject({ enabled: true, clientSecretEnc: "enc-2", caCertPem: expect.stringContaining("BEGIN"), portalMfa: false });
  });
});
