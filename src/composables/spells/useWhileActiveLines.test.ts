import { describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import type { Spell } from "@/types/spell.types";
import { useWhileActiveLines } from "./useWhileActiveLines";

const SPEED = [{ kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: 10 }] }];
const spell = (while_active: unknown) => ({ while_active }) as unknown as Pick<Spell, "while_active">;

describe("useWhileActiveLines", () => {
  // Bug caught: a spell's "While it lasts" lines missing from the sheet, or left from the spell shown before.
  it("words what a spell does while it lasts, and nothing for one that does nothing", async () => {
    const shown = ref(spell(SPEED));
    const lines = effectScope().run(() => useWhileActiveLines(() => shown.value))!;
    await vi.dynamicImportSettled();
    expect(lines.value).toHaveLength(1);
    expect(lines.value[0]).toMatch(/10/);
    shown.value = spell([]);
    await nextTick();
    expect(lines.value).toEqual([]);
  });
});
