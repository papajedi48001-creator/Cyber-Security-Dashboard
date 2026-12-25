-- ADR 0021: Provider ID Login straight to MOPH ID and Provider ID, beside the Membership Portal.
ALTER TABLE `ProviderIdSetting`
    ADD COLUMN `mode` VARCHAR(16) NOT NULL DEFAULT 'membership',
    ADD COLUMN `mophEnv` VARCHAR(8) NOT NULL DEFAULT 'prd',
    ADD COLUMN `healthClientId` VARCHAR(128) NOT NULL DEFAULT '',
    ADD COLUMN `healthClientSecretEnc` VARCHAR(1024) NULL,
    ADD COLUMN `providerClientId` VARCHAR(128) NOT NULL DEFAULT '',
    ADD COLUMN `providerSecretKeyEnc` VARCHAR(1024) NULL;
