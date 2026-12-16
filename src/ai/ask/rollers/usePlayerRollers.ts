/**
 * The player's Trinket and Backstory hook (#1449 round 6): one line from the Grimoire Tables book, to copy or use. No
 * Create and no AI route: a player makes no record from the Familiar, and its drafts give the card nothing to make one
 * with.
 */
import { ref } from "vue";
import { failedRun } from "@/ai/ask/adapters/askAdapterKit";
import { copyAction } from "@/ai/ask/rollers/copyAction";
import { partSeed, rollTablePart } from "@/ai/ask/rollers/tableRoll";
import { untilReady } from "@/ai/ask/rollers/untilReady";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useToast } from "@/composables/useToast";
import type { RolledDraft, RollOutcome } from "@/lib/ask/askRoll";
import { BOOK_TABLE, TABLES_BOOK } from "@/lib/rollTables/tablesBook";
import type { PlayerRollId } from "@/stores/ui/ask";

const SPECS: Record<PlayerRollId, { key: PlayerRollId; label: string; tableId: string }> = {
  trinket: { key: "trinket", label: "Trinket", tableId: BOOK_TABLE.trinkets },
  backstory: { key: "backstory", label: "Backstory hook", tableId: BOOK_TABLE.backstoryHooks },
};

export interface PlayerRoller {
  title: string;
  roll: (seed: number) => Promise<RollOutcome>;
}

export function usePlayerRollers(): Record<PlayerRollId, PlayerRoller> {
  const toast = useToast();
  // Read only once a roll asks.
  const wanted = ref(false);
  const tables = useFamiliarTables(() => wanted.value);

  function roller(id: PlayerRollId): PlayerRoller {
    const spec = SPECS[id];
    async function roll(seed: number): Promise<RollOutcome> {
      wanted.value = true;
      const settled = await untilReady(() => tables.ready.value, () => tables.failed.value);
      if (!settled) return { ok: false, result: failedRun(spec.label, "The tables could not be read. Try again.") };
      const first = rollTablePart(tables.resolve, spec, partSeed(seed, spec.key));
      if (first === null) return { ok: false, needsBook: TABLES_BOOK };
      const draft: RolledDraft = {
        action: "",
        noun: spec.label.toLowerCase(),
        titleKey: null,
        parts: [first],
        reroll: (_key, newSeed, parts) => rollTablePart(tables.resolve, spec, newSeed) ?? parts.find((p) => p.key === spec.key) ?? first,
        actions: [copyAction(spec.key, toast)],
      };
      return { ok: true, draft };
    }
    return { title: spec.label, roll };
  }

  return { trinket: roller("trinket"), backstory: roller("backstory") };
}
