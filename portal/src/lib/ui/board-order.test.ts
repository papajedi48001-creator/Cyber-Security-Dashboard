import { describe, expect, it } from "vitest";
import { applySavedOrder, moveTile } from "./board-order";

describe("applySavedOrder", () => {
  it("follows the saved order and adds new tiles after it in their default order", () => {
    expect(applySavedOrder(["a", "b", "c", "d"], ["c", "a"])).toEqual(["c", "a", "b", "d"]);
  });
  it("drops saved names that are no longer on the board", () => {
    expect(applySavedOrder(["a", "b"], ["gone", "b"])).toEqual(["b", "a"]);
  });
  it("uses the default order when nothing usable is saved", () => {
    expect(applySavedOrder(["a", "b"], null)).toEqual(["a", "b"]);
    expect(applySavedOrder(["a", "b"], "not a list")).toEqual(["a", "b"]);
  });
});

describe("moveTile", () => {
  it("moves a tile to another tile's place", () => {
    expect(moveTile(["a", "b", "c", "d"], "d", "b")).toEqual(["a", "d", "b", "c"]);
    expect(moveTile(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
  });
  it("leaves the order alone for unknown names or a drop on itself", () => {
    expect(moveTile(["a", "b"], "a", "a")).toEqual(["a", "b"]);
    expect(moveTile(["a", "b"], "x", "a")).toEqual(["a", "b"]);
  });
});
