import { describe, expect, it } from "vitest";
import { autoFillColumns, fittingColumns, rowCount, rowItems, rowOfItem } from "./gridLayout";

describe("autoFillColumns", () => {
  it("fits tracks with a gap between each pair", () => {
    // 3 x 100 + 2 x 10 = 320
    expect(autoFillColumns(320, 100, 10)).toBe(3);
    expect(autoFillColumns(319, 100, 10)).toBe(2);
  });
  it("never reports fewer than one column", () => {
    expect(autoFillColumns(50, 100, 10)).toBe(1);
    expect(autoFillColumns(0, 100, 10)).toBe(1);
  });
  it("reports one column rather than dividing by a zero track width", () => {
    expect(autoFillColumns(320, 0, 0)).toBe(1);
    expect(autoFillColumns(320, 0, 10)).toBe(1);
  });
});

describe("fittingColumns", () => {
  // 16px rem, so a card is at least 128px; 12px gap.
  it("drops columns when the list is too narrow for that many cards", () => {
    // A docked panel left 4 x 99px: only 3 cards of 128px fit in 432px (3 x 128 + 2 x 12 = 408).
    expect(fittingColumns(4, 432, 16, 12)).toBe(3);
  });
  it("never adds columns beyond what the breakpoint asked for", () => {
    expect(fittingColumns(4, 2000, 16, 12)).toBe(4);
  });
  it("keeps the asked-for columns before the list has been measured", () => {
    expect(fittingColumns(4, 0, 16, 12)).toBe(4);
  });
});

describe("row chunking", () => {
  const items = [1, 2, 3, 4, 5, 6, 7];
  it("counts rows, rounding the last partial one up", () => {
    expect(rowCount(7, 3)).toBe(3);
    expect(rowCount(6, 3)).toBe(2);
    expect(rowCount(0, 3)).toBe(0);
  });
  it("slices rows, the last one short", () => {
    expect(rowItems(items, 3, 0)).toEqual([1, 2, 3]);
    expect(rowItems(items, 3, 2)).toEqual([7]);
    expect(rowItems(items, 3, 3)).toEqual([]);
  });
  it("treats a zero column count as one rather than dividing by it", () => {
    expect(rowCount(5, 0)).toBe(5);
    expect(rowItems(items, 0, 2)).toEqual([3]);
    expect(rowOfItem(4, 0)).toBe(4);
  });
  it("finds the row of an item", () => {
    expect(rowOfItem(0, 3)).toBe(0);
    expect(rowOfItem(5, 3)).toBe(1);
    expect(rowOfItem(6, 3)).toBe(2);
  });
});
