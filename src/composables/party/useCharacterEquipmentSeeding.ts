import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { ref, computed, type Ref } from "vue";
import type { QueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { CLASS_EQUIPMENT, classGear, type ClassEquipmentPack } from "@/data/classEquipment";
import type { GearGrant, BackgroundGrants } from "@/types/background.types";
import { addCoins, parsePrice, type Coins, type CurrencyConfig } from "@/lib/currency/currency";
import type { BundleItemEntry } from "@/types/item.types";
import type { PartyInventoryInsert } from "@/types/inventory.types";
import { itemRefColumns } from "@/lib/itemRef";
import { randomBaseRef } from "@/rules/items/randomBase";
import type { ItemBases } from "@/types/itemRules.types";
import { isRulesetKey, type RulesetKey } from "@/types/ruleset.types";
import type { Json } from "@/types/database.generated";
import { reportHandledError } from "@/lib/observability/sentry";

interface LibraryGear {
  id: string;
  name: string;
  bundle_items: BundleItemEntry[] | null;
  /** An entry that comes on bases is granted on a random one (#1359). */
  bases: ItemBases | null;
}

type InventoryRow = Omit<PartyInventoryInsert, "campaign_id">;

function equipmentRow(item: LibraryGear, quantity: number, carrierId: string | null): InventoryRow {
  return {
    ...itemRefColumns(randomBaseRef(item)), name: item.name, quantity,
    carried_by: carrierId, location: "backpack",
    slot: null, is_container: false, container_id: null,
    is_attuned: false, is_equipped: false, notes: null,
    current_charges: null, is_identified: true, sort_order: 0,
  };
}

/** `class_choices` is a jsonb object; anything else reads as no choices. */
function classChoicesOf(value: Json): Record<string, Json | undefined> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
}

// ── The loadout a character is made with, kept until it can be granted ───────

/**
 * What the wizard's equipment choices amount to, in the shape the seeding needs
 * to replay them. It rides on `party_members.class_choices.starting_grants`
 * from creation until the character joins a campaign, because inventory rows
 * need a campaign (`party_inventory.campaign_id` is NOT NULL) and a character
 * resting in the pool has none. Replaying removes it, so it is granted once.
 */
export type StartingEquipmentPlan = {
  /** The class whose bundle is granted; null when the player left it out. */
  class_name: string | null;
  /** Which of the class's two bundles. */
  class_choice: "a" | "b" | null;
  /** The selected background loadout, frozen when the character is saved. */
  background_items: GearGrant[];
};

export function buildStartingEquipmentPlan(input: {
  className: string;
  classChoice: "a" | "b";
  importClass: boolean;
  backgroundItems: readonly GearGrant[];
  importBackground: boolean;
}): StartingEquipmentPlan | null {
  const classPart = input.importClass && CLASS_EQUIPMENT[input.className] ? input.className : null;
  const backgroundItems = input.importBackground ? [...input.backgroundItems] : [];
  if (!classPart && backgroundItems.length === 0) return null;
  return {
    class_name: classPart,
    class_choice: classPart ? input.classChoice : null,
    background_items: backgroundItems,
  };
}

/** Reads the stored plan back, refusing anything that is not the shape written. */
export function parseStartingEquipmentPlan(value: unknown): StartingEquipmentPlan | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const className = typeof v.class_name === "string" ? v.class_name : null;
  const choice = v.class_choice === "a" || v.class_choice === "b" ? v.class_choice : null;
  const items = Array.isArray(v.background_items)
    ? v.background_items.filter(isGearGrant)
    : [];
  if (!className && items.length === 0) return null;
  return {
    class_name: className, class_choice: className ? choice : null,
    background_items: items,
  };
}

function isGearGrant(value: unknown): value is GearGrant {
  return typeof value === "object" && value !== null &&
    "library_item_id" in value && typeof value.library_item_id === "string" && value.library_item_id.length > 0 &&
    "quantity" in value && typeof value.quantity === "number" && Number.isSafeInteger(value.quantity) && value.quantity > 0;
}

