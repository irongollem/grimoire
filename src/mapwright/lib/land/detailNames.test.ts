import { describe, expect, it } from "vitest";
import { DETAIL_WIDTH, HAMLET_CELL } from "@/mapwright/lib/land/detailParams";
import { hamletName, NAMES, nameAt, STRIDE } from "@/mapwright/lib/land/detailNames";
import { SHEET_H, SHEET_W } from "@/mapwright/lib/land/params";

const none: ReadonlySet<string> = new Set();
/** The cells a window of the widest width spans, at the sheet's aspect, with one to spare each way. */
const ACROSS = Math.ceil(DETAIL_WIDTH / HAMLET_CELL) + 1;
const DOWN = Math.ceil((DETAIL_WIDTH * SHEET_H) / SHEET_W / HAMLET_CELL) + 1;

describe("the hamlets' names", () => {
  it("are all different, every stem with every ending in every form", () => {
    // Bug: two stems or endings that join into the same word ("Hol" + "ton" and "Holt" + "on"), so two cells of the
    // index get one name and the window-wide guarantee below has a hole the index cannot see.
    const all = new Set(Array.from({ length: NAMES }, (_, n) => nameAt(n)));
    expect(all.size).toBe(NAMES);
  });

  it("never repeat inside any window of the widest view, for any seed", () => {
    // Bug: names drawn per hamlet from a fresh set (the same word twice in a window), or an index whose rows wrap onto
    // each other (a stride shorter than a window is wide), so two cells of one window share a name.
    for (const seed of [1, 3, 7, 123456]) {
      for (const [ox, oy] of [[0, 0], [-300, 41], [517, -203], [63, 64]]) {
        const names = new Set<string>();
        for (let cy = oy; cy < oy + DOWN; cy++) for (let cx = ox; cx < ox + ACROSS; cx++) names.add(hamletName(seed, cx, cy, none));
        expect(names.size, `seed ${seed} at ${ox},${oy}`).toBe(ACROSS * DOWN);
      }
    }
  });

  it("do not depend on the window: a cell's name is its own", () => {
    // Bug: a name that is the nth of the window's hamlets, so panning renames every village on the sheet.
    expect(hamletName(7, 12, -5, none)).toBe(hamletName(7, 12, -5, new Set()));
    expect(hamletName(7, 12, -5, none)).not.toBe(hamletName(8, 12, -5, none));
    expect(hamletName(7, 12, -5, none)).not.toBe(hamletName(7, 13, -5, none));
  });

  it("make way for a settlement of the base land that has the name: 'Old' it, which no hamlet has", () => {
    // Bug: a hamlet that shares its name with the town beside it, or a way out of that which gives two hamlets one.
    const plain = hamletName(7, 3, 4, none);
    const old = hamletName(7, 3, 4, new Set([plain]));
    expect(old).toBe(`Old ${plain}`);
    const taken = new Set<string>();
    for (let n = 0; n < NAMES; n++) taken.add(nameAt(n));
    const everything = new Set<string>();
    for (let cy = 0; cy < DOWN; cy++) for (let cx = 0; cx < STRIDE; cx++) everything.add(hamletName(7, cx, cy, taken));
    expect(everything.size).toBe(DOWN * STRIDE);
    for (const name of everything) expect(name.startsWith("Old ")).toBe(true);
  });
});
