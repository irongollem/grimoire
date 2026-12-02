import { effectScope, nextTick, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { ResolvedAction } from "@/rules/fight/fightState";
import type { PendingEvent } from "@/types/encounter.types";
import { useRuleCardsAtTable } from "./useRuleCardsAtTable";

vi.mock("@/composables/useToast", () => ({ useToast: () => ({ fromError: (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback) }) }));

const card = (id: string, event_id = "rule:massive", shown = true): PendingEvent => ({ id, event_id, label: `Card ${id}`, shown, instance_ids: ["a"], save: null, effects: [], asked: false, results: {} });
const settled = (label: string): Extract<ResolvedAction, { kind: "rule_event" }> => ({ kind: "rule_event", label, ability: null, dc: null, targets: [], note: "mark" });
const flush = async () => { for (let i = 0; i < 10; i++) await nextTick(); };

function setup(first: PendingEvent[], settle: (id: string) => Promise<Extract<ResolvedAction, { kind: "rule_event" }>[]>) {
  const cards = ref<PendingEvent[]>(first);
  const onLines = vi.fn();
  const scope = effectScope();
  scope.run(() => useRuleCardsAtTable({ cards: () => cards.value, settle, onLines }));
  return { cards, onLines, scope };
}

describe("useRuleCardsAtTable", () => {
  // Bug caught: a scripted event's card (the Dungeon Master's own) settled by the AI, rolling saves the author meant to run by hand.
  it("settles a rule's card and leaves a scripted event's alone", async () => {
    const settle = vi.fn().mockResolvedValue([settled("done")]);
    const { onLines, scope } = setup([card("gas:0", "gas"), card("rule:massive:a:0")], settle);
    await flush();
    expect(settle.mock.calls).toEqual([["rule:massive:a:0"]]);
    expect(onLines).toHaveBeenCalledWith([{ kind: "margin", text: "done. mark", tone: "harm" }]);
    scope.stop();
  });

  // Bug caught: a card the rules keep from the players (a foe's Morale, Massive Damage on a foe) written into the player's story,
  // telling them the foe dropped below half its hit points.
  it("settles a hidden card without a line in the story", async () => {
    const settle = vi.fn().mockResolvedValue([settled("Morale: Goblin")]);
    const { onLines, scope } = setup([card("rule:morale:half:g", "rule:morale", false)], settle);
    await flush();
    expect(settle).toHaveBeenCalledTimes(1);
    expect(onLines).not.toHaveBeenCalled();
    scope.stop();
  });

  // Bug caught: a refused card sent again on every change of the list, a request loop against a server that will say the same thing.
  it("tries a card once, says why it failed, and does not send it again while it stays", async () => {
    const settle = vi.fn().mockRejectedValue(new Error("refused"));
    const { cards, onLines, scope } = setup([card("rule:morale:half:a")], settle);
    await flush();
    cards.value = [card("rule:morale:half:a"), card("gas:0", "gas")];
    await flush();
    expect(settle).toHaveBeenCalledTimes(1);
    expect(onLines).toHaveBeenCalledWith([{ kind: "margin", text: "refused" }]);
    scope.stop();
  });

  // Bug caught: a number used again by a later card (a skipped card leaves no trace) blocked for good by the id memory.
  it("settles a new card that comes up under an id an earlier one used", async () => {
    const settle = vi.fn().mockResolvedValue([]);
    const { cards, scope } = setup([card("rule:massive:a:0")], settle);
    await flush();
    cards.value = [];
    await flush();
    cards.value = [card("rule:massive:a:0")];
    await flush();
    expect(settle).toHaveBeenCalledTimes(2);
    scope.stop();
  });
});
