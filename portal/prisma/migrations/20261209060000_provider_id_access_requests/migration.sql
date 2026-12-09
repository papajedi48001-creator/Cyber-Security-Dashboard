-- Provider ID: optional Portal MFA and access requests from a first sign-in (ADR 0020).
-- AlterTable
ALTER TABLE `ProviderIdSetting` ADD COLUMN `portalMfa` BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE `AccessRequest` (
    `id` VARCHAR(191) NOT NULL,
    `issuer` VARCHAR(255) NOT NULL,
    `subject` VARCHAR(64) NOT NULL,
    `displayName` VARCHAR(120) NOT NULL,
    `suggestedUsername` VARCHAR(64) NULL,
    `requestedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `AccessRequest_issuer_subject_key`(`issuer`, `subject`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
