-- CreateTable: latest Replica Status Report per pair and side (ADR 0016).
CREATE TABLE `DbReplicaReport` (
    `pair` VARCHAR(64) NOT NULL,
    `side` VARCHAR(8) NOT NULL,
    `host` VARCHAR(128) NOT NULL,
    `generatedAt` DATETIME(3) NOT NULL,
    `receivedAt` DATETIME(3) NOT NULL,
    `report` MEDIUMTEXT NOT NULL,

    PRIMARY KEY (`pair`, `side`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
