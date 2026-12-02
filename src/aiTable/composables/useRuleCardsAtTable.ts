import { watch } from "vue";
import { useToast } from "@/composables/useToast";
import type { ResolvedAction } from "@/rules/fight/fightState";
import type { PendingEvent } from "@/types/encounter.types";
import { linesOfRuleEvent, type BoardLine } from "@/aiTable/lib/fight/boardLines";

/**
 * The AI table answers the cards an optional rule raises (Massive Damage, Morale, Lingering Injuries: `rule:` events, #1393). Nobody sits in
 * the Dungeon Master's chair to roll their saves and press Apply, so each card that comes up is sent to the server to settle (it rolls every
 * save, the player's included, and applies the mark to those who failed), and what came of it is written into the story. The player is shown
 * no card. A scripted event's card is the Dungeon Master's and is left alone.
 *
 * One card at a time, and one try for each id: a card the server refused stays where it is and is not sent again in a loop (the margin says why).
 */
export function useRuleCardsAtTable(input: {
  /** The cards waiting in this table's fight; none when the store holds another fight. */
  cards: () => readonly PendingEvent[];
  settle: (id: string) => Promise<Extract<ResolvedAction, { kind: "rule_event" }>[]>;
  onLines: (lines: BoardLine[]) => void;
}) {
  const toast = useToast();
  /** The ids already sent. An id leaves it once its card is gone: a skipped card's number is used again by the next. */
  const sent = new Set<string>();
  let running = false;

  const isRuleCard = (c: PendingEvent): boolean => c.event_id.startsWith("rule:");

  async function drain(): Promise<void> {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const waiting = input.cards().filter(isRuleCard);
        for (const id of sent) if (!waiting.some((c) => c.id === id)) sent.delete(id);
        const next = waiting.find((c) => !sent.has(c.id));
        if (next === undefined) return;
        sent.add(next.id);
        try {
          const settled = await input.settle(next.id);
          // A card the rules keep from the players (a foe's Morale, Massive Damage on a foe: it tells how hurt the foe is) is settled
          // unseen, as in the DM's runner: what comes of it shows in the fight (a foe that breaks runs) and the narrator tells it.
          if (next.shown) for (const done of settled) input.onLines(linesOfRuleEvent(done));
        } catch (error) {
          input.onLines([{ kind: "margin", text: toast.fromError(error, `${next.label} could not be settled.`) }]);
        }
      }
    } finally {
      running = false;
    }
  }

  watch(() => input.cards().map((c) => c.id).join("|"), () => void drain(), { immediate: true });
}
