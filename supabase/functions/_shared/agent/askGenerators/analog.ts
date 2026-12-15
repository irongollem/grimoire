// Ask Grimoire: the four generators that work without a model (#1449 round 4b): Tavern, Shop, Hoard and the wilderness
// encounter. Each is opened by its button on the Familiar's shelf and ends in a Roll; none is ever proposed by the model
// (`ANALOG_BUTTON_ONLY`, read by `BUTTON_ONLY_GENERATORS`), so the model neither sees them nor may name them.
import type { AskGenerator, AskInputSchema } from "../askContract.ts";
import { CATALOGUE_GENERATORS } from "./catalogue.ts";
import { CRAFT_GENERATORS } from "./craft.ts";
import { LOOT_TIERS, WILDERNESS_HABITATS } from "./shared.ts";

function specOf(list: readonly AskGenerator[], id: string): AskGenerator {
  const found = list.find((g) => g.id === id);
  if (!found) throw new Error(`The generator "${id}" is missing: the analog generators are built from it.`);
  return found;
}

const location = specOf(CATALOGUE_GENERATORS, "location");
const encounter = specOf(CRAFT_GENERATORS, "encounter");

/** The encounter's "Where" picker, without its aside: that line names the table a fight uses, which a wilderness roll does not. */
const { aside: _aside, ...where } = encounter.inputs.location_id;

/** A tavern and a shop take what a place takes, except the kind of place: they are that kind already. */
const { location_type: _kindOfPlace, ...placeInputs } = location.inputs;

const habitat: AskInputSchema = {
  type: "string",
  description: "The habitat the party is travelling through.",
  enum: WILDERNESS_HABITATS,
  label: "Habitat",
  hint: "Left alone, it follows the place's terrain and climate",
};

export const ANALOG_GENERATORS: readonly AskGenerator[] = [
  {
    id: "tavern", action: "Create tavern", noun: "tavern", ending: "record",
    describe: "A tavern or inn rolled from tables: a name, a look, the thing it is known for. Never proposed by the model.",
    inputs: placeInputs,
    opened: { image: true },
    concept: { label: "Anything to steer it", placeholder: "A dockside inn that smugglers use…", max: 1000 },
  },
  {
    id: "shop", action: "Create shop", noun: "shop", ending: "record",
    describe: "A shop rolled from tables: a name, what it sells, a quirk. Never proposed by the model.",
    inputs: placeInputs,
    opened: { image: true },
    concept: { label: "Anything to steer it", placeholder: "A herbalist who only sells at night…", max: 1000 },
  },
  {
    id: "hoard", action: "Save hoard", noun: "hoard", ending: "record", fiveE: true,
    describe: "A treasure hoard rolled for a tier of play. Never proposed by the model.",
    inputs: {
      tier: {
        type: "string", description: "The tier of play the hoard suits; \"auto\" reads the party's level.", enum: ["auto", ...LOOT_TIERS.map((t) => t.tier)], label: "Tier",
        optionLabels: { auto: "Auto from party level", ...Object.fromEntries(LOOT_TIERS.map((t) => [t.tier, t.levels])) },
      },
      location_id: { type: "string", description: "Id of a place in this campaign where the hoard lies.", label: "Where", record: "location", placeholder: "Nowhere in particular" },
    },
    opened: { tier: "auto" },
  },
  {
    id: "wilderness", action: "Start as encounter", noun: "encounter", ending: "record", fiveE: true,
    describe: "A random wilderness encounter for a habitat. Never proposed by the model.",
    inputs: {
      location_id: where,
      terrain: habitat,
    },
  },
];

/** The ids above: only the shelf's buttons open them. */
export const ANALOG_BUTTON_ONLY: readonly string[] = ANALOG_GENERATORS.map((g) => g.id);
