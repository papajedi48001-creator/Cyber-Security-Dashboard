// Stat cards at the top of every page (the MariaDB Replica board style, carried to all pages).
// Rule from CLAUDE.md: missing or stale data is "unknown" (hatched, never filled), never ok or zero.

import type { BoardStat, Tone } from "../replica/board";
import type { TriageLevel } from "./triage";

export type { BoardStat, Tone };

const TONE: Record<TriageLevel, Tone> = { act: "bad", check: "warn", unknown: "unknown", ok: "ok" };

export const triageTone = (level: TriageLevel): Tone => TONE[level];

export function unknownStat(note: string): BoardStat {
  return { value: "ไม่ทราบ", note, tone: "unknown", fraction: 0 };
}

/** "3 / 4" style: how many of the counted items are fine. */
export function ratio({ ok, total, note, unknown = false, short = "warn" }: { ok: number; total: number; note: string; unknown?: boolean; short?: "warn" | "bad" }): BoardStat {
  if (unknown) return unknownStat(note);
  if (total === 0) return { value: "-", note, tone: "unknown", fraction: 0 };
  return { value: `${ok} / ${total}`, note, tone: ok === total ? "ok" : short, fraction: ok / total };
}

/** A count of things to look at: zero is fine, anything else takes the given tone. */
export function issues({ count, note, tone, unknown = false }: { count: number; note: string; tone: "warn" | "bad"; unknown?: boolean }): BoardStat {
  if (unknown) return unknownStat(note);
  return count === 0 ? { value: "0", note, tone: "ok", fraction: 1 } : { value: String(count), note, tone, fraction: 0.15 };
}

/** A plain figure that is not itself a health signal (a total, a date), unknown when its data is missing. */
export function figure({ value, note, unknown = false }: { value: string; note: string; unknown?: boolean }): BoardStat {
  return unknown ? unknownStat(note) : { value, note, tone: "ok", fraction: 1 };
}

/** The overview's stat cards: its tiles counted by triage level. */
export function overviewStats(levels: TriageLevel[]): { label: string; stat: BoardStat }[] {
  const count = (level: TriageLevel) => levels.filter((l) => l === level).length;
  const unknown = count("unknown");
  return [
    { label: "ด้านที่ปกติ", stat: ratio({ ok: count("ok"), total: levels.length, note: "จากทุกด้านที่เปิดใช้" }) },
    { label: "ต้องดำเนินการ", stat: issues({ count: count("act"), note: count("act") ? "ดูรายการด้านล่าง" : "ไม่มีเรื่องเร่งด่วน", tone: "bad" }) },
    { label: "ควรตรวจ", stat: issues({ count: count("check"), note: count("check") ? "ยังไม่เร่งด่วน" : "ไม่มีเรื่องต้องตรวจ", tone: "warn" }) },
    {
      label: "ไม่ทราบสถานะ",
      stat: unknown ? { value: String(unknown), note: "ไม่ได้แปลว่าปกติ", tone: "unknown", fraction: 0 } : { value: "0", note: "ทุกด้านมีข้อมูลปัจจุบัน", tone: "ok", fraction: 1 },
    },
  ];
}
