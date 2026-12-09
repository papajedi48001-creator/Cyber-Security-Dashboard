// Sub-tabs of the Backup module page; the HOSxP file browser has its own route.

export const TABS = [
  { id: "overview", label: "ภาพรวม" },
  { id: "history", label: "ประวัติการอัปโหลด" },
  { id: "pruning", label: "การลบตามพื้นที่" },
  { id: "replica", label: "ฐานสำเนา" },
  { id: "record", label: "บันทึกข้อมูล" },
] as const;
/** The HOSxP file browser has its own route; it shows as one more tab of the module. */
export const BACKUP_TABS = [...TABS.map((t) => ({ id: t.id as string, label: t.label as string })), { id: "files", label: "ไฟล์ Backup HOSxP", href: "/backups/files" }];
