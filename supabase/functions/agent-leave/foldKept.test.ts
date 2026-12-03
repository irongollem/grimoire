import { describe, expect, it } from "vitest";
import type { AgentUsage } from "../_shared/agent/types";
import { foldKeptMemories } from "./foldKept";

const usage = (n: number): AgentUsage => ({ provider: "p", model: "m", inputTokens: n, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 });

describe("foldKeptMemories", () => {
  it("one character's failed fold does not stop the others, and the others are billed", async () => {
    const billed: number[] = [];
    await foldKeptMemories({
      npcIds: ["a", "b", "c"],
      foldOne: async (id) => {
        if (id === "a") throw new Error("model down");
        return id === "b" ? usage(2) : null;
      },
      bill: (u) => void billed.push(u.inputTokens),
    });
    expect(billed).toEqual([2]);
  });

  it("every fold that ran is billed once", async () => {
    const billed: number[] = [];
    await foldKeptMemories({ npcIds: ["a", "b"], foldOne: async (id) => usage(id === "a" ? 1 : 2), bill: (u) => void billed.push(u.inputTokens) });
    expect(billed).toEqual([1, 2]);
  });
});
