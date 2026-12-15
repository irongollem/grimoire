import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { AskProposal } from "@edge-shared/agent/askContract";

const calls = vi.hoisted(() => ({ suggest: vi.fn(), subject: undefined as { kind: string; id: string } | undefined }));
const state = vi.hoisted(() => ({ canGenerate: true, affordable: true, error: "" as string, count: 4, generating: false }));

vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ get canGenerate() { return state.canGenerate; }, activeCampaign: { name: "Sugarwell" } }),
}));
vi.mock("@/composables/ai/useAiCredits", () => ({
  useAiCredits: () => ({ costOf: () => 1, affordable: () => state.affordable }),
}));
vi.mock("@/composables/ai/useCampaignProviders", () => ({
  useCampaignProviders: () => ({ imageProvider: ref("openai"), textCredits: (b: number) => b, imageCredits: (b: number) => b }),
}));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: ref(true) }) }));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => true }) }));
vi.mock("@/ai/aiGeneratorRegistry", () => ({ isAnyAiGenerating: { get value() { return state.generating; } } }));
vi.mock("@/ai/useConnectionSuggestions", () => ({
  useConnectionSuggestions: () => ({
    suggest: (subject: { kind: string; id: string }, steer: string) => calls.suggest(subject, steer),
    forSubject: (subject: () => { kind: string; id: string }) => {
      calls.subject = subject();
      return {
        suggestions: { get value() { return Array.from({ length: state.count }); } },
        error: { get value() { return state.error || null; } },
      };
    },
  }),
}));

const { default: useConnectionSuggestionsAskAdapter } = await import("./connectionSuggestionsAskAdapter");
const { useConnectionSuggestionsQuote } = await import("@/composables/ai/quotes/connectionSuggestionsQuote");

const npc = { type: "npc" as const, id: "n1", name: "Mara" };
const proposal = (over: Partial<AskProposal> = {}): AskProposal => ({
  proposalId: "p1", generator: "connection_suggestions", concept: "someone with a grudge", inputs: {}, target: npc, ...over,
});

describe("useConnectionSuggestionsAskAdapter", () => {
  beforeEach(() => {
    calls.suggest.mockReset().mockResolvedValue(true);
    calls.subject = undefined;
    Object.assign(state, { canGenerate: true, affordable: true, error: "", count: 4, generating: false });
  });

  // Bug caught: Ask and the Connections block quoted different prices for the same run.
  it("quotes the price the Connections block shows", () => {
    expect(useConnectionSuggestionsAskAdapter().quote(proposal()).total).toBe(useConnectionSuggestionsQuote()().total);
  });

  // Bug caught: suggestions were asked for a record no tie can join (the model named a quest), and stored where no sheet reads them.
  it("blocks without a target a tie can join, with AI off, on a short balance and on an over-long steer", () => {
    const adapter = useConnectionSuggestionsAskAdapter();
    expect(adapter.quote(proposal({ target: undefined })).block?.reason).toBe("missing");
    expect(adapter.quote(proposal({ target: { type: "quest", id: "q1", name: "Q" } })).block?.reason).toBe("missing");
    expect(adapter.quote(proposal({ concept: "x".repeat(5000) })).block?.reason).toBe("missing");
    state.canGenerate = false;
    expect(adapter.quote(proposal()).block?.reason).toBe("system");
    state.canGenerate = true;
    state.affordable = false;
    expect(adapter.quote(proposal()).block?.reason).toBe("credits");
  });

  it("allows an empty steer: the page's steer is optional", () => {
    expect(useConnectionSuggestionsAskAdapter().quote(proposal({ concept: "" })).block).toBeNull();
  });

  it("asks for the target NPC with the request as the steer, and ends on that NPC's sheet with the suggestions waiting", async () => {
    const result = await useConnectionSuggestionsAskAdapter().run(proposal());
    expect(calls.suggest).toHaveBeenCalledExactlyOnceWith({ kind: "npc", id: "n1" }, "someone with a grudge");
    expect(calls.subject).toEqual({ kind: "npc", id: "n1" });
    expect(result).toMatchObject({ record: null, route: "/npcs/n1" });
    expect(result.parts).toEqual([{ label: "Four connections are ready.", ok: true, credits: 1 }]);
  });

  it("returns a failed part, never throws, when the run fails, throws or is wholly set aside", async () => {
    calls.suggest.mockResolvedValueOnce(false);
    state.error = "Needs the server";
    expect(await useConnectionSuggestionsAskAdapter().run(proposal())).toMatchObject({ route: null, parts: [{ ok: false, error: "Needs the server" }] });
    state.error = "";
    calls.suggest.mockRejectedValueOnce(new Error("boom"));
    expect((await useConnectionSuggestionsAskAdapter().run(proposal())).parts[0]).toMatchObject({ ok: false, error: "boom" });
    state.count = 0;
    expect((await useConnectionSuggestionsAskAdapter().run(proposal())).parts[0]).toMatchObject({ ok: false });
  });

  // Bug caught: the card opened from a faction's, a place's or a canon entry's Connections block asked for, and sent the DM to, an NPC
  // (the adapter was NPC-only), so the suggestions landed under a subject the page never reads.
  it("asks for any kind the Connections block supports and ends on that record's own page", async () => {
    const cases = [
      ["faction", "/factions/r1"], ["party_member", "/party/r1"], ["location", "/locations?at=r1"],
      ["deity", "/deities/r1"], ["item", "/vault/r1"], ["canon", "/canon?entry=r1"],
    ] as const;
    for (const [type, route] of cases) {
      calls.suggest.mockClear();
      const result = await useConnectionSuggestionsAskAdapter().run(proposal({ target: { type, id: "r1", name: "R" } }));
      expect(calls.suggest).toHaveBeenCalledExactlyOnceWith({ kind: type, id: "r1" }, "someone with a grudge");
      expect(result.route).toBe(route);
    }
  });

  it("does not run when blocked or while another generation runs", async () => {
    state.generating = true;
    expect((await useConnectionSuggestionsAskAdapter().run(proposal())).parts[0]!.ok).toBe(false);
    state.generating = false;
    await useConnectionSuggestionsAskAdapter().run(proposal({ target: undefined }));
    expect(calls.suggest).not.toHaveBeenCalled();
  });
});
