/**
 * What the background generator is told about starting gear (PR #1443).
 *
 * The stored `background` system prompt asks only for `equipment` prose, which describes the gear but cannot grant it:
 * a grant names library rows by id. This text, appended to the stored prompt by `generate-entity-text`, asks for the
 * gear as standard item names and the coins apart, and `gearGrantsFromAi` (`src/lib/codex/backgroundAi.ts`) resolves
 * those names to library rows once, where the row is built. Nothing reads a name after that.
 * Edge-importable: no imports.
 */
export const BACKGROUND_EQUIPMENT_PROMPT = `Also return these two fields in the same JSON object, describing the same gear as "equipment":
  "equipment_items": [{"name": "Lantern, hooded", "quantity": 1}, {"name": "Clothes, common", "quantity": 1}],
  "equipment_coins": "10 gp"
- equipment_items: every item in "equipment" except the coins, each with its exact name from the edition's equipment list in the basic rules (for example "Clothes, traveler's", "Rope, hempen (50 feet)", "Ink (1 ounce bottle)", "Dagger", "Pouch"). Use quantity for several of the same item ("Dagger" with quantity 2), never a number in the name. Leave out keepsakes and one-of-a-kind trinkets that are not on the equipment list; they stay in "equipment" only.
- equipment_coins: the starting coin from "equipment" as one amount and coin, e.g. "10 gp", or null when there is none.`;
