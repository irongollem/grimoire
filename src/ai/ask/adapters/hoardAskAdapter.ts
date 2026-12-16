/**
 * Ask Grimoire (#1449 round 4b): the Hoard card's Roll route. A hoard has no AI route: coins and items are drawn by our own
 * rule (`hoardRoll.ts`, never the DMG's tables) from the items the campaign can see, and land as a rolled preview.
 *
 * What the DM can do with it depends on the card's Where (`location_id`):
 *  - Where set: **Put in <place>** (`create`) writes the coins and each item as `loot_placements` held at that place
 *    (`source_type: "prepared"`, like the Loot panel's own Prepare), so the DM drops them from the place's Loot panel
 *    (`dispatch_loot`). The result reads "Hoard put in <place>" and opens the place. Nothing is written without a Where,
 *    so a hoard with no Where has no `create`.
 *  - Always: **Copy** (the hoard as text), and, with no Where, **Drop in chat** (one currency drop, then each item given
 *    through `useGiveLoot`, the path "Give to…" takes; where the Need or Greed rule asks, the DM picks roll, free or a hero
 *    per item, and a cancel stops the rest). The chat drop is the DM's own path: the Familiar is a DM-lens panel and the
 *    chat writes are RLS-guarded as they are for the Loot panel. A magic item goes out unidentified, as a vault entry does.
 * No price is shown anywhere, and the record needs no `ai_provenance`: no model is involved.
 */
import { computed, nextTick, ref } from "vue";
import { failedRun } from "@/ai/ask/adapters/askAdapterKit";
import { untilReady } from "@/ai/ask/rollers/untilReady";
import { askString, readAskInputs } from "@/ai/ask/askInputs";
import { hoardPlacementRows, readHoard, rerollHoardPart, resolveTier, rollHoard, type HoardEnv } from "@/ai/ask/adapters/hoardRoll";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useLootDropChoice, useLootDropPolicy } from "@/composables/campaign/useLootDropChoice";
import { useGiveLoot, type GiveTarget } from "@/composables/campaign/useGiveLoot";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useCurrency } from "@/composables/currency/useCurrency";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { useCreateLootPlacements } from "@/composables/quests/useQuestFlow";
import { useCampaignStore } from "@/stores/campaign";
import type { AskRollAdapter } from "@/lib/ask/askAdapter";
import type { RolledAction, RolledPart } from "@/lib/ask/askRoll";
import { hasCoins } from "@/lib/currency/currency";
import { splitItemRef } from "@/lib/itemRef";
import { placeRoute } from "@/lib/locations/placeRoute";
import { useToast } from "@/composables/useToast";

