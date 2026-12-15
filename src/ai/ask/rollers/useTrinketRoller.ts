/**
 * Trinket (#1449 round 4a): one part, rolled from the Grimoire Tables book's trinkets, saved as a mundane item.
 * Roll-only: no AI route, no inputs. Copy puts the line on the clipboard.
 */
import { ref } from "vue";
import { failedRun } from "@/ai/ask/adapters/askAdapterKit";
import { copyAction } from "@/ai/ask/rollers/copyAction";
import { partSeed, rollTablePart } from "@/ai/ask/rollers/tableRoll";
import { trinketItem } from "@/ai/ask/rollers/trinketItem";
import { untilReady } from "@/ai/ask/rollers/untilReady";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useCreateItem } from "@/composables/items/useItems";
import { useToast } from "@/composables/useToast";
import type { RollOnlyGenerator, RolledDraft, RolledPart } from "@/lib/ask/askRoll";
import { isQuotaExceeded } from "@/lib/quotaError";
import { BOOK_TABLE, TABLES_BOOK } from "@/lib/rollTables/tablesBook";
import { useCampaignStore } from "@/stores/campaign";

const SPEC = { key: "trinket", label: "Trinket", tableId: BOOK_TABLE.trinkets } as const;

export function useTrinketRoller(): RollOnlyGenerator {
  const campaign = useCampaignStore();
  const toast = useToast();
  // Read only once a roll asks: the panel is mounted on every page.
  const wanted = ref(false);
  const tables = useFamiliarTables(() => wanted.value);
  const { mutateAsync: createItem } = useCreateItem();

  async function roll(seed: number) {
    wanted.value = true;
    const settled = await untilReady(() => tables.ready.value, () => tables.failed.value);
    if (!settled) return { ok: false as const, result: failedRun("Trinket", "The tables could not be read. Try again.") };
    const first = rollTablePart(tables.resolve, SPEC, partSeed(seed, SPEC.key));
    if (first === null) return { ok: false as const, needsBook: TABLES_BOOK };

    const draft: RolledDraft = {
      action: "Add as item",
      noun: "trinket",
      titleKey: null,
      parts: [first],
      reroll: (key, newSeed, parts) => rollTablePart(tables.resolve, SPEC, newSeed) ?? parts.find((p) => p.key === key) ?? first,
      async create(parts: readonly RolledPart[]) {
        const campaignId = campaign.activeCampaignId;
        if (!campaignId) return failedRun("Item", "No active campaign selected.");
        const payload = trinketItem(parts, campaignId);
        if (payload.name === "") return failedRun("Item", "A trinket needs a few words first.");
        try {
          const item = await createItem(payload);
          return { record: { type: "item", id: item.id, name: item.name }, route: `/vault/${item.id}`, parts: [{ label: "Item", ok: true, credits: 0 }] };
        } catch (e) {
          const message = isQuotaExceeded(e) ? "You have reached your limit of items on this plan." : e instanceof Error ? e.message : "The item could not be saved.";
          return failedRun("Item", message);
        }
      },
      actions: [copyAction(SPEC.key, toast)],
    };
    return { ok: true as const, draft };
  }

  return { id: "trinket", roll };
}
