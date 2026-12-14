import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { QueryClient } from "@tanstack/vue-query";
import { classGear, CLASS_EQUIPMENT } from "@/data/classEquipment";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "user-1" }) }));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: vi.fn() }));

import {
  replayStartingGrants,
  recordStartingGrants,
  useCharacterEquipmentSeeding,
  buildStartingEquipmentPlan,
  parseStartingEquipmentPlan,
} from "./useCharacterEquipmentSeeding";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";

describe("buildStartingEquipmentPlan", () => {
  it("keeps the class bundle choice and the background's item references", () => {
    expect(buildStartingEquipmentPlan({
      className: "Cleric", classChoice: "b", importClass: true,
      backgroundItems: [{ library_item_id: "symbol", quantity: 2 }], importBackground: true,
    })).toEqual({
      class_name: "Cleric", class_choice: "b", background_items: [{ library_item_id: "symbol", quantity: 2 }],
    });
  });

  it("leaves out what the player unticked, and is null when nothing is left", () => {
    expect(buildStartingEquipmentPlan({
      className: "Cleric", classChoice: "a", importClass: false,
      backgroundItems: [{ library_item_id: "symbol", quantity: 1 }], importBackground: false,
    })).toBeNull();
  });
});

describe("parseStartingEquipmentPlan", () => {
  it("round-trips what the wizard wrote", () => {
    const plan = { class_name: "Rogue", class_choice: "a" as const, background_items: [{ library_item_id: "pick", quantity: 1 }] };
    expect(parseStartingEquipmentPlan(plan)).toEqual(plan);
  });

  it("ignores a bundle choice when no class was kept", () => {
    expect(parseStartingEquipmentPlan({ class_name: null, class_choice: "a", background_items: [{ library_item_id: "pick", quantity: 1 }] })).toEqual({
      class_name: null, class_choice: null, background_items: [{ library_item_id: "pick", quantity: 1 }],
    });
  });

  it("refuses a missing or malformed marker", () => {
    expect(parseStartingEquipmentPlan(undefined)).toBeNull();
    expect(parseStartingEquipmentPlan("a")).toBeNull();
    expect(parseStartingEquipmentPlan({ class_name: 3, background_items: "x" })).toBeNull();
  });
});