export default function useHoardAskAdapter(): AskRollAdapter {
  const campaign = useCampaignStore();
  const toast = useToast();
  const { currency } = useCurrency();
  // Read only once a roll asks: the panel is mounted on every page.
  const wanted = ref(false);
  const index = useItemIndex(() => ({ enabled: wanted.value }));
  const party = useActiveParty(() => wanted.value);
  const { data: locations, isPending: locationsPending } = useAllLocations(() => wanted.value);
  const createLoot = useCreateLootPlacements();
  const { sendCurrencyDrop } = useCampaignMessages();
  const { giveItem } = useGiveLoot();
  const { asks } = useLootDropPolicy();
  const { ask } = useLootDropChoice();

  const env = computed<HoardEnv>(() => ({ currency: currency.value, pool: index.data.value ?? [] }));

  /** The hoard as plain text, one line a row. */
  const asText = (parts: readonly RolledPart[]) => parts.map((p) => `${p.label}: ${p.value}`).join("\n");

  const copy: RolledAction = {
    label: "Copy",
    doneLabel: "Copied",
    async run(parts) {
      try {
        await navigator.clipboard.writeText(asText(parts));
      } catch (cause) {
        toast.error(toast.fromError(cause));
        return { label: "Copy", ok: false, credits: 0, error: toast.fromError(cause) };
      }
      return { label: "Copy", ok: true, credits: 0 };
    },
  };

  /** One currency drop and one item drop per item, so every item gets its own Need or Greed. */
  const dropInChat: RolledAction = {
    label: "Drop in chat",
    doneLabel: "Dropped",
    async run(parts) {
      const hoard = readHoard(parts, env.value);
      if (!hoard.ok) return { label: "Drop in chat", ok: false, credits: 0, error: hoard.error };
      let coinsDropped = false;
      let itemsDropped = 0;
      const said = () => `${coinsDropped ? "coins and " : ""}${itemsDropped} of ${hoard.items.length} items`;
      try {
        if (hasCoins(hoard.coins)) {
          await sendCurrencyDrop(hoard.coins, "Hoard");
          coinsDropped = true;
        }
        for (const item of hoard.items) {
          const entry = item.ref === null ? undefined : index.data.value?.find((it) => it.id === splitItemRef(item.ref ?? "").entryId);
          // The DM's own drop choice (Need or Greed roll, free, give) applies per item; a cancel stops the rest.
          let target: GiveTarget = { mode: "free" };
          if (asks.value) {
            const choice = await ask(item.name);
            if (!choice) return { label: "Drop in chat", ok: false, credits: 0, error: `Stopped: dropped ${said()}.` };
            target = choice.mode === "give" ? { mode: "hero", memberId: choice.partyMemberId } : { mode: choice.mode };
          }
          const given = await giveItem(
            { name: item.name, itemRef: item.ref, rarity: entry?.rarity ?? null, imageUrl: entry?.image_url ?? null, description: null, isContainer: false, quantity: 1 },
            target,
            1,
          );
          // giveItem has already told the DM why it failed.
          if (!given) return { label: "Drop in chat", ok: false, credits: 0, error: `Dropped ${said()}, then it failed.` };
          itemsDropped++;
        }
      } catch (cause) {
        return { label: "Drop in chat", ok: false, credits: 0, error: `Dropped ${said()}, then it failed: ${toast.fromError(cause)}` };
      }
      return { label: "Drop in chat", ok: true, credits: 0 };
    },
  };

  return {
    id: "hoard",
    quote: () => ({ lines: [], total: 0, block: null }),
    roll: async (proposal, _choices, seed) => {
      const campaignId = campaign.activeCampaignId;
      if (!campaignId) return { ok: false, result: failedRun("Hoard", "No active campaign selected.") };
      // The items and the places are read once a roll asks; a pool still loading would read as "nothing to draw".
      wanted.value = true;
      await nextTick();
      const settled = await untilReady(() => !index.isLoading.value && !party.isPending.value && !locationsPending.value && index.data.value !== undefined);
      if (!settled) return { ok: false, result: failedRun("Hoard", "The items could not be read. Try again.") };
      const inputs = readAskInputs("hoard", proposal.inputs);
      const tier = resolveTier(askString(inputs, "tier"), (party.data.value ?? []).map((m) => m.level));
      const whereId = askString(inputs, "location_id");
      const place = whereId === null ? null : (locations.value ?? []).find((l) => l.id === whereId) ?? null;
      const frozen = env.value;
      const parts = rollHoard(frozen, tier, seed);

      async function create(current: readonly RolledPart[]) {
        const refuse = (error: string) => ({ record: null, route: null, parts: [{ label: "Hoard", ok: false, credits: 0, error }] });
        if (place === null || campaignId === null) return refuse("Pick where the hoard lies first.");
        const hoard = readHoard(current, env.value);
        if (!hoard.ok) return refuse(hoard.error);
        if (!hasCoins(hoard.coins) && hoard.items.length === 0) return refuse("There is nothing in the hoard to put there.");
        const built = hoardPlacementRows(hoard, { campaignId, placeId: place.id, placeName: place.name });
        if (!built.ok) return refuse(built.error);
        try {
          // One request: the hoard is placed whole or not at all, so a retry never doubles what was already saved.
          await createLoot.mutateAsync(built.rows);
        } catch (cause) {
          return refuse(`Nothing was put in ${place.name}: ${toast.fromError(cause)}`);
        }
        return {
          record: { type: "location" as const, id: place.id, name: `Hoard put in ${place.name}` },
          route: null,
          heading: `Hoard put in ${place.name}`,
          // The result card's button reads "Open <place>" from this link; the Loot panel is on the place's own pane, which has no address of its own.
          links: [{ label: `Open ${place.name}`, route: placeRoute(place.id) }],
          parts: [{ label: `Hoard put in ${place.name}`, ok: true, credits: 0 }],
        };
      }

      return {
        ok: true,
        draft: {
          action: place === null ? "" : `Put in ${place.name}`,
          noun: "hoard",
          titleKey: null,
          titleTemplate: "A hoard to find",
          parts,
          reroll: (key, newSeed, current) => rerollHoardPart(frozen, tier, key, newSeed, current),
          ...(place === null ? {} : { create }),
          actions: place === null ? [dropInChat, copy] : [copy],
        },
      };
    },
  };
}
