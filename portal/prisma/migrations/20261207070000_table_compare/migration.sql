-- CreateTable
CREATE TABLE `TableComparePair` (
    `id` VARCHAR(32) NOT NULL,
    `name` VARCHAR(64) NOT NULL,
    `masterHost` VARCHAR(255) NOT NULL,
    `masterPort` INTEGER NOT NULL,
    `masterUser` VARCHAR(128) NOT NULL,
    `masterSecretEnc` TEXT NOT NULL,
    `replicaHost` VARCHAR(255) NOT NULL,
    `replicaPort` INTEGER NOT NULL,
    `replicaUser` VARCHAR(128) NOT NULL,
    `replicaSecretEnc` TEXT NOT NULL,
    `tables` TEXT NOT NULL,
    `intervalMinutes` INTEGER NOT NULL,
    `enabled` BOOLEAN NOT NULL,
    `lastRunAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    `updatedBy` VARCHAR(64) NOT NULL,

    UNIQUE INDEX `TableComparePair_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TableCompareResult` (
    `pairId` VARCHAR(32) NOT NULL,
    `tableName` VARCHAR(130) NOT NULL,
    `masterRows` BIGINT NULL,
    `masterMaxKey` BIGINT NULL,
    `masterError` VARCHAR(255) NULL,
    `replicaRows` BIGINT NULL,
    `replicaMaxKey` BIGINT NULL,
    `replicaError` VARCHAR(255) NULL,
    `checkedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`pairId`, `tableName`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
