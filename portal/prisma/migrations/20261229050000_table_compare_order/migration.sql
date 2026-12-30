-- Place of each comparison pair, set by dragging in System Settings. 0 = never arranged: by time added.
ALTER TABLE `TableComparePair` ADD COLUMN `sortOrder` INTEGER NOT NULL DEFAULT 0;
