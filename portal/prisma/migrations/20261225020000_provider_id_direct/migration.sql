-- Provider ID Login straight against MOPH ID + Provider ID, like BackOffice (ADR 0021).
-- The Membership Portal values (issuer, client, secret, CA) no longer apply, so they are dropped
-- and Provider ID Login is switched off until a Security Administrator enters the ministry clients
-- (or turns it on with the server's PROVIDER_ID_* values, as BackOffice reads them).
UPDATE `ProviderIdSetting` SET `enabled` = false;

-- AlterTable
ALTER TABLE `ProviderIdSetting` DROP COLUMN `issuer`,
    DROP COLUMN `clientId`,
    DROP COLUMN `clientSecretEnc`,
    DROP COLUMN `caCertPem`,
    ADD COLUMN `environment` VARCHAR(8) NULL,
    ADD COLUMN `healthClientId` VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN `healthClientSecretEnc` VARCHAR(1024) NULL,
    ADD COLUMN `providerClientId` VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN `providerSecretKeyEnc` VARCHAR(1024) NULL;
