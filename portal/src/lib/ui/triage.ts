// Maps each monitored area to one triage level for the overview board.
// Rule from CLAUDE.md: missing or stale data is "unknown", never "ok".

export type TriageLevel = "act" | "check" | "unknown" | "ok";

export interface Triage {
  level: TriageLevel;
  text: string;
}

export const TRIAGE_LABELS: Record<TriageLevel, string> = {
  act: "ต้องดำเนินการ",
  check: "ควรตรวจ",
  unknown: "ไม่ทราบสถานะ",
  ok: "ปกติ",
};

type Severity = "P1" | "P2" | "P3" | "P4";

export function incidentsTriage({ open, attention }: { open: Record<Severity, number>; attention: number }): Triage {
  const total = open.P1 + open.P2 + open.P3 + open.P4;
  if (attention > 0) return { level: "act", text: `ใกล้ครบหรือเกิน SLA ${attention} รายการ` };
  if (open.P1 > 0) return { level: "act", text: `P1 ยังไม่ปิด ${open.P1} รายการ` };
  if (total > 0) return { level: "check", text: `ยังไม่ปิด ${total} รายการ อยู่ในกำหนด SLA` };
  return { level: "ok", text: "ไม่มี incident ที่ยังไม่ปิด" };
}

export function sourcesTriage({
  connectorFresh,
  statuses,
}: {
  connectorFresh: boolean;
  statuses: ("healthy" | "stale" | "unknown")[];
}): Triage {
  if (!connectorFresh) return { level: "unknown", text: "ดึงข้อมูลจาก Wazuh ไม่เป็นปัจจุบัน" };
  if (statuses.length === 0) return { level: "unknown", text: "ยังไม่ได้ลงทะเบียนแหล่ง Log" };
  const stale = statuses.filter((s) => s === "stale").length;
  const unknown = statuses.filter((s) => s === "unknown").length;
  if (stale > 0) return { level: "act", text: `ขาดหาย ${stale} จาก ${statuses.length} แหล่ง` };
  if (unknown > 0) return { level: "unknown", text: `ไม่ทราบสถานะ ${unknown} จาก ${statuses.length} แหล่ง` };
  return { level: "ok", text: `ส่งข้อมูลตามเกณฑ์ครบ ${statuses.length} แหล่ง` };
}

export function backupsTriage({
  healths,
  unverified,
}: {
  healths: ("ok" | "failing" | "stale" | "unencrypted" | "unknown")[];
  unverified: number;
}): Triage {
  if (healths.length === 0) return { level: "unknown", text: "ยังไม่มีงาน backup ที่ติดตาม" };
  const bad = healths.filter((h) => h === "failing" || h === "stale" || h === "unencrypted").length;
  if (bad > 0) return { level: "act", text: `มีปัญหา ${bad} จาก ${healths.length} งาน` };
  const unknown = healths.filter((h) => h === "unknown").length;
  if (unknown > 0) return { level: "unknown", text: `ไม่มีข้อมูล ${unknown} จาก ${healths.length} งาน` };
  if (unverified > 0) return { level: "check", text: `สำรองตามรอบ แต่ยังไม่ยืนยันการกู้คืน ${unverified} งาน` };
  return { level: "ok", text: `สำรองตามรอบและทดสอบกู้คืนแล้ว ${healths.length} งาน` };
}

const SEVERITY: Record<TriageLevel, number> = { act: 0, check: 1, unknown: 2, ok: 3 };

/**
 * The Backup module tile: the worst of the backup sources in use. Tracked jobs count only when
 * there are any; with nothing reporting at all the tile stays unknown, never calm.
 */
export function backupModuleTriage({
  jobsTracked,
  jobs,
  parts,
}: {
  jobsTracked: number;
  jobs: Triage;
  parts: { name: string; triage: Triage }[];
}): Triage {
  const inUse = [...(jobsTracked > 0 ? [{ name: "งาน backup", triage: jobs }] : []), ...parts];
  if (inUse.length === 0) return { level: "unknown", text: "ยังไม่มีข้อมูล backup" };
  const worst = inUse.reduce((a, b) => (SEVERITY[b.triage.level] < SEVERITY[a.triage.level] ? b : a));
  if (worst.triage.level === "ok") return { level: "ok", text: `ปกติ: ${inUse.map((p) => p.name).join(", ")}` };
  return { level: worst.triage.level, text: `${worst.name}: ${worst.triage.text}` };
}

export function portsTriage({
  scanStatus,
  openExposures,
}: {
  scanStatus: "fresh" | "stale" | "missing";
  openExposures: number;
}): Triage {
  if (openExposures > 0) return { level: "act", text: `เปิดโดยไม่ได้รับอนุมัติ ${openExposures} รายการ` };
  if (scanStatus !== "fresh") return { level: "unknown", text: "ไม่มีผลสแกนที่เป็นปัจจุบัน" };
  return { level: "ok", text: "ผลสแกนล่าสุดไม่พบพอร์ตที่ไม่ได้รับอนุมัติ" };
}

