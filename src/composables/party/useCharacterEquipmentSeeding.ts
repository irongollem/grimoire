import { ref, computed } from "vue";
import type { QueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { CLASS_EQUIPMENT, type EquipmentEntry } from "@/data/classEquipment";
import { backgroundEquipmentChoices, type BackgroundEquipmentChoices } from "@/rules/characterCreation";
import { tiptapToPlainText } from "@/lib/tiptap/tiptapText";
import { addCoins, parsePrice, type Coins, type CurrencyConfig } from "@/lib/currency/currency";
import type { BundleItemEntry } from "@/types/item.types";
import type { PartyInventoryInsert } from "@/types/inventory.types";
import { itemRefColumns } from "@/lib/itemRef";
import { randomBaseRef } from "@/rules/items/randomBase";
import type { ItemBases } from "@/types/itemRules.types";
import { itemCatalogueNames } from "@/lib/items/itemCatalogueNames";
import { likeLiteral, orFilterValue } from "@/lib/postgrestFilter";
import { isRulesetKey, type RulesetKey } from "@/types/ruleset.types";
import type { Json } from "@/types/database.generated";
import { reportHandledError } from "@/lib/observability/sentry";

interface LibraryGear {
  id: string;
  name: string;
  bundle_items: BundleItemEntry[] | null;
  ruleset: RulesetKey | null;
  /** An entry that comes on bases is granted on a random one (#1359). */
  bases: ItemBases | null;
}

type InventoryRow = Omit<PartyInventoryInsert, "campaign_id">;

function equipmentRow(item: LibraryGear, quantity: number, carrierId: string): InventoryRow {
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
  /** The background's items, already split into names. */
  background_items: string[];
};

export function buildStartingEquipmentPlan(input: {
  className: string;
  classChoice: "a" | "b";
  importClass: boolean;
  /** The background loadout the player chose, already split into names ({@link backgroundLoadouts}). */
  backgroundItems: readonly string[];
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
    ? v.background_items.filter((i): i is string => typeof i === "string")
    : [];
  if (!className && items.length === 0) return null;
  return {
    class_name: className, class_choice: className ? choice : null,
    background_items: items,
  };
}

/**
 * The loadouts a background's stored equipment offers. A library background stores plain text; one a DM
 * wrote in the app stores the editor's document as JSON, which read as text made some forty "items" of
 * its markup (DUNGEON-GRIMOIRE-1G).
 */
export function backgroundLoadouts(stored: string | null | undefined): BackgroundEquipmentChoices {
  return backgroundEquipmentChoices(tiptapToPlainText(stored));
}

// ── Writing the rows ─────────────────────────────────────────────────────────

function equipmentName(name: string): string {
  return itemCatalogueNames(name.trim().replace(/[‘’]/g, "'").replace(/^(?:a set of |an? )/i, "").replace(/\.$/, ""))[0];
}

async function lookupLibraryGear(names: string[], ruleset: RulesetKey): Promise<Map<string, LibraryGear>> {
  const keys = [...new Set(names.map(equipmentName).filter(Boolean).flatMap(itemCatalogueNames))];
  if (keys.length === 0) return new Map();
  const filter = keys.map((key) => `name.ilike.${orFilterValue(likeLiteral(key))}`).join(",");
  const { data, error } = await supabase.from("library_items")
    .select("id, name, bundle_items, ruleset, bases")
    .in("source_document_key", [`srd-${ruleset}`, "grimoire-bundled"])
    .or(`ruleset.is.null,ruleset.eq.${ruleset}`)
    .or(filter)
    .order("id");
  if (error) throw error;

  const matches = new Map<string, LibraryGear>();
  for (const row of (data ?? []) as LibraryGear[]) {
    const key = equipmentName(row.name);
    const previous = matches.get(key);
    // Keep a pack's expandable contents. For ordinary gear use the edition's record.
    if (!previous || (!previous.bundle_items?.length && row.bundle_items?.length)
      || (!previous.bundle_items?.length && !row.bundle_items?.length && previous.ruleset === null && row.ruleset === ruleset)) {
      matches.set(key, row);
    }
  }
  return matches;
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

async function writePlan(
  plan: StartingEquipmentPlan,
  characterId: string,
  campaignId: string,
  ruleset: RulesetKey,
  written: Written,
): Promise<void> {
  const classPack = plan.class_name ? CLASS_EQUIPMENT[plan.class_name] : undefined;
  const entries: EquipmentEntry[] = [
    ...(classPack && plan.class_choice ? classPack[plan.class_choice].items : []),
    ...plan.background_items.map((name) => ({ name })),
  ];
  const library = await lookupLibraryGear(entries.map((entry) => entry.name), ruleset);
  const childLibrary = await lookupLibraryGear(
    [...library.values()].flatMap((item) => (item.bundle_items ?? []).map((entry) => entry.name)),
    ruleset,
  );
  const rows: InventoryRow[] = [];
  const packs: { item: LibraryGear; quantity: number }[] = [];
  let missingCount = 0;
  for (const entry of entries) {
    const item = library.get(equipmentName(entry.name));
    if (!item) missingCount++;
    else if (item.bundle_items?.length) packs.push({ item, quantity: entry.quantity ?? 1 });
    else rows.push(equipmentRow(item, entry.quantity ?? 1, characterId));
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
        const child = childLibrary.get(equipmentName(entry.name));
        if (!child) missingCount++;
        else contents.push({
          ...equipmentRow(child, entry.quantity ?? 1, characterId),
          location: "container", container_id: containerId,
        });
      }
      await insertRows(contents, campaignId, written);
    }
  }
  if (missingCount > 0) {
    reportHandledError(new Error("Starting equipment missing from the library"), "replayStartingGrants", { ruleset, missingCount });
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

  const { starting_grants: marker, ...rest } = choices;
  const { data: claimed, error: claimError } = await supabase
    .from("party_members")
    .update({ class_choices: rest })
    .eq("id", characterId)
    .not("class_choices->starting_grants", "is", null)
    .select("id");
  if (claimError) throw claimError;
  if (!claimed || claimed.length === 0) return false; // another caller took it

  const written: Written = [];
  try {
    if (!isRulesetKey(row.ruleset)) throw new Error(`Unknown ruleset: ${row.ruleset}`);
    await writePlan(plan, characterId, campaignId, row.ruleset, written);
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
    // Rows that did land before the failure would be granted twice on the
    // retry, so exactly those go (sub-items first: they point at their pack).
    if (written.length > 0) await supabase.from("party_inventory").delete().in("id", written);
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
  backgroundEquipment: () => string | null,
  currency: () => CurrencyConfig,
) {
  // Whether to import the chosen background's equipment into inventory on
  // creation. Defaults to true so new characters don't end up empty-handed;
  // the player can untick it on the Background step, whose save grants it.
  const importBackgroundEquipment = ref(true);

  // The background's loadouts, and which one the player takes when it offers two (the 2024 books do).
  const backgroundEquipmentOptions = computed(() => backgroundLoadouts(backgroundEquipment()));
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
