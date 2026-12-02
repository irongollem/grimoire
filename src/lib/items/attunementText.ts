/**
 * The line an item's attunement reads: "Requires attunement", or with what it asks for. Open5e stores the whole phrase
 * ("requires attunement by a spellcaster") and a DM may write only the condition ("by a spellcaster"), so the words are
 * never said twice.
 */
export function attunementText(requirements: string | null | undefined): string {
  const asked = requirements?.trim();
  if (asked === undefined || asked === "") return "Requires attunement";
  if (/^requires attunement\b/i.test(asked)) return asked.charAt(0).toUpperCase() + asked.slice(1);
  return `Requires attunement ${asked}`;
}
