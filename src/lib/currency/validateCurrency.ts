import type { CurrencyConfig, Denomination } from "./currency";

// Its own module: only the coin settings screen checks a config, and the shared currency module is in the boot chunk.
const KEY_RE = /^[a-z][a-z0-9_]{0,15}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Human-readable problems with a currency config; empty when it is valid. */
export function validateCurrency(cfg: CurrencyConfig): string[] {
  const problems: string[] = [];
  const dens = cfg.denominations;
  if (dens.length === 0) problems.push("Add at least one denomination.");

  const keys = new Set<string>();
  const abbrs = new Set<string>();
  // An amount is read by abbreviation or name, so one denomination's word may not be another's.
  const wordsOf = (d: Denomination) => new Set([d.abbr, d.name].map((w) => w.trim().toLowerCase()).filter(Boolean));
  for (const d of dens) {
    const label = d.name.trim() || d.key || "A denomination";
    if (!KEY_RE.test(d.key)) problems.push(`${label}: the key must start with a letter and use only a-z, 0-9 and _ (16 characters at most).`);
    if (keys.has(d.key)) problems.push(`${label}: the key "${d.key}" is used twice.`);
    keys.add(d.key);
    if (!d.name.trim()) problems.push(`${label}: a name is required.`);
    if (!d.abbr.trim()) problems.push(`${label}: an abbreviation is required.`);
    const abbr = d.abbr.toLowerCase();
    if (d.abbr.trim() && abbrs.has(abbr)) problems.push(`${label}: the abbreviation "${d.abbr}" is used twice.`);
    abbrs.add(abbr);
    // Reported once, on the later of the two; two equal abbreviations are already reported above.
    const earlier = dens.slice(0, dens.indexOf(d));
    const clash = earlier.find((other) => other.abbr.toLowerCase() !== abbr && [...wordsOf(d)].some((w) => wordsOf(other).has(w)));
    if (clash) problems.push(`${label}: a word of it is also a word of ${clash.name.trim() || clash.key}, so an amount would read as either.`);
    if (!Number.isInteger(d.value) || d.value < 1) problems.push(`${label}: the value must be a whole number of at least 1.`);
    if (!COLOR_RE.test(d.color)) problems.push(`${label}: the color must look like #rrggbb.`);
  }

  if (dens.length > 0 && dens.filter((d) => d.value === 1).length !== 1) {
    problems.push("Exactly one denomination must have value 1 (the smallest unit).");
  }
  if (!dens.some((d) => d.key === cfg.default_key)) problems.push("The default denomination must be one of the denominations.");
  for (let i = 1; i < dens.length; i++) {
    if (dens[i].value >= dens[i - 1].value) {
      problems.push("Denominations must be ordered from highest to lowest value, with no two of equal value.");
      break;
    }
  }
  return problems;
}
