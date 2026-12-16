import { describe, expect, it } from "vitest";
import { ASK_GENERATORS, askGenerator } from "../askContract.ts";
import { checkProposal, generatorsFor } from "../askPropose.ts";
import { BUTTON_ONLY_GENERATORS } from "./editors.ts";
import { ANALOG_GENERATORS } from "./analog.ts";
import { LOOT_TIERS } from "./shared.ts";

const IDS = ["tavern", "shop", "hoard", "wilderness"];
const five = { fiveE: true, loadTarget: async () => ({ name: "x" }) };

describe("the analog generators (#1449 round 4b)", () => {
  // Bug caught: a button-only generator listed to the model or proposable from words, with no adapter that can run it.
  it("are button-only: never offered to the model and refused as a proposal", async () => {
    expect(ANALOG_GENERATORS.map((g) => g.id)).toEqual(IDS);
    for (const id of IDS) {
      expect(BUTTON_ONLY_GENERATORS.has(id), id).toBe(true);
      expect(generatorsFor(true).some((g) => g.id === id), id).toBe(false);
      expect(await checkProposal({ generator: id, concept: "x" }, five), id).toMatchObject({ ok: false });
    }
  });

  // Bug caught: a Tavern losing its "Kept by" picker, or inheriting the Location's AI-drawn art, map sketch or links, or a concept box the roll ignores.
  it.each(["tavern", "shop"])("give the %s Where and Kept by only, with no concept box and nothing a model draws", (id) => {
    const place = askGenerator("location")!.inputs;
    const generator = askGenerator(id)!;
    expect(Object.keys(generator.inputs)).toEqual(["parent_id", "keeper_npc_id"]);
    expect(generator.inputs.parent_id).toBe(place.parent_id);
    expect(generator.inputs.keeper_npc_id).toBe(place.keeper_npc_id);
    expect(generator.concept).toBeUndefined();
    expect(generator.opened).toBeUndefined();
  });

  // Bug caught: the encounter's "Uses <table> here" aside on the wilderness card, which would name the wrong table.
  it("give the wilderness encounter a Where without the fight's aside, and a habitat", () => {
    const { location_id, terrain } = askGenerator("wilderness")!.inputs;
    expect(location_id).toMatchObject({ label: "Where", record: "location" });
    expect(location_id).not.toHaveProperty("aside");
    expect(terrain).toMatchObject({ label: "Habitat", enum: ["arctic", "coast", "desert", "forest", "hills", "swamp"] });
  });

  // Bug caught: a hoard tier that the loot table's tier list and the hoard's drift apart.
  it("give the hoard one tier per loot tier, plus auto", () => {
    const tier = askGenerator("hoard")!.inputs.tier;
    expect(tier).toMatchObject({ enum: ["auto", ...LOOT_TIERS.map((t) => t.tier)] });
    const loot = askGenerator("loot_table")!.inputs.cr_tier;
    expect(loot).toMatchObject({ enum: ["any", ...LOOT_TIERS.map((t) => t.cr)] });
  });

  it("each end in a record, with an action and a noun", () => {
    for (const id of IDS) expect(ASK_GENERATORS.filter((g) => g.id === id)).toHaveLength(1);
    expect(IDS.map((id) => [askGenerator(id)!.action, askGenerator(id)!.noun])).toEqual([
      ["Create tavern", "tavern"], ["Create shop", "shop"], ["Save hoard", "hoard"], ["Start this as an encounter", "encounter"],
    ]);
    for (const id of IDS) expect(askGenerator(id)!.ending).toBe("record");
  });
});
