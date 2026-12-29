import { describe, expect, it } from "vitest";
import { tableLabel } from "./table-label";

describe("tableLabel", () => {
  it("names the HOSxP tables the hospital compares, whatever the database is called", () => {
    expect(tableLabel("hos.patient")).toEqual({ kind: "patient", group: "registry", text: "ทะเบียนผู้ป่วย" });
    expect(tableLabel("hosxp.ipt").kind).toBe("bed");
    expect(tableLabel("hos.ovstdiag").group).toBe(tableLabel("hos.ovst").group);
    expect(tableLabel("HOS.OPITEMRECE").kind).toBe("medicine");
  });

  it("gives any other table the plain mark and no invented description", () => {
    expect(tableLabel("hos.patient_old")).toEqual({ kind: "table", group: "other", text: null });
    expect(tableLabel("hos.constructor").kind).toBe("table");
  });
});
