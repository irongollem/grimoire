/**
 * What `generate-entity-text` does to a generated item before it leaves the server (#911 wave 5b): `armor`, `effects` and `weapon`
 * are kept only if they parse, an effect outside the small set an item may be generated with is dropped and logged, and
 * the retired `armor_class` text is removed so nothing downstream can read armour from prose. The item itself is never
 * failed for a bad effect.
 */
import { vetGeneratedItemRules } from "../../../src/ai/itemRulesPrompt.ts";

export function vetGeneratedItem(data: Record<string, unknown>, log: (line: string) => void = console.warn): Record<string, unknown> {
  const { armor_class: _retired, ...rest } = data;
  const vetted = vetGeneratedItemRules({ armor: rest.armor, effects: rest.effects, weapon: rest.weapon });
  for (const reason of vetted.dropped) log(`item generation dropped ${reason}`);
  return { ...rest, armor: vetted.armor, effects: vetted.effects, weapon: vetted.weapon };
}
