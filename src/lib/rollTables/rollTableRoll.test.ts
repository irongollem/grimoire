import { describe, expect, it, vi } from "vitest";
import { rollOnTable } from "./rollTableRoll";
import { rollTable } from "./engine";
import type { LibraryRollTable } from "@/types/rollTable.types";

const sound = vi.hoisted(() => vi.fn());
vi.mock("@/lib/dice/diceAudio", () => ({ playDiceRollSound: sound }));

const table = (id: string, label: string) =>
  ({ id, name: id, dice: "1d4", entries: [{ min: 1, max: 4, label, notes: null }] }) as LibraryRollTable;

describe("rollOnTable", () => {
  const outer = table("outer", "{{table:inner}} {{table:inner}}");
  const inner = table("inner", "rain");

  it("follows named tables through the resolver with one dice sound for the whole roll", () => {
    const result = rollOnTable(outer, () => inner);
    expect(result.text).toBe("rain rain");
    expect(sound).toHaveBeenCalledTimes(1);
  });

  // A fixed seed would make every roll at the table come up the same.
  it("seeds each roll afresh, and the seed replays it", () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.25).mockReturnValueOnce(0.75);
    const first = rollOnTable(inner);
    const second = rollOnTable(inner);
    vi.restoreAllMocks();
    expect(first.seed).not.toBe(second.seed);
    expect(rollTable(inner, { seed: first.seed }).rolled).toBe(first.rolled);
  });
});
