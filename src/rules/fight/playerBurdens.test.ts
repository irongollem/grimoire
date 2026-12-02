import { describe, expect, it } from "vitest";
import { sheetsOf } from "../../test/playerSheets.ts";
import type { PartyInventoryItem } from "../../types/inventory.types.ts";
import type { Item } from "../../types/item.types.ts";
import type { Species } from "../../types/species.types.ts";
import { attackRollMode } from "../combat/attackRoll.ts";
import { reasonLines } from "../../systems/dnd5e/engine/reasons.ts";
import { playerBurdens, type BurdenMember } from "./playerBurdens.ts";
import { playerD20Extras } from "./playerSheet.ts";

const species = (id: string, size: Species["size"]) => ({ id, size, subraces: null, speed: null, languages: null }) as unknown as Pick<Species, "id" | "size" | "subraces" | "speed" | "languages">;
const pack = (weight: number) => ({
  rows: [{ id: "r", item_id: null, library_item_id: "anvil", quantity: 1, carried_by: "pm", location: "backpack", is_container: false, container_id: null }] as unknown as PartyInventoryItem[],
  items: [{ id: "anvil", weight, tags: [], mechanics: {} }] as unknown as Item[],
});
const member = (over: Partial<BurdenMember> = {}): BurdenMember => ({ id: "pm", str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ruleset: "2014", species_id: "human", subrace: null, ...over });

describe("playerBurdens", () => {
  it("weighs each member's own pack against the capacity its species gives", () => {
    const loaded = pack(120);
    expect(playerBurdens({ members: [member()], ...loaded, species: [species("human", "medium")], granted: {} })).toEqual({ pm: "heavily_encumbered" });
    expect(playerBurdens({ members: [member()], ...loaded, species: [species("human", "large")], granted: {} })).toEqual({ pm: "encumbered" });
  });

  // Bug caught: a species the read did not find guessed as Medium, which would hamper a Large character who is carrying a normal load.
  it("leaves out a member whose species was not read, rather than guess its size", () => {
    expect(playerBurdens({ members: [member()], ...pack(120), species: [], granted: {} })).toEqual({});
  });

  it("weighs a member with no species as Medium", () => {
    expect(playerBurdens({ members: [member({ species_id: null })], ...pack(120), species: [], granted: {} })).toEqual({ pm: "heavily_encumbered" });
  });
});

describe("a player's d20 on the server", () => {
  const sheet = (burdens?: Record<string, "heavily_encumbered">) =>
    sheetsOf({
      members: [{ id: "pm", ruleset: "2014", class_choices: {}, rule_effects: [], str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, saving_throw_proficiencies: [], wildshape_state: null, speed: 30, levels_spent: 1, custom_attacks: [], spell_slots: [], resources_used: {} }],
      inventory: [], items: [], beasts: [], casting: { spells: [], classes: [], definitions: { system: [], custom: [], subclasses: [] } },
      ...(burdens === undefined ? {} : { burdens }),
    });
  const swing = (extras: ReturnType<typeof playerD20Extras>) =>
    attackRollMode({ attacker: { conditions: [], ...extras }, target: { conditions: [] }, delivery: "melee", with: "weapon", withinFiveFeet: true, ruleset: "2014" });

  // Bug caught: the burden read on the sheet and the browser but not handed to the server's d20, so the AI plays a heavy character as light.
  it("attacks at disadvantage when the sheets say it is heavily encumbered, and names why", () => {
    const heavy = swing(playerD20Extras(sheet({ pm: "heavily_encumbered" }), "pm"));
    expect(heavy.mode).toBe("disadvantage");
    expect(reasonLines(heavy.reasons)).toEqual(["Disadvantage: Heavily encumbered"]);
  });

  it("is untouched at a table without the rule (no burdens on the sheets)", () => {
    expect(swing(playerD20Extras(sheet(), "pm")).mode).toBe("normal");
  });
});