async function lookupLibraryGear(ids: string[]): Promise<Map<string, LibraryGear>> {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from("library_items")
    .select("id, name, bundle_items, bases")
    .in("id", [...new Set(ids)]);
  if (error) throw error;
  return new Map(((data ?? []) as LibraryGear[]).map((item) => [item.id, item]));
}

/**
 * Puts the plan on a saved character, beside the choices it already holds, for `replayStartingGrants` to grant once
 * the character sits at a table. The loadout is a creation grant: no level's record ever names it.
 */
export async function recordStartingGrants(characterId: string, plan: StartingEquipmentPlan): Promise<void> {
  const { data, error } = await supabase.from("party_members").select("class_choices").eq("id", characterId).single();
  if (error) throw error;
  const choices = classChoicesOf(data.class_choices);
  // A character is given its background's equipment when it is saved and its class's when the class is taken, so a
  // plan still waiting for a table is added to, never replaced.
  const waiting = parseStartingEquipmentPlan(choices.starting_grants);
  const merged: StartingEquipmentPlan = {
    class_name: plan.class_name ?? waiting?.class_name ?? null,
    class_choice: plan.class_name ? plan.class_choice : (waiting?.class_choice ?? null),
    background_items: plan.background_items.length > 0 ? plan.background_items : (waiting?.background_items ?? []),
  };
  const { error: writeError } = await supabase
    .from("party_members")
    .update({ class_choices: { ...choices, starting_grants: merged } })
    .eq("id", characterId);
  if (writeError) throw writeError;
}

/** The ids of rows written so far, so a failed replay removes exactly its own. */
type Written = string[];

async function insertRows(rows: InventoryRow[], campaignId: string, written: Written): Promise<string[]> {
  if (rows.length === 0) return [];
  const user = getCurrentUser();
  if (!user) throw new Error("You must be signed in to add equipment.");
  const { data, error } = await supabase
    .from("party_inventory")
    .insert(rows.map((r) => ({ ...r, campaign_id: campaignId, user_id: user.id })))
    .select("id");
  if (error) throw error;
  const ids = (data ?? []).map((r) => r.id as string);
  written.push(...ids);
  if (ids.length !== rows.length) throw new Error("Could not confirm the starting equipment was added.");
  return ids;
}

/** Both the background sheet and character creation expand the referenced packs. */
export async function grantEquipmentItems(
  entries: readonly GearGrant[],
  characterId: string | null,
  campaignId: string,
): Promise<void> {
  const written: Written = [];
  try {
    await writeItems(entries, characterId, campaignId, written);
  } catch (error) {
    if (written.length) {
      const { error: cleanupError } = await supabase.from("party_inventory").delete().in("id", written);
      if (cleanupError) reportHandledError(cleanupError, "grantEquipmentItems.cleanup");
    }
    throw error;
  }
}

async function writeItems(
  entries: readonly GearGrant[],
  characterId: string | null,
  campaignId: string,
  written: Written,
): Promise<void> {
  const library = await lookupLibraryGear(entries.map((entry) => entry.library_item_id));
  const childLibrary = await lookupLibraryGear(
    [...library.values()].flatMap((item) => (item.bundle_items ?? []).map((entry) => entry.library_item_id)),
  );
  const rows: InventoryRow[] = [];
  const packs: { item: LibraryGear; quantity: number }[] = [];
  for (const entry of entries) {
    const item = library.get(entry.library_item_id);
    if (!item || !isGearGrant(entry)) throw new Error("Invalid starting equipment reference");
    // Every reference is checked before the first row is written, so a broken one never leaves part of a grant behind.
    if (item.bundle_items?.some((child) => !childLibrary.has(child.library_item_id))) {
      throw new Error("Invalid starting pack reference");
    }
    if (item.bundle_items?.length) packs.push({ item, quantity: entry.quantity });
    else rows.push(equipmentRow(item, entry.quantity, characterId));
  }

  await insertRows(rows, campaignId, written);
  for (const { item, quantity } of packs) {
    // Each pack needs its own container id before its contents can be written.
    for (let i = 0; i < quantity; i++) {
      const [containerId] = await insertRows(
        [{ ...equipmentRow(item, 1, characterId), is_container: true }],
        campaignId,
        written,
      );
      const contents: InventoryRow[] = [];
      for (const entry of item.bundle_items ?? []) {
        const child = childLibrary.get(entry.library_item_id);
        if (!child) throw new Error("Invalid starting pack reference");
        contents.push({
          ...equipmentRow(child, entry.quantity ?? 1, characterId),
          location: "container", container_id: containerId,
        });
      }
      await insertRows(contents, campaignId, written);
    }
  }
}

