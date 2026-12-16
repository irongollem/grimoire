/**
 * Rumour (#1449 round 4a): one part, rolled from the Grimoire Tables book's rumours (a rumour entry may name tables, which
 * the engine follows). A rumour is no record, so the draft has no Create: it is copied, or pinned to a notice board. Pin
 * is offered here only when the campaign has exactly one board (it goes to that one); with several the card picks, from
 * `useRumourPin().loadBoards`, and pins through `pinRumour`.
 */
import { ref } from "vue";
import { failedRun } from "@/ai/ask/adapters/askAdapterKit";
import { copyAction } from "@/ai/ask/rollers/copyAction";
import { partSeed, rollTablePart } from "@/ai/ask/rollers/tableRoll";
import { untilReady } from "@/ai/ask/rollers/untilReady";
import { useRumourPin } from "@/ai/ask/rollers/useRumourPin";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useToast } from "@/composables/useToast";
import type { RollOnlyGenerator, RolledAction, RolledDraft } from "@/lib/ask/askRoll";
import { BOOK_TABLE, TABLES_BOOK } from "@/lib/rollTables/tablesBook";

const SPEC = { key: "rumour", label: "Rumour", tableId: BOOK_TABLE.rumours } as const;

export function useRumourRoller(): RollOnlyGenerator {
  const toast = useToast();
  // Read only once a roll asks: the panel is mounted on every page.
  const wanted = ref(false);
  const tables = useFamiliarTables(() => wanted.value);
  const pin = useRumourPin();

  async function roll(seed: number) {
    wanted.value = true;
    const settled = await untilReady(() => tables.ready.value, () => tables.failed.value);
    if (!settled) return { ok: false as const, result: failedRun("Rumour", "The tables could not be read. Try again.") };
    const first = rollTablePart(tables.resolve, SPEC, partSeed(seed, SPEC.key));
    if (first === null) return { ok: false as const, needsBook: TABLES_BOOK };

    const actions: RolledAction[] = [copyAction(SPEC.key, toast)];
    const [only, ...others] = await pin.loadBoards();
    if (only !== undefined && others.length === 0) {
      actions.push({
        label: "Pin to the notice board",
        doneLabel: "Pinned",
        run: async (parts) => pin.pinRumour(only.id, parts.find((p) => p.key === SPEC.key)?.value ?? ""),
      });
    }

    const draft: RolledDraft = {
      action: "",
      noun: "rumour",
      titleKey: null,
      parts: [first],
      reroll: (key, newSeed, parts) => rollTablePart(tables.resolve, SPEC, newSeed) ?? parts.find((p) => p.key === key) ?? first,
      actions,
    };
    return { ok: true as const, draft };
  }

  return { id: "rumour", roll };
}
