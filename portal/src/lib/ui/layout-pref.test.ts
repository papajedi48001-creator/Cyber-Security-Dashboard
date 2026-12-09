import { describe, expect, it } from "vitest";
import { LAYOUT_COOKIE, layoutCookie, parseLayout } from "./layout-pref";

describe("parseLayout", () => {
  it("reads the two known layouts", () => {
    expect(parseLayout("rail")).toBe("rail");
    expect(parseLayout("split")).toBe("split");
  });
  it("falls back to the rail layout for missing or unknown values", () => {
    expect(parseLayout(undefined)).toBe("rail");
    expect(parseLayout("")).toBe("rail");
    expect(parseLayout("dark<script>")).toBe("rail");
  });
});

describe("layoutCookie", () => {
  it("writes a site-wide, year-long, lax cookie", () => {
    const c = layoutCookie("split");
    expect(c.startsWith(`${LAYOUT_COOKIE}=split;`)).toBe(true);
    expect(c).toContain("Path=/");
    expect(c).toContain("Max-Age=31536000");
    expect(c).toContain("SameSite=Lax");
  });
});
