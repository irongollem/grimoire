import { describe, expect, it } from "vitest";
import { summariseSitting, SHOWN_TEXT_MAX_CHARS, SITTING_SUMMARY_REASON, type SittingSummaryDeps } from "./sittingSummary";
import type { StoredTurn } from "../_shared/agent/transcript";
import type { AgentUsage, CallModel } from "../_shared/agent/types";
import type { JobLedger } from "../_shared/pipeline/creditHold";

const usage: AgentUsage = { provider: "openai", model: "m1", inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 };
// An odd seq is the player's move, an even one the narrator's shown narration: both are things the player saw.
const turn = (seq: number, text: string): StoredTurn =>
  seq % 2 === 1
    ? { seq, role: "user", blocks: [{ type: "text", text: "wording for the model", player: { kind: "do", text } }] }
    : { seq, role: "assistant", blocks: [{ type: "text", text }] };

function harness(over: { reply?: "text" | "refusal"; holdRefused?: boolean; saveResult?: { due: number } | "stale" | "throw"; priced?: boolean } = {}) {
  const h = {
    modelCalls: 0,
    prompts: [] as string[],
    saved: [] as Array<Parameters<SittingSummaryDeps["saveSummary"]>[0]>,
    lines: [] as Array<{ reason: string; cost: number }>,
    holds: 0,
    deps: undefined as unknown as SittingSummaryDeps,
  };
  const callModel: CallModel = async (request): ReturnType<CallModel> => {
    h.modelCalls += 1;
    h.prompts.push(JSON.stringify(request));
    return over.reply === "refusal"
      ? { blocks: [], stop: "refusal", usage }
      : { blocks: [{ type: "text", text: "  They crossed the river.  " }], stop: "end", usage };
  };
  h.deps = {
    callModel,
    // $1 per million in, $1 per million out: 1100 tokens = $0.0011; one credit is worth $0.001 at margin 1 => 1.1 credits.
    loadPrice: async () => (over.priced === false ? null : { inputPerMillion: 1, outputPerMillion: 1, cachedInputPerMillion: null }),
    loadCalibration: async () => ({ usdPerCredit: 0.001, margin: 1 }),
    saveSummary: async (input) => {
      h.saved.push(input);
      if (over.saveResult === "throw") throw new Error("db down");
      return over.saveResult ?? { due: 1 };
    },
    withHold: async (work) => {
      if (over.holdRefused) return false;
      h.holds += 1;
      const ledger: JobLedger = {
        charge: (reason, line) => void h.lines.push({ reason, cost: line.cost }),
        free: () => undefined,
      };
      await work(ledger);
      return true;
    },
  };
  return h;
}

const run = (h: ReturnType<typeof harness>, over: { through?: number; turns?: StoredTurn[] } = {}) =>
  summariseSitting({
    deps: h.deps,
    model: "m1",
    playerName: "Toddy",
    session: { id: "s1", summary_through_seq: over.through ?? 0 },
    turns: over.turns ?? [turn(1, "I steal the ledger."), turn(2, "You do.")],
  });

