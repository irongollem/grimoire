import { parsePrice, type CurrencyConfig, type Denomination } from "./currency";

// Its own module: only the background editor writes coin text, and the shared currency module is on every player's cold load.
/**
 * One coin amount as text that `parsePrice` reads back as exactly that coin: the abbreviation, or the name when the
 * abbreviation is another denomination's word too ("crown" as one coin's abbreviation and another's name).
 */
export function coinText(count: number, denomination: Denomination, cfg: CurrencyConfig): string {
  for (const word of [denomination.abbr, denomination.name]) {
    const text = `${count} ${word}`;
    const read = parsePrice(text, cfg);
    if (read && Object.keys(read).length === 1 && read[denomination.key] === count) return text;
  }
  // validateCurrency refuses a config where both words are taken, so only a campaign saved before that rule lands here.
  return `${count} ${denomination.abbr}`;
}