export function wafTriage({ status }: { status: "fresh" | "stale" | "error" | "unavailable" }): Triage {
  if (status === "fresh") return { level: "ok", text: "ข้อมูลสุ่มตัวอย่างเป็นปัจจุบัน" };
  if (status === "stale") return { level: "unknown", text: "ข้อมูลไม่เป็นปัจจุบัน" };
  return { level: "unknown", text: status === "error" ? "ดึงข้อมูลไม่สำเร็จ" : "ยังไม่มีข้อมูล" };
}

export function duoTriage({ state }: { state: "current" | "overdue" | "never_checked" }): Triage {
  if (state === "current") return { level: "ok", text: "ตรวจด้วยมือตามรอบ" };
  if (state === "overdue") return { level: "check", text: "เลยกำหนดตรวจด้วยมือ" };
  return { level: "unknown", text: "ยังไม่เคยตรวจ" };
}

export function notificationsTriage({ channels, failures }: { channels: number; failures: number }): Triage {
  if (channels === 0) return { level: "act", text: "ยังไม่ได้ตั้งค่าช่องทางแจ้งเตือน" };
  if (failures > 0) return { level: "act", text: `ส่งไม่สำเร็จ ${failures} รายการ` };
  return { level: "ok", text: `ส่งได้ปกติ ${channels} ช่องทาง` };
}

/** GDCC replica connections (ADR 0009, ADR 0010): stale or unconfigured checks stay unknown, never ok. */
export function replicasTriage(
  replicas: { subject: string; state: "healthy" | "lagging" | "broken" | "unavailable" | "stale" | "not_configured"; detail?: string }[],
): Triage {
  if (replicas.length === 0) return { level: "unknown", text: "ยังไม่ได้ตั้งค่าการตรวจ replica" };
  // One replica: its binlog line says enough. Several: name each beside its line.
  const only = replicas.length === 1 ? replicas[0] : undefined;
  const single = Boolean(only);
  const label = (r: (typeof replicas)[number]) => (r.detail ? (single ? r.detail : `${r.subject} ${r.detail}`) : r.subject);
  const names = (states: string[]) =>
    replicas.filter((r) => states.includes(r.state)).map(label).join(", ");
  // A stopped replica and an unreachable one need different fixes: the first is on the GDCC
  // replica itself, the second is the monitoring path (tunnel) or the VM. Both need action.
  if (only?.state === "broken" && only.detail) return { level: "act", text: `replication หยุดที่ ${only.detail}` };
  const broken = names(["broken"]);
  if (broken) return { level: "act", text: `replication หยุดทำงาน: ${broken}` };
  const unreachable = names(["unavailable"]);
  if (unreachable) return { level: "act", text: `Portal เชื่อมต่อไปตรวจไม่ได้ (ตรวจ tunnel และ VM GDCC): ${unreachable}` };
  const lagging = names(["lagging"]);
  if (lagging) return { level: "check", text: `replica ล่าช้าเกินเกณฑ์: ${lagging}` };
  const unknown = names(["stale", "not_configured"]);
  if (unknown) return { level: "unknown", text: `ไม่มีผลตรวจล่าสุด: ${unknown}` };
  if (only?.detail) return { level: "ok", text: only.detail };
  return { level: "ok", text: `ทำงานปกติ: ${names(["healthy"])}` };
}

/**
 * HOSxP daily backup files on GDCC (ADR 0011), from the store job's status report. A missing or
 * old report (30 minutes) is unknown, never ok. Files are newest first.
 */
export function gdccFilesTriage({
  configured,
  state,
  files,
  days,
  volume,
}: {
  configured: boolean;
  state: "fresh" | "stale" | "unavailable";
  files: { backupDate: string; checksum: "verified" | "missing"; small: boolean }[];
  days: { date: string; state: "present" | "missing" | "pending" }[];
  volume: { usedPercent: number; level: "ok" | "expand" | "pruning" } | null;
}): Triage {
  if (!configured) return { level: "unknown", text: "ยังไม่ได้ตั้งค่ารับสถานะไฟล์จาก GDCC" };
  if (state === "unavailable") return { level: "unknown", text: "ยังไม่มีรายงานสถานะไฟล์จาก GDCC" };
  if (state === "stale") return { level: "unknown", text: "รายงานจาก GDCC เก่ากว่า 30 นาที" };
  const latest = files[0];
  if (!latest) return { level: "act", text: "ไม่พบไฟล์ backup บน GDCC" };
  const missing = days.filter((d) => d.state === "missing").map((d) => d.date);
  if (missing.length) return { level: "act", text: `ขาดไฟล์ ${missing.length} วัน: ${missing.slice(0, 3).join(", ")}` };
  const disk = volume ? ` · ใช้พื้นที่ ${volume.usedPercent}%` : "";
  if (latest.checksum !== "verified") return { level: "check", text: `ไฟล์ล่าสุด ${latest.backupDate} ยังไม่มี checksum${disk}` };
  if (files.some((f) => f.small)) return { level: "check", text: `มีไฟล์ขนาดเล็กผิดปกติ · ล่าสุด ${latest.backupDate}${disk}` };
  if (volume && volume.level !== "ok") return { level: "check", text: `พื้นที่ใกล้เต็ม${disk} · ล่าสุด ${latest.backupDate}` };
  return { level: "ok", text: `ล่าสุด ${latest.backupDate} checksum ผ่าน${disk}` };
}

