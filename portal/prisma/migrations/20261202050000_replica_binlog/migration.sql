-- AlterTable: the replica's binlog position (read up to / applied up to) and when it was read.
ALTER TABLE `ReplicaCheck`
    ADD COLUMN `binlogReadFile` VARCHAR(64) NULL,
    ADD COLUMN `binlogReadPos` BIGINT NULL,
    ADD COLUMN `binlogExecFile` VARCHAR(64) NULL,
    ADD COLUMN `binlogExecPos` BIGINT NULL,
    ADD COLUMN `binlogAt` DATETIME(3) NULL;
