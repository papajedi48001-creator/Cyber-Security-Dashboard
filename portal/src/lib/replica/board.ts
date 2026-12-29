// Summary numbers and the table matrix for the MariaDB Replica page header.
// Missing or old results count as "unknown" or "to look at", never as healthy or zero.

import type { TableState } from "./table-compare";
import { MAX_HEALTHY_LAG_SECONDS, type ReplicaViewState } from "./status";

export type Tone = "ok" | "warn" | "bad" | "unknown";

export interface BoardStat {
  value: string;
  note: string;
  tone: Tone;
  /** 0..1, how full the ring is drawn. */
  fraction: number;
}

interface ServerLike {
  name: string;
  view: { state: ReplicaViewState; check: { lagSeconds: number | null } | null };
}

interface TableLike {
  table: string;
  state: TableState;
  difference: number | null;
}

interface ComparisonLike {
  pair: { id: string; name: string };
  tables: TableLike[];
}

const SERVER_ISSUE: Partial<Record<ReplicaViewState, string>> = {
  lagging: "ล่าช้า",
  broken: "หยุดทำงาน",
  unavailable: "ตรวจไม่ได้",
  stale: "ไม่มีผลตรวจ",
};

const TABLE_ISSUE: Partial<Record<TableState, string>> = {
  behind: "replica ตามหลัง",
  mismatch: "ไม่ตรงกัน",
  error: "อ่านไม่ได้",
  stale: "ไม่มีผลล่าสุด",
};

const n = (value: number) => value.toLocaleString("en-US");

export function boardSummary(servers: ServerLike[], comparisons: ComparisonLike[]) {
  const watched = servers.filter((s) => s.view.state !== "not_configured");
  const healthy = watched.filter((s) => s.view.state === "healthy").length;
  const hardDown = watched.some((s) => s.view.state === "broken" || s.view.state === "unavailable");
  const replicas: BoardStat =
    watched.length === 0
      ? { value: "-", note: "ยังไม่มีเครื่องที่ตรวจ", tone: "unknown", fraction: 0 }
      : {
          value: `${healthy} / ${watched.length}`,
          note: healthy === watched.length ? "ทุกเครื่องทำงานปกติ" : `${watched.length - healthy} เครื่องต้องดู`,
          tone: healthy === watched.length ? "ok" : hardDown ? "bad" : "warn",
          fraction: healthy / watched.length,
        };

  const fresh = watched.filter((s) => (s.view.state === "healthy" || s.view.state === "lagging") && s.view.check?.lagSeconds != null);
  const missing = watched.length - fresh.length;
  const worst = fresh.length ? Math.max(...fresh.map((s) => s.view.check!.lagSeconds!)) : null;
  const lag: BoardStat =
    worst === null
      ? { value: "ไม่ทราบ", note: "ไม่มีผลตรวจล่าสุด", tone: "unknown", fraction: 0 }
      : {
          value: `${n(worst)} วิ`,
          note: missing > 0 ? `ไม่รวม ${missing} เครื่องที่ไม่มีผลตรวจ` : `เกณฑ์ ${MAX_HEALTHY_LAG_SECONDS} วินาที`,
          tone: worst > MAX_HEALTHY_LAG_SECONDS ? "warn" : missing > 0 ? "warn" : "ok",
          fraction: Math.max(0.04, 1 - Math.min(worst, MAX_HEALTHY_LAG_SECONDS) / MAX_HEALTHY_LAG_SECONDS),
        };

  const all = comparisons.flatMap((c) => c.tables.map((t) => ({ ...t, pair: c.pair.name })));
  const matching = all.filter((t) => t.state === "match").length;
  const tables: BoardStat =
    all.length === 0
      ? { value: "-", note: "ยังไม่ได้ตั้งค่าการเทียบ", tone: "unknown", fraction: 0 }
      : {
          value: `${matching} / ${all.length}`,
          note: `จาก ${comparisons.length} คู่เทียบ`,
          tone: matching === all.length ? "ok" : all.some((t) => t.state === "mismatch" || t.state === "error") ? "bad" : "warn",
          fraction: matching / all.length,
        };

  const issues = [
    ...watched.filter((s) => SERVER_ISSUE[s.view.state]).map((s) => ({ text: `${s.name} ${SERVER_ISSUE[s.view.state]}`, bad: s.view.state === "broken" || s.view.state === "unavailable" })),
    ...all
      .filter((t) => TABLE_ISSUE[t.state])
      .map((t) => ({
        text: `${t.pair}: ${t.table} ${TABLE_ISSUE[t.state]}${t.state === "behind" && t.difference ? ` ${n(t.difference)} แถว` : ""}`,
        bad: t.state === "mismatch" || t.state === "error",
      })),
  ];
  const attention: BoardStat =
    issues.length === 0
      ? { value: "0", note: watched.length + all.length === 0 ? "ยังไม่มีข้อมูลให้ตรวจ" : "ไม่มีเรื่องต้องดู", tone: watched.length + all.length === 0 ? "unknown" : "ok", fraction: 1 }
      : {
          value: n(issues.length),
          note: issues.length === 1 ? issues[0]!.text : `${issues[0]!.text} และอีก ${issues.length - 1} เรื่อง`,
          tone: issues.some((i) => i.bad) ? "bad" : "warn",
          fraction: 0.15,
        };

  return { replicas, lag, tables, attention };
}

/** One row per table (first-seen order), one cell per pair; null where that pair does not compare the table. */
export function compareMatrix<T extends TableLike>(comparisons: { pair: { id: string; name: string }; tables: T[] }[]) {
  const names: string[] = [];
  for (const c of comparisons) for (const t of c.tables) if (!names.includes(t.table)) names.push(t.table);
  return names.map((table) => ({ table, cells: comparisons.map((c) => c.tables.find((t) => t.table === table) ?? null) }));
}

/** One tone for a whole pair, for the light on its picture. A stale result makes the pair unknown, never ok. */
export function pairTone(tables: TableLike[]): Tone {
  if (tables.some((t) => t.state === "mismatch" || t.state === "error")) return "bad";
  if (tables.length === 0 || tables.some((t) => t.state === "stale")) return "unknown";
  return tables.some((t) => t.state === "behind") ? "warn" : "ok";
}

const PRIVATE_IPV4 = /^(?:10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

/**
 * Which picture stands for the replica. The GDCC replica is reached through a tunnel on the Portal
 * host, so its address alone does not say "cloud"; the pair's name counts too ("DGCC" is a common typo).
 */
export function replicaKind(name: string, host: string): "server" | "cloud" {
  if (/gdcc|dgcc|cloud|คลาวด์/i.test(name) || host === "host.docker.internal") return "cloud";
  return /^\d+(?:\.\d+){3}$/.test(host) && !PRIVATE_IPV4.test(host) ? "cloud" : "server";
}