describe("summarising a sitting at leave", () => {
  // Bug caught: the sitting's cost never reaching the player, or reaching them twice.
  it("charges the whole credits the sitting crossed, once, under the turn's reason", async () => {
    const h = harness({ saveResult: { due: 2 } });
    expect(await run(h)).toBe("They crossed the river.");
    expect(h.modelCalls).toBe(1);
    expect(h.lines).toEqual([{ reason: SITTING_SUMMARY_REASON, cost: 2 }]);
    expect(h.holds).toBe(1);
  });

  // Bug caught: accrual stored against the wrong range, so the rolling summary re-folds the same messages later.
  it("stores the summary through the newest stored message, from the point the table had folded to", async () => {
    const h = harness();
    await run(h, { through: 2, turns: [turn(1, "old"), turn(2, "old"), turn(3, "I steal."), turn(4, "You do.")] });
    expect(h.saved[0]).toMatchObject({ sessionId: "s1", expectedThroughSeq: 2, throughSeq: 4, summary: "They crossed the river." });
    // 1100 tokens at $1 per million is $0.0011, a credit is $0.001: 1.1 credits accrue, exact and not rounded up.
    expect(h.saved[0].credits).toBeCloseTo(1.1, 6);
  });

  // Bug caught: charging for a summary that was not kept (another one got there first).
  it("keeps the text but charges nothing when the summary was not saved", async () => {
    for (const saveResult of ["stale", "throw"] as const) {
      const h = harness({ saveResult });
      expect(await run(h)).toBe("They crossed the river.");
      expect(h.lines).toEqual([{ reason: SITTING_SUMMARY_REASON, cost: 0 }]);
    }
  });

  // Bug caught: a refused answer being stored and billed, or its tokens vanishing from the ledger.
  it("stores and charges nothing for a refusal, but logs the call", async () => {
    const h = harness({ reply: "refusal" });
    expect(await run(h)).toBeNull();
    expect(h.saved).toEqual([]);
    expect(h.lines).toEqual([{ reason: SITTING_SUMMARY_REASON, cost: 0 }]);
  });

  // Bug caught: a player out of credits being given a free model call, or the leave failing for it.
  it("gives no summary and calls no model when the hold is refused", async () => {
    const h = harness({ holdRefused: true });
    expect(await run(h)).toBeNull();
    expect(h.modelCalls).toBe(0);
  });

  // Bug caught: a sitting with no price row running unmetered.
  it("calls no model when the model has no price", async () => {
    const h = harness({ priced: false });
    expect(await run(h)).toBeNull();
    expect(h.modelCalls).toBe(0);
  });

  // Bug caught: the summary built from the rolling summary or only the unfolded tail, so the sitting's start is lost.
  it("summarises every stored turn, whatever the table had already folded", async () => {
    const h = harness();
    await run(h, { through: 2, turns: [turn(1, "I knock on the old door."), turn(2, "It opens."), turn(3, "I step in.")] });
    expect(h.prompts[0]).toContain("I knock on the old door.");
  });

  // Bug caught: the journal note leaking what the player never saw (the player's journal is this note).
  it("never sends anything the player was not shown", async () => {
    const h = harness();
    const turns: StoredTurn[] = [
      turn(1, "I ask the miller about the flour."),
      {
        seq: 2,
        role: "assistant",
        blocks: [
          { type: "text", text: "The miller wipes his hands.", },
          { type: "text", text: "UNSHOWN-REPEAT", unshown: true },
          { type: "tool_call", id: "t1", name: "file_fact", input: { body: "HIDDEN-FACT the miller is a spy", known_to_player: false } },
          { type: "opaque", provider: "openai", data: "OPAQUE-REASONING" },
        ],
      } as StoredTurn,
      {
        seq: 3,
        role: "user",
        blocks: [{
          type: "tool_result",
          callId: "t1",
          isError: false,
          content: "WITHHELD-RESULT the spy has a key",
          lines: [
            { kind: "spoken", speaker: { id: "n1", name: "Wren" }, text: "Flour is dear this year." },
            { kind: "acted", speaker: { id: "n1", name: "Wren" }, text: "Wren glances at the cellar." },
          ],
        }],
      } as StoredTurn,
    ];
    await run(h, { turns });
    const prompt = h.prompts[0];
    expect(prompt).toContain("The miller wipes his hands.");
    expect(prompt).toContain("Flour is dear this year.");
    expect(prompt).toContain("Wren glances at the cellar.");
    for (const hidden of ["UNSHOWN-REPEAT", "HIDDEN-FACT", "WITHHELD-RESULT", "OPAQUE-REASONING", "wording for the model"]) {
      expect(prompt).not.toContain(hidden);
    }
  });

  // Bug caught: a sitting longer than a year of play sending an unbounded prompt, or losing its end.
  it("keeps the newest shown text when it exceeds the cap", async () => {
    const h = harness();
    const turns = Array.from({ length: 400 }, (_, i) => turn(i * 2 + 1, `move ${i} ${"x".repeat(300)}`));
    await run(h, { turns });
    expect(h.prompts[0]).toContain("move 399 ");
    expect(h.prompts[0]).not.toContain("move 0 ");
    expect(h.prompts[0].length).toBeLessThan(SHOWN_TEXT_MAX_CHARS + 2000);
  });

  // Bug caught: paying a model to summarise a sitting where nothing was shown.
  it("calls no model when nothing was shown", async () => {
    const h = harness();
    const quiet: StoredTurn[] = [{ seq: 1, role: "assistant", blocks: [{ type: "text", text: "x", unshown: true }] }];
    expect(await run(h, { turns: quiet })).toBeNull();
    expect(h.modelCalls).toBe(0);
  });

  it("returns nothing when there are no turns and no rolling summary", async () => {
    const h = harness();
    expect(await run(h, { turns: [] })).toBeNull();
    expect(h.modelCalls).toBe(0);
  });
});