/**
 * The character reached its table and only its starting equipment did not. A
 * caller must not treat this as a failed attach: the character is seated, and
 * the marker is back on it for the next replay.
 */
export class StartingEquipmentError extends Error {
  constructor(cause: unknown) {
    super("The character joined the table, but its starting equipment couldn't be added.", { cause });
    this.name = "StartingEquipmentError";
  }
}

/**
 * Grants a character the starting equipment it was made with, into a campaign's
 * inventory, exactly once. The one function behind every way a character comes
 * to sit at a table: creating it on a roster, attaching it from the pool and
 * joining by invite with it.
 *
 * The marker is claimed (removed) BEFORE anything is written, with a filter that
 * only matches while the marker is still there, so two callers racing over the
 * same character cannot both seed it. A failed write puts the marker back and
 * throws, so the next attach tries again rather than losing the loadout.
 *
 * @returns whether anything was granted
 */
export async function replayStartingGrants(
  characterId: string,
  campaignId: string,
  queryClient: QueryClient,
): Promise<boolean> {
  const { data: row, error: readError } = await supabase
    .from("party_members")
    .select("class_choices, ruleset")
    .eq("id", characterId)
    .single();
  if (readError) throw readError;
  const choices = classChoicesOf(row.class_choices);
  const plan = parseStartingEquipmentPlan(choices.starting_grants);
  if (!plan) return false;
  // An entry the parser could not read is gear the player chose. Fail before claiming, so the marker stays for a
  // retry and the failure is reported, rather than seating the character without it.
  const stored = (choices.starting_grants as { background_items?: unknown } | undefined)?.background_items;
  if (Array.isArray(stored) && !stored.every(isGearGrant)) {
    throw new Error("The starting equipment holds an entry that is not a library item reference.");
  }

  const { starting_grants: marker, ...rest } = choices;
  const { data: claimed, error: claimError } = await supabase
    .from("party_members")
    .update({ class_choices: rest })
    .eq("id", characterId)
    .not("class_choices->starting_grants", "is", null)
    .select("id");
  if (claimError) throw claimError;
  if (!claimed || claimed.length === 0) return false; // another caller took it

  try {
    if (!isRulesetKey(row.ruleset)) throw new Error(`Unknown ruleset: ${row.ruleset}`);
    const pack = plan.class_name ? CLASS_EQUIPMENT[plan.class_name] : undefined;
    const ruleset = row.ruleset;
    const classItems = pack && plan.class_choice ? pack[plan.class_choice].items : [];
    await grantEquipmentItems([
      ...classItems.map((item) => classGear(item, ruleset)),
      ...plan.background_items,
    ], characterId, campaignId);
  } catch (writeError) {
    // Put the marker back on top of the choices as they are NOW. A failed read
    // must not become an empty object here: writing `{ starting_grants }` alone
    // would wipe every other choice the character holds.
    const { data: current, error: rereadError } = await supabase
      .from("party_members").select("class_choices").eq("id", characterId).single();
    if (rereadError) {
      reportHandledError(rereadError, "replayStartingGrants.restoreMarker", { characterId });
    } else {
      const restored = { ...classChoicesOf(current.class_choices), starting_grants: marker };
      const { error: restoreError } = await supabase
        .from("party_members").update({ class_choices: restored }).eq("id", characterId);
      if (restoreError) reportHandledError(restoreError, "replayStartingGrants.restoreMarker", { characterId });
    }
    throw writeError;
  }
  void queryClient.invalidateQueries({ queryKey: ["party-inventory"] });
  void queryClient.invalidateQueries({ queryKey: ["character-pool"] });
  return true;
}

