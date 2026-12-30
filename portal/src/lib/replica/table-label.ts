export type TableKind = "patient" | "visit" | "stethoscope" | "bed" | "chart" | "medicine" | "table";
export type TableGroup = "registry" | "opd" | "ipd" | "charge" | "other";
export type TableLabel = { kind: TableKind; group: TableGroup; text: string | null };

/** What the well-known HOSxP tables hold, so a reader need not know their names. */
const KNOWN = new Map<string, TableLabel>([
  ["patient", { kind: "patient", group: "registry", text: "ทะเบียนผู้ป่วย" }],
  ["ovst", { kind: "visit", group: "opd", text: "การมารับบริการ (OPD)" }],
  ["ovstdiag", { kind: "stethoscope", group: "opd", text: "การวินิจฉัย OPD" }],
  ["ipt", { kind: "bed", group: "ipd", text: "ผู้ป่วยใน (IPD)" }],
  ["iptdiag", { kind: "chart", group: "ipd", text: "การวินิจฉัย IPD" }],
  ["opitemrece", { kind: "medicine", group: "charge", text: "รายการยาและค่าบริการ" }],
]);

/** `name` is "database.table"; a table that is not known gets no description. */
export function tableLabel(name: string): TableLabel {
  const table = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return KNOWN.get(table) ?? { kind: "table", group: "other", text: null };
}