const ORDER: Record<TriageLevel, number> = { act: 0, check: 1, unknown: 2, ok: 3 };

/**
 * Orders overview tiles worst first. Tiles sharing a group (e.g. the two GDCC tiles) stay side by
 * side, placed by the group's worst level and kept in their given order. Ties keep the given order.
 */
export function sortBoard<T extends { triage: Triage; group?: string }>(tiles: T[]): T[] {
  const rank = (tile: T) =>
    Math.min(...tiles.filter((o) => o === tile || (tile.group && o.group === tile.group)).map((o) => ORDER[o.triage.level]));
  const first = (tile: T) => tiles.findIndex((o) => o === tile || (tile.group && o.group === tile.group));
  return tiles
    .map((tile, index) => ({ tile, index }))
    .sort((a, b) => rank(a.tile) - rank(b.tile) || first(a.tile) - first(b.tile) || a.index - b.index)
    .map(({ tile }) => tile);
}

/**
 * MariaDB Replica module tile: Replica Reporter pairs (ADR 0016) and servers the Portal checks
 * itself (ADR 0018), worst first. Nothing to show, or only stale results, is unknown, never ok.
 */
export function dbReplicaTriage(
  pairs: { pair: string; state: "healthy" | "lagging" | "broken" | "stale" | "waiting" }[],
  servers: { name: string; state: "healthy" | "lagging" | "broken" | "unavailable" | "stale" | "not_configured" }[] = [],
  tables: { table: string; state: "match" | "behind" | "mismatch" | "error" | "stale" }[] = [],
): Triage {
  if (pairs.length === 0 && servers.length === 0) return { level: "unknown", text: "ยังไม่มีรายงานจาก Replica Reporter หรือเครื่องที่เพิ่มในตั้งค่า" };
  const names = (list: string[]) => list.join(", ");
  const broken = [...pairs.filter((p) => p.state === "broken").map((p) => p.pair), ...servers.filter((s) => s.state === "broken").map((s) => s.name)];
  if (broken.length) return { level: "act", text: `replica หยุดทำงาน: ${names(broken)}` };
  const unreachable = servers.filter((s) => s.state === "unavailable").map((s) => s.name);
  if (unreachable.length) return { level: "act", text: `Portal เชื่อมต่อไปตรวจไม่ได้: ${names(unreachable)}` };
  const unknownPairs = pairs.filter((p) => p.state === "stale" || p.state === "waiting").map((p) => p.pair);
  if (unknownPairs.length) return { level: "unknown", text: `ไม่มีรายงานล่าสุด: ${names(unknownPairs)}` };
  const unknownServers = servers.filter((s) => s.state === "stale" || s.state === "not_configured").map((s) => s.name);
  if (unknownServers.length) return { level: "unknown", text: `ไม่มีผลตรวจล่าสุด: ${names(unknownServers)}` };
  const lagging = [...pairs.filter((p) => p.state === "lagging").map((p) => p.pair), ...servers.filter((s) => s.state === "lagging").map((s) => s.name)];
  if (lagging.length) return { level: "check", text: `ล่าช้า: ${names(lagging)}` };
  // Table comparisons (ADR 0019): a replica a few rows behind is normal lag; extra or different rows are not.
  const mismatched = tables.filter((t) => t.state === "mismatch").map((t) => t.table);
  if (mismatched.length) return { level: "check", text: `ตารางไม่ตรงกัน: ${names(mismatched)}` };
  const unread = tables.filter((t) => t.state === "error" || t.state === "stale").map((t) => t.table);
  if (unread.length) return { level: "unknown", text: `เทียบตารางไม่ได้: ${names(unread)}` };
  const counts = [pairs.length ? `${pairs.length} คู่` : "", servers.length ? `${servers.length} เครื่อง` : ""].filter(Boolean).join(" ");
  return { level: "ok", text: `ทำสำเนาปกติ ${counts}` };
}
