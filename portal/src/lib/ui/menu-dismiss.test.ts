import { describe, expect, it } from "vitest";
import { closeMenusOutside, closeOtherMenus } from "./menu-dismiss";

const menu = (open: boolean, inside: unknown[] = []) => ({ open, contains: (n: unknown) => inside.includes(n) });

describe("menu dismissal", () => {
  it("closes open menus when the click lands outside them, and keeps the one clicked inside", () => {
    const item = {};
    const a = menu(true, [item]);
    const b = menu(true);
    closeMenusOutside([a, b], item);
    expect([a.open, b.open]).toEqual([true, false]);
    closeMenusOutside([a, b], {});
    expect(a.open).toBe(false);
  });

  it("keeps only the menu just opened", () => {
    const a = menu(true);
    const b = menu(true);
    const c = menu(false);
    closeOtherMenus([a, b, c], b);
    expect([a.open, b.open, c.open]).toEqual([false, true, false]);
  });
});
