import { describe, expect, it } from "vitest";
import { formatBangkok, formatTime } from "./format";

describe("formatTime", () => {
  it("shows the Bangkok time of day for a stat card, and a dash when missing", () => {
    expect(formatTime(new Date("2026-12-09T06:40:00Z"))).toBe("13:40");
    expect(formatTime(null)).toBe("-");
  });
  it("keeps the full date beside it in formatBangkok", () => {
    expect(formatBangkok(new Date("2026-12-09T06:40:00Z"))).toContain("13:40");
  });
});