// ── The wizard's equipment state ─────────────────────────────────────────────

/**
 * Class starting-equipment state for the character creation wizard: which of
 * the class's two starting bundles to grant, and whether to import it (and the
 * background's) on creation. The loadout itself is written by
 * `replayStartingGrants` once the character sits in a campaign.
 */
export function useCharacterEquipmentSeeding(
  className: () => string,
  backgroundEquipment: () => BackgroundGrants | null,
  currency: () => CurrencyConfig,
) {
  // Whether to import the chosen background's equipment into inventory on
  // creation. Defaults to true so new characters don't end up empty-handed;
  // the player can untick it on the Background step, whose save grants it.
  const importBackgroundEquipment = ref(true);

  // The background's loadouts, and which one the player takes when it offers two (the 2024 books do).
  const backgroundEquipmentOptions = computed<BackgroundGrants>(() => backgroundEquipment() ?? { a: { items: [], coins: [] }, b: null });
  const backgroundEquipmentChoice = ref<"a" | "b">("a");
  const backgroundLoadout = computed(() => {
    const { a, b } = backgroundEquipmentOptions.value;
    return backgroundEquipmentChoice.value === "b" && b ? b : a;
  });
  const backgroundEquipmentItems = computed(() => backgroundLoadout.value.items);
  /** The loadout's coins in the campaign's currency, for the purse; an amount it has no coin for is left out. */
  const backgroundEquipmentCoins = computed<Coins>(() => backgroundLoadout.value.coins
    .reduce<Coins>((purse, entry) => addCoins(purse, parsePrice(entry, currency()) ?? {}), {}));

  // Class starting equipment: choice A or B, and whether to seed inventory.
  const classEquipmentChoice = ref<"a" | "b">("a");
  const importClassEquipment = ref(true);

  /** The two equipment bundles for the character's class, read from its class row (null if it has none or no data). */
  const classEquipmentPack = computed(() => (className() ? (CLASS_EQUIPMENT[className()] ?? null) : null));

  return {
    importBackgroundEquipment, backgroundEquipmentOptions, backgroundEquipmentChoice, backgroundEquipmentItems,
    backgroundEquipmentCoins, classEquipmentChoice, importClassEquipment, classEquipmentPack,
  };
}

/** Labels are read for display only. Saving a grant never waits on these queries. */
export function useEquipmentPreview(
  classEquipmentPack: Ref<ClassEquipmentPack | null>,
  chosenRuleset: Ref<RulesetKey | null>,
  backgroundEquipmentItems: Ref<GearGrant[]>,
  backgroundEquipmentCoins: Ref<Coins>,
  formatCoins: (coins: Coins) => string,
) {
  const classLoadouts = computed(() => {
    const pack = classEquipmentPack.value;
    const edition = chosenRuleset.value;
    if (!pack || !edition) return null;
    const resolve = (bundle: typeof pack.a) => ({
      label: bundle.label,
      items: bundle.items.map((entry) => classGear(entry, edition)),
    });
    return { a: resolve(pack.a), b: resolve(pack.b) };
  });
  const { data: gearById, isLoading } = useItemsByIds(() => [
    ...backgroundEquipmentItems.value,
    ...(classLoadouts.value?.a.items ?? []),
    ...(classLoadouts.value?.b.items ?? []),
  ].map((item) => item.library_item_id));
  /** The chosen loadout in words, gear then coins ("Dagger, Rope, 20 gp"); "" when it hands out nothing. */
  const backgroundLoadoutText = computed(() =>
    [...backgroundEquipmentItems.value.map(({ quantity, library_item_id }) => {
      const name = gearById.value.get(library_item_id)?.name ?? (isLoading.value ? "…" : "Unavailable item");
      return quantity > 1 ? `${quantity}× ${name}` : name;
    }), formatCoins(backgroundEquipmentCoins.value)].filter(Boolean).join(", "));
  return { classLoadouts, gearById, backgroundLoadoutText };
}