describe("replayStartingGrants", () => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
const keysOf = () =>
  invalidate.mock.calls.map(([filters]) => (filters !== undefined && typeof filters !== "function" ? filters.queryKey : undefined));

  const marker = { class_name: null, class_choice: null, background_items: [{ library_item_id: "dagger", quantity: 1 }, { library_item_id: "map", quantity: 1 }] };

  beforeEach(() => {
    fake.reset();
    seedLibrary([{ name: "Dagger" }, { name: "Map" }]);
    invalidate.mockClear();
  });

  function seedLibrary(items: { name: string; id?: string; ruleset?: "2014" | "2024"; bundle_items?: { library_item_id: string; quantity?: number }[] }[]) {
    fake.seed("library_items", items.map(({ name, id, ruleset, bundle_items }) => ({
      id: id ?? name.toLowerCase().replaceAll(" ", "-"), name, ruleset: ruleset ?? null,
      source_document_key: ruleset ? `srd-${ruleset}` : "grimoire-bundled",
      bundle_items: bundle_items ?? null,
    })));
  }

  const seatCharacter = (classChoices: Record<string, unknown>) =>
    fake.seed("party_members", [{ id: "pm1", class_choices: classChoices, ruleset: "2024" }]);
  const choicesOf = () => fake.rows("party_members")[0]?.class_choices;

  it("grants the loadout into the table's inventory, takes the marker off, and keeps every other choice", async () => {
    seatCharacter({ starting_grants: marker, fighting_style: ["defense"] });

    expect(await replayStartingGrants("pm1", "camp-1", client)).toBe(true);

    expect(fake.rows("party_inventory")).toMatchObject([
      { name: "Dagger", library_item_id: "dagger", item_id: null, carried_by: "pm1", campaign_id: "camp-1", user_id: "user-1", location: "backpack" },
      { name: "Map", library_item_id: "map", item_id: null, carried_by: "pm1", campaign_id: "camp-1" },
    ]);
    expect(choicesOf()).toEqual({ fighting_style: ["defense"] });
    expect(keysOf()).toContainEqual(["party-inventory"]);
  });

  it("grants only once: a second attach finds no marker and adds nothing", async () => {
    seatCharacter({ starting_grants: marker });
    await replayStartingGrants("pm1", "camp-1", client);
    expect(await replayStartingGrants("pm1", "camp-2", client)).toBe(false);
    expect(fake.rows("party_inventory")).toHaveLength(2);
  });

  it("does nothing for a character that never had a loadout", async () => {
    seatCharacter({ fighting_style: ["defense"] });
    expect(await replayStartingGrants("pm1", "camp-1", client)).toBe(false);
    expect(fake.rows("party_inventory")).toEqual([]);
    expect(invalidate).not.toHaveBeenCalled();
  });

  // DUNGEON-GRIMOIRE-1G: spelling and edition used to decide whether an item was granted.
  it.each(["2014", "2024"] as const)("uses the %s Bard armour ID even after a rename", async (ruleset) => {
    const entries = CLASS_EQUIPMENT.Bard!.b.items.map((entry) => classGear(entry, ruleset));
    seedLibrary(entries.map(({ library_item_id }) => ({ id: library_item_id, name: "Renamed" })));
    fake.seed("party_members", [{ id: "pm1", ruleset, class_choices: {
      starting_grants: { class_name: "Bard", class_choice: "b", background_items: [] },
    } }]);
    await replayStartingGrants("pm1", "camp-1", client);
    expect(fake.rows("party_inventory")).toContainEqual(expect.objectContaining({
      name: "Renamed", library_item_id: ruleset === "2014" ? "srd_srd_leather" : "srd_srd_2024_leather_armor",
    }));
  });

  it("expands the selected pack and links its children by ID even when names collide", async () => {
    seedLibrary([
      { id: "pack", name: "Travel kit", bundle_items: [{ library_item_id: "second", quantity: 10 }] },
      { id: "second", name: "Dagger" },
    ]);
    seatCharacter({ starting_grants: { ...marker, background_items: [{ library_item_id: "pack", quantity: 1 }] } });
    await replayStartingGrants("pm1", "camp-1", client);
    const rows = fake.rows("party_inventory");
    expect(rows).toMatchObject([
      { library_item_id: "pack", is_container: true },
      { library_item_id: "second", quantity: 10, container_id: rows[0]?.id, location: "container" },
    ]);
  });

  it("retains a broken reference for retry instead of consuming a partial grant", async () => {
    const plan = { ...marker, background_items: [...marker.background_items, { library_item_id: "lost", quantity: 1 }] };
    seatCharacter({ starting_grants: plan });
    await expect(replayStartingGrants("pm1", "camp-1", client)).rejects.toThrow();
    expect(choicesOf()).toEqual({ starting_grants: plan });
    expect(fake.rows("party_inventory")).toEqual([]);
  });

  it("checks a pack's contents before writing anything, so a failed cleanup cannot leave rows a retry duplicates", async () => {
    seedLibrary([{ id: "kit", name: "Kit", bundle_items: [{ library_item_id: "gone" }] }]);
    const plan = { ...marker, background_items: [...marker.background_items, { library_item_id: "kit", quantity: 1 }] };
    seatCharacter({ starting_grants: plan });
    // Without the check: the items, then the container, land before the missing child is found, and the cleanup (third call) fails.
    fake.failNext("party_inventory", { message: "cleanup refused" }, { after: 2 });

    await expect(replayStartingGrants("pm1", "camp-1", client)).rejects.toThrow("Invalid starting pack reference");

    expect(fake.rows("party_inventory")).toEqual([]);
    expect(choicesOf()).toEqual({ starting_grants: plan });
  });

  it("keeps a loadout holding an entry that is not an item reference, and fails instead of granting the rest", async () => {
    const plan = { ...marker, background_items: [...marker.background_items, { name: "Torch", quantity: 1 }] };
    seatCharacter({ starting_grants: plan });

    await expect(replayStartingGrants("pm1", "camp-1", client)).rejects.toThrow("not a library item reference");

    expect(fake.rows("party_inventory")).toEqual([]);
    expect(choicesOf()).toEqual({ starting_grants: plan });
  });

  it("a failed write puts the marker back beside the other choices and leaves no half-granted rows, then throws", async () => {
    seatCharacter({ starting_grants: marker, fighting_style: ["defense"] });
    fake.failNext("party_inventory", { message: "quota" });

    await expect(replayStartingGrants("pm1", "camp-1", client)).rejects.toMatchObject({ message: "quota" });

    expect(choicesOf()).toEqual({ starting_grants: marker, fighting_style: ["defense"] });
    expect(fake.rows("party_inventory")).toEqual([]);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("a failure to claim the loadout is an error, not 'nothing to grant'", async () => {
    seatCharacter({ starting_grants: marker });
    fake.failNext("party_members", { message: "claim failed" }, { after: 1 });
    await expect(replayStartingGrants("pm1", "camp-1", client)).rejects.toMatchObject({ message: "claim failed" });
    expect(fake.rows("party_inventory")).toEqual([]);
  });

  it("when another attach claims the loadout between the read and the claim, this one grants nothing", async () => {
    seatCharacter({ starting_grants: marker });
    const from = fake.client.from.bind(fake.client);
    let touches = 0;
    const spy = vi.spyOn(fake.client, "from").mockImplementation((table: string) => {
      if (table === "party_members" && ++touches === 2) {
        // The other caller finished first: the marker is gone by the time this one tries to claim it.
        fake.reset();
        seatCharacter({});
      }
      return from(table);
    });
    try {
      expect(await replayStartingGrants("pm1", "camp-1", client)).toBe(false);
    } finally {
      spy.mockRestore();
    }
    expect(fake.rows("party_inventory")).toEqual([]);
  });

  it("takes back the rows that did land when a later write fails, so the retry does not grant them twice", async () => {
    seedLibrary([{ id: "kit", name: "Kit", bundle_items: [{ library_item_id: "map" }] }]);
    const plan = { ...marker, background_items: [...marker.background_items, { library_item_id: "kit", quantity: 1 }] };
    seatCharacter({ starting_grants: plan });
    fake.failNext("party_inventory", { message: "quota" }, { after: 1 });

    await expect(replayStartingGrants("pm1", "camp-1", client)).rejects.toMatchObject({ message: "quota" });

    expect(fake.rows("party_inventory")).toEqual([]);
    expect(choicesOf()).toMatchObject({ starting_grants: plan });
  });

  it("a failed read of the character is an error, not 'nothing to grant'", async () => {
    fake.failNext("party_members", { message: "boom" });
    await expect(replayStartingGrants("pm1", "camp-1", client)).rejects.toMatchObject({ message: "boom" });
  });
});

describe("the loadout of a saved character", () => {
  beforeEach(() => fake.reset());
  const plan = { class_name: null, class_choice: null, background_items: [{ library_item_id: "dagger", quantity: 1 }] };

  it("is put beside the choices the character already holds, never over them", async () => {
    fake.seed("party_members", [{ id: "pm1", class_choices: { fighting_style: ["defense"] } }]);
    await recordStartingGrants("pm1", plan);
    expect(fake.rows("party_members")[0]?.class_choices).toEqual({ fighting_style: ["defense"], starting_grants: plan });
  });

  it("is an error when the character cannot be read, and writes nothing", async () => {
    await expect(recordStartingGrants("missing", plan)).rejects.toThrow();
    expect(fake.rows("party_members")).toEqual([]);
  });

  it("offers the bundle of the class the character holds now, not of a class chosen on a form", () => {
    const [name] = Object.keys(CLASS_EQUIPMENT);
    const held = ref("");
    const { classEquipmentPack } = useCharacterEquipmentSeeding(() => held.value, () => null, () => DND5E_CURRENCY);
    expect(classEquipmentPack.value).toBeNull();
    held.value = name!; // the level-up wrote the class row
    expect(classEquipmentPack.value).toBe(CLASS_EQUIPMENT[name!]);
  });

  it("switches from counted items to just coins when the player chooses B", () => {
    const items = [{ library_item_id: "dagger", quantity: 2 }];
    const grants = { a: { items, coins: ["20 GP"] }, b: { items: [], coins: ["50 GP"] } };
    const { backgroundEquipmentItems, backgroundEquipmentCoins, backgroundEquipmentChoice } =
      useCharacterEquipmentSeeding(() => "", () => grants, () => DND5E_CURRENCY);
    expect(backgroundEquipmentItems.value).toEqual(items);
    expect(backgroundEquipmentCoins.value).toEqual({ gp: 20 });
    backgroundEquipmentChoice.value = "b";
    expect(backgroundEquipmentItems.value).toEqual([]);
    expect(backgroundEquipmentCoins.value).toEqual({ gp: 50 });
  });
});
