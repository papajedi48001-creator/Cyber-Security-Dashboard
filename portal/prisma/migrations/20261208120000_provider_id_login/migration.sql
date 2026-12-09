-- Provider ID Login through the Membership Portal (ADR 0012).
-- CreateTable
CREATE TABLE `ExternalIdentity` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `issuer` VARCHAR(255) NOT NULL,
    `subject` VARCHAR(64) NOT NULL,
    `linkedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `linkedById` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `ExternalIdentity_userId_key`(`userId`),
    UNIQUE INDEX `ExternalIdentity_issuer_subject_key`(`issuer`, `subject`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ProviderIdSetting` (
    `id` VARCHAR(16) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `issuer` VARCHAR(255) NOT NULL,
    `clientId` VARCHAR(64) NOT NULL,
    `clientSecretEnc` VARCHAR(512) NULL,
    `caCertPem` TEXT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    `updatedById` VARCHAR(191) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ExternalIdentity` ADD CONSTRAINT `ExternalIdentity_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

